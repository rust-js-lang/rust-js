//! A `Box` that holds its value apart, `{ value }` (#2717): of a value JS
//! holds as itself, a number, a `bool`, a `char`, that a raw pointer may
//! point at, which `Counted::held_apart` decides by what it holds. What it
//! holds is then an allocation of its own, apart from the place that holds
//! the box, and moves with it, as Rust's does. Every other `Box` is its
//! value (ADR 0023). The one owner of how such a box is made and read.

use crate::temporary_names::Role;
use crate::{FnCx, R};
use rust_js_program::js::{self, Expr};
use rustc_middle::mir::PlaceElem;
use rustc_middle::ty::{self, Ty};
use rustc_span::Span;
use rustc_span::def_id::DefId;

/// What `box_apart_same` reads: a box made of what it holds, `{ value: x
/// }`; what one holds, its `value`; of an `Option` of one, what its `Some`
/// holds, `o?.value`; of a `Result`'s, what its `Ok` does.
#[derive(Clone, Copy)]
enum Apart {
    Boxed,
    Held,
    InSome,
    InOk,
}

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// Whether a `Box` of `pointee` holds it apart, `{ value }`: a `Box`'s
    /// type's question (`boxed_apart`), asked of what it holds.
    pub(crate) fn holds_apart(&self, pointee: Ty<'tcx>) -> bool {
        self.krate.counted.held_apart(self.tcx, pointee)
    }

    /// What a step `elem` from a value of type `ty` reaches that's still
    /// that value in JS: what a box that's its value holds, through its
    /// deref (`body_queries::through_box`), never what one that holds it
    /// apart does, its `value`.
    pub fn through_own_box(&self, elem: PlaceElem<'tcx>, ty: Ty<'tcx>) -> Option<Ty<'tcx>> {
        crate::body_queries::through_box(elem, ty).filter(|_| self.boxed_apart(ty).is_none())
    }

    /// What `boxed`, a `Box` of type `ty`, holds, as JS reads it: its
    /// `value` of one that holds it apart, else the box itself, which is
    /// its value (ADR 0023).
    pub fn box_held(&self, boxed: Expr, ty: Ty<'tcx>) -> Expr {
        match self.boxed_apart(ty) {
            Some(_) => self.boxed_value(boxed),
            None => boxed,
        }
    }

    /// Whether `ty` is a JS object that's its own allocation, so a pointer
    /// to it, or to a local of it, is the object's (`pointer_to`,
    /// `pointed_locals`): not a box that holds its value apart, whose
    /// object is the allocation of what it holds, apart from the place that
    /// holds the box, a local's a cell of its own.
    pub(crate) fn object_not_boxed_apart(&self, ty: Ty<'tcx>) -> bool {
        self.is_object(ty) && self.boxed_apart(ty).is_none()
    }

    /// `Box::into_raw(b)` of a box that holds its value apart: the place of
    /// what it holds, its `value`, as `&raw mut *b` is.
    pub(crate) fn pointer_into_box(&self, boxed: Expr) -> Expr {
        Expr::call(Expr::helper("$ptr"), vec![boxed, Expr::str(js::HELD), Expr::int(0)])
    }

    /// `Box::from_raw(p)` of a box that holds its value apart: the box `p`
    /// is into, whose `value`'s place `into_raw` gave, `$boxOf`.
    pub(crate) fn box_of_pointer(&self, pointer: Expr) -> Expr {
        Expr::call(Expr::helper("$boxOf"), vec![pointer])
    }

    /// What a box that holds its value apart holds: its `value`.
    pub fn boxed_value(&self, boxed: Expr) -> Expr {
        Expr::member(boxed, js::HELD)
    }

    /// A box that holds `value` apart, `{ value }`.
    pub fn box_apart(&self, value: Expr) -> Expr {
        Expr::object(vec![js::Prop::Field(js::HELD.into(), value)])
    }

    /// `boxed`, a box that holds its value apart, made a `dyn` of the
    /// `impl` `dictionary` (#2747): the box itself is the pair, `{ value,
    /// impl }`, whose `value` is what a `dyn`'s methods and downcasts read
    /// and write, as every pair's is, and still the place a raw pointer
    /// to what it holds points at, as Rust's allocation is the same. One
    /// made here, `{ value: 7 }`, made with it; another given it in place,
    /// `$dynCell`, as a `RefCell`'s is (ADR 0397), as it's moved.
    pub(crate) fn box_apart_as_dyn(&self, boxed: Expr, dictionary: Expr) -> Expr {
        match boxed.kind {
            js::ExprKind::Object(mut props, ..) if matches!(props.as_slice(), [js::Prop::Field(name, _)] if name == js::HELD) =>
            {
                props.push(js::Prop::Field(js::DICTIONARY.into(), dictionary));
                Expr::object(props)
            }
            kind => Expr::call_helper("$dynCell", vec![Expr { kind, ..boxed }, dictionary]),
        }
    }

    /// What `Box<dyn Any>::downcast::<of>()` gives as its `Ok`, of `pair`:
    /// of a `Box<of>` that holds it apart the pair itself, which a box made
    /// a `dyn` is (`box_apart_as_dyn`), so it reads and writes the one
    /// place; else what the pair holds, the box that's its value (#2747).
    pub(crate) fn box_of_dyn(&self, pair: Expr, of: Ty<'tcx>) -> Expr {
        match self.holds_apart(of) {
            true => pair,
            false => Expr::held(pair),
        }
    }

    /// `value`, of type `given`, as the same Rust value of type `output`
    /// is held, where either is a box that holds its value apart and the
    /// other what it holds (`apart_step`): `Box::new(x)` its box, `{ value:
    /// x }`; `as_ref()` of one its `value`. Of an `Option` or a `Result`
    /// of one, `as_deref()`'s, what it holds read in the `Some` or the
    /// `Ok`, `o?.value` (#2747). Any other is `value` itself.
    pub(crate) fn box_apart_same(
        &mut self,
        value: Expr,
        given: Ty<'tcx>,
        output: Ty<'tcx>,
        out: &mut Vec<js::Stmt>,
    ) -> Expr {
        match self.apart_reading(given, output) {
            None => value,
            Some(Apart::Boxed) => self.box_apart(value),
            Some(Apart::Held) => self.boxed_value(value),
            Some(Apart::InSome) => Expr::optional_member(value, js::HELD),
            Some(Apart::InOk) => {
                let result = match value.reads_same() {
                    true => value,
                    false => self.spill(Role::Value, value, out),
                };
                let ok = js::result::ok(self.boxed_value(js::result::held(result.clone())));
                Expr::cond(js::result::is(result.clone(), true), ok, result)
            }
        }
    }

    /// Whether `box_apart_same` of a `given` as an `output` is the value
    /// itself, the same JS value: no box held apart between them. Asked
    /// where a call that's its argument is taken for it, `Option::map` by
    /// `Result::as_deref` (#2750).
    pub(crate) fn held_alike(&self, given: Ty<'tcx>, output: Ty<'tcx>) -> bool {
        self.apart_reading(given, output).is_none()
    }

    /// What `box_apart_same` reads of a `given` as an `output`: `None`, the
    /// value itself.
    fn apart_reading(&self, given: Ty<'tcx>, output: Ty<'tcx>) -> Option<Apart> {
        let (outer, made) = (given.peel_refs(), output.peel_refs());
        if let (Some(inner), Some(to)) = (self.option_of(outer), self.option_of(made)) {
            return (self.apart_step(inner, to) == Some(false)).then_some(Apart::InSome);
        }
        if self.recognition().is_result(outer)
            && self.recognition().is_result(made)
            && let (ty::Adt(_, from), ty::Adt(_, to)) = (outer.kind(), made.kind())
        {
            return (self.apart_step(from.type_at(0), to.type_at(0)) == Some(false)).then_some(Apart::InOk);
        }
        match self.apart_step(given, output)? {
            true => Some(Apart::Boxed),
            false => Some(Apart::Held),
        }
    }

    /// Whether a `given` value is the same Rust value of type `output` as a
    /// box held apart of it, `Some(true)`, or as what a box held apart it
    /// is holds, `Some(false)`; `None`, the same JS value. Through as many
    /// references as each is behind, but a reference that's what a box
    /// holds, `Box<&mut [u32]>`'s, is its own; and a `&mut` to what one
    /// holds is the box itself, the cell it's to (ADR 0099),
    /// `as_deref_mut()`'s.
    fn apart_step(&self, given: Ty<'tcx>, output: Ty<'tcx>) -> Option<bool> {
        let erased = |ty: Ty<'tcx>| self.tcx.erase_and_anonymize_regions(ty);
        if erased(given) == erased(output) {
            return None;
        }
        if self
            .boxed_apart(output)
            .is_some_and(|held| erased(held) == erased(given))
        {
            return Some(true);
        }
        if let Some(held) = self.boxed_apart(given) {
            match *output.kind() {
                _ if erased(held) == erased(output) => return Some(false),
                ty::Ref(_, to, mutability) if erased(to) == erased(held) => {
                    return (mutability == ty::Mutability::Not).then_some(false);
                }
                _ => {}
            }
        }
        match (*given.kind(), *output.kind()) {
            (ty::Ref(_, from, _), ty::Ref(_, to, _)) => self.apart_step(from, to),
            (ty::Ref(_, from, _), _) => self.apart_step(from, output),
            (_, ty::Ref(_, to, _)) => self.apart_step(given, to),
            _ => None,
        }
    }

    /// Refused where a `Box` held apart crosses to another crate's JS, a
    /// library's export the crate is, or one a library exports that it
    /// calls (#2717): `def_id`'s signature, of `args`, names one. Each
    /// crate decides by its own raw pointers, so the other may hold it as
    /// its value. Not `@rust-js/std`'s, whose call may be lowered as std's
    /// own, `iter().map(f)` a JS iterator's `map`, which crosses to none:
    /// `check_std_box_crossing`, once that's known (#2750).
    pub fn check_box_crossing(&self, def_id: DefId, args: ty::GenericArgsRef<'tcx>, span: Span) -> R<()> {
        let crosses = match def_id.as_local() {
            Some(_) => self.krate.library && crate::library::reachable(self.tcx, def_id),
            None => {
                self.krate.foreign.compiled_by_rust_js(def_id)
                    && !self.krate.fns.contains_key(&def_id)
                    && self.krate.foreign.is_library(def_id.krate)
            }
        };
        self.refuse_box_crossing(crosses, (def_id, args), Named::Anywhere, span)
    }

    /// `check_box_crossing` of a call of `@rust-js/std`'s `def_id` that
    /// runs the body it compiled, which its dispatch knows: not one lowered
    /// as std's own (#2750). Only a `Box` its declared signature names
    /// crosses, one the body makes or reads as std's `Box`, its value: one
    /// reached only through a type parameter, `Map<IterMut<'_,
    /// Option<Box<u8>>>, F>`'s, is that parameter's value to the body, which
    /// moves it and gives it to what the caller gives, its closures and its
    /// impls' dictionaries, the crate's form of it throughout (#2751).
    pub fn check_std_box_crossing(&self, def_id: DefId, args: ty::GenericArgsRef<'tcx>, span: Span) -> R<()> {
        let crosses = self.krate.foreign.compiled_by_rust_js(def_id)
            && !def_id.is_local()
            && !self.krate.fns.contains_key(&def_id)
            && !self.krate.foreign.is_library(def_id.krate);
        self.refuse_box_crossing(crosses, (def_id, args), Named::Declared, span)
    }

    /// Refused where it `crosses` to `whose` JS and `def_id`'s signature,
    /// of `args`, names a `Box` held apart: a library's anywhere in it, std's
    /// where it's declared (`Named`).
    fn refuse_box_crossing(
        &self,
        crosses: bool,
        (def_id, args): (DefId, ty::GenericArgsRef<'tcx>),
        named: Named,
        span: Span,
    ) -> R<()> {
        if !crosses
            || !matches!(
                self.tcx.def_kind(def_id),
                rustc_hir::def::DefKind::Fn | rustc_hir::def::DefKind::AssocFn
            )
        {
            return Ok(());
        }
        let parts = |sig: ty::FnSig<'tcx>| {
            (sig.inputs_and_output.iter())
                .flat_map(|ty| ty.walk().filter_map(|part| part.as_type()).collect::<Vec<_>>())
                .collect::<Vec<_>>()
        };
        let apart = match named {
            Named::Anywhere => {
                let sig = self.tcx.fn_sig(def_id).instantiate(self.tcx, args).skip_normalization();
                parts(self.tcx.instantiate_bound_regions_with_erased(sig))
                    .into_iter()
                    .find(|&part| self.boxed_apart(part).is_some())
            }
            Named::Declared => {
                let sig = self.tcx.fn_sig(def_id).instantiate_identity().skip_normalization();
                parts(self.tcx.instantiate_bound_regions_with_erased(sig))
                    .into_iter()
                    .filter(|part| part.is_box())
                    .map(|part| self.instantiated(part, args))
                    .find(|&part| self.boxed_apart(part).is_some())
            }
        };
        let whose = match named {
            Named::Anywhere => "a library's export",
            Named::Declared => "std's body `@rust-js/std` compiled",
        };
        match apart {
            Some(boxed) => Err(self.unsupported(
                span,
                &format!(
                    "a `{boxed}` crossing to another crate's JS, {whose}: it holds what it points at apart, `{{ value }}`, as a raw pointer the crate has may point at it, where the other crate may hold it as the value (#2717)"
                ),
            )),
            None => Ok(()),
        }
    }
}

/// Where in a signature a `Box` held apart crosses to another crate's JS
/// (`refuse_box_crossing`): a library's anywhere in its instantiation, as
/// it holds its own boxes as its own raw pointers decide (#2717); std's
/// only where its declared signature names a `Box`, the parts its body
/// reads as std's own (#2751).
#[derive(Clone, Copy)]
enum Named {
    Anywhere,
    Declared,
}
