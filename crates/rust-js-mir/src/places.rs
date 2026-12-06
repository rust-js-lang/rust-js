//! A place as JS, for a read or a write: its projections, a slice's rest,
//! a field, and a range pattern's.

use super::*;
use rust_js_lower::temporary_names::Role;
use rustc_middle::ty::consts::ConstExt as _;

impl<'mcx, 'a, 'tcx> MirCx<'mcx, 'a, 'tcx> {
    /// A place, for a read or a write.
    pub(super) fn mir_place(
        &mut self,
        state: &mut State<'_, 'tcx>,
        place: Place<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        Ok(self.mir_place_reached(state, place, span, out)?.0)
    }

    /// `mir_place`, and whether the `&mut` its last `Deref` goes through is
    /// read as the place it's to, `Value::Ref`: an alias `r` names `c` by
    /// (`refs`), a closure's capture of its variable's place, or a `&mut`
    /// MIR makes as its referent's place (`place_reference`) held as that
    /// place's JS, a `RefCell`'s guard's `deref_mut` of the cell its value
    /// is; so a write of `*r` is the place's, `c = v` (#2740). Not of a
    /// `&mut` read as a value, a variable's, a field's or an item's, nor of
    /// a place whose last step isn't a `Deref`.
    pub(super) fn mir_place_reached(
        &mut self,
        state: &mut State<'_, 'tcx>,
        place: Place<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<(Expr, bool)> {
        let (mut e, reached) = self.place_expr(state, place, span, out)?;
        // A field Rust can't change while the body runs, of a struct a
        // lasting reference is to; or what a reference it holds is to, a
        // `dyn Fn` called (rd285). Not a cell, which its methods change:
        // only what they're given is its place, never a value read by copy
        // to call, so no program's call tells it, but the fact says so.
        let read = match place.projection.as_slice() {
            [read @ .., PlaceElem::Deref] => read,
            read => read,
        };
        if let [PlaceElem::Deref, fields @ ..] = read
            && !fields.is_empty()
            && fields.iter().all(|elem| matches!(elem, PlaceElem::Field(..)))
            && state.facts.lasting(place.local)
            && let js::ExprKind::Member(..) = e.kind
            && (Place::ty_from(place.local, read, state.body, self.tcx).ty).is_freeze(self.tcx, self.typing_env)
        {
            e.facts = e.facts.with(js::Known::Lasting);
        }
        // A field's path, `element.editable`: whether it's a `bool`, which
        // tidy writes an `||` of as one.
        if let Some(path) = e.path() {
            let bool = place.ty(state.body, self.tcx).ty.is_bool();
            *self.locals.mir.paths.entry(path).or_insert(bool) &= bool;
        }
        Ok((e, reached))
    }

    /// Whether a write of the whole of `place` is kept where JS reaches it,
    /// `its_place` whether the `&mut` its last `Deref` goes through is read
    /// as the place it's to (`mir_place_reached`): not through a `&mut`
    /// read as a value of a form a whole write has no place in, a
    /// function's or a guard's (`written_whole_has_no_place`), which would
    /// only give what holds the `&mut` another (#2740). The one answer of
    /// `*r = v` and of a `&mut` to a function given as a box of its place
    /// (`boxed_as_its_place`, #2743).
    pub(super) fn written_whole_has_its_place(
        &self,
        state: &State<'_, 'tcx>,
        place: Place<'tcx>,
        its_place: bool,
    ) -> bool {
        if its_place {
            return true;
        }
        let Some((base, PlaceElem::Deref)) = place.as_ref().last_projection() else {
            return true;
        };
        let through = Place::ty_from(base.local, base.projection, state.body, self.tcx).ty;
        !matches!(*through.kind(), ty::Ref(_, pointee, ty::Mutability::Mut)
            if self.mut_ref_form(pointee).written_whole_has_no_place())
    }

    fn place_expr(
        &mut self,
        state: &mut State<'_, 'tcx>,
        place: Place<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<(Expr, bool)> {
        // A field of an update's derived `Default` base: its default.
        if let Some(defaults) = state.defaults.get(&place.local)
            && let [PlaceElem::Field(field, _)] = place.projection.as_slice()
        {
            return Ok((defaults[field.as_usize()].clone(), false));
        }
        // A strip's `Option` read as a test and a cut: its `Some`'s, the cut
        // (ADR 0642); an integer's `try_from`, its `Ok`'s (#366).
        if let Some((_, cut, of)) = state.cuts.get(&place.local)
            && let [PlaceElem::Downcast(_, variant), PlaceElem::Field(..)] = place.projection.as_slice()
            && variant == of
        {
            return Ok((cut.clone(), false));
        }
        // An `Ok` made of a held handle's payload: that handle, so what's
        // lent of its `value` is it (`note_held_handle`, #2429).
        if let [PlaceElem::Downcast(_, ok), PlaceElem::Field(..)] = place.projection.as_slice()
            && ok.as_u32() == 0
            && let Some(handle) = self.locals.mir.made.held_ok(&state.locals.names[place.local])
        {
            return Ok((handle.clone(), false));
        }
        if let Some((tried, ty)) = state.branches.get(&place.local).cloned() {
            let value = match place.projection.as_slice() {
                [PlaceElem::Downcast(_, variant), PlaceElem::Field(..)] if variant.as_u32() == 0 => {
                    Ok(match self.is_write_result(ty) {
                        true => Expr::js_undefined(),
                        false => self.tried_value(tried, ty),
                    })
                }
                // The residual, `None` or the `Err` itself.
                [PlaceElem::Downcast(..), PlaceElem::Field(..)] => Ok(match self.option_of(ty) {
                    Some(_) => Expr::js_undefined(),
                    None => tried,
                }),
                _ => Err(self.unsupported(span, "this part of what `?` made, from its MIR")),
            };
            return value.map(|value| (value, false));
        }
        let mut placed = false;
        let mut reached_as_place = false;
        if place.projection.is_empty() {
            self.unwritten_closure(state, place.local)?;
        }
        let mut value = if place.projection.is_empty() {
            let name = &state.locals.names[place.local];
            match (state.in_place.get(&place.local), name.is_unnamed()) {
                (Some(value), _) => value.clone(),
                (None, true) => Expr::js_undefined(),
                (None, _) => {
                    state.named.insert(place.local);
                    match state.facts.pointed().locals.contains(&place.local) {
                        true => Expr::held(Expr::var(name)),
                        false => super::temporaries::read_by_name(state, place.local, name),
                    }
                }
            }
        } else if state.facts.is_environment(place.local) {
            // A closure's environment, read only through its fields.
            Expr::js_undefined()
        } else {
            let (read, by_name) = self.read_local_value_by(state, place.local, out)?;
            // A `&mut` MIR makes as its referent's place, held as that
            // place's JS, not a variable of its own (`read_local_value_by`).
            reached_as_place = !by_name && state.facts.place_reference(place.local);
            match read {
                // Through a `&mut` to a place: the place.
                Value::Ref(place) => {
                    placed = true;
                    place
                }
                value => self.value_expr(value, span)?,
            }
        };
        let mut ty = mir::PlaceTy::from_ty(state.body.local_decls[place.local].ty);
        let last = place.projection.len();
        let mut reached = false;
        for (at, elem) in place.projection.iter().enumerate() {
            if at + 1 == last {
                reached = (placed || at == 0 && reached_as_place) && elem == PlaceElem::Deref;
            }
            // Its bounds checked here: `$index(xs, i)` where it's read,
            // `xs[$at(xs, i)]` where it's the place written.
            if let PlaceElem::Index(local) = elem
                && let Some((write, raised)) = state.deferred.swap_remove(&local)
            {
                let items = match value.reads_same() {
                    true => value,
                    false => self.spill(Role::Items, value, out),
                };
                let index = self.read_local(state, local, out)?;
                // A constant index of an array as long as that has no check
                // to defer: `assert_check` knows it in bounds.
                // Its panic names where its `Assert` is, the indexing's own
                // place, not the statement's that reads it (#2292).
                value = Expr::raised_at(raised, || match write && at + 1 == last {
                    true => Expr::index(items.clone(), Expr::call(Expr::helper("$at"), vec![items, index])),
                    false => Expr::call(Expr::helper("$index"), vec![items, index]),
                });
                placed = false;
                ty = ty.projection_ty(self.tcx, elem);
                continue;
            }
            // Through a handle, or a box, of a `&mut` to a number: its
            // `value`, but where the place is already named. And through a
            // field held as generic code's box, `slot.at.value` (#1405).
            if elem == PlaceElem::Deref
                && let ty::Ref(_, pointee, ty::Mutability::Mut) = ty.ty.kind()
                && (self.mut_ref_form(*pointee).is_cell()
                    || self
                        .boxed_field(
                            state,
                            PlaceRef {
                                local: place.local,
                                projection: &place.projection[..at],
                            },
                        )
                        .is_some())
            {
                if !std::mem::take(&mut placed) {
                    value = Expr::held(value);
                }
                ty = ty.projection_ty(self.tcx, elem);
                continue;
            }
            // What the `Some` of an `Option` of an `Option` held as its
            // payload holds: the payload itself, its `None` `null` (ADR 1017);
            // a nested field's too (#470).
            if at >= 1
                && matches!(place.projection[at - 1], PlaceElem::Downcast(_, some) if some.as_u32() == 1)
                && self.held_nested(state, place, at - 1)
            {
                placed = false;
                ty = ty.projection_ty(self.tcx, elem);
                continue;
            }
            placed = false;
            // A field held in a place of its own (`placed_field`, #2255),
            // read as what's in it, `both.a.value` (`held`): that place, a
            // cell, kept as one, so a `&mut` of the field is it
            // (`held_cell`).
            let in_its_place = match (elem, ty.ty.kind()) {
                (PlaceElem::Field(field, field_ty), ty::Adt(adt, _)) if !adt.is_union() => self.placed_field(
                    &adt.variant(ty.variant_index.unwrap_or(VariantIdx::ZERO)).fields[field],
                    field_ty,
                ),
                _ => false,
            };
            value = match elem {
                // Of a closure's environment, `(*_1).0`: what it captured.
                PlaceElem::Field(field, _)
                    if place.projection[..at].iter().all(|e| *e == PlaceElem::Deref)
                        && state.facts.captured_field(&place) == Some(field) =>
                {
                    let (capture, is_place) = state.facts.captures()[field.as_usize()].clone();
                    placed = is_place;
                    capture
                }
                _ => self.project_mir(state, value, ty, elem, span, out)?,
            };
            if in_its_place
                && let js::ExprKind::Member(cell, field) = &value.kind
                && field == js::HELD
                && fixed_place(cell)
            {
                self.locals.mir.cells.push((**cell).clone());
            }
            ty = ty.projection_ty(self.tcx, elem);
        }
        Ok((value, reached))
    }

    /// The crossing of the field `place` ends at, where it's held as
    /// generic code's box and this code has another form of it, the object
    /// (`field_crossing`, #1405): read through `.value`, written and made as
    /// the object's in-place cell.
    /// And `*r` of a `r` that names one where it's used (`refs`), its one
    /// write `r = &mut slot.at`.
    pub(super) fn boxed_field(&self, state: &State<'_, 'tcx>, place: PlaceRef<'tcx>) -> Option<Crossing<'tcx>> {
        if let [PlaceElem::Deref] = place.projection
            && state.refs.contains_key(&place.local)
        {
            let lent = (state.body.basic_blocks.iter())
                .flat_map(|data| &data.statements)
                .find_map(|statement| match &statement.kind {
                    StatementKind::Assign(assign)
                        if assign.0.local == place.local && assign.0.projection.is_empty() =>
                    {
                        match &assign.1 {
                            Rvalue::Ref(_, BorrowKind::Mut { .. }, lent) => Some(*lent),
                            _ => None,
                        }
                    }
                    _ => None,
                })?;
            return self.boxed_field(state, lent.as_ref());
        }
        let (base, PlaceElem::Field(field, _)) = place.last_projection()? else {
            return None;
        };
        let base = base.ty(state.body, self.tcx);
        self.field_crossing(base.ty, base.variant_index.unwrap_or(VariantIdx::ZERO), field)
    }

    fn project_mir(
        &mut self,
        state: &mut State<'_, 'tcx>,
        base: Expr,
        ty: mir::PlaceTy<'tcx>,
        elem: PlaceElem<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        Ok(match elem {
            // A reference is what it refers to (ADR 0023), and so are a box
            // and a pointer, a `static mut`'s.
            // A raw pointer's place, a handle's `value` (ADR 0407).
            PlaceElem::Deref if self.is_handle_pointer(ty.ty) => self.pointee_place(base),
            // A box that holds its value apart, its `value` (#2717).
            PlaceElem::Deref if self.boxed_apart(ty.ty).is_some() => self.boxed_value(base),
            PlaceElem::Deref if ty.ty.is_ref() || ty.ty.is_box() || ty.ty.is_raw_ptr() => base,
            // JS's props have no `rest`: what's left of them is taken apart
            // from the rest, `{ href, ...rest }` (ADR 0195).
            PlaceElem::Field(_, field_ty) if bindings::is_rest(self.tcx, field_ty) => {
                // Bound by a pattern other than a `let`'s, a `match`'s.
                return Err(self.unsupported(
                    span,
                    match state.binding_var {
                        true => {
                            "a `Rest` of props taken apart here: take them apart where they're given, `fn f(Props { a, rest }: Props)`"
                        }
                        false => "reading a `Rest` of props: take it apart from them, `LinkProps { href, rest }: LinkProps`",
                    },
                ));
            }
            PlaceElem::Field(field, _) => self.mir_field(base, ty, field, span)?,
            PlaceElem::Downcast(..) | PlaceElem::OpaqueCast(_) => base,
            PlaceElem::Index(local) => {
                let index = self.read_local(state, local, out)?;
                Expr::index(base, index)
            }
            PlaceElem::ConstantIndex {
                offset,
                from_end: false,
                ..
            } => Expr::index(base, Expr::int(offset.into())),
            // Counted from the end, a slice pattern's suffix:
            // `xs[xs.length - 1]`, or of an array, its index.
            PlaceElem::ConstantIndex {
                offset, from_end: true, ..
            } if base.reads_same() => {
                let index = match self.array_length(ty.ty) {
                    Some(n) => Expr::int(n - i128::from(offset)),
                    None => Expr::bin(Op::Sub, Expr::member(base.clone(), "length"), Expr::int(offset.into())),
                };
                Expr::index(base, index)
            }
            // A slice pattern's rest, `xs.slice(1, xs.length - 1)`: a copy, as
            // `&v[a..b]` is (ADR 0063); a `&mut` to it is a view (`rest_view`).
            PlaceElem::Subslice { from, to, from_end } if base.reads_same() => {
                let mut range = self.subslice_range(&base, ty.ty, (from, to, from_end)).into_iter();
                let start = range.next().expect("a start");
                self.slice_part(base, start, range.next())
            }
            // Of an array made here, `let [_, x @ .., _] = [a, b, c, d]`: it held
            // first, then read so.
            PlaceElem::ConstantIndex { from_end: true, .. } | PlaceElem::Subslice { .. } => {
                self.flush(state, out)?;
                let held = self.spill(Role::Items, base, out);
                return self.project_mir(state, held, ty, elem, span, out);
            }
            // 1.100's, of the unstable `Reborrow` traits alone, which no
            // stable crate reaches (#1653).
            PlaceElem::PhantomDeref => {
                return Err(self.unsupported(span, "a `Reborrow` type's phantom dereference (#1653)"));
            }
            _ => return Err(self.unsupported(span, "this place, from its MIR")),
        })
    }

    /// Where a slice pattern's rest, `from..` and `to` short of the end,
    /// starts and ends in `base`, its slice of `ty`: `[1, xs.length - 1]`, or
    /// `[1]` to its end. `base` is read twice, so it reads the same.
    fn subslice_range(&self, base: &Expr, ty: Ty<'tcx>, (from, to, from_end): (u64, u64, bool)) -> Vec<Expr> {
        let mut range = vec![Expr::int(from.into())];
        match (from_end, self.array_length(ty)) {
            (true, _) if to == 0 => {}
            (true, Some(n)) => range.push(Expr::int(n - i128::from(to))),
            (true, None) => range.push(Expr::bin(
                Op::Sub,
                Expr::member(base.clone(), "length"),
                Expr::int(to.into()),
            )),
            (false, _) => range.push(Expr::int(to.into())),
        }
        range
    }

    /// A `&mut` to a slice pattern's rest, `ref mut rest @ ..`: a view of
    /// those items, `$view(xs, 1)`, as `&mut xs[1..]` is (ADR 0335). Of a
    /// rest of a rest, which no pattern makes, `None`.
    pub(super) fn rest_view(
        &mut self,
        state: &mut State<'_, 'tcx>,
        place: Place<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Option<Expr>> {
        let Some((&PlaceElem::Subslice { from, to, from_end }, prefix)) = place.projection.split_last() else {
            return Ok(None);
        };
        if prefix.iter().any(|elem| matches!(elem, PlaceElem::Subslice { .. })) {
            return Ok(None);
        }
        let of = Place {
            local: place.local,
            projection: self.tcx.mk_place_elems(prefix),
        };
        let ty = of.ty(&state.body.local_decls, self.tcx).ty;
        let items = self.mir_place(state, of, span, out)?;
        let items = match items.reads_same() {
            true => items,
            false => self.spill(Role::Items, items, out),
        };
        let mut list = vec![items.clone()];
        list.extend(self.subslice_range(&items, ty, (from, to, from_end)));
        Ok(Some(self.view_call("$view", list)))
    }

    /// An array type's length, rustc's.
    fn array_length(&self, ty: Ty<'tcx>) -> Option<i128> {
        match ty.kind() {
            ty::Array(_, len) => len.try_to_target_usize(self.tcx).map(i128::from),
            _ => None,
        }
    }

    /// A field: of a struct or a tuple by its shape, of a variant as its
    /// enum holds it, and of what's the value it holds, itself.
    fn mir_field(&mut self, base: Expr, ty: mir::PlaceTy<'tcx>, field: FieldIdx, span: Span) -> R<Expr> {
        let i = field.as_usize();
        if let ty::Closure(..) = ty.ty.kind() {
            return Err(self.unsupported(span, "a closure's field read outside it, from its MIR"));
        }
        if self.field_is_its_base(ty) {
            return Ok(base);
        }
        match (ty.ty.kind(), ty.variant_index) {
            (ty::Adt(adt, _), Some(variant)) if adt.is_enum() => Ok(self.field_of_variant(base, ty.ty, variant, field)),
            // A union's, what it holds there (ADR 0406).
            (ty::Adt(adt, _), _) if adt.is_union() => self.union_read(base, ty.ty, field, span),
            // A box is the value it holds, which has no `Unique` to read: an
            // optimized body's pointer to it is read as the box where it's
            // made just before its one read (`boxes_read_as_values`); another
            // is refused (#378).
            (ty::Adt(adt, _), _) if adt.is_box() => {
                Err(self.unsupported(span, "a box's pointer, from its optimized MIR"))
            }
            (ty::Tuple(_) | ty::Adt(..), _) => Ok(self.project(base, ty.ty, i)),
            _ => Err(self.unsupported(span, "this field, from its MIR")),
        }
    }

    /// Whether a field of a place of type `ty` is the place's own JS value,
    /// which holds it where its type lays it out (#1114): a type's that's the
    /// value it holds (`transparent`); an `Option`'s payload, but one boxed
    /// (ADR 0051); an untagged enum's variant's (ADR 0214); and a write's
    /// result's `Err`'s, its error itself (ADRs 0187, 0462).
    pub(super) fn field_is_its_base(&self, ty: mir::PlaceTy<'tcx>) -> bool {
        if self.transparent(ty.ty).is_some() {
            return true;
        }
        let (ty::Adt(adt, _), Some(variant)) = (ty.ty.kind(), ty.variant_index) else {
            return false;
        };
        if !adt.is_enum() {
            return false;
        }
        if self.tcx.is_lang_item(adt.did(), LangItem::Option) {
            let inner = self.option_of(ty.ty).expect("an `Option`");
            return !self.boxed_payload(inner);
        }
        // A variant that's the one value it holds, an untagged enum's or a
        // discriminated union's `otherwise`, `variant_is_payload`'s (#2396).
        self.variant_is_payload(*adt, adt.variant(variant)) || self.is_write_result(ty.ty) && variant.as_u32() != 0
    }

    /// Whether field `a` of variant `va` of `ty`, an enum, and field `b` of
    /// variant `vb` are one JS place of a value of it, as `mir_field` reads
    /// them: a tagged enum's fields of one key, `Circle { r }`'s and
    /// `Square { r }`'s `shape.r`, a flattened state's `chunk.value`, of one
    /// type and stored alike, no cell's. An `Option`'s, a write's result's,
    /// an untagged enum's and an `otherwise`'s aren't, each variant's payload
    /// its own (rd430, #2396).
    pub(super) fn one_variant_place(
        &self,
        ty: Ty<'tcx>,
        (va, a): (VariantIdx, FieldIdx),
        (vb, b): (VariantIdx, FieldIdx),
    ) -> bool {
        let ty::Adt(adt, args) = ty.kind() else {
            return false;
        };
        if !adt.is_enum()
            || self.transparent(ty).is_some()
            || self.tcx.is_lang_item(adt.did(), LangItem::Option)
            || self.variant_is_payload(*adt, adt.variant(va))
            || self.variant_is_payload(*adt, adt.variant(vb))
            || self.is_write_result(ty)
        {
            return false;
        }
        let (variant_a, variant_b) = (adt.variant(va), adt.variant(vb));
        let (field_a, field_b) = (&variant_a.fields[a], &variant_b.fields[b]);
        let (ty_a, ty_b) = (self.field_ty(field_a, args), self.field_ty(field_b, args));
        ty_a == ty_b
            && self.property_cell(Some(field_a), ty_a).is_none()
            && self.property_cell(Some(field_b), ty_b).is_none()
            && variant_field(self.tcx, variant_a, a.as_usize()) == variant_field(self.tcx, variant_b, b.as_usize())
            && rust_js_lower::representation::none_form(
                self.tcx,
                rust_js_lower::representation::NonePlace::Field(field_a, None),
            )
            .stores_null()
                == rust_js_lower::representation::none_form(
                    self.tcx,
                    rust_js_lower::representation::NonePlace::Field(field_b, None),
                )
                .stores_null()
            && bindings::is_optional(self.tcx, field_a) == bindings::is_optional(self.tcx, field_b)
    }

    /// `read`, `place`'s value, of a props field with a default, what JS
    /// takes apart with it (ADR 0212): the default where it's `undefined`,
    /// `o.k === undefined ? d : o.k`, which a pattern of it writes `{ k = d }`.
    pub(super) fn with_default(&mut self, state: &State<'_, 'tcx>, place: Place<'tcx>, read: Expr, span: Span) -> Expr {
        let Some((base, PlaceElem::Field(field, _))) = place.as_ref().last_projection() else {
            return read;
        };
        let base_ty = Place::ty_from(base.local, base.projection, &state.body.local_decls, self.tcx);
        if base_ty.variant_index.is_some() || !matches!(base_ty.ty.kind(), ty::Adt(adt, _) if adt.is_struct()) {
            return read;
        }
        match self.prop_default(base_ty.ty, field.as_usize(), span) {
            Some(default) => Expr::cond(Expr::bin(js::Op::Eq, read.clone(), Expr::js_undefined()), default, read),
            None => read,
        }
    }

    /// Where each range or constant pattern of the body is, in a `match`'s
    /// arms, a `let`'s or an `if let`'s: what MIR tests with its bound or
    /// constant first, `2 <= k`, `1 == kind` of a float's `1.0`.
    pub(super) fn tested_patterns(&self) -> Vec<Span> {
        let mut ranges = Vec::new();
        let mut find = |pat: &thir::Pat<'tcx>| {
            pat.walk_always(|p| {
                if let thir::PatKind::Range(_) | thir::PatKind::Constant { .. } = p.kind {
                    ranges.push(p.span);
                }
            })
        };
        for arm in self.frame.thir.arms.iter() {
            find(&arm.pattern);
        }
        for expr in self.frame.thir.exprs.iter() {
            if let thir::ExprKind::Let { pat, .. } = &expr.kind {
                find(pat);
            }
        }
        for stmt in self.frame.thir.stmts.iter() {
            if let thir::StmtKind::Let { pattern, .. } = &stmt.kind {
                find(pattern);
            }
        }
        ranges
    }

    /// Whether `place` is its local's value, through what's the value it
    /// holds: a box's, or a `MaybeUninit`'s; and, of a read, a reference's.
    pub(super) fn whole(&self, body: &mir::Body<'tcx>, place: &Place<'tcx>) -> bool {
        self.through_values(body, place, false)
    }

    /// Whether `place` is reached through a reference its local holds as
    /// its value: `*r` of a `&T`, and `**b` of a `Box<&T>`, a box being the
    /// value it holds (ADR 0023), so writing `*b = other` moves it, as
    /// `r = other` does (#980).
    pub(super) fn through_local_reference(&self, body: &mir::Body<'tcx>, place: &Place<'tcx>) -> bool {
        let mut ty = body.local_decls[place.local].ty;
        for elem in place.projection {
            match self.through_own_box(elem, ty) {
                _ if elem == PlaceElem::Deref && ty.is_ref() => return true,
                Some(held) => ty = held,
                None => return false,
            }
        }
        false
    }

    pub(super) fn through_values(&self, body: &mir::Body<'tcx>, place: &Place<'tcx>, read: bool) -> bool {
        let mut ty = mir::PlaceTy::from_ty(body.local_decls[place.local].ty);
        for elem in place.projection {
            let through = match elem {
                // Not through a `&mut` to a cell, a box's or a handle's `value`.
                PlaceElem::Deref => {
                    self.through_own_box(elem, ty.ty).is_some()
                        || (read
                            && ty.ty.is_ref()
                            && !matches!(ty.ty.kind(), ty::Ref(_, inner, ty::Mutability::Mut) if self.mut_ref_form(*inner).is_cell()))
                }
                PlaceElem::Field(..) => self.transparent(ty.ty).is_some(),
                _ => false,
            };
            if !through {
                return false;
            }
            ty = ty.projection_ty(self.tcx, elem);
        }
        true
    }

    // ── Values ──────────────────────────────────────────────────────────
}

impl<'mcx, 'a, 'tcx> MirCx<'mcx, 'a, 'tcx> {
    /// `made`, a `&mut dyn` made of `operand`, a `&mut` of type `from` to a
    /// place JS can't share, a number's, made once of that place, `&mut s.n`:
    /// in a crate that asks an address, the pair given the place's handle,
    /// `$withPlace(pair, $ptr(s, "n", 4))`, which a pointer through it is,
    /// never a handle on the pair's own `value` (#1519).
    pub(super) fn dyn_with_place(
        &mut self,
        state: &mut State<'_, 'tcx>,
        operand: &Operand<'tcx>,
        from: Ty<'tcx>,
        made: Expr,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        let ty::Ref(_, pointee, ty::Mutability::Mut) = *from.kind() else {
            return Ok(made);
        };
        if !self.krate.stored_places.asks() || !self.mut_ref_form(pointee).is_cell() {
            return Ok(made);
        }
        let Some(mut place) = (operand.place().and_then(|place| place.as_local()))
            .and_then(|local| rust_js_lower::pointers::made_once_of(state.body, local))
        else {
            return Ok(made);
        };
        // Through each reborrow, `&mut *r` of `r = &mut s.n`, to the place.
        while let [PlaceElem::Deref] = place.projection.as_slice()
            && let Some(of) = rust_js_lower::pointers::made_once_of(state.body, place.local)
        {
            place = of;
        }
        // A place reached through a reference no borrow here made, what
        // `get_mut()` gave: no place JS names, so the pair as it is, whose
        // `value` a pointer through is refused where it runs (#1527).
        if !rust_js_lower::pointers::within_items(self.tcx, state.body, &place) {
            return Ok(made);
        }
        let target = self.mir_place(state, place, span, out)?;
        // A variable JS holds as it is, a whole local the `&mut dyn` is made
        // of, `fmt::write(&mut s, ..)`'s `String` or `run(&mut b)`'s `Box`: no
        // place a pointer is to, so the pair as it is, as of a place no borrow
        // here made, which the crate alone gives (#1893).
        if matches!(target.kind, js::ExprKind::Var(_)) {
            return Ok(made);
        }
        let offset = self.field_offset(place, &state.body.local_decls);
        let handle = self.pointer_to(target, pointee, offset, span)?;
        Ok(Expr::call_helper("$withPlace", vec![made, handle]))
    }
}
