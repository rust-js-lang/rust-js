//! What a call is given for each of its arguments, in the form what's
//! called takes it: a `&mut` to a number's place boxed and copied back
//! (ADR 0074), an object's given as it is or as generic code's box of it
//! (ADRs 0099, 0454), a reference as its pointer (ADR 1114). Split from
//! `assign.rs` by concept (#1300).

use super::*;
use rust_js_lower::pointers::pointer_may_keep;
use rust_js_lower::temporary_names::{Base, Role};

/// A field's crossing, declared and instantiated, given a `&mut` to a
/// function with no place, and the types of its value's other fields
/// (`function_field_without_a_place`, #2745).
type FieldWithoutAPlace<'tcx> = ((Ty<'tcx>, Ty<'tcx>), Vec<Ty<'tcx>>);

impl<'mcx, 'a, 'tcx> MirCx<'mcx, 'a, 'tcx> {
    /// Whether a trait method's call of `def_id` gives a `&mut` std's
    /// dictionary can't take as it's given. One of `values` is a place's, a
    /// number's or text's, which std's own lowering takes as its place. Or
    /// one of `given`, their types, is a `&mut`, of a receiver that's no
    /// `dyn` and an impl that's std's: a std dictionary's entry reads a
    /// `&mut` as generic code's box, where a type known here has its
    /// object, `m.borrow_mut()` of a `Vec` read as `m.value` (#1487). Such
    /// a call is its recogniser's, or refused. A `dyn`'s dictionary is its
    /// own, given as the `dyn` holds it, and an impl rust-js compiled, a
    /// library's, takes the crate's forms.
    pub(crate) fn gives_a_mut(
        &self,
        (def_id, generic_args): (rustc_span::def_id::DefId, ty::GenericArgsRef<'tcx>),
        values: &[Value<'tcx>],
        given: &[Ty<'tcx>],
    ) -> R<bool> {
        let of_dyn = (given.first()).is_some_and(|me| matches!(me.peel_refs().kind(), ty::Dynamic(..)));
        let a_mut = |ty: &Ty<'tcx>| matches!(ty.kind(), ty::Ref(_, _, ty::Mutability::Mut));
        let compiled = (self.resolve_self_instance(def_id, generic_args)?)
            .is_some_and(|resolved| self.krate.foreign.compiled_by_rust_js(resolved.def_id()));
        Ok(values.iter().any(|v| matches!(v, Value::Ref(_))) || (!of_dyn && !compiled && given.iter().any(a_mut)))
    }

    /// What's given, `value` of type `instantiated`, where what's called
    /// takes the function it refers to (`given_as_the_value`,
    /// `std_takes_the_function`): read through each boxed `&mut`, `p` of
    /// `&mut p`, `lent.value` of a `lent: &mut Box<dyn Fn()>` (#1909, #2670).
    fn the_function_given(&mut self, value: Value<'tcx>, instantiated: Ty<'tcx>, span: Span) -> R<Expr> {
        Ok(match value {
            Value::Ref(place) => {
                let referent = instantiated.builtin_deref(true).expect("a reference");
                self.called_value(place, referent)
            }
            value => {
                let given = self.value_expr(value, span)?;
                self.called_value(given, instantiated)
            }
        })
    }

    /// Each of `values`, given to std's call of `def_id` that rust-js's own
    /// JS lowers, of types `arg_tys`, for a parameter that takes the
    /// function it refers to (`std_takes_the_function`): that function, so
    /// `(0..4).any(&mut p)` of a `Box<dyn FnMut(u32) -> bool>` calls `p`,
    /// not the place that holds it (#2670).
    pub(crate) fn functions_given_to_std(
        &mut self,
        def_id: rustc_span::def_id::DefId,
        (values, arg_tys): (&mut [Value<'tcx>], &[Ty<'tcx>]),
        span: Span,
    ) -> R<()> {
        for (at, (value, &instantiated)) in values.iter_mut().zip(arg_tys).enumerate() {
            if !self.std_takes_the_function(def_id, at, instantiated) {
                continue;
            }
            let given = std::mem::replace(value, Value::Expr(Expr::taken()));
            *value = Value::Expr(self.the_function_given(given, instantiated, span)?);
        }
        Ok(())
    }

    /// `values`, given to std's call of `def_id` that rust-js's own JS
    /// lowers, of types `arg_tys`, as values: each function through a boxed
    /// `&mut` the function (`functions_given_to_std`, #2670).
    pub(crate) fn values_given_to_std(
        &mut self,
        def_id: rustc_span::def_id::DefId,
        (mut values, arg_tys): (Vec<Value<'tcx>>, &[Ty<'tcx>]),
        span: Span,
    ) -> R<Vec<Expr>> {
        self.functions_given_to_std(def_id, (&mut values, arg_tys), span)?;
        values.into_iter().map(|v| self.value_expr(v, span)).collect()
    }

    /// The place of a `&mut` to a function, `operand`, given where generic
    /// code has its box (`boxed_as_its_place`, #2743), as JS reaches it, a
    /// variable, a field: `c` of `&mut c`, so the box is of it and written
    /// back, or a handle on it. `None` where the `&mut` is read as a value,
    /// a parameter's `f` of `&mut *f`, whose whole write has no place
    /// (`written_whole_has_its_place`), or the place isn't fixed.
    pub(crate) fn function_place_given(
        &mut self,
        state: &mut State<'_, 'tcx>,
        operand: &Operand<'tcx>,
        span: Span,
    ) -> R<Option<Expr>> {
        let Some(mut place) = self.borrowed(state, operand) else {
            return Ok(None);
        };
        // Through each reborrow MIR makes, `&mut *_4` of `_4 = &mut c`.
        while let [PlaceElem::Deref] = place.projection.as_slice()
            && let Some(lent) = self.borrowed(state, &Operand::Copy(Place::from(place.local)))
        {
            place = lent;
        }
        let ty::Ref(_, referent, ty::Mutability::Mut) = *operand.ty(state.body, self.tcx).kind() else {
            return Ok(None);
        };
        if !self.boxed_as_its_place(referent) {
            return Ok(None);
        }
        let mut reached = Vec::new();
        let (target, its_place) = self.mir_place_reached(state, place, span, &mut reached)?;
        Ok(
            (reached.is_empty() && fixed_place(&target) && self.written_whole_has_its_place(state, place, its_place))
                .then_some(target),
        )
    }

    /// `function_place_given` of `operand`, a `&mut` to a function made a
    /// `dyn` of `to`, a trait not a function's, `&mut c as &mut dyn
    /// GetMut<F>`: its impl may give generic code the `&mut T` it writes
    /// whole, so the pair is on a handle of its place (#2748). `None` of a
    /// `dyn Fn`, which is the function it calls, or of another `&mut`.
    /// Refused where it has no place, a `&mut` read as a value, generic
    /// code's own `g: &mut G`, and the trait names the function's type,
    /// `dyn GetMut<G>`, so its impl may be given another to write it whole
    /// with, where JS's function has no place to keep it, as #2743's call
    /// is (`refuse_function_written_whole`).
    pub(crate) fn dyn_of_a_functions_place(
        &mut self,
        state: &mut State<'_, 'tcx>,
        operand: &Operand<'tcx>,
        to: Ty<'tcx>,
        span: Span,
    ) -> R<Option<Expr>> {
        let ty::Ref(_, function, ty::Mutability::Mut) = *operand.ty(state.body, self.tcx).kind() else {
            return Ok(None);
        };
        let ty::Dynamic(predicates, ..) = *self.pointee(to).kind() else {
            return Ok(None);
        };
        if rust_js_lower::recognition::is_fn_dyn(self.tcx, predicates) {
            return Ok(None);
        }
        let place = self.function_place_given(state, operand, span)?;
        if place.is_none() && self.boxed_as_its_place(function) {
            let function = self.tcx.erase_and_anonymize_regions(function);
            let named = (self.tcx.erase_and_anonymize_regions(self.pointee(to)).walk())
                .any(|part| part.as_type() == Some(function));
            if named {
                return Err(self.unsupported(span, &format!("a `&mut` to a function, `&mut {function}`, read as a value, made a `{}`, whose impl may write it whole, where JS's function has no place to keep it (#2748)", self.pointee(to))));
            }
        }
        Ok(place)
    }

    /// `function_place_given` of what the assignment being lowered writes,
    /// `h.f = &mut c2`'s `&mut c2`.
    pub(crate) fn function_place_written(&mut self, state: &mut State<'_, 'tcx>, span: Span) -> R<Option<Expr>> {
        let operand = match state.body.stmt_at(state.location()) {
            rustc_data_structures::either::Either::Left(mir::Statement {
                kind: StatementKind::Assign(assign),
                ..
            }) => match &assign.1 {
                Rvalue::Use(operand, _) => operand.clone(),
                _ => return Ok(None),
            },
            _ => return Ok(None),
        };
        self.function_place_given(state, &operand, span)
    }

    /// The operand the call being lowered gives as its `at`th argument, of
    /// `count`: `None` where MIR's call gives another number of them.
    /// Where `operand` is a value of the crate's own type, made where this
    /// body makes it (through its moves), whose field held as generic code's
    /// box (`field_crossing`) is given a `&mut` to a function read as a
    /// value, with no place (`function_place_given`), generic code's own
    /// `g: &mut G` in `Holder { f: g }`: that field's crossing, declared and
    /// instantiated, and the types of the value's other fields, which
    /// generic code may write it whole with too (#2745).
    fn function_field_without_a_place(
        &mut self,
        state: &mut State<'_, 'tcx>,
        operand: &Operand<'tcx>,
        span: Span,
    ) -> R<Option<FieldWithoutAPlace<'tcx>>> {
        let Some(mut local) = operand.place().and_then(|place| place.as_local()) else {
            return Ok(None);
        };
        let made = |local: Local| {
            (state.body.basic_blocks.iter())
                .flat_map(|block| &block.statements)
                .filter_map(|statement| match &statement.kind {
                    mir::StatementKind::Assign(assign) if assign.0.as_local() == Some(local) => Some(assign.1.clone()),
                    _ => None,
                })
                .collect::<Vec<_>>()
        };
        // Through its moves, `_5 = move _3` of `let h = Holder { .. }`.
        let mut seen = 0;
        let rvalues = loop {
            let rvalues = made(local);
            match rvalues.as_slice() {
                [mir::Rvalue::Use(Operand::Move(from) | Operand::Copy(from), _)] if seen < 16 => {
                    match from.as_local() {
                        Some(from) => {
                            local = from;
                            seen += 1;
                        }
                        None => return Ok(None),
                    }
                }
                _ => break rvalues,
            }
        };
        for rvalue in rvalues {
            let mir::Rvalue::Aggregate(kind, operands) = rvalue else {
                continue;
            };
            let AggregateKind::Adt(did, variant, args, _, None) = *kind else {
                continue;
            };
            let ty = Ty::new_adt(self.tcx, self.tcx.adt_def(did), args);
            for (i, field) in operands.iter().enumerate() {
                let Some((_, declared, instantiated)) = self.field_crossing(ty, variant, FieldIdx::from_usize(i))
                else {
                    continue;
                };
                if self.function_place_given(state, field, span)?.is_none()
                    && let ty::Ref(_, function, ty::Mutability::Mut) = *instantiated.kind()
                    && self.boxed_as_its_place(function)
                {
                    let others = (operands.iter().enumerate())
                        .filter(|&(at, _)| at != i)
                        .map(|(_, other)| other.ty(state.body, self.tcx))
                        .collect();
                    return Ok(Some(((declared, instantiated), others)));
                }
            }
        }
        Ok(None)
    }

    fn call_operand(&self, state: &State<'_, 'tcx>, at: usize, count: usize) -> Option<Operand<'tcx>> {
        match &state.body[state.at].terminator().kind {
            mir::TerminatorKind::Call { args, .. } if args.len() == count => Some(args[at].node.clone()),
            _ => None,
        }
    }

