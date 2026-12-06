//! `TypeId`, `Any` and a `dyn Any`'s downcasts (ADR 0331): a type's
//! `TypeId` is its key, rustc's name for it, and a `dyn Any` the pair of a
//! value and its `Any` dictionary, `{ type_id: () => "i32" }`.

use crate::calls::Call;
use crate::recognition::{Std, StdItem, TypeFact, any_trait, keyed_crate, std_item};
use crate::temporary_names::Role;
use crate::{FnCx, R};
use rust_js_program::js::result;
use rust_js_program::js::{self, Expr, Op, Prop, Stmt, StmtKind};
use rustc_middle::ty::{self, Ty, TypeSuperVisitable, TypeVisitable, TypeVisitor};
use rustc_span::Span;
use std::ops::ControlFlow;

/// What a `TypeId` or a `dyn Any` is asked.
#[derive(Clone, Copy, PartialEq)]
pub enum AnyOp {
    /// `TypeId::of::<T>()`.
    TypeIdOf,
    /// `x.type_id()`: its type's, a `dyn Any`'s its dictionary's.
    TypeIdOfValue,
    /// A `dyn Any`'s `is::<T>()`, `downcast_ref::<T>()` and `downcast_mut::<T>()`.
    Is,
    DowncastRef,
    DowncastMut,
    /// A `Box<dyn Any>`'s `downcast::<T>()`: `Ok` of its value, or `Err` of itself.
    Downcast,
}

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// A `TypeId`'s or a `dyn Any`'s call: `None` if `known` is another.
    pub(crate) fn any_call(
        &mut self,
        known: Std,
        call: Call<'_, 'tcx>,
        values: &mut std::vec::IntoIter<Expr>,
        out: &mut Vec<Stmt>,
    ) -> R<Option<Expr>> {
        let Std::Any(op) = known else {
            return Ok(None);
        };
        let Call {
            generic_args,
            tys,
            span,
            ..
        } = call;
        // The type asked of, the last type argument: a `Box`'s allocator is first.
        let of = generic_args.types().last().expect("a type argument");
        if op == AnyOp::TypeIdOf {
            return self.type_fact_value(of, TypeFact::Id, span).map(Some);
        }
        let value = values.next().expect("rustc checked the arguments");
        if op == AnyOp::TypeIdOfValue {
            return self.type_id_of(value, tys[0].peel_refs(), span, out).map(Some);
        }
        let pair = if value.reads_same() {
            value
        } else {
            self.spill(Role::Any, value, out)
        };
        let any = tys[0].peel_refs();
        // To a type of a generic `Error` impl, whose dictionary has no
        // `type_id`: refused, never `None` where Rust finds it.
        if self.recognition().is_dyn_error(self.pointee_of(any))
            && let Ok(rustc_middle::traits::ImplSource::UserDefined(imp)) = crate::traits::select(
                self.tcx,
                self.typing_env,
                ty::TraitRef::new(self.tcx, std_item(self.tcx, StdItem::Error), [of]),
            )
            && !crate::generic_facts::error_impl_has_type_id(self.tcx, imp.impl_def_id)
        {
            let what = format!("a downcast of a `dyn Error` to `{of}`, whose `Error` impl is generic");
            return Err(self.unsupported(span, &what));
        }
        let is = Expr::bin(
            Op::Eq,
            self.type_id_of(pair.clone(), self.pointee_of(any), span, out)?,
            self.type_fact_value(of, TypeFact::Id, span)?,
        );
        let inside = Expr::held(pair.clone());
        // Of an unwind's payload, what was thrown, always (ADR 0710).
        if op != AnyOp::DowncastMut && self.finds_thrown(self.pointee_of(any), of) {
            let error = Expr::thrown_error(pair);
            return Ok(Some(match op {
                AnyOp::Is => Expr::bool(true),
                AnyOp::DowncastRef => error,
                _ => result::ok(error),
            }));
        }
        // A panic's `Error` is what JS threw too, its payload's `error`
        // (ADR 0692): a `&JsError` is that where it isn't the payload itself.
        let thrown = matches!(of.kind(), ty::Ref(_, inner, _) if self.recognition().is_js_error(*inner));
        if thrown && op != AnyOp::DowncastMut {
            let error = Expr::thrown_error(pair.clone());
            let panicked = Expr::bin(Op::Ne, error.clone(), Expr::js_undefined());
            return Ok(Some(match op {
                AnyOp::Is => Expr::bin(Op::Or, is, panicked),
                AnyOp::DowncastRef => Expr::cond(is, inside, error),
                _ => Expr::cond(
                    is,
                    result::ok(inside),
                    Expr::cond(panicked, result::ok(error), result::err(pair)),
                ),
            }));
        }
        Ok(Some(match op {
            AnyOp::Is => is,
            // `Some` boxed where it looks like `None` (ADR 0051).
            AnyOp::DowncastRef => {
                let some = if self.boxed_payload(of) {
                    self.some(inside)
                } else {
                    inside
                };
                Expr::cond(is, some, Expr::js_undefined())
            }
            // A `&mut` to a number or text is the pair, whose `value` it is
            // (ADR 0074).
            AnyOp::DowncastMut => {
                let found = if self.mut_ref_form(of).is_cell() { pair } else { inside };
                Expr::cond(is, found, Expr::js_undefined())
            }
            // A counted `Rc`'s, itself, as what it points at is (ADR 0520).
            // A box held apart's, the pair itself (#2747).
            AnyOp::Downcast => {
                let found = match self.counted_rc(tys[0].peel_refs()) {
                    Some(_) => pair.clone(),
                    None => self.box_of_dyn(pair.clone(), of),
                };
                Expr::cond(is, result::ok(found), result::err(pair))
            }
            AnyOp::TypeIdOf | AnyOp::TypeIdOfValue => unreachable!("handled above"),
        }))
    }

    /// The `TypeId` of `value`, a `ty`: a `dyn Any`'s its dictionary's, a
    /// `dyn` of a trait under `Any`'s its supertrait's, any other its type's.
    fn type_id_of(&mut self, value: Expr, ty: Ty<'tcx>, span: Span, out: &mut Vec<Stmt>) -> R<Expr> {
        let ty::Dynamic(traits, ..) = ty.kind() else {
            if value.has_effects() {
                out.push(StmtKind::Expr(value).at(self.js_span(span)));
            }
            return self.type_fact_value(ty, TypeFact::Id, span);
        };
        let dictionary = Expr::member(value, js::DICTIONARY);
        // A `dyn Error`'s, its dictionary's own `type_id`, `Error`'s hidden
        // method std's downcasts call (ADR 0331, amended).
        // A generic impl's dictionary has none (`error_impl_has_type_id`),
        // `undefined`: its value is of no type a downcast names, as one to
        // such a type is refused.
        if self.recognition().is_dyn_error(ty) {
            let error = std_item(self.tcx, StdItem::Error);
            let type_id = crate::bindings::trait_method_name(self.tcx, error, "type_id");
            return Ok(Expr::optional_call(Expr::member(dictionary, type_id), Vec::new()));
        }
        let any_id = any_trait(self.tcx);
        let any = match traits.principal_def_id() {
            id if id.is_some() && id == any_id => dictionary,
            _ => self
                .any_of_dyn(ty, dictionary)
                .ok_or_else(|| self.unsupported(span, "the `TypeId` of this `dyn`"))?,
        };
        let any_id = any_id.expect("a `dyn`'s `TypeId` is its `Any`'s");
        let type_id = crate::bindings::trait_method_name(self.tcx, any_id, "type_id");
        Ok(Expr::call(Expr::member(any, type_id), Vec::new()))
    }

    /// Whether `any_given_to_js` of a `ty` with `none_null` gives a `None`
    /// as `null` itself, an `Option` of what JS is given the value of, so
    /// a nullable parameter's write adds no `?? null` (#1581).
    pub(crate) fn any_none_made_null(&self, ty: Ty<'tcx>) -> bool {
        (self.option_of(ty.peel_refs())).is_some_and(|inner| self.given_as_value(inner.peel_refs()))
    }

    /// `value`, a `ty`, as JS is given it: a `dyn`'s value where its trait is
    /// nothing to JS, `Any`, which a binding takes as any JS value, or a
    /// marker of no methods, a union's, `&dyn IntoNumberOrStr` (ADR 0443),
    /// and of an `Option` of one, of each in a slice, an array or a `Vec`.
    /// An `Option`'s `None` is given as it is, or, `none_null`, as a
    /// nullable parameter takes it, `null`: never `?.value`'s `undefined`
    /// there, nor a `?? null` that would make a `Some` of what's
    /// `undefined`, a unit struct's, `null` too (#1581).
    pub(crate) fn any_given_to_js(&self, value: Expr, ty: Ty<'tcx>, none_null: bool) -> Expr {
        let pointee = ty.peel_refs();
        // A pair made here, `{ value: v, impl }`: `v`; of each of a
        // conditional's values, `o != null ? { value: o, impl } : null`, an
        // `Option`'s `map` of one, `o != null ? o : null`, each made.
        fn made(value: &Expr) -> Option<Expr> {
            match &value.kind {
                js::ExprKind::Object(props, ..) => match props.as_slice() {
                    [Prop::Field(name, inside), _] if name == js::HELD => Some(inside.clone()),
                    _ => None,
                },
                js::ExprKind::Cond(test, then, otherwise) => {
                    let made_or_none = |e: &Expr| match e.kind {
                        js::ExprKind::Null | js::ExprKind::Undefined => Some(e.clone()),
                        _ => made(e),
                    };
                    let (then, otherwise) = (made_or_none(then)?, made_or_none(otherwise)?);
                    Some(Expr::cond((**test).clone(), then, otherwise))
                }
                _ => None,
            }
        }
        if self.given_as_value(pointee) {
            return made(&value).unwrap_or_else(|| Expr::held(value));
        }
        if let Some(inner) = self.option_of(pointee)
            && self.given_as_value(inner.peel_refs())
        {
            return match value.kind {
                js::ExprKind::Undefined | js::ExprKind::Null => value,
                _ => made(&value).unwrap_or_else(|| match none_null {
                    false => Expr::optional_member(value, js::HELD),
                    // `o == null ? null : o.value`, of what reads the same
                    // twice; else read once, `(f() ?? { value: null }).value`.
                    true if value.reads_same() => Expr::cond(
                        Expr::bin(js::Op::LooseEq, value.clone(), Expr::null()),
                        Expr::null(),
                        Expr::held(value),
                    ),
                    true => {
                        // What's `null` for `None` already, `f() ?? null`, is `f()`.
                        let value = match value.kind {
                            js::ExprKind::Binary(js::Op::Coalesce, read, none)
                                if matches!(none.kind, js::ExprKind::Null) =>
                            {
                                *read
                            }
                            _ => value,
                        };
                        Expr::held(Expr::bin(
                            js::Op::Coalesce,
                            value,
                            Expr::object(vec![Prop::Field(js::HELD.into(), Expr::null())]),
                        ))
                    }
                }),
            };
        }
        let item = match *pointee.kind() {
            ty::Slice(item) | ty::Array(item, _) => Some(item),
            ty::Adt(_, args) if self.is_vec_like(pointee) => args.types().next(),
            _ => None,
        };
        match item {
            Some(item) if self.given_as_value(item.peel_refs()) => {
                if let js::ExprKind::Array(items, ..) = &value.kind {
                    return Expr::array(
                        (items.iter())
                            .map(|i| self.any_given_to_js(i.clone(), item, none_null))
                            .collect(),
                    );
                }
                let name = self.fresh(crate::Base::Named("item"));
                let each = Expr::arrow(
                    vec![name.clone().into()],
                    vec![StmtKind::Return(Some(Expr::held(Expr::var(&name)))).at(js::Span::NONE)],
                );
                Expr::builtin(value, "map", vec![each])
            }
            _ => value,
        }
    }

    /// Whether a downcast of `any`, a `dyn Any`, to `of` finds what was
    /// thrown, always `Some` (ADR 0710): to a `&JsError`, of a `dyn Any +
    /// Send`, which holds no `&JsError` of its own, so an unwind's payload,
    /// each of which is one, `$Unwinding` a typed payload's.
    pub fn finds_thrown(&self, any: Ty<'tcx>, of: Ty<'tcx>) -> bool {
        matches!(of.kind(), ty::Ref(_, inner, _) if self.recognition().is_js_error(*inner))
            && self.recognition().is_dyn_any_send(any)
    }

    /// What a `Box`, an `Rc` or a reference points at.
    fn pointee_of(&self, ty: Ty<'tcx>) -> Ty<'tcx> {
        match ty.kind() {
            ty::Adt(_, args) if ty.is_box() || self.is_rc(ty) => args.type_at(0),
            _ => ty,
        }
    }

    /// The key a `TypeId` is, the same in every crate rust-js compiles,
    /// whatever else each links, and wherever its files are (ADR 0331,
    /// amended, #2353, #2646, #2648, #2616): rustc's name for the type, and
    /// of each of its parts an item of a crate but std's names, one an
    /// occurrence, in the order rustc's visitor finds them, the item's own
    /// id, `item_key`'s, `lib::Pair<lib::A, lib::B>#1a2b3c4d5e6f7a8b-..-..`,
    /// as two items may print one name: a crate linked at two versions has
    /// one path for two types, and in one crate a struct in each of two
    /// blocks of a function has one too. A type that holds a function
    /// pointer or a `dyn`, and so a closure's, `{{closure}}`, whose type
    /// holds its signature, has one hash instead, of its items' ids and its
    /// lifetimes, which its name leaves out: `for<'a> fn(&'a str) -> &'a
    /// str` and `.. -> &'static str` print alike. Never rustc's
    /// `type_id_hash`, of each item's crate's `StableCrateId`, which Cargo
    /// makes of where a path dependency is.
    pub(crate) fn type_id_key(&self, of: Ty<'tcx>) -> String {
        let name = rustc_const_eval::util::type_name(self.tcx, of);
        let mut parts = KeyedParts {
            tcx: self.tcx,
            items: Vec::new(),
            lifetimes: Vec::new(),
            bound: false,
        };
        // Its lifetimes as rustc's own hash of it has them, free ones erased
        // and bound ones numbered, never named by where they're written.
        let _ = self.tcx.erase_and_anonymize_regions(of).visit_with(&mut parts);
        let ids = (parts.items.iter()).map(|&item| item_key(self.tcx, item));
        if parts.bound {
            let hashed: Vec<String> = ids.chain(parts.lifetimes).collect();
            let hash = rust_js_program::stable_hash::parts_hash(hashed.iter().map(String::as_str));
            return format!("{name}#{hash:016x}");
        }
        let ids: Vec<String> = ids.collect();
        if ids.is_empty() {
            return name;
        }
        format!("{name}#{}", ids.join("-"))
    }

    /// A `dyn` JS is given the value of, its trait nothing to JS: `Any`, or a
    /// marker of no methods (ADR 0443).
    fn given_as_value(&self, ty: Ty<'tcx>) -> bool {
        let marker = matches!(ty.kind(), ty::Dynamic(predicates, ..) if predicates
            .principal_def_id()
            .is_some_and(|id| crate::traits::is_marker(self.tcx, self.krate.foreign, id)));
        marker || self.recognition().is_dyn_any(ty)
    }
}

