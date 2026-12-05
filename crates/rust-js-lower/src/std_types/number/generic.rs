//! A number's call where its type is generic: num-traits' methods, a type
//! fact's value, a generic's name, and a layout's bytes.

use super::*;
use crate::temporary_names::Role;
use rustc_middle::ty::consts::ConstExt as _;

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// Ordering's representation is negative, zero or positive (ADR 0036).
    /// Calls and function values share this comparison, evaluating the value once.
    pub(crate) fn ordering_test(&mut self, op: BinOp, value: Expr, ty: Ty<'tcx>, span: Span) -> R<Expr> {
        self.binary(op, value, Expr::int(0), None, ty, span)
    }

    /// A number's conversion, comparison, operator or size (ADRs 0011, 0057): `None` if `known` is another.
    pub(crate) fn numeric_call(
        &mut self,
        known: Std,
        call: Call<'_, 'tcx>,
        values: &mut std::vec::IntoIter<Expr>,
        out: &mut Vec<Stmt>,
    ) -> R<Option<Expr>> {
        let Call {
            generic_args,
            tys,
            span,
            ..
        } = call;
        let mut arg = || values.next().expect("rustc checked the arguments");
        let js_span = self.js_span(span);
        Ok(Some(match known {
            Std::Clock { op, instant } => self.clock_values(op, instant, values, out)?,
            Std::Duration(op) => {
                let nanos = |n: i64| Expr::bigint(i128::from(n));
                let helper = |name: &'static str, args: Vec<Expr>| Expr::call(Expr::helper(name), args);
                match op {
                    DurationOp::New => {
                        let (secs, subsec) = (arg(), arg());
                        helper("$durationNew", vec![secs, subsec])
                    }
                    DurationOp::From(1) => arg(),
                    DurationOp::From(unit) => Expr::bin(Op::Mul, arg(), nanos(unit)),
                    DurationOp::As(unit) => duration_as(arg(), unit),
                    DurationOp::Subsec(unit) => duration_subsec(arg(), unit),
                    DurationOp::IsZero => Expr::bin(Op::Eq, arg(), nanos(0)),
                    DurationOp::Add => {
                        let (a, b) = (arg(), arg());
                        helper("$durationAdd", vec![a, b])
                    }
                    DurationOp::Sub => {
                        let (a, b) = (arg(), arg());
                        helper("$durationSub", vec![a, b])
                    }
                    DurationOp::Checked { add: true } => {
                        let (a, b) = (arg(), arg());
                        helper("$durationChecked", vec![Expr::bin(Op::Add, a, b)])
                    }
                    DurationOp::Checked { add: false } => {
                        let (a, b) = (arg(), arg());
                        let a = if a.reads_same() { a } else { self.spill(Role::A, a, out) };
                        let b = if b.reads_same() { b } else { self.spill(Role::B, b, out) };
                        let less = Expr::bin(Op::Lt, a.clone(), b.clone());
                        Expr::cond(less, Expr::js_undefined(), Expr::bin(Op::Sub, a, b))
                    }
                }
            }
            Std::SliceToArray { into, owned } => {
                let target = if into {
                    generic_args.type_at(1)
                } else {
                    generic_args.type_at(0)
                };
                // A `Box`'s, the array it holds (#1284).
                let target = target.boxed_ty().unwrap_or(target);
                let ty::Array(item, len) = *target.peel_refs().kind() else {
                    unreachable!("recognized as an array")
                };
                let len = len.try_to_target_usize(self.tcx).ok_or_else(|| {
                    self.unconverted(
                        span,
                        crate::refusal::Crossing::TypeFact,
                        "an array of a generic length here",
                    )
                })?;
                let slice = arg();
                // An array of its own, `[T; N]`, is a copy, as a write to the
                // slice's after doesn't change it; of an array made here, a
                // part's, `$slice`'s or `slice`'s copy already (ADR 0806). A
                // `&[T; N]` is the slice's.
                let fresh = crate::iterators::made_array(&slice);
                let slice = if slice.reads_same() {
                    slice
                } else {
                    self.spill(Role::Slice, slice, out)
                };
                let fits = Expr::bin(Op::Eq, Expr::member(slice.clone(), "length"), Expr::int(len as i128));
                // A `Vec`'s, moved, is itself, and given back as it's refused.
                // Its items copies too, where something changes one in place:
                // their bits, as std's `T: Copy` copies them (ADR 0623).
                let value = match (target.is_ref() || owned, self.bits_copy_fn(item)) {
                    (true, _) => slice.clone(),
                    (false, Some(copy)) => Expr::builtin(slice.clone(), "map", vec![copy]),
                    (false, None) if fresh => slice.clone(),
                    (false, None) => crate::iterators::owned_items(slice.clone()),
                };
                let refused = match owned {
                    true => slice.clone(),
                    false => Expr::js_undefined(),
                };
                Expr::cond(fits, result::ok(value), result::err(refused))
            }
            Std::ToBig => Expr::converted(js::Conversion::BigInt, arg()),
            Std::Cast { into } => {
                let (from, to) = match into {
                    true => (generic_args.type_at(0), generic_args.type_at(1)),
                    false => (generic_args.type_at(1), generic_args.type_at(0)),
                };
                let value = arg();
                self.number_from(value, from, to, span)?
            }
            Std::TryFromInt { into } => {
                let target = if into {
                    generic_args.type_at(1)
                } else {
                    generic_args.type_at(0)
                };
                let num = self.num(target, span)?;
                let (lo, hi) = num.range();
                let tried = Expr::call(
                    Expr::helper("$tryFromInt"),
                    vec![arg(), num.literal(lo), num.literal(hi as i128)],
                );
                // A `NonZero`'s, an error of `0` (ADR 0177), its message as the
                // others' is.
                match crate::recognition::is_non_zero_ty(target) {
                    true => Expr::call(
                        Expr::helper("$nonZeroOk"),
                        vec![tried, Expr::str("number would be zero for non-zero type")],
                    ),
                    false => tried,
                }
            }
            Std::TryFromChar { to_char } => {
                let name = if to_char { "$charTryFrom" } else { "$u8TryFromChar" };
                Expr::call(Expr::helper(name), vec![arg()])
            }
            Std::FromDigit => Expr::call(Expr::helper("$fromDigit"), vec![arg(), arg()]),
            Std::FromU32 => Expr::call(Expr::helper("$fromU32"), vec![arg()]),
            Std::Cmp => Expr::call(Expr::helper("$cmp"), vec![arg(), arg()]),
            Std::MaxOf(max) => {
                let num = Num::of(tys[0].peel_refs());
                let callee = if num.is_some_and(Num::float) {
                    Expr::helper(if max { "$f64Max" } else { "$f64Min" })
                } else if num.is_some_and(Num::big) {
                    // `Math.max` takes numbers only.
                    Expr::helper(if max { "$bigMax" } else { "$bigMin" })
                } else {
                    Expr::member(Expr::js_global("Math"), if max { "max" } else { "min" })
                };
                // Of one of `Math`'s of another, `a.min(b).min(c)`, one call,
                // `Math.min(a, b, c)`: the same order, and the same number.
                let math = callee.helper_name().is_none();
                let args = [arg(), arg()].into_iter().flat_map(|a| match a.kind {
                    js::ExprKind::Call(inner, args) if math && js::same_path(&inner, &callee) => args,
                    kind => vec![Expr { kind, ..a }],
                });
                Expr::call(callee.clone(), args.collect())
            }
            // An `Ordering` is -1, 0 or 1: `Equal` is the one that's falsy.
            Std::Operator(op) => {
                let ty = generic_args
                    .types()
                    .next()
                    .expect("an operator's trait has a type")
                    .peel_refs();
                let (l, r) = (arg(), arg());
                // `a << &n` of an `i64` `n`: its type, the trait's `Rhs`.
                let r = match generic_args.types().nth(1) {
                    Some(rhs) => crate::std_types::number::shift_amount_of(op, r, ty, rhs),
                    None => r,
                };
                self.binary(op, l, r, None, ty, span)?
            }
            Std::UnaryOperator(op) => {
                let ty = generic_args
                    .types()
                    .next()
                    .expect("an operator's trait has a type")
                    .peel_refs();
                let a = arg();
                self.unary(op, a, ty, span)?
            }
            Std::Reverse => Expr::unary(UnaryOp::Neg, arg()),
            Std::OrderingTest(op) => self.ordering_test(op, arg(), tys[0].peel_refs(), span)?,
            // The size rustc works out for the wasm32 target, which rust-js
            // checks programs for, as a `const` of it has (ADR 0090). A
            // generic function is one JS function for every type, so a type
            // parameter's is given by its caller (ADR 0145).
            Std::NeedsDrop => {
                let of = generic_args.types().next().expect("`needs_drop`'s type argument");
                self.type_fact_value(of, TypeFact::NeedsDrop, span)?
            }
            Std::Layout { fact, of_val } => {
                let of = generic_args.types().next().expect("a size's type argument");
                // A slice's, `size_of_val(src)` of a `&[u8]`, its length's
                // items' bytes, as its `PtrMetadata` is its `length`; its
                // alignment its item's.
                let slice_item = match *of.kind() {
                    ty::Slice(item) if of_val => Some(item),
                    _ => None,
                };
                if let Some(item) = slice_item
                    && fact != TypeFact::Align
                {
                    let item_bytes = self.layout_bytes((fact, false), item, span)?;
                    let length = Expr::member(arg(), "length");
                    return Ok(Some(match item_bytes {
                        1 => length,
                        _ => Expr::bin(Op::Mul, length, Expr::int(item_bytes)),
                    }));
                }
                // A type's, its own fact; a value's of a type rustc knows, its
                // bytes, which may be the value's own.
                let bytes = match (slice_item, of_val && !matches!(of.kind(), ty::Param(_))) {
                    (Some(item), _) => Expr::int(self.layout_bytes((fact, false), item, span)?),
                    (None, true) => Expr::int(self.layout_bytes((fact, of_val), of, span)?),
                    (None, false) => self.type_fact_value(of, fact, span)?,
                };
                // What's measured still runs, if it does anything.
                if of_val {
                    let measured = arg();
                    if measured.has_effects() {
                        out.push(StmtKind::Expr(measured).at(js_span));
                    }
                }
                bytes
            }
            _ => return Ok(None),
        }))
    }

    /// How std's `SpecFromIter` collects an iterator of `of`, of `item`s,
    /// into a `Vec`, `IVecCollect`'s value: `vec_collect_way` of whether
    /// it's collected in place and whether it's `TrustedLen` (#1239). Of one
    /// built of a generic caller's own type parameters, where either is a
    /// caller's, the runtime's `$vecCollectWay` of the facts it's given of
    /// them that `held_facts` names, `$collectsInPlace(IInPlace, ..)` and
    /// `ITrustedLen`.
    pub(crate) fn vec_collect_way_of(&mut self, of: Ty<'tcx>, item: Ty<'tcx>, span: Span) -> R<Expr> {
        let in_place = self.collects_in_place(Some(of), Some(item));
        let trusted = (in_place == Some(true)
            || crate::recognition::vec_collect_trusted_facts(self.tcx, self.typing_env, of).is_empty())
        .then(|| self.recognition().trusted_len(of) == Some(true));
        // In place, `{ inPlace: n }`: of its source's items `n` bytes, the
        // buffer's capacity in its own items is its collect's (#1259).
        if let (Some(in_place), Some(trusted)) = (in_place, trusted) {
            let way = crate::recognition::vec_collect_way(in_place, trusted);
            if in_place
                && let Some(crate::recognition::InPlaceSource::Items(source)) =
                    crate::recognition::in_place_source(self.tcx, self.typing_env, of)
            {
                let size = self.type_fact_value(source, TypeFact::Size, span)?;
                return Ok(Expr::object(vec![rust_js_program::js::Prop::Field(way.into(), size)]));
            }
            if !in_place {
                return Ok(Expr::str(way));
            }
        }
        // As the caller's facts say, `$vecCollectWay(..)`, given its source's
        // items' layout where it may be in place, `IInPlace` (#1259).
        let layout = match in_place {
            Some(false) => None,
            _ => Some(self.type_fact_value(of, TypeFact::InPlace, span)?),
        };
        let in_place = match in_place {
            Some(known) => Expr::bool(known),
            None => self.caller_in_place(of, item, span)?,
        };
        let trusted = match trusted {
            Some(known) => Expr::bool(known),
            None => self.type_fact_value(of, TypeFact::TrustedLen, span)?,
        };
        let mut given = vec![in_place, trusted];
        given.extend(layout);
        Ok(Expr::call_helper("$vecCollectWay", given))
    }

    /// A fact of `of`, an associated type or a type built of type
    /// parameters, that this function has, or `None`: of an associated
    /// type, `<A as Array>::Item`, its trait's dictionary's where it carries
    /// it (ADR 0145); of a std associated type of a type parameter, given,
    /// `IItemMap` (ADR 0466), or of a type built of them whose layout it's
    /// given, `Held<J>` (#737). The one answer of `type_fact_value`'s and
    /// `capacity_item_size`'s.
    pub(crate) fn known_fact_of(&self, of: Ty<'tcx>, fact: TypeFact) -> Option<Expr> {
        if let ty::Alias(
            _,
            alias @ ty::AliasTy {
                kind: ty::Projection { def_id },
                ..
            },
        ) = of.kind()
            && self
                .krate
                .type_facts
                .get(def_id)
                .is_some_and(|facts| facts.iter().any(|&(_, f)| f == fact))
            && let Some(dictionary) = self.evidence_for(alias.trait_ref(self.tcx))
        {
            return Some(Expr::member(
                dictionary,
                crate::traits::item_fact_key(self.tcx, *def_id, fact),
            ));
        }
        (matches!(of.kind(), ty::Alias(..)) || !matches!(of.kind(), ty::Param(_)) && of.has_param())
            .then(|| self.given_fact_of(of, fact))
            .flatten()
    }

    /// Whether a trait fact of `of`, `TrustedRandomAccessNoCoerce`'s, may be
    /// `true` as `type_fact_value` gives it, here or at run time: where
    /// rustc says it here, that; of a type whose fact is what it holds',
    /// `Cloned<I>`'s, `I`'s (`held_facts`), each's; of a type parameter,
    /// where its caller gives it, `IRandomAccess`. One no caller gives is
    /// never true here (ADR 0975, #1982).
    /// It walks `of` as `type_fact_value` does, in its order, by the same
    /// owners, so the two never answer apart: a type parameter's, its
    /// caller's; one whose fact is what it holds' (`held_instead`), each's;
    /// else rustc's here, `true` where `type_fact_value` is, and never
    /// where it refuses as none gives it.
    pub(crate) fn trait_fact_may_hold(&self, of: Ty<'tcx>, fact: TypeFact) -> bool {
        let Some(fact_trait) = crate::recognition::fact_trait(self.tcx, fact) else {
            return false;
        };
        // One a caller gives, a type parameter's, its caller's, which rustc
        // here takes for no.
        if self.given_fact_of(of, fact).is_some() {
            return true;
        }
        if let Some(held) = self.held_instead(of, fact) {
            return held.iter().all(|&(held, fact)| self.trait_fact_may_hold(held, fact));
        }
        self.recognition().trait_holds(of, fact_trait) == Some(true)
    }

    /// Of a type whose fact is the facts of what it holds (`held_facts`),
    /// those, where they're others' than its own: `TrustedLen` of a `&mut
    /// I`, `I`'s; `TrustedRandomAccessNoCoerce` of a `Cloned<I>`, `I`'s.
    /// The one walk `type_fact_value` makes a fact's value by and
    /// `trait_fact_may_hold` asks it of (ADR 0975).
    fn held_instead(&self, of: Ty<'tcx>, fact: TypeFact) -> Option<Vec<(Ty<'tcx>, TypeFact)>> {
        let held = crate::recognition::held_facts(self.tcx, self.typing_env, of, fact);
        held.first().is_some_and(|&(first, _)| first != of).then_some(held)
    }

    /// A fact of `of` (ADR 0145): its size or alignment, as rustc works it out
    /// for the wasm32 target, or its name; of a type parameter, the one this
    /// function was given for it.
    pub fn type_fact_value(&mut self, of: Ty<'tcx>, fact: TypeFact, span: Span) -> R<Expr> {
        let what = fact.described();
        // The size std grows a `Vec` by, or `undefined` of #934's case
        // (`room_value`); else, not given, as `Size` refuses it.
        if fact == TypeFact::Room {
            if let Some(room) = self.room_value(of) {
                return Ok(room);
            }
            return self.type_fact_value(of, TypeFact::Size, span);
        }
        if let Some(known) = self.known_fact_of(of, fact) {
            return Ok(known);
        }
        // Where in a slot of it its object is, rustc's layout of it, or
        // `null` of a value that's an allocation of its own, which a callee
        // that can't see each instance records nowhere (#2697); of a type
        // parameter's, its own caller's, below. Of another type this body
        // can't lay out, an `Option` of its own type parameter, where each of
        // its instances here holds it (`known_within`), refused where they
        // differ or can't all be seen, never read as its size is.
        if fact == TypeFact::Within {
            use crate::lent::{InSlot, Within};
            match self.object_within(of) {
                Within::At(at) => return Ok(Expr::int(i128::from(at))),
                Within::Elsewhere => return Ok(Expr::null()),
                Within::Unknown if !crate::generic_facts::within_given(of) => {
                    return Ok(match self.known_within(of, span, what)? {
                        Some(InSlot::At(at)) => Expr::int(i128::from(at)),
                        Some(InSlot::Given(given)) => given,
                        None => Expr::null(),
                    });
                }
                Within::Unknown => {}
            }
        }
        // Where in a receiver std lends from, rustc's layout of it (#1478).
        if let TypeFact::LentOffset(lend) = fact
            && !of.has_non_region_param()
        {
            let at = (self.recognition().lend_offset(of, lend))
                .ok_or_else(|| self.unsupported(span, &format!("{what} of `{of}`")))?;
            return Ok(Expr::int(i128::from(at)));
        }
        if let ty::Param(param) = of.kind() {
            // Whether it's a `FusedIterator`, its caller's (ADR 0543): every
            // body that asks it is given it, so one that isn't is refused,
            // never guessed (#2042).
            if fact == TypeFact::Fused {
                return (self.fused_fact(param.index)).ok_or_else(|| {
                    self.unconverted(
                        span,
                        crate::refusal::Crossing::FactDictionary,
                        &format!("{what} of `{of}`, which no caller gives"),
                    )
                });
            }
            // A `T: Any`'s `TypeId` is its dictionary's (ADR 0331).
            if fact == TypeFact::Id
                && self.given_type_fact(param.index, fact).is_none()
                && let Some(any) = any_trait(self.tcx)
                && let Some(dictionary) = self.evidence_for(ty::TraitRef::new(self.tcx, any, [of]))
            {
                let type_id = crate::bindings::trait_method_name(self.tcx, any, "type_id");
                return Ok(Expr::call(Expr::member(dictionary, type_id), Vec::new()));
            }
            return self.given_type_fact(param.index, fact).ok_or_else(|| {
                // A library's generic code's `type_name`, which its
                // callers give it no fact of yet (#1657).
                let issue = if fact == TypeFact::Name { " (#1657)" } else { "" };
                self.unsupported(span, &format!("`{what}` of a type parameter{issue}"))
            });
        }
        if fact == TypeFact::NeedsDrop {
            return Ok(Expr::bool(of.needs_drop(self.tcx, self.typing_env)));
        }
        // Whether generic code's `eq` compares it by its length first (#1182).
        if fact == TypeFact::LengthFirst {
            return self.length_first(of, span);
        }
        // How std's `SpecFromIter` collects it into a `Vec`, `vec_collect_way`
        // of whether it's collected in place and whether it's `TrustedLen`
        // (#1239). Of one built of a generic caller's own type parameters,
        // where either is a caller's, the runtime's `$vecCollectWay` of the
        // facts it's given of them that `held_facts` names,
        // `$collectsInPlace(IInPlace, ..)` and `ITrustedLen`.
        if fact == TypeFact::VecCollect {
            let item = (self.iterator_item(of)).ok_or_else(|| {
                self.unconverted(
                    span,
                    crate::refusal::Crossing::FactDictionary,
                    &format!("{what} of `{of}`, which no caller gives"),
                )
            })?;
            return self.vec_collect_way_of(of, item, span);
        }
        // What std may collect an iterator in, in place: its source's items'
        // `[size, align]`, or `undefined`; of what its adapters keep of a
        // type parameter's, its caller's, `IInPlace` (#672).
        if fact == TypeFact::InPlace {
            use crate::recognition::InPlaceSource;
            return match crate::recognition::in_place_source(self.tcx, self.typing_env, of) {
                Some(InPlaceSource::Never) => Ok(Expr::js_undefined()),
                Some(InPlaceSource::Items(item)) => Ok(Expr::array(vec![
                    self.type_fact_value(item, TypeFact::Size, span)?,
                    self.type_fact_value(item, TypeFact::Align, span)?,
                ])),
                Some(InPlaceSource::Of(held)) if held != of => self.type_fact_value(held, fact, span),
                _ => Err(self.unconverted(
                    span,
                    crate::refusal::Crossing::FactDictionary,
                    &format!("{what} of `{of}`, which no caller gives"),
                )),
            };
        }
        // The class of a map keyed by it, as one made where its type's known
        // is (ADR 0466).
        if let Some((set, sorted)) = fact.map_kind() {
            return self.map_class(set, sorted, (Some(of), None), span);
        }
        // Whether a counted `Rc` of it is its class's instance itself, so a
        // callee's `Rc::new` of it makes it so (#1423).
        if fact == TypeFact::Instance {
            let instance =
                crate::std_types::rc::counted_as_instance(self.tcx, of) && self.krate.counted.counts(self.tcx, of);
            return Ok(Expr::bool(instance));
        }
        // Whether it's `Eq`, where rustc can say it here, so a callee's `==`
        // of two `Rc`s of it asks whether they're one allocation first:
        // refused where JS can't tell two apart (#930, #931).
        if fact == TypeFact::Eq
            && let Some(eq) = crate::recognition::fact_trait(self.tcx, fact)
            && let Some(holds) = self.recognition().trait_holds(of, eq)
        {
            if holds {
                self.check_rc_allocations(&format_args!("std::rc::Rc<{of}>"), of, span)?;
            }
            return Ok(Expr::bool(holds));
        }
        // Of a type whose fact is the facts of what it holds, `TrustedLen` of
        // a `&mut I`, `I`'s, each's (ADR 0975).
        if let Some(held) = self.held_instead(of, fact) {
            let mut holds: Option<Expr> = None;
            for (held, fact) in held {
                let value = self.type_fact_value(held, fact, span)?;
                holds = Some(match holds {
                    Some(both) => Expr::bin(rust_js_program::js::Op::And, both, value),
                    None => value,
                });
            }
            return Ok(holds.expect("one held"));
        }
        // Whether its `Fuse` keeps it as it ends (ADR 0543), where it isn't
        // the facts of what it holds above, `I`'s of a `Map<I, F>`, as std's
        // impl asks, which rustc's selection can't say of one built of type
        // parameters (#2243).
        if fact == TypeFact::Fused {
            return Ok(Expr::bool(self.recognition().is_fused_iterator(of)));
        }
        // Of a type only a caller knows, its caller's, which none gave; but a
        // trait rustc can say holds of it here, as of any `T` (ADR 0975).
        let decided = crate::recognition::fact_trait(self.tcx, fact)
            .and_then(|fact_trait| self.recognition().trait_holds(of, fact_trait))
            .is_some();
        // Of a constant size, std's `ConstSizeIntoIterator::size()`, only
        // what may be an array: a type parameter or an alias, through
        // references; an array's is its length, a const parameter's its value
        // as given, and any other type has none, whatever its parameters,
        // `&Vec<T>` (#813).
        let unknown = match fact {
            TypeFact::ConstSize => crate::recognition::known_by_bounds(of.peel_refs()),
            _ => {
                crate::recognition::fact_trait(self.tcx, fact).is_some()
                    && (of.has_param() || matches!(of.kind(), ty::Alias(..)))
            }
        };
        if !matches!(fact, TypeFact::Fused) && !decided && unknown {
            return Err(self.unconverted(
                span,
                crate::refusal::Crossing::FactDictionary,
                &format!("{what} of `{of}`, which no caller gives"),
            ));
        }
        // Whether it has the trait the fact is, a `OneShot`, whose `flatten()`
        // std specializes (ADR 0899), or a `TrustedRandomAccess`, by which
        // std's zip reads by index (ADR 0975).
        if let Some(fact_trait) = crate::recognition::fact_trait(self.tcx, fact) {
            let holds = self.recognition().implements_trait(of, fact_trait);
            // One std's zip would read by index that rust-js can't read so:
            // refused, never read as another is.
            if holds
                && matches!(fact, TypeFact::RandomAccess | TypeFact::RandomAccessNoCoerce)
                && self.index_reader(of, span)?.is_none()
            {
                return Err(self.unconverted(
                    span,
                    crate::refusal::Crossing::TrustedLen,
                    &format!("reading a `{of}` by its index, as std's zip of it does"),
                ));
            }
            return Ok(Expr::bool(holds));
        }
        // `N` of an array of `N` items, or a reference to one, else none
        // (ADR 0899).
        if fact == TypeFact::ConstSize {
            return match *of.peel_refs().kind() {
                ty::Array(_, len) => match len.try_to_target_usize(self.tcx) {
                    Some(n) => Ok(Expr::int(n.into())),
                    None => self.const_arg(len, span),
                },
                _ => Ok(Expr::js_undefined()),
            };
        }
        // What std's unstable sort of it picks by its layout (ADR 0471).
        if fact == TypeFact::Sort {
            return Ok(Expr::str(self.sort_kind(of, span)?));
        }
        // What std's stable sort of it picks by its type (#925).
        if fact == TypeFact::StableSort {
            return Ok(Expr::str(self.stable_sort_kind(of, span)?));
        }
        if !matches!(fact, TypeFact::Name | TypeFact::Id) {
            return Ok(Expr::int(self.layout_bytes((fact, false), of, span)?));
        }
        // The name of one that holds a type parameter, `Cow<'_, T>`: rustc's,
        // with what its caller gives of each parameter's in its place (ADR
        // 0145).
        if fact == TypeFact::Name && of.has_param() {
            return self.name_of_generic(of, span);
        }
        if of.has_param() {
            return Err(self.unsupported(span, &format!("{what} of a type with a type parameter")));
        }
        let of = self
            .tcx
            .normalize_erasing_regions(self.typing_env, ty::Unnormalized::new_wip(of));
        Ok(Expr::str(match fact {
            TypeFact::Id => self.type_id_key(self.tcx.erase_and_anonymize_regions(of)),
            _ => rustc_const_eval::util::type_name(self.tcx, of),
        }))
    }

    /// The name of `of`, a type that holds types only a caller knows,
    /// `Cow<'_, T>` or `Option<I::Item>`: rustc's, which names a parameter
    /// `_` and can't normalize an associated type of one, so each such type,
    /// a type parameter or an associated type `is_unknown` says is one
    /// (#1603), is put in as a type no program names, `[!; 4000000000]` and
    /// up, and the name given for it, `TName` or its dictionary's, put
    /// where its text is.
    fn name_of_generic(&self, of: Ty<'tcx>, span: Span) -> R<Expr> {
        const BASE: u64 = 4_000_000_000;
        let mut marker = UnknownMarker {
            cx: self,
            unknown: Vec::new(),
        };
        let marked = of.fold_with(&mut marker);
        let unknown = marker.unknown;
        let tcx = self.tcx;
        let marked = tcx.normalize_erasing_regions(self.typing_env, ty::Unnormalized::new_wip(marked));
        let name = rustc_const_eval::util::type_name(tcx, marked);
        let mut text = name.as_str();
        let mut parts = Vec::new();
        while let Some(at) = text.find("[!; ") {
            let rest = &text[at + 4..];
            let digits = rest.find(']').expect("an array's length");
            let at_unknown = rest[..digits].parse::<u64>().expect("a marked type") - BASE;
            parts.push(Expr::str(&text[..at]));
            let part = unknown[at_unknown as usize];
            let name = match part.kind() {
                ty::Param(param) => self.given_type_fact(param.index, TypeFact::Name),
                _ => self.known_fact_of(part, TypeFact::Name),
            };
            parts.push(name.ok_or_else(|| {
                self.unconverted(
                    span,
                    crate::refusal::Crossing::TypeFact,
                    &format!("`type_name` of `{part}`"),
                )
            })?);
            text = &rest[digits + 1..];
        }
        parts.push(Expr::str(text));
        Ok(crate::display::join(parts))
    }

    /// The bytes `size_of`, `align_of`, `size_of_val` or `align_of_val`
    /// gives for `of`: its size or alignment, and whether of a value's.
    pub(crate) fn layout_bytes(&self, (fact, of_val): (TypeFact, bool), of: Ty<'tcx>, span: Span) -> R<i128> {
        let name = match (fact, of_val) {
            (TypeFact::Align, false) => "align_of",
            (TypeFact::Align, true) => "align_of_val",
            (_, false) => "size_of",
            (_, true) => "size_of_val",
        };
        // A std trait's associated type no caller gives the facts of and no
        // dictionary carries: of a function's own slot, its caller gives
        // them, and of a trait's default's `Self`, its dictionary (#990).
        if crate::recognition::uncarried_std_item(self.tcx, of) {
            return Err(self.unconverted(
                span,
                crate::refusal::Crossing::FactDictionary,
                &format!(
                    "`{name}` of `{of}`, an associated type whose facts its caller's dictionary doesn't carry (#934)"
                ),
            ));
        }
        // Of a type built of type parameters whose layout rustc knows
        // whatever they are, `Box<dyn Fn(&T)>`'s, a sized `T`'s `&T`'s,
        // `PhantomData<T>`'s: rustc's, as of any type (#1420).
        let of_params = of.has_param();
        let generic = of_params
            .then(|| self.tcx.layout_of(self.typing_env.as_query_input(of)).ok())
            .flatten();
        if of_params && generic.is_none() {
            return Err(self.unconverted(
                span,
                crate::refusal::Crossing::TypeFact,
                &format!("`{name}` of a type parameter"),
            ));
        }
        if !of.is_sized(self.tcx, self.typing_env) {
            return Err(self.unsupported(span, &format!("`{name}` of a value without one size")));
        }
        let layout = match generic {
            Some(layout) => layout,
            None => (self.layout(of)).ok_or_else(|| self.unsupported(span, &format!("`{name}` of this type")))?,
        };
        let bytes = if fact == TypeFact::Align {
            layout.align.abi.bytes()
        } else {
            layout.size.bytes()
        };
        Ok(bytes as i128)
    }
}