    pub(crate) fn boxed_args(
        &mut self,
        state: &mut State<'_, 'tcx>,
        (def_id, generic_args): (rustc_span::def_id::DefId, ty::GenericArgsRef<'tcx>),
        (values, arg_tys): (Vec<Value<'tcx>>, &[Ty<'tcx>]),
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Vec<Expr>> {
        let callee = self.call_callee(def_id, generic_args)?;
        let fn_id = callee.map(|(id, _)| id);
        // What crosses into generic code that no crossing converts yet: an
        // iterator it holds in a place of its own inside what it takes or
        // gives, a `Vec<I>`'s, which its caller holds as it is (#2255), and
        // write results among its iterators' items (#2560).
        if let Some(called) = callee {
            self.refuse_unconverted_call(called, span)?;
        }
        let mut exprs: Vec<Expr> = Vec::new();
        let count = values.len();
        for (i, mut value) in values.into_iter().enumerate() {
            // A reference given as the pointer to its place, made so where
            // it's made (`Pointed::lent_as_pointers`), and in generic
            // code's form, a slice's `$ptrTo(array)` (ADR 1114).
            if let Some((id, args)) = callee
                && self.given_its_pointer(id, i)
            {
                let pointer = self.value_expr(value, span)?;
                let declared = (self
                    .tcx
                    .fn_sig(id)
                    .instantiate_identity()
                    .skip_normalization()
                    .skip_binder())
                .inputs()[i];
                // Made as the caller's raw pointer to the place, so given as
                // one is: an object's a handle already, a slice's the array.
                let raw = |ty: Ty<'tcx>| Ty::new_mut_ptr(self.tcx, ty.builtin_deref(true).expect("a reference"));
                let instantiated = self.instantiated(declared, args);
                exprs.push(self.form_given(Form::Handle, (id, raw(declared), raw(instantiated)), pointer, span)?);
                continue;
            }
            // Not a C-variadic function's arguments past its parameters.
            if let Some((id, args)) = callee
                && let Some(&declared) = (self
                    .tcx
                    .fn_sig(id)
                    .instantiate_identity()
                    .skip_normalization()
                    .skip_binder())
                .inputs()
                .get(i)
            {
                // A value of the crate's own type made holding a `&mut` to a
                // function read as a value in a field held as generic code's
                // box, `Holder { f: g }` of `g: &mut G`: that field is an
                // in-place cell of the function, so it's refused where the
                // call gives generic code another of its type to write it
                // whole with, as a `&mut` given itself is (#2745).
                if let Some(operand) = self.call_operand(state, i, count)
                    && let Some((field, fields)) = self.function_field_without_a_place(state, &operand, span)?
                {
                    let others = (arg_tys.iter().enumerate())
                        .filter(|&(at, _)| at != i)
                        .map(|(_, &ty)| ty)
                        .chain(fields);
                    self.refuse_function_written_whole(field, others, span)?;
                }
                // A raw pointer given where generic code's goes: in its form,
                // a slice's `$ptrTo(array)` (ADR 1114).
                if rust_js_lower::pointers::raw_pointee(self.tcx, declared).is_some() {
                    let pointer = self.value_expr(value, span)?;
                    let instantiated = self.instantiated(declared, args);
                    exprs.push(self.form_given(Form::Handle, (id, declared, instantiated), pointer, span)?);
                    continue;
                }
                // A shared reference to what JS holds as itself, a number,
                // given to generic code that may let it out as a raw pointer:
                // its pointer would be of a copy (ADR 1114). Not generic
                // code's own `&T`, of a type only its callers know.
                if self.lets_pointers_out(id, i)
                    && let Some(referent) = self.copied_referent(declared, self.instantiated(declared, args))
                {
                    return Err(self.unconverted(span, rust_js_lower::refusal::Crossing::HandleArgument, &format!("a `&{referent}` given to generic code that may let it out as a raw pointer, which would be of a copy (ADR 1114)"),
                    ));
                }
                // A `&mut` to an object given where generic code has its box,
                // a `D` given `&mut v` and through shared references too: in
                // its form, an in-place cell of the object, whose write
                // changes it in place, as a value's boundary gives it (ADRs
                // 0454, 1115).
                let crossing = (id, declared, self.instantiated(declared, args));
                // An iterator JS holds as no object given where generic code
                // holds it as an iterator: in a place of its own, `{ value:
                // x }`, which its own `&mut self` steps take (#2255).
                if self.form_differs(Form::Placed, crossing) {
                    let iterator = self.value_expr(value, span)?;
                    exprs.push(self.form_given(Form::Placed, crossing, iterator, span)?);
                    continue;
                }
                // A `&mut` to a function: a box of its place, copied back as
                // a number's is below, or a handle on it where it's kept
                // (`boxed_as_its_place`, #2743); read as a value, with no
                // place, refused where generic code may write it whole
                // (`refuse_function_written_whole`).
                let function_place = match self.form_differs(Form::Box, crossing) {
                    true => match self.call_operand(state, i, count) {
                        Some(operand)
                            if arg_tys.get(i).is_some_and(|&given| {
                                self.tcx.erase_and_anonymize_regions(operand.ty(state.body, self.tcx))
                                    == self.tcx.erase_and_anonymize_regions(given)
                            }) =>
                        {
                            self.function_place_given(state, &operand, span)?
                        }
                        _ => None,
                    },
                    false => None,
                };
                if let Some(place) = function_place {
                    value = Value::Ref(place);
                } else if self.form_differs(Form::Box, crossing) {
                    let others = (arg_tys.iter().enumerate())
                        .filter(|&(at, _)| at != i)
                        .map(|(_, &ty)| ty);
                    self.refuse_function_written_whole((crossing.1, crossing.2), others, span)?;
                    let object = self.value_expr(value, span)?;
                    exprs.push(self.form_given(Form::Box, crossing, object, span)?);
                    continue;
                }
                // A `&mut` to a `&mut` to an object held as a value, a
                // closure's parameter, given where generic code has a box of
                // its type parameter: its box, `$heldCellOf(cell)`, as one of
                // a place is below (#1303).
                if !matches!(value, Value::Ref(_)) && self.form_differs(Form::HeldBox, crossing) {
                    let held = self.value_expr(value, span)?;
                    exprs.push(self.form_given(Form::HeldBox, crossing, held, span)?);
                    continue;
                }
                // A write's result given where generic code has a `Result` of
                // its type parameters: tagged, `$writeTagged(r)`, its form
                // there; one held inside what's given, refused (ADR 0461,
                // amended, #1408).
                if let Some(held) = self.write_result_inside(crossing) {
                    let what = rust_js_lower::generic_facts::held_write_result(held);
                    return Err(self.unconverted(span, rust_js_lower::refusal::Crossing::TaggedWithin, &what));
                }
                if self.write_result_through_bound(crossing) {
                    return Err(self.unconverted(span, rust_js_lower::refusal::Crossing::TaggedArgument, &format!(
                            "a write's result, `{}`, given for `{}`, which a bound reads as a `Result` of type parameters, `{{ TAG }}` there (#1416)",
                            crossing.2.peel_refs(),
                            crossing.1.peel_refs()
                        ),
                    ));
                }
                if self.form_differs(Form::Tagged, crossing) {
                    let result = self.value_expr(value, span)?;
                    exprs.push(self.form_given(Form::Tagged, crossing, result, span)?);
                    continue;
                }
            }
            // The parameter's type, declared and as this call's instance has it.
            let crossing = callee.and_then(|(id, args)| {
                let sig = self.tcx.instantiate_bound_regions_with_erased(
                    self.tcx.fn_sig(id).instantiate_identity().skip_normalization(),
                );
                sig.inputs()
                    .get(i)
                    .map(|&input| (id, input, self.instantiated(input, args)))
            });
            // A `&mut` to a boxed function given for an `F` that's called and
            // given back or kept: refused, as its box can't be called (#1909).
            if let Some((id, declared, instantiated)) = crossing
                && self.called_box_escapes(id, declared, instantiated)
            {
                return Err(self.unconverted(span, rust_js_lower::refusal::Crossing::BoxOnMir, &format!(
                        "a `{instantiated}` given for `{declared}`, which `{}` calls and gives back or takes in another parameter, or bounds by another trait (#2720) or names as another's associated type (#2723): what's given would have to be both the function it calls and the place a write through it changes (#1909)",
                        self.tcx.item_name(id)
                    ),
                ));
            }
            // A `dyn` of a trait whose entry gives back a `&mut F` generic code
            // calls, `&mut dyn Lend<F>`, given a `&mut` to a function in a
            // box for `F`: its pair, each such entry giving back the function
            // read through, or refused where it can't be (#2706).
            if let Some((id, args)) = callee
                && let Some((_, declared, _)) = crossing
                && let Some(entries) = self.dyn_given_back_through(id, args, declared, span)?
            {
                let pair = self.value_expr(value, span)?;
                exprs.push(self.pair_given_back(pair, &entries, out));
                continue;
            }
            // A `&mut` to a function in a box given for a function-bound `F`
            // inside what generic code takes by value, `Option<F>`, `(F, u32)`,
            // `Vec<F>`: each read through where `F` is only called, refused
            // where generic code may call it and can't be given it so (#2721).
            if let Some((id, args)) = callee
                && let Some((_, declared, _)) = crossing
                && let Some(within) = self.called_within(id, args, declared, span)?
            {
                let value = self.value_expr(value, span)?;
                exprs.push(within.given(value));
                continue;
            }
            // A `&mut` to a function or an iterator given for a type
            // parameter read as one that's called or stepped, `P: Is<F>`, or
            // called alone, `F: FnOnce()`: the function or the iterator
            // itself, through what refers to it, `lent.value` (#992, #1909).
            let as_the_value =
                crossing.filter(|&(id, declared, instantiated)| self.given_as_the_value(id, declared, instantiated));
            if let Some((_, _, instantiated)) = as_the_value {
                exprs.push(self.the_function_given(value, instantiated, span)?);
                continue;
            }
            let place = match value {
                Value::Ref(place) => place,
                // A function given for an `F: FnOnce(&mut T)` of a `T` that's
                // an object here: one taking generic code's box of it, which
                // it gives the object, `(x) => f(x.value)` (ADR 0454).
                value => {
                    let given = arg_tys.get(i).copied();
                    let mut unboxed = callee.and_then(|(id, args)| self.unboxed_by_function(id, i, args));
                    // A generic function's instance that takes the forms
                    // generic code gives it, and gives back what it takes
                    // back: the function itself, not its value, which takes
                    // its callers' (#975, #1324).
                    let itself = given.and_then(rust_js_lower::fn_def).filter(|&function| {
                        unboxed
                            .as_ref()
                            .is_some_and(|forms| self.takes_forms_given(function, forms))
                    });
                    let mut f = match (itself, given) {
                        (Some(function), Some(ty)) => {
                            unboxed = None;
                            self.fn_value_in_generic_forms(state, function, (ty, span), out)?
                        }
                        _ => self.value_expr(value, span)?,
                    };
                    // A boxed `dyn Fn*` that drops, held where it's read
                    // twice, by the arrow and by its drop (#1220).
                    let boxed_drop = match given.is_some_and(|ty| {
                        unboxed.is_some()
                            && ty
                                .boxed_ty()
                                .is_some_and(|inner| matches!(inner.kind(), ty::Dynamic(..)))
                            && self.drops(ty) != rust_js_lower::drops::Drops::Nothing
                    }) {
                        true => {
                            if !f.reads_same() {
                                f = self.spill(Role::F, f, out);
                            }
                            Some(f.clone())
                        }
                        false => None,
                    };
                    // A closure written here given boxes where it takes what's in
                    // them, read and written through them in its own body,
                    // `(pair, x) => { $assign(pair.value, ..) }` (#2008).
                    if let Some((forms, None)) = &unboxed
                        && boxed_drop.is_none()
                        && let Some(arrow) = self.read_through_boxes(&f, forms)
                    {
                        exprs.push(arrow);
                        continue;
                    }
                    exprs.push(match unboxed {
                        Some((unboxed, back)) => {
                            let params: Vec<rust_js_program::js::Name> = (0..unboxed.len())
                                .map(|at| self.fresh(Base::Numbered(Role::X, at)))
                                .collect();
                            let given = (params.iter().zip(&unboxed))
                                .map(|(param, &unboxed)| match unboxed {
                                    Some((form, crossing)) => self.form_back(form, crossing, Expr::var(param)),
                                    None => Expr::var(param),
                                })
                                .collect();
                            let called = Expr::call(f, given);
                            let called = match back {
                                Some(Form::Handle) => Expr::call_helper("$ptrTo", vec![called]),
                                // A write's result it gives, `undefined` or its
                                // error thrown, where generic code takes a
                                // `Result` of its type parameters: `{ TAG }`
                                // of it, `$writeResult(() => f())` (#1408).
                                Some(Form::Tagged) => Expr::call_helper(
                                    "$writeResult",
                                    vec![Expr::arrow(
                                        Vec::new(),
                                        vec![StmtKind::Return(Some(called)).at(js::Span::NONE)],
                                    )],
                                ),
                                // Held as a value, `undefined` or its error,
                                // where generic code holds a type parameter
                                // (#1410).
                                Some(Form::Valued) => {
                                    self.fmt_try(vec![StmtKind::Return(Some(called)).at(js::Span::NONE)])
                                }
                                _ => called,
                            };
                            let body = vec![StmtKind::Return(Some(called)).at(js::Span::NONE)];
                            let arrow = Expr::arrow(params.into_iter().map(Into::into).collect(), body);
                            // Of a boxed function that drops, what disposes
                            // it disposes the box, as what's given it, std's
                            // `Scan`, drops its `F` by `$dispose` (#1220).
                            match boxed_drop {
                                Some(f) => Expr::call_helper(
                                    "$dropping",
                                    vec![
                                        arrow,
                                        Expr::arrow(
                                            Vec::new(),
                                            vec![
                                                StmtKind::Expr(Expr::call_helper("$dispose", vec![f]))
                                                    .at(js::Span::NONE),
                                            ],
                                        ),
                                    ],
                                ),
                                None => arrow,
                            }
                        }
                        None => f,
                    });
                    continue;
                }
            };
            // Where what's called, an impl's method resolved, takes an object
            // by its own `&mut`, a copied default's `&mut self` given to its
            // impl's method of an object `Self` (ADR 0099): the object, which
            // it changes in place, a box's `value`. A copied default's
            // `Self` is its impl's, lowered in its terms (#803).
            let holds = fn_id.is_some_and(|fn_id| {
                let sig = (self.tcx).instantiate_bound_regions_with_erased(
                    self.tcx.fn_sig(fn_id).instantiate_identity().skip_normalization(),
                );
                let param = sig.inputs().get(i).copied();
                !self.param_is_box(fn_id, i)
                    && matches!(param.map(|p| *p.kind()), Some(ty::Ref(_, inner, ty::Mutability::Mut)) if self.is_object(inner))
            });
            if holds {
                exprs.push(place);
                continue;
            }
            // A `&mut` to a place that holds a `&mut` to an object, given
            // where generic code has a box of its type parameter, `&mut W` of
            // `&mut by`, `let by = &mut v` (#1300): the box holds what's in
            // the place in generic code's form, the object's in-place cell,
            // `$cellOf(by)`, as a `W` given `&mut v` by value is, and what's
            // copied back is the `&mut` that holds, the cell's `value`. One
            // that's a box already, a cell's, is read through,
            // `$heldCellOf(cell)`.
            let held_crossing = callee.and_then(|(id, args)| {
                let sig = (self.tcx).instantiate_bound_regions_with_erased(
                    self.tcx.fn_sig(id).instantiate_identity().skip_normalization(),
                );
                let declared = *sig.inputs().get(i)?;
                let crossing = (id, declared, self.instantiated(declared, args));
                self.form_differs(Form::HeldBox, crossing).then_some(crossing)
            });
            // What each `&mut` is to, whose box the held box is.
            let inner = held_crossing.and_then(|(id, declared, instantiated)| {
                Some((id, declared.builtin_deref(true)?, instantiated.builtin_deref(true)?))
            });
            let through = |cx: &Self, boxed: Expr| match held_crossing {
                Some(crossing) => cx.form_given(Form::HeldBox, crossing, boxed, span),
                None => Ok(boxed),
            };
            if let Some(boxed) = self.box_of_place(state, &place) {
                exprs.push(through(self, boxed)?);
                continue;
            }
            // Its lifetimes, the signature's own, erased: a type with them
            // still bound, `&mut &'a dyn Fn()`'s `dyn`, has no layout to ask
            // (#460).
            let param = (self.tcx)
                .instantiate_bound_regions_with_erased(
                    self.tcx
                        .fn_sig(def_id)
                        .instantiate(self.tcx, generic_args)
                        .skip_normalization(),
                )
                .inputs()[i];
            // A box of a place that isn't fixed couldn't be copied back; one
            // of a type of one value, `()`'s, a unit struct's, needn't be: no
            // write changes it.
            let one_value = param
                .builtin_deref(true)
                .is_some_and(|pointee| self.has_one_value(pointee));
            // A field or an item of an object reached another way, `es[0].n`'s
            // `$index(es, 0)`, a handle's `value` a call made among them,
            // `first_mut().unwrap()`'s: that object named where it's
            // borrowed, the same object, so the place is fixed (ADR 0099).
            let place = match place.kind {
                js::ExprKind::Member(..) | js::ExprKind::Index(..) if !fixed_place(&place) && !one_value => {
                    self.fixed_place_of(place, out)
                }
                _ => place,
            };
            if !fixed_place(&place) && !one_value {
                return Err(self.unconverted(
                    span,
                    rust_js_lower::refusal::Crossing::BoxOnMir,
                    "a `&mut` of a number given, from its MIR",
                ));
            }
            // What it returns, or another parameter, can hold the borrow, or a
            // raw pointer it keeps of it (#1781): a box would be copied back
            // before it's used.
            if self.borrow_outlives_call(def_id, i)
                || pointer_may_keep(
                    self.tcx,
                    self.typing_env,
                    &self.libraries(),
                    (def_id, generic_args),
                    param,
                )
            {
                // Of a type of one value, `()`'s: a box of it, which no write
                // changes, whatever keeps it (#1061).
                if one_value && !fixed_place(&place) {
                    exprs.push(rust_js_lower::mut_refs::boxed(place));
                    continue;
                }
                if !fixed_place(&place) {
                    return Err(self.unconverted(
                        span,
                        rust_js_lower::refusal::Crossing::BoxOnMir,
                        "a `&mut` of a number given back, from its MIR",
                    ));
                }
                exprs.push(through(self, self.handle_on(place))?);
                continue;
            }
            // A `dyn`'s, or a slice's, the callee can't replace whole: its box
            // is never written, so it isn't copied back. A `str`'s is: its
            // text is written whole, `make_ascii_uppercase`'s.
            if param
                .builtin_deref(true)
                .is_some_and(|pointee| !pointee.is_sized(self.tcx, self.typing_env) && !pointee.is_str())
            {
                exprs.push(rust_js_lower::mut_refs::boxed(place));
                continue;
            }
            self.flush(state, out)?;
            for expr in &mut exprs {
                if expr.has_effects() {
                    let made = std::mem::replace(expr, Expr::taken());
                    *expr = self.spill(Role::Arg, made, out);
                }
            }
            let names = self.tcx.fn_arg_idents(def_id);
            let base = names
                .get(i)
                .copied()
                .flatten()
                .map_or("value".to_string(), |i| i.name.to_string());
            let name = self.fresh(Base::Named(&rust_js_program::casing::camel_case(&base)));
            let held = match inner {
                Some(crossing) => self.form_given(Form::Box, crossing, place.clone(), span)?,
                None => place.clone(),
            };
            let boxed = rust_js_lower::mut_refs::boxed(held);
            out.push(StmtKind::Const(name.clone(), boxed).at(self.js_span(span)));
            if fixed_place(&place) {
                let back = Expr::held(Expr::var(&name));
                let back = match inner {
                    Some(crossing) => self.form_back(Form::Box, crossing, back),
                    None => back,
                };
                state.copy_backs.push((place, back));
            }
            exprs.push(Expr::var(&name));
        }
        // A `read_to_string` of a `String` proved fresh-empty is told so,
        // whatever reader generic code is given (#1297).
        if self.fresh_string_read_into(state) {
            exprs.push(Expr::bool(true));
        }
        Ok(exprs)
    }

    /// `f`, a closure, given where generic code gives some of its
    /// parameters boxed (`forms`, `unboxed_by_function`'s), made one that
    /// takes the boxes itself: each parameter given boxed read and written
    /// through its box, `pair.value`, in its own body, `(pair, x) => {
    /// $assign(pair.value, ..) }`, where the arrow that unboxes them would
    /// call it, `(x0, x1) => ((pair) => { .. })(x0.value, x1)` (#2008). Of
    /// an arrow of names alone; `None` of another. A closure in its body
    /// that reads the box reads it within the call, as Rust's borrow of the
    /// `&mut` it captures ends there.
    fn read_through_boxes(&mut self, f: &Expr, forms: &[Option<(Form, Crossing<'tcx>)>]) -> Option<Expr> {
        let js::ExprKind::Arrow(params, body) = &f.kind else {
            return None;
        };
        let names: Vec<js::Name> = (params.iter())
            .map(|param| match param {
                js::Pattern::Name(name) => Some(name.clone()),
                _ => None,
            })
            .collect::<Option<_>>()?;
        // One that takes fewer, its last unread, `(pair) => ..` of `|pair, _|`,
        // is given the rest as JS gives an arrow more than it takes.
        if names.len() > forms.len() {
            return None;
        }
        let mut boxed = Vec::new();
        for (name, form) in names.iter().zip(forms) {
            let Some((form, crossing)) = *form else { continue };
            // Given as it is, a form generic code holds too; a box's
            // `value`, read through it; another, a held box's or a write
            // result's, which no program gives a closure today (a `&mut` of
            // a `&mut` in a generic function's parameters is refused,
            // #1421), the arrow that unboxes it.
            let read = self.form_back(form, crossing, Expr::var(name));
            match read.held_by() {
                _ if matches!(&read.kind, js::ExprKind::Var(n) if n == name) => {}
                Some(of) if matches!(&of.kind, js::ExprKind::Var(n) if n == name) => boxed.push(name.clone()),
                _ => return None,
            }
        }
        if boxed.is_empty() {
            return None;
        }
        let mut body = body.clone();
        // Each read of a boxed one its box's `value`, through a name of its
        // own first, so the walk doesn't read the box again.
        for name in boxed {
            let marker = self.fresh(Base::Numbered(Role::X, 0));
            js::each_expr_mut(&mut body, &mut |e| {
                if matches!(&e.kind, js::ExprKind::Var(n) if *n == name) {
                    *e = Expr::held(Expr::var(&marker));
                }
            });
            js::each_expr_mut(&mut body, &mut |e| {
                if matches!(&e.kind, js::ExprKind::Var(n) if *n == marker) {
                    *e = Expr::var(&name);
                }
            });
        }
        Some(Expr::arrow(params.clone(), body))
    }
}
