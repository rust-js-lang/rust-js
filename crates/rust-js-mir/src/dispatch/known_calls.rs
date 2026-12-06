//! A std call rust-js knows, given what MIR made of its arguments: the
//! value it gives as its output is held, and the one kind of
//! `std_calls`' that takes it. Split from `dispatch.rs` by concept
//! (#1309).

use super::*;
use rust_js_lower::temporary_names::Role;

/// One kind of std call's handler, `std_calls`': of what it reads alone, the
/// call's lowering where it takes the call, else `None` (#191).
type StdHandler<'mcx, 'a, 'tcx> = for<'s, 'c> fn(
    &MirCx<'mcx, 'a, 'tcx>,
    &State<'s, 'tcx>,
    std_calls::StdCall<'c, 'tcx>,
) -> Option<std_calls::StdLowering<'c, 'a, 'tcx>>;

impl<'mcx, 'a, 'tcx> MirCx<'mcx, 'a, 'tcx> {
    /// A std call, `mir_std_call`'s, its value as its `output` is held,
    /// `std_value_as`'s.
    pub(super) fn mir_std_value(
        &mut self,
        state: &mut State<'_, 'tcx>,
        (known, def_id, generic_args): (Std, rustc_span::def_id::DefId, ty::GenericArgsRef<'tcx>),
        ((arg_tys, nulled), mut values, output): ((&[Ty<'tcx>], &[bool]), Vec<Value<'tcx>>, Ty<'tcx>),
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Value<'tcx>> {
        // A view of part of a slice given alone to what has a form of its
        // own over a range of the slice, `v[a..b].reverse()`: that form, of
        // the slice and the range, `$reverseRange(v, a, b)`, no view made
        // (ADR 1073).
        if let [Value::View(..)] = values.as_slice()
            && let Some(helper) = rust_js_lower::std_types::slice::ranged(known)
            && let Some(Value::View(list, at, raised)) = values.pop()
        {
            let ranged = Value::Expr(self.raised_view_call(helper, list, raised).or_at(at));
            return Ok(self.std_value_as(ranged, output, arg_tys));
        }
        // A function it's given through a boxed `&mut`, the function (#2670).
        self.functions_given_to_std(def_id, (&mut values, arg_tys), span)?;
        // An iterator it takes by value, dropped after it (`consumed_by_std`).
        let std = (known, def_id, generic_args);
        if let Some(value) = self.consumed_by_std(state, std, (arg_tys, nulled), &mut values, output, span, out)? {
            return Ok(self.std_value_as(value, output, arg_tys));
        }
        let given = self.call_given(state, nulled);
        let value = self.grown_std_call(
            state,
            (known, def_id),
            generic_args,
            (arg_tys, given),
            values,
            output,
            span,
            out,
        )?;
        let value = self.write_value(state, (known, output), value, span, out)?;
        // What a place held, given back as it was held (#1238).
        if known.gives_back_held() {
            return Ok(value);
        }
        Ok(self.std_value_as(value, output, arg_tys))
    }

    /// A `Vec` the call of `def_id` may shorten, where capacity's kept (ADR
    /// 0419): what it has kept first, as Rust's shortening leaves its
    /// capacity, `$keepCapacity(v)`.
    fn keep_capacity(
        &mut self,
        state: &mut State<'_, 'tcx>,
        def_id: rustc_span::def_id::DefId,
        values: &mut [Value<'tcx>],
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<()> {
        if self.krate.keeps_capacity
            && let Some(at) = rust_js_lower::recognition::shortens_vec(self.tcx, def_id)
            && let Some(vector) = values.get(at).cloned()
        {
            let vector = self.value_expr(vector, span)?;
            self.flush(state, out)?;
            let vector = match vector.reads_same() {
                true => vector,
                false => self.spill(Role::Items, vector, out),
            };
            let kept = Expr::call(Expr::helper("$keepCapacity"), vec![vector.clone()]);
            out.push(StmtKind::Expr(kept).at(self.js_span(span)));
            values[at] = Value::Expr(vector);
        }
        Ok(())
    }

    /// `o.as_mut()` of an `Option`, `receiver`, of what a `&mut` to is a
    /// cell, a number or a `Box`: a handle on its place where it's `Some`; of
    /// a generic `T`'s, on what its `Some` holds (ADR 0051). Its place the
    /// `Option`'s, or through a handle a call gave on it, `child_mut(side)`'s,
    /// of type `given`, that handle's `value`, the handle held (#323). None
    /// of another receiver.
    fn option_as_mut(
        &mut self,
        state: &mut State<'_, 'tcx>,
        (receiver, given): (Ty<'tcx>, Ty<'tcx>),
        values: &[Value<'tcx>],
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Option<Expr>> {
        let Some(item) = self.option_of(receiver) else {
            return Ok(None);
        };
        // Its place a local's own, `o.value` of a cell local, not one read
        // through a handle a call gave, made again at each call (#1502).
        let own = matches!(values, [Value::Ref(place)] if fixed_place(place));
        let (place, handle) = match values {
            [Value::Ref(place)] if fixed_place(place) => (place.clone(), None),
            [handle] if self.is_cell(given) => {
                let handle = self.value_expr(handle.clone(), span)?;
                let handle = match handle.reads_same() {
                    true => handle,
                    false => {
                        self.flush(state, out)?;
                        self.spill(Role::Handle, handle, out)
                    }
                };
                (Expr::held(handle.clone()), Some(handle))
            }
            _ => return Ok(None),
        };
        // Of a box that holds its value apart, `as_deref_mut()`'s: the box
        // itself, the cell a `&mut` to what it holds is (#2747).
        if self.boxed_apart(item).is_some() {
            return Ok(Some(place));
        }
        let none = Expr::bin(js::Op::LooseEq, place.clone(), Expr::null());
        // In a crate that asks an address, of a cell local's `Option`, its
        // payload unboxed: a handle on its place at the `Some` payload's
        // offset, `$ptr(o, "value", 4)`, never the cell itself, at its start
        // (#1502).
        if own
            && self.krate.stored_places.asks()
            && !self.boxed_payload(item)
            && self.mut_ref_form(item).is_cell()
            && let js::ExprKind::Member(cell, key) = &place.kind
            && key == js::HELD
            && matches!(cell.kind, js::ExprKind::Var(_))
            && let Some(at) =
                self.variant_field_offset(receiver, rustc_abi::VariantIdx::from_u32(1), rustc_abi::FieldIdx::ZERO)
        {
            let handle = Expr::call_helper(
                "$ptr",
                vec![(**cell).clone(), Expr::str(js::HELD), Expr::int(i128::from(at))],
            );
            return Ok(Some(Expr::cond(none, Expr::js_undefined(), handle)));
        }
        let held = self.boxed_payload(item).then(|| self.some_value(place.clone()));
        // A handle's `Some` payload, unboxed, is its `value`: a `&mut` to
        // it the handle itself, as of a local's place (#2750), the arrow of
        // `map(Option::as_mut)` its parameter, `(o) => o.value == null ?
        // undefined : o`.
        let some = match (held, handle) {
            (None, Some(handle)) => handle,
            (held, _) => self.value_expr(Value::Ref(held.unwrap_or(place)), span)?,
        };
        Ok(Some(Expr::cond(none, Expr::js_undefined(), some)))
    }

    /// Whether nothing reads what the call being lowered gives: its
    /// destination a temporary no statement reads, and whose drop reads
    /// nothing, as one that does nothing doesn't (`unread`): a `OnceCell`'s
    /// `set`'s `Result` (ADR 0847), a `Vec`'s `remove`'s item, a cell's
    /// `replace`'s old value (rd418, ADR 1022, amended).
    pub(crate) fn result_unread(&self, state: &State<'_, 'tcx>) -> bool {
        matches!(&state.body[state.at].terminator().kind,
            mir::TerminatorKind::Call { destination, .. }
                if destination.projection.is_empty() && self.unread(state, destination.local))
    }

    /// Whether `known` given `values` writes what may fail, in a `try`
    /// whose `fmt::Error` is std's panic (ADR 0187): `format!`'s and
    /// `print!`'s `Arguments`, `to_string()`'s value, and a `write!` into a
    /// standard stream or a `Vec<u8>`, its writer before its text, whose
    /// pieces before the value that fails std writes (#2657).
    fn std_call_fails(&self, known: Std, generic_args: ty::GenericArgsRef<'tcx>, values: &[Value<'tcx>]) -> bool {
        match known {
            Std::Format | Std::Print { .. } => matches!(values.first(), Some(Value::Fmt(Std::FmtNew, ..))),
            _ if writes_into_a_writer(known) => matches!(values.get(1), Some(Value::Fmt(Std::FmtNew, ..))),
            Std::ToString => {
                (generic_args.types().next()).is_some_and(|ty| self.fmt_may_fail(self.display_trait(), ty))
            }
            _ => false,
        }
    }

    /// Such a call (`std_call_fails`): `failing_values` of what it writes.
    fn failing_std_call(
        &mut self,
        state: &mut State<'_, 'tcx>,
        ((known, def_id), generic_args, (arg_tys, given)): StdCallOf<'_, 'tcx>,
        values: Vec<Value<'tcx>>,
        output: Ty<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Value<'tcx>> {
        let exprs = values
            .into_iter()
            .map(|v| self.value_expr(v, span))
            .collect::<R<Vec<_>>>()?;
        let into_writer = writes_into_a_writer(known);
        let (writer, value) = match known {
            Std::ToString => (
                None,
                self.std_by_values(known, def_id, generic_args, (arg_tys, given), exprs, output, span, out)?,
            ),
            _ if into_writer => {
                let mut exprs = exprs.into_iter();
                let writer = exprs.next().expect("the writer");
                (Some(writer), exprs.next().expect("the text"))
            }
            _ => (None, exprs.into_iter().next().expect("the text")),
        };
        if matches!(known, Std::Print { .. }) || into_writer {
            self.flush(state, out)?;
        }
        let of = generic_args.types().next();
        Ok(Value::Expr(self.failing_values(known, of, (writer, value), span, out)))
    }

    /// A std function rust-js knows, given what MIR made of its arguments.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn mir_std_call(
        &mut self,
        state: &mut State<'_, 'tcx>,
        (known, def_id): (Std, rustc_span::def_id::DefId),
        generic_args: ty::GenericArgsRef<'tcx>,
        (arg_tys, given): (&[Ty<'tcx>], rust_js_lower::calls::Given<'_>),
        mut values: Vec<Value<'tcx>>,
        output: Ty<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Value<'tcx>> {
        let tcx = self.tcx;
        // `format!`, `print!`, `to_string()` and a `write!` into a stream or
        // a `Vec<u8>`, of what may fail (ADR 0187, #2657).
        if self.std_call_fails(known, generic_args, &values) {
            let call = ((known, def_id), generic_args, (arg_tys, given));
            return self.failing_std_call(state, call, values, output, span, out);
        }
        // One whose `Some` is boxed where it looks like `None` (ADR 0051).
        if self.refuses_boxed_option(known, output) {
            return Err(self.unsupported(span, "this call, for an `Option` of what could look like `None`"));
        }
        // A value with a destructor taken, refused; a chain that owns its items
        // is `mir_iter_call`'s, so none here does.
        self.check_takes_drops(known, def_id, arg_tys, span)?;
        self.keep_capacity(state, def_id, &mut values, span, out)?;
        // An index's: unchecked where the body's ranges show it in bounds,
        // and through `index_mut`, of a value JS can't change in place, the
        // item's place.
        if self.index_call_taken(state, known, (def_id, output), &values, span) {
            return self.index_call(state, known, (def_id, output, arg_tys[0]), values, span, out);
        }
        // `m.entry(k).or_insert(v)`: the value put in if the key's missing,
        // `$orInsert`, which is the value, an object; of a number,
        // `*m.entry(k).or_insert(0) += 1`, a handle on the key's value,
        // `$mutGet`'s (ADR 0152). The entry is `$entry(m, k)`, `{ TAG, _0: [m, k] }`.
        if let Std::Map(op @ (MapOp::OrInsert | MapOp::OrInsertWith { .. } | MapOp::OrDefault)) = known {
            return self.or_insert_values(state, op, values, (generic_args, arg_tys[0], output), span, out);
        }
        if let Some(same) = self.same_reference(known, output, &values) {
            return Ok(same);
        }
        // A `&mut` it made to an item JS can't change in place: a handle on
        // each (ADR 0152).
        if let Some(cell) = self.makes_items_of(def_id, output, generic_args, arg_tys) {
            let exprs = values
                .iter()
                .cloned()
                .map(|v| match v {
                    // A `Box<[T; N]>`'s, through a `&mut`: the array in its place.
                    Value::Ref(place) if known == Std::Pointee => Ok(place),
                    v => self.value_expr(v, span),
                })
                .collect::<R<Vec<_>>>()?;
            let receiver = arg_tys.first().map_or(tcx.types.unit, |t| t.peel_refs());
            if let Some(handles) = self.item_handles_of(known, exprs, receiver, span, out)? {
                return Ok(Value::Expr(match self.implements_iterator(output) {
                    true => self.std_iterator(handles, output),
                    false => handles,
                }));
            }
            if known == Std::Pointee
                && let Some(handle) = self.option_as_mut(state, (receiver, arg_tys[0]), &values, span, out)?
            {
                return Ok(Value::Expr(handle));
            }
            if !known.gives_its_cell() {
                let path = tcx.def_path_str(def_id);
                return Err(self.unsupported(span, &format!("a `{cell}` from `{path}` used as a value, from its MIR")));
            }
        }
        let mut values = values.into_iter();
        // Each kind in turn, which says `None` to what it doesn't know.
        let call = std_calls::StdCall {
            known,
            def_id,
            generic_args,
            arg_tys,
            output,
            span,
        };
        // The one kind that takes it, each asked of what it reads alone, so
        // none changes what's lowered before it's chosen (#191).
        let handlers: [(&str, StdHandler<'mcx, 'a, 'tcx>); 7] = [
            ("mir_fmt_call", Self::mir_fmt_call),
            ("mir_text_call", Self::mir_text_call),
            ("mir_map_call", Self::mir_map_call),
            ("mir_vec_call", Self::mir_vec_call),
            ("mir_iter_std_call", Self::mir_iter_std_call),
            ("mir_place_call", Self::mir_place_call),
            ("mir_value_call", Self::mir_value_call),
        ];
        let mut taken = (handlers.into_iter()).filter_map(|(name, handler)| Some((name, handler(self, state, call)?)));
        if let Some((name, lowering)) = taken.next() {
            let others: Vec<&str> = taken.map(|(other, _)| other).collect();
            assert!(others.is_empty(), "`{name}` and {others:?} each took one call");
            return lowering(self, state, &mut values, out);
        }
        Ok(Value::Expr(match known {
            // Panics end what runs: what's made before is made first.
            Std::Panic | Std::PanicFmt | Std::PanicDisplay { .. } | Std::BeginPanic => {
                self.flush(state, out)?;
                let exprs = values.map(|v| self.value_expr(v, span)).collect::<R<Vec<_>>>()?;
                self.std_by_values(known, def_id, generic_args, (arg_tys, given), exprs, output, span, out)?
            }
            _ if lowered_from_values(known) => {
                let exprs = values.map(|v| self.value_expr(v, span)).collect::<R<Vec<_>>>()?;
                self.std_by_values(known, def_id, generic_args, (arg_tys, given), exprs, output, span, out)?
            }
            _ => {
                let name = self.tcx.def_path_str(def_id);
                return Err(self.unsupported(span, &format!("`{name}`, from its MIR")));
            }
        }))
    }
}

/// A std function's call, as `mir_std_call` is given it.
type StdCallOf<'g, 'tcx> = (
    (Std, rustc_span::def_id::DefId),
    ty::GenericArgsRef<'tcx>,
    (&'g [Ty<'tcx>], rust_js_lower::calls::Given<'g>),
);

/// A `write!` into a standard stream or a `Vec<u8>`, given its writer
/// before its text (#2657).
fn writes_into_a_writer(known: Std) -> bool {
    matches!(
        known,
        Std::Stream(rust_js_lower::recognition::StreamOp::Write { .. }) | Std::WriteText
    )
}
