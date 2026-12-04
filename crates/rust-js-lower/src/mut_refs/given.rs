//! What a type parameter is given for a `&mut` to a function or an
//! iterator: the value itself where generic code only calls or steps it,
//! through what refers to it, `lent.value` (#992, #1909), and where it
//! can't be, refused; and what std's own JS is given for one, the
//! function (#2670). Split from `mut_refs.rs` by concept.

use super::*;

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// Whether `declared`, a type parameter of `def_id`'s, given a `&mut` to
    /// a function or an iterator, `instantiated` its caller's type, takes it
    /// as it is, not in generic code's box: where its value is read as
    /// another type parameter its bound names that's called or stepped,
    /// `P: Is<F>` of `F: FnMut()`, `I: Iterator` or `I: IntoIterator`, as
    /// that one is given it, its form's (`mut_ref_form`), the function, the
    /// iterator or the range itself (#992). A collection given for an
    /// `IntoIterator` is boxed still, as its dictionary takes its cell. And
    /// where its own bound is a function trait, `F: FnOnce()` given `&mut
    /// callback` of a `Box<dyn Fn()>`, the function, as std's `impl FnOnce
    /// for &mut F` calls what it refers to (#1909): generic code can only
    /// call it, move it and drop it, so no write through the `&mut` is
    /// lost, where `F` is in none of its other parameters and not in what
    /// it returns, which could give the `&mut` back. So too where it
    /// declares `&mut F` (`called_param`), which it holds as the function
    /// (ADR 0099): `call_twice(&mut boxed)` of a `fn call_twice<F:
    /// FnMut(u32) -> u32>(f: &mut F)` (#2698).
    pub fn given_as_the_value(&self, def_id: DefId, declared: Ty<'tcx>, instantiated: Ty<'tcx>) -> bool {
        let ty::Ref(_, pointee, Mutability::Mut) = *instantiated.kind() else {
            return false;
        };
        matches!(declared.kind(), ty::Param(_))
            && (self.is_callable(pointee) || self.implements_iterator(pointee))
            && self.read_as_stepped(self.tcx.param_env(def_id), declared)
            || self.called_through(pointee) && self.only_called(def_id, declared)
    }

    /// Whether `declared`, one of `def_id`'s parameters' types, calls
    /// through a type parameter (`called_param`) that's in only that one of
    /// its parameters' types, and not in what it returns: what it's given
    /// is only called there (#1909, #2698). Not of what isn't a function, a
    /// struct an aggregate makes holding the `&mut`, which gives it back
    /// (`fn_like_sig`, #2061).
    fn only_called(&self, def_id: DefId, declared: Ty<'tcx>) -> bool {
        let Some(sig) = crate::traits::fn_like_sig(self.tcx, def_id) else {
            return false;
        };
        let Some(param) = self.called_param(def_id, declared) else {
            return false;
        };
        let mentions = |ty: Ty<'tcx>| ty.walk().any(|part| part.as_type() == Some(param));
        !mentions(sig.output()) && sig.inputs().iter().filter(|&&input| mentions(input)).count() == 1
    }

    /// The type parameter of `def_id`'s bound by a function trait that
    /// `declared`, one of its parameters' types, calls what it's given
    /// through: `F` of `F`, and of `&mut F`, which generic code holds as
    /// the function, `f()` (ADR 0099), so what it's given for a `&mut` to
    /// a function in a box is the function too (#2698).
    fn called_param(&self, def_id: DefId, declared: Ty<'tcx>) -> Option<Ty<'tcx>> {
        let param = match *declared.kind() {
            ty::Ref(_, param, Mutability::Mut) => param,
            _ => declared,
        };
        let param_env = self.tcx.param_env(def_id);
        (crate::generic_facts::is_type_parameter(param)
            && (self.declared_bounds(param, param_env).into_iter())
                .any(|id| self.tcx.fn_trait_kind_from_def_id(id).is_some()))
        .then_some(param)
    }

    /// Whether `declared`, a type parameter of `def_id`'s bound by a
    /// function trait or a `&mut` to one (`called_param`), given a `&mut`
    /// to a function in a box, `instantiated`, would be given it as generic
    /// code's box, which its call can't call: where `F` is in another
    /// parameter or what it returns, the `&mut` is both what's called and a
    /// place a write through may change (#1909, #2698).
    pub fn called_box_escapes(&self, def_id: DefId, declared: Ty<'tcx>, instantiated: Ty<'tcx>) -> bool {
        let ty::Ref(_, pointee, Mutability::Mut) = *instantiated.kind() else {
            return false;
        };
        self.called_param(def_id, declared).is_some()
            && self.called_through(pointee)
            && !self.given_as_the_value(def_id, declared, instantiated)
            && self.mut_ref_form(pointee).is_cell()
    }

    /// Whether std's call of `def_id` lowered by rust-js's own JS, given
    /// `instantiated` for its parameter `at`, takes the function it refers
    /// to, read through each boxed `&mut` (`called_value`): a type
    /// parameter bound by a function trait (`generic_facts::called_through`),
    /// `any<F: FnMut(u32) -> bool>`'s,
    /// given a function through references and boxes, `any(&mut p)` of a
    /// `let mut p: Box<dyn FnMut(u32) -> bool>`, or a `p: &mut Box<dyn
    /// FnMut(u32) -> bool>` given on (#2670). That JS only calls what it's
    /// given, as std's `impl FnMut for &mut F` calls what it refers to, and
    /// holds it no longer than the `&mut` lends it, a lazy adapter's
    /// `filter(&mut p)` while the borrow keeps `p` from every other write:
    /// no write through the `&mut` is lost. Of std's code compiled as
    /// generic code, `given_as_the_value`'s.
    pub fn std_takes_the_function(&self, def_id: DefId, at: usize, instantiated: Ty<'tcx>) -> bool {
        instantiated.is_ref()
            && self.called_through(instantiated)
            && crate::generic_facts::called_through(self.tcx, def_id, at).is_some()
    }

    /// `value`, of `ty`, a function through references and boxes, as the
    /// function it calls: each `&mut` held in a box read through,
    /// `lent.value`, a shared one or a `Box` the value itself (#1909).
    pub fn called_value(&self, value: Expr, ty: Ty<'tcx>) -> Expr {
        match ty.kind() {
            ty::Ref(_, inner, Mutability::Mut) if self.mut_ref_form(*inner).is_cell() => {
                self.called_value(Expr::member(value, js::HELD), *inner)
            }
            ty::Ref(_, inner, _) => self.called_value(value, *inner),
            _ if let Some(inner) = ty.boxed_ty() => self.called_value(value, inner),
            _ => value,
        }
    }

    /// Whether `ty` is a function, or one through references and boxes,
    /// `Box<dyn Fn()>`, `&dyn Fn()`, which std's `impl Fn for &F`, `&mut F`
    /// and `Box<F>` call (#1909).
    fn called_through(&self, ty: Ty<'tcx>) -> bool {
        match ty.kind() {
            ty::Ref(_, inner, _) => self.called_through(*inner),
            _ if let Some(inner) = ty.boxed_ty() => self.called_through(inner),
            _ => self.is_callable(ty),
        }
    }

    /// Whether `param`'s value is read as another type parameter its bound
    /// names, `P: Is<F>`, that's called or stepped, bound by a function
    /// trait, `Iterator` or `IntoIterator`, which is given a function or an
    /// iterator as it is (#992).
    fn read_as_stepped(&self, param_env: ty::ParamEnv<'tcx>, param: Ty<'tcx>) -> bool {
        (param_env.caller_bounds())
            .filter_map(|clause| clause.as_trait_clause())
            .filter(|bound| bound.self_ty().skip_binder() == param)
            .flat_map(|bound| bound.skip_binder().trait_ref.args.types().skip(1))
            .any(|named| {
                matches!(named.kind(), ty::Param(_))
                    && self.declared_bounds(named, param_env).into_iter().any(|id| {
                        self.tcx.fn_trait_kind_from_def_id(id).is_some()
                            || crate::recognition::is_std_def(self.tcx, id, crate::recognition::StdItem::Iterator)
                            || crate::recognition::is_std_def(self.tcx, id, crate::recognition::StdItem::IntoIterator)
                    })
            })
    }
}
