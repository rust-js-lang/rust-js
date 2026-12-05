//! A `Box` that holds its value apart, `{ value }` (#2717): of a value JS
//! holds as itself, a number, a `bool`, a `char`, that a raw pointer may
//! point at, which `Counted::held_apart` decides by what it holds. What it
//! holds is then an allocation of its own, apart from the place that holds
//! the box, and moves with it, as Rust's does. Every other `Box` is its
//! value (ADR 0023). The one owner of how such a box is made and read.

use crate::{FnCx, R};
use rust_js_program::js::{self, Expr};
use rustc_middle::mir::PlaceElem;
use rustc_middle::ty::{self, Ty};
use rustc_span::Span;
use rustc_span::def_id::DefId;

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

    /// `value`, of type `given`, as the same Rust value of type `output`
    /// is held, where either is a box that holds its value apart and the
    /// other what it holds, through as many references as each is behind:
    /// `Box::new(x)` its box, `{ value: x }`; `as_ref()` of one its
    /// `value`. Any other is `value` itself.
    pub(crate) fn box_apart_same(&self, value: Expr, given: Ty<'tcx>, output: Ty<'tcx>) -> Expr {
        let (given, output) = (given.peel_refs(), output.peel_refs());
        let erased = |ty: Ty<'tcx>| self.tcx.erase_and_anonymize_regions(ty);
        match (self.boxed_apart(given), self.boxed_apart(output)) {
            (Some(held), None) if erased(held) == erased(output) => self.boxed_value(value),
            (None, Some(held)) if erased(held) == erased(given) => self.box_apart(value),
            _ => value,
        }
    }

    /// Refused where a `Box` held apart crosses to another crate's JS, a
    /// library's export the crate is, or one a library exports that it
    /// calls (#2717): `def_id`'s signature, of `args`, names one. Each
    /// crate decides by its own raw pointers, so the other may hold it as
    /// its value.
    pub fn check_box_crossing(&self, def_id: DefId, args: ty::GenericArgsRef<'tcx>, span: Span) -> R<()> {
        let crosses = match def_id.as_local() {
            Some(_) => self.krate.library && crate::library::reachable(self.tcx, def_id),
            None => self.krate.foreign.compiled_by_rust_js(def_id) && !self.krate.fns.contains_key(&def_id),
        };
        if !crosses
            || !matches!(
                self.tcx.def_kind(def_id),
                rustc_hir::def::DefKind::Fn | rustc_hir::def::DefKind::AssocFn
            )
        {
            return Ok(());
        }
        let sig = self.tcx.fn_sig(def_id).instantiate(self.tcx, args).skip_normalization();
        let sig = self.tcx.instantiate_bound_regions_with_erased(sig);
        let apart = (sig.inputs_and_output.iter())
            .flat_map(|ty| ty.walk().filter_map(|part| part.as_type()).collect::<Vec<_>>())
            .find(|&part| self.boxed_apart(part).is_some());
        match apart {
            Some(boxed) => Err(self.unsupported(
                span,
                &format!(
                    "a `{boxed}` crossing to another crate's JS, a library's export: it holds what it points at apart, `{{ value }}`, as a raw pointer the crate has may point at it, where the other crate may hold it as the value (#2717)"
                ),
            )),
            None => Ok(()),
        }
    }
}