/// The id a `TypeId`'s key carries of an item a part of its type names
/// (#2648): a hash, `parts_hash`'s, of its crate's identity and each part
/// of its path within the crate, which kind of part it is, its name and its
/// disambiguator, as rustc's `Debug` writes them. Its name alone isn't
/// enough, and neither is the crate: `type_name` prints neither which kind
/// a part is, `mod f` or `fn f`, nor its disambiguator, which tells a
/// struct in one block of a function from one of its name in another, or
/// each `const _`'s apart. Each crate that sees the item reads its path and
/// crate alike. The crate's part is its identity, `crate_identity`'s, a
/// brand's (ADR 1196, amended), never rustc's `StableCrateId`, which Cargo
/// makes of a path dependency's path (#2616).
fn item_key(tcx: ty::TyCtxt<'_>, item: rustc_span::def_id::DefId) -> String {
    let krate = crate::recognition::crate_identity(tcx, item.krate);
    let path: Vec<String> = (tcx.def_path(item).data.iter())
        .map(|part| format!("{part:?}"))
        .collect();
    let parts = std::iter::once(krate.as_str()).chain(path.iter().map(String::as_str));
    format!("{:016x}", rust_js_program::stable_hash::parts_hash(parts))
}

/// The items a `TypeId`'s key carries the ids of, each part of a type
/// naming an item of a crate `keyed_crate` keys, one an occurrence, a part
/// repeated once each time (#2646): `Ty::walk` visits a repeated part once,
/// so `(v1::X, v2::X, v1::X)` listed `v1` and `v2`, as `(v1::X, v2::X,
/// v2::X)` did. A `dyn`'s traits are items too, its principal's, its
/// associated types' and its auto traits'. And its lifetimes, in order,
/// which tell a function pointer's or a `dyn`'s types apart, `bound` where
/// it holds one (#2616).
struct KeyedParts<'tcx> {
    tcx: ty::TyCtxt<'tcx>,
    items: Vec<rustc_span::def_id::DefId>,
    lifetimes: Vec<String>,
    bound: bool,
}

