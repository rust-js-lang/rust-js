//! A place leaked, `Box::leak` and its kin (`leaked`): what it's given
//! is the value, kept for good.

use super::FnCx;
use rust_js_program::js::{self, Expr};

use rustc_middle::ty;

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// What's kept for good, `s.leak()`, as the `&'static mut` it gives:
    /// a box of it where that's a cell, `{ value: s }` (ADR 0334).
    /// Of a box that holds its value apart, that box where it's a cell,
    /// which keeps what it holds where it is, else its `value` (#2717).
    pub(super) fn leaked(&self, value: Expr, output: ty::Ty<'tcx>) -> Expr {
        if let ty::Ref(_, held, _) = *output.kind()
            && self.holds_apart(held)
        {
            return match self.is_cell(output) {
                true => value,
                false => self.boxed_value(value),
            };
        }
        match self.is_cell(output) {
            true => Expr::object(vec![js::Prop::Field(js::HELD.into(), value)]),
            false => value,
        }
    }
}
