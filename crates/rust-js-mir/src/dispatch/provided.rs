//! Rust's dispatch of generic code's call of an `Iterator`'s provided
//! method an impl not std's writes, on the steps it holds (#2414, #2421):
//! where the call is the impl's own, else what `mir_call_values_undispatched`
//! makes, what it drops after included (#2669). And the call std's default
//! makes of one, `is_sorted()`'s `is_sorted_by` (#2653), and
//! `is_sorted_by`'s `all` past its first item (#2738).

use super::*;
use rust_js_lower::temporary_names::Role;

/// A call's function and what it's given of its generic parameters.
type Callee<'tcx> = (rustc_span::def_id::DefId, ty::GenericArgsRef<'tcx>);

/// The call std's default makes, and what it's given beside `self`, each
/// with its type (`default_call_of_own`).
type DefaultCall<'tcx> = (Callee<'tcx>, Vec<(Expr, Ty<'tcx>)>);

impl<'mcx, 'a, 'tcx> MirCx<'mcx, 'a, 'tcx> {
    /// Whether the call is generic code's of `Iterator`'s provided method an
    /// impl not std's writes (`provided_dispatches`), or one that reaches
    /// one through std's adapter (`dispatches_forwarded`): Rust's dispatch,
    /// `provided_dispatched`'s. The one place every call MIR lowers asks.
    pub(super) fn call_dispatches(
        &self,
        (def_id, generic_args): (rustc_span::def_id::DefId, ty::GenericArgsRef<'tcx>),
        output: Ty<'tcx>,
        span: Span,
    ) -> R<bool> {
        // Std's `is_sorted_by` whose `all` runs an impl's own is lowered as
        // its body is, that call made as Rust's (`sorted_by_own_all`).
        let forwarded = self.sorted_by_own_all((def_id, generic_args)).is_none()
            && self.dispatches_forwarded((def_id, generic_args), output, span)?;
        Ok(self.tcx.trait_of_assoc(def_id).is_some()
            && (generic_args.types().next())
                .is_some_and(|self_ty| forwarded || self.provided_dispatches(def_id, self_ty)))
    }

    /// Generic code's call of `Iterator`'s provided method `def_id` that an
    /// impl not std's writes (`provided_dispatches`): `$provided(steps,
    /// "own<Name>", [..], () => { ..; return v; })`, the impl's own the steps
    /// carry where it writes one, else what std's lowering makes of the call,
    /// `mir_call_values_undispatched`'s, statements and all, what it drops
    /// after too, made only then: the own drops what it's given itself, so
    /// those drops are the default's alone, never the caller's after either
    /// (#2414, #2421, #2669). What it's given is held first where it doesn't
    /// read the same, as both read it.
    pub(super) fn provided_dispatched(
        &mut self,
        state: &mut State<'_, 'tcx>,
        (def_id, generic_args): (rustc_span::def_id::DefId, ty::GenericArgsRef<'tcx>),
        (values, arg_tys, nulled): (Vec<Value<'tcx>>, &[Ty<'tcx>], &[bool]),
        output: Ty<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Value<'tcx>> {
        self.flush(state, out)?;
        let mut held = Vec::with_capacity(values.len());
        for (at, value) in values.into_iter().enumerate() {
            held.push(match value {
                Value::Ref(place) if place.reads_same() => Value::Ref(place),
                value => {
                    let e = self.value_expr(value, span)?;
                    // The iterator, named as what consumes one holds it.
                    let role = if at == 0 { Role::Iter } else { Role::Arg };
                    match e.reads_same() {
                        true => Value::Expr(e),
                        false => Value::Expr(self.spill(role, e, out)),
                    }
                }
            });
        }
        // A `&mut Self` it's given as a value, not `Self`'s place, a
        // `by_ref()`'s: what that lends, `$referent`'s, whose own Rust's
        // `I::position` runs; never where `Self` is the `&mut` itself, whose
        // own is std's default over `&mut I` (#2421).
        let lent = matches!(arg_tys.first().map(|ty| ty.kind()),
            Some(ty::Ref(_, referent, ty::Mutability::Mut)) if *referent == generic_args.type_at(0));
        let receiver = match &held[0] {
            Value::Ref(place) => place.clone(),
            value if lent => Expr::call_helper("$referent", vec![self.value_expr(value.clone(), span)?]),
            value => self.value_expr(value.clone(), span)?,
        };
        let steps = self.provided_steps(receiver, generic_args.type_at(0));
        let given = (held[1..].iter().cloned())
            .map(|value| self.value_expr(value, span))
            .collect::<R<Vec<_>>>()?;
        let mut made = Vec::new();
        let call = (held, arg_tys, nulled);
        let value = self.mir_call_values_undispatched(state, (def_id, generic_args), call, output, span, &mut made)?;
        let value = self.value_expr(value, span)?;
        self.flush(state, &mut made)?;
        let called = self.provided_on_steps((def_id, generic_args), steps, given, (made, value), span)?;
        Ok(Value::Expr(called))
    }

    /// The call std's default of `callee` makes of another provided method
    /// (`recognition::default_calls_own`), with what it's given beside
    /// `self` and each one's type: `is_sorted()`'s `is_sorted_by` of its
    /// items' `<=` (`in_order`), lowered in its place, so an impl's own runs
    /// where Rust's does, called of it or dispatched (#2653). `None` of
    /// another, whose default rust-js runs, or refuses where it reaches an
    /// impl's own (`dispatches_forwarded`).
    pub(super) fn default_call_of_own(&mut self, (id, args): Callee<'tcx>, span: Span) -> R<Option<DefaultCall<'tcx>>> {
        use rust_js_lower::recognition::{StdItem, default_calls_own, std_item, trait_method};
        let iterator = std_item(self.tcx, StdItem::Iterator);
        if self.tcx.trait_of_assoc(id) != Some(iterator) || id != trait_method(self.tcx, iterator, "is_sorted") {
            return Ok(None);
        }
        let (Some(called), Some(item)) = (
            default_calls_own(self.tcx, self.typing_env, (id, args)),
            self.iterator_item(args.type_at(0)),
        ) else {
            return Ok(None);
        };
        let in_order = self.in_order(item, span)?;
        Ok(Some((called, vec![(in_order, called.1.type_at(1))])))
    }

    /// The call std's default of `callee`, `is_sorted_by`, makes of `all`
    /// past its first item (`recognition::default_calls_own`), given
    /// `check`, std's closure, where it runs an impl's own
    /// (`recognition::runs_an_own`): of the impl's type, its function; in
    /// generic code, dispatched. So `$isSortedBy` runs that call where Rust
    /// does (`sorted_rest`, #2738). `None` of another call, or where that
    /// `all` is std's default, a `&mut I`'s or a `Box<dyn Iterator>`'s,
    /// which `$isSortedBy` steps itself.
    pub(super) fn sorted_by_own_all(&self, (id, args): Callee<'tcx>) -> Option<Callee<'tcx>> {
        use rust_js_lower::recognition::{StdItem, default_calls_own, runs_an_own, std_item, trait_method};
        let iterator = std_item(self.tcx, StdItem::Iterator);
        if self.tcx.trait_of_assoc(id) != Some(iterator) || id != trait_method(self.tcx, iterator, "is_sorted_by") {
            return None;
        }
        default_calls_own(self.tcx, self.typing_env, (id, args))
            .filter(|&all| runs_an_own(self.tcx, self.typing_env, all))
    }

    /// `all`, `sorted_by_own_all`'s call, of `place`, `self`'s, which its
    /// steps step, lent as std's `&mut self`, as a function of `check`, what `$isSortedBy`
    /// gives it: `(check) => countedIterator_all(c, check)`; in generic
    /// code, `(check) => $provided($referent(it), "ownAll", [check], () =>
    /// ..)`, each lowered as the call is (`mir_call_values_given`), so what
    /// it gives its own is what Rust's gives it (#2738).
    pub(super) fn sorted_rest(
        &mut self,
        state: &mut State<'_, 'tcx>,
        all: Callee<'tcx>,
        place: Expr,
        span: Span,
    ) -> R<Expr> {
        let check = self.fresh(Role::Check);
        let lent = Ty::new_mut_ref(self.tcx, self.tcx.lifetimes.re_erased, all.1.type_at(0));
        let arg_tys = [lent, all.1.type_at(1)];
        let values = vec![Value::Expr(place), Value::Expr(Expr::var(&check))];
        let mut body = Vec::new();
        let bool_ty = self.tcx.types.bool;
        let called = self.mir_call_values_given(
            state,
            all,
            (values, &arg_tys, &[false, false]),
            bool_ty,
            span,
            &mut body,
        )?;
        let called = self.value_expr(called, span)?;
        self.flush(state, &mut body)?;
        body.push(StmtKind::Return(Some(called)).at(js::Span::NONE));
        Ok(Expr::arrow(vec![check.into()], body))
    }
}