impl<'tcx> TypeVisitor<ty::TyCtxt<'tcx>> for KeyedParts<'tcx> {
    type Result = ControlFlow<()>;

    fn visit_ty(&mut self, t: Ty<'tcx>) -> ControlFlow<()> {
        let items: Vec<rustc_span::def_id::DefId> = match t.kind() {
            ty::FnPtr(..) => {
                self.bound = true;
                Vec::new()
            }
            ty::Dynamic(predicates, ..) => {
                self.bound = true;
                (predicates.iter())
                    .map(|predicate| match predicate.skip_binder() {
                        ty::ExistentialPredicate::Trait(t) => t.def_id,
                        ty::ExistentialPredicate::Projection(p) => p.def_id,
                        ty::ExistentialPredicate::AutoTrait(id) => id,
                    })
                    .collect()
            }
            ty::Adt(adt, _) => vec![adt.did()],
            ty::Foreign(id) | ty::FnDef(id, _) | ty::Closure(id, _) | ty::Coroutine(id, _) => vec![*id],
            _ => Vec::new(),
        };
        (self.items).extend(items.into_iter().filter(|&id| keyed_crate(self.tcx, id).is_some()));
        t.super_visit_with(self)
    }

    fn visit_region(&mut self, r: ty::Region<'tcx>) -> ControlFlow<()> {
        self.lifetimes.push(format!("{r:?}"));
        ControlFlow::Continue(())
    }
}
