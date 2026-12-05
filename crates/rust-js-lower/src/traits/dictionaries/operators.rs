//! An operator's dictionary of std's impl: a `Wrapping`'s and a
//! `Saturating`'s, a number's, and a number's and a `String`'s `op=`
//! (ADRs 0108, 0175, 0396). Split from dictionaries.rs by concept, as a
//! file is at most 1500 lines.

use super::super::*;
use crate::temporary_names::{Role, declared};

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// `a + b`'s and `a += b`'s dictionary of std's impl, its parameters
    /// named `made`; `None` of another trait or impl.
    pub(super) fn operator_dictionary(
        &mut self,
        tr: ty::TraitRef<'tcx>,
        (made_a, made_b): (js::Name, js::Name),
        span: Span,
    ) -> R<Option<Expr>> {
        let ty = tr.self_ty();
        // `std::num::Wrapping`'s and `Saturating`'s, its number's in its `[x]`
        // (ADR 0175, #1434).
        if let Some(op) = crate::recognition::value_operator(self.tcx, tr.def_id)
            && let Some(newtype) = self.recognition().int_newtype(ty.peel_refs())
        {
            let a = Expr::index(Expr::var(&made_a), Expr::int(0));
            let mut body = Vec::new();
            let (params, rhs) = match op {
                Ok(_) => (
                    vec![made_a.clone().into(), made_b.clone().into()],
                    Some((Expr::var(&made_b), tr.args.type_at(1))),
                ),
                Err(_) => (vec![made_a.clone().into()], None),
            };
            let value = self.newtype_result(op, a, rhs, newtype, span, &mut body)?;
            body.push(StmtKind::Return(Some(Expr::array(vec![value]))).at(js::Span::NONE));
            return Ok(Some(Expr::object(vec![Prop::Field(
                self.operator_entry(tr.def_id),
                Expr::arrow(params, body),
            )])));
        }
        // And its `op=`, through the box a generic `&mut` is given in (ADR
        // 0180): its `value` assigned the result, as a number's is (ADR
        // 0396), which an in-place cell, `$cellOf(w)`, writes in place (#2710).
        if let Some(op) = crate::recognition::assign_operator(self.tcx, tr.def_id)
            && let Some(newtype) = self.recognition().int_newtype(ty)
        {
            let cell = declared(Role::Cell);
            let place = Expr::member(Expr::var(cell.clone()), js::HELD);
            let a = Expr::index(place.clone(), Expr::int(0));
            let rhs = (Expr::var(&made_b), tr.args.type_at(1));
            let mut body = Vec::new();
            let value = self.newtype_result(Ok(op), a, Some(rhs), newtype, span, &mut body)?;
            body.push(StmtKind::Assign(place, Expr::array(vec![value])).at(js::Span::NONE));
            return Ok(Some(Expr::object(vec![Prop::Field(
                self.operator_entry(tr.def_id),
                Expr::arrow(vec![cell.into(), made_b.clone().into()], body),
            )])));
        }
        // A number's `+` or `-`, as `a + b` of one is (ADR 0108), of a
        // number on each side: `impl Add<Meters> for f64` is the crate's.
        if let Some(op) = crate::recognition::value_operator(self.tcx, tr.def_id)
            && self.primitive_operands(tr)
        {
            let param = self.unspelled("value");
            let mut params: Vec<js::Pattern> = match op {
                Ok(_) => vec![made_a.clone().into(), made_b.clone().into()],
                Err(_) => vec![param.clone().into()],
            };
            let (a, b) = match op {
                Ok(_) => (Expr::var(&made_a), Some(Expr::var(&made_b))),
                Err(_) => (Expr::var(&param), None),
            };
            let at = self.entry_location(tr, &mut params);
            let value = self.number_operator(op, a, b, tr, at, span)?;
            return Ok(Some(Expr::object(vec![Prop::Field(
                self.operator_entry(tr.def_id),
                Expr::arrow(params, vec![StmtKind::Return(Some(value)).at(js::Span::NONE)]),
            )])));
        }
        // A number's `+=`, of a number on each side, and a `String`'s of
        // text, through the box a generic `&mut` is given in (ADR 0180): its
        // `value` assigned `a + b` (ADR 0396).
        let text = |t: Ty<'tcx>| self.is_lang_adt(t, LangItem::String) || t.peel_refs().is_str();
        if let Some(op) = crate::recognition::assign_operator(self.tcx, tr.def_id)
            && (self.primitive_operands(tr) || (op == BinOp::Add && tr.args.types().all(text)))
        {
            let cell = declared(Role::Cell);
            let place = Expr::member(Expr::var(cell.clone()), js::HELD);
            let mut params: Vec<js::Pattern> = vec![cell.into(), made_b.clone().into()];
            let at = self.entry_location(tr, &mut params);
            let value = match self.primitive_operands(tr) {
                true => self.number_operator(Ok(op), place.clone(), Some(Expr::var(&made_b)), tr, at, span)?,
                false => Expr::bin(Op::Add, place.clone(), Expr::var(&made_b)),
            };
            return Ok(Some(Expr::object(vec![Prop::Field(
                self.operator_entry(tr.def_id),
                Expr::arrow(params, vec![StmtKind::Assign(place, value).at(js::Span::NONE)]),
            )])));
        }
        Ok(None)
    }
}