/// `x.ilog10()`, `$ilog(x, 10)`, a number's or a BigInt's, of `base`;
/// `checked_ilog10()`'s, `$checkedIlog`, `None` of what isn't positive,
/// which raises no panic, so takes no location (#2292).
pub(super) fn ilog(x: Expr, base: u32, checked: bool) -> Expr {
    Expr::call_helper(
        if checked { "$checkedIlog" } else { "$ilog" },
        vec![x, Expr::int(base.into())],
    )
}

/// Whether `n`, a `from`, is out of `to`'s range: of each bound `from` can
/// pass, `n < 0` of an `i32` into a `usize`; `false` of none.
pub fn int_out_of(n: &Expr, from: Num, to: Num) -> Expr {
    let ((from_lo, from_hi), (lo, hi)) = (from.range(), to.range());
    let compared = |op, bound| {
        let mut test = Expr::bin(op, n.clone(), from.literal(bound));
        test.facts = test.facts.with(js::Known::NeverNaN);
        test
    };
    let below = (from_lo < lo).then(|| compared(Op::Lt, lo));
    let above = (from_hi > hi).then(|| compared(Op::Gt, hi as i128));
    match (below, above) {
        (Some(below), Some(above)) => Expr::bin(Op::Or, below, above),
        (Some(test), None) | (None, Some(test)) => test,
        (None, None) => Expr::bool(false),
    }
}

/// `n`, a `from` in `to`'s range, as a `to`: a BigInt or a number where
/// they differ, as `$tryFromInt` makes it: an integer's `try_from` only
/// tested, its `Ok`'s (#366, `mir::std_calls`).
pub fn int_as(n: Expr, from: Num, to: Num) -> Expr {
    match (from.big(), to.big()) {
        (false, true) => Expr::converted(js::Conversion::BigInt, n),
        (true, false) => Expr::converted(js::Conversion::Number, n),
        _ => n,
    }
}

/// `name_of_generic`'s: each type only a caller knows in a type, outermost
/// first, put in as `[!; 4000000000 + i]`, `unknown[i]` the type it stands
/// for.
struct UnknownMarker<'c, 'a, 'tcx> {
    cx: &'c FnCx<'a, 'tcx>,
    unknown: Vec<Ty<'tcx>>,
}

impl<'tcx> ty::TypeFolder<ty::TyCtxt<'tcx>> for UnknownMarker<'_, '_, 'tcx> {
    fn cx(&self) -> ty::TyCtxt<'tcx> {
        self.cx.tcx
    }

    fn fold_ty(&mut self, t: Ty<'tcx>) -> Ty<'tcx> {
        if !self.cx.is_unknown(t) {
            return ty::TypeSuperFoldable::super_fold_with(t, self);
        }
        let at = match self.unknown.iter().position(|&known| known == t) {
            Some(at) => at,
            None => {
                self.unknown.push(t);
                self.unknown.len() - 1
            }
        };
        let tcx = self.cx.tcx;
        Ty::new_array(tcx, tcx.types.never, 4_000_000_000 + at as u64)
    }
}

/// A `Duration`'s whole `unit`s, of its nanoseconds (ADR 0188): `as_secs()`
/// of a second's, a BigInt; and serde's `secs` (#1623).
pub(crate) fn duration_as(duration: Expr, unit: i64) -> Expr {
    match unit {
        1 => duration,
        _ => Expr::bin(Op::Div, duration, Expr::bigint(i128::from(unit))),
    }
}

/// What a `Duration` has under a second, in `unit`s, a number:
/// `subsec_nanos()` of 1's; and serde's `nanos` (#1623).
pub(crate) fn duration_subsec(duration: Expr, unit: i64) -> Expr {
    let part = Expr::bin(Op::Rem, duration, Expr::bigint(1_000_000_000));
    let part = match unit {
        1 => part,
        _ => Expr::bin(Op::Div, part, Expr::bigint(i128::from(unit))),
    };
    Expr::converted(js::Conversion::Number, part)
}
