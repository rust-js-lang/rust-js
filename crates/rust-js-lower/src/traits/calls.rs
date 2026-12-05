//! A call of a trait's method: the dictionaries it's given, an operator's,
//! and a generic impl's constant.

use super::*;
use crate::generic_facts::{Arguments, RefHeld, made_before};
use crate::temporary_names::{Role, declared};

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// A type whose `Borrow` is the crate's that std's function would take
    /// as the value itself, for what it borrows as (ADR 0167): not the
    /// crate's own `borrow()` or `borrow_mut()`, which is the crate's.
    fn borrowed_by_user(&self, def_id: DefId, generic_args: ty::GenericArgsRef<'tcx>) -> R<Option<Ty<'tcx>>> {
        let crates = self
            .resolve_instance(def_id, generic_args)?
            .is_some_and(|instance| self.runs_rust_instance(instance));
        Ok(match self.is_rust_fn(def_id) || crates {
            true => None,
            false => self.recognition().borrowed_by_user(def_id, generic_args),
        })
    }

    /// A hash map's or set's key a call finds by another type, what the
    /// key's `Borrow` gives, of one that finds its keys by their own `Hash`
    /// and `Eq` (ADR 1120), whose `hash` and `eq` are the key's: the key, and
    /// that type. Not where the key is in JS that type's very value
    /// (`borrowed_is_the_key`), an `Rc` nothing counts', whose lookup is the
    /// table's own (#1288).
    fn hashed_key_borrowed(
        &self,
        def_id: DefId,
        generic_args: ty::GenericArgsRef<'tcx>,
    ) -> Option<(Ty<'tcx>, Ty<'tcx>)> {
        let imp = self.tcx.inherent_impl_of_assoc(def_id)?;
        let map = self
            .tcx
            .type_of(imp)
            .instantiate(self.tcx, generic_args)
            .skip_normalization();
        if !self.is_map(map) || self.is_sorted(map) {
            return None;
        }
        let borrow = std_item(self.tcx, StdItem::Borrow);
        let clauses = self.tcx.clauses_of(def_id).instantiate(self.tcx, generic_args).clauses;
        clauses
            .into_iter()
            .filter_map(|clause| clause.skip_normalization().as_trait_clause())
            .map(|clause| {
                self.tcx
                    .erase_and_anonymize_regions(self.tcx.instantiate_bound_regions_with_erased(clause).trait_ref)
            })
            .filter(|tr| tr.def_id == borrow)
            .map(|tr| (tr.self_ty(), tr.args.type_at(1)))
            .find(|&(key, by)| self.found_by_hash(key) && !self.borrowed_is_the_key(key, by))
    }

    /// `value`, of type `ty`, the crate's own `IntoIterator` taken as any
    /// by what iterates it as JS does, as `$ownIntoIter(() => its
    /// into_iter)`: its own `into_iter`, made where what takes it asks it,
    /// where Rust calls `into_iter`, as a zip or a chain is made, an extend
    /// starts or generic code calls it (ADR 1171, #1940). The one maker,
    /// asked by `iterable_items` of what std's recognizers and the crate's
    /// or a library's generic code are given (`given_iterators`); `None`
    /// of another type.
    pub(crate) fn own_into_iter_of(&mut self, value: Expr, ty: Ty<'tcx>, span: Span) -> R<Option<Expr>> {
        let Some((into_iter, args)) = self.user_into_iter(ty) else {
            return Ok(None);
        };
        let into_ty = self.tcx.instantiate_bound_regions_with_erased(
            self.tcx
                .fn_sig(into_iter)
                .instantiate(self.tcx, args)
                .skip_normalization(),
        );
        let into_ty = (self.tcx)
            .try_normalize_erasing_regions(self.typing_env, ty::Unnormalized::new_wip(into_ty.output()))
            .unwrap_or(into_ty.output());
        // Its impl's `into_iter`, given the value as it is: the call itself,
        // not one that gives it as an `IntoIterator` again.
        let instance = (self.resolve_instance(into_iter, args)?)
            .ok_or_else(|| self.unsupported(span, &format!("the `IntoIterator` of a `{ty}`")))?;
        let mut values = vec![value];
        let mut crossed = Vec::new();
        self.crossing_into(
            (instance.def_id(), instance.args),
            &mut values,
            Arguments::Raw,
            span,
            &mut crossed,
        )?;
        values.extend(self.evidence_args(instance.def_id(), instance.args, span)?);
        let made = made_before(crossed, self.crate_called(instance.def_id(), values));
        let made = self.as_js_iterator(made, into_ty, span)?;
        let make = vec![rust_js_program::js::StmtKind::Return(Some(made)).at(self.js_span(span))];
        Ok(Some(Expr::call_helper(
            "$ownIntoIter",
            vec![Expr::arrow(Vec::new(), make)],
        )))
    }

    /// What's refused of a call of `def_id`: a type taken as what its own
    /// `Borrow` gives (ADR 0167), and a `&mut &mut` of an object given to
    /// generic code (ADR 0454).
    pub fn check_call_takes(&self, def_id: DefId, generic_args: ty::GenericArgsRef<'tcx>, span: Span) -> R<()> {
        if let Some(ty) = self.borrowed_by_user(def_id, generic_args)? {
            let path = self.tcx.def_path_str(def_id);
            return Err(self.unsupported(span, &format!("`{path}` of a `{ty}` as what its own `Borrow` gives")));
        }
        if let Some((key, by)) = self.hashed_key_borrowed(def_id, generic_args) {
            let path = self.tcx.def_path_str(def_id);
            let what = format!(
                "`{path}` of a `{key}` key by a `{by}`, what its `Borrow` gives, where the map finds its keys by their own `Hash` and `Eq` and the key isn't that value in JS, a counted `Rc`'s `{{ value, strong }}` (#1433)"
            );
            return Err(self.unsupported(span, &what));
        }
        // A `&mut` of a `&mut` of an object for a type parameter of the
        // crate's: generic code's each `&mut` is a box (ADR 0454), where
        // the caller's `&mut` of an object is the object, adapted one level
        // only, `Form::Box`'s, so it would be a box short (#167).
        let crate_call = self.is_rust_fn(def_id)
            || self
                .tcx
                .trait_of_assoc(def_id)
                .is_some_and(|tr| self.krate.foreign.compiled_by_rust_js(tr));
        if crate_call
            && let Some(ty) = generic_args.types().find(|&ty| {
                matches!(ty.kind(), ty::Ref(_, inner, ty::Mutability::Mut)
                    if matches!(inner.kind(), ty::Ref(_, object, ty::Mutability::Mut) if self.is_object(*object)))
            })
        {
            return Err(self.unconverted(
                span,
                crate::refusal::Crossing::HeldBoxArgument,
                &format!("a `{ty}`, a `&mut` of a `&mut` of an object, given to generic code (#1632)"),
            ));
        }
        Ok(())
    }

    pub fn evidence_args(&mut self, id: DefId, args: ty::GenericArgsRef<'tcx>, span: Span) -> R<Vec<Expr>> {
        let location = self.caller_location(span);
        self.evidence_args_with(id, args, location, span)
    }

    /// `evidence_args`, `location` the one it's given where it takes one: its
    /// caller's, or, called by a shim of it, a function pointer or a
    /// dictionary's entry, its definition's, as rustc's shim gives it (ADR
    /// 0427).
    pub(crate) fn evidence_args_with(
        &mut self,
        id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        location: Expr,
        span: Span,
    ) -> R<Vec<Expr>> {
        self.evidence_args_given(id, args, location, GivenEvidence::default(), span)
    }

    /// `evidence_args_with`, of the bounds `given` names, the dictionary it
    /// gives for each: one made where it's called, as what a JS iterator's
    /// `tryFold` folds into is `$tryOf(broke)` (ADR 0913); and of the type
    /// parameters `dropped` names by index, the drop it gives, a compiled
    /// fold's `B`'s, the runtime fold's `unwind` (#424).
    pub(crate) fn evidence_args_given(
        &mut self,
        id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        location: Expr,
        GivenEvidence {
            bounds: given,
            drops: dropped,
            facts: given_facts,
        }: GivenEvidence<'_, 'tcx>,
        span: Span,
    ) -> R<Vec<Expr>> {
        self.check_drops_given(id, args, span)?;
        if let Some(held) = self.dyn_in_generic_cell(id, args) {
            let what = format!("a cell of a `{held}` given to generic code as a cell of a type parameter");
            return Err(self.unconverted(span, crate::refusal::Crossing::DynCellArgument, &what));
        }
        // Each of `evidence_slots`', of what this call gives for it: its
        // location; a const's value; a bound's dictionary; a fact of the
        // type given, a library's as its manifest says (ADR 0145); a drop
        // function, a type's with nothing to drop none, left out at the end
        // (ADR 0098), or, of one that takes only the drops it uses, each an
        // argument the pipeline keeps or leaves out (ADR 0300).
        let takes_used = self.krate.takes_used_drops.contains(id);
        let (mut values, mut drops) = (Vec::new(), Vec::new());
        // Each value's default, a std body's dictionary's (ADR 0995).
        let mut defaults = Vec::new();
        let mut location = Some(location);
        for slot in self.evidence_slots(id, Scope::Whole) {
            match slot {
                Slot::Location => values.extend(location.take()),
                Slot::Const(index) => values.push(self.const_arg(args.const_at(index as usize), span)?),
                Slot::Bound(declared) => {
                    let bound = ty::EarlyBinder::bind(self.tcx, declared)
                        .instantiate(self.tcx, args)
                        .skip_normalization();
                    let erased = self.tcx.erase_and_anonymize_regions(bound);
                    let crossing = (id, declared.self_ty(), bound.self_ty());
                    // A write's result its impl's method gives where this
                    // bound, as generic code declares it, `W: Is<T>`, holds
                    // a value (#2559).
                    if let Some((impl_id, _)) = evidence_impl(self.tcx, self.typing_env, bound) {
                        self.refuse_valued_entry(impl_id, declared, span)?;
                    }
                    // A type parameter bound by `IntoIterator` given a `&C`
                    // or a `&mut C`, `zip`'s `U`, held as it is, never in a
                    // box (ADR 0976), as `ref_held` says; not one another
                    // bound names, `impl Is<I>`'s, whose value arrives as
                    // that one's, its dictionary a type parameter's given
                    // the type (`ref_held_by_a_parameter`, #966).
                    let as_it_is = matches!(*declared.self_ty().kind(), ty::Param(p)
                        if !crate::iterators::named_by_another_bound(self.tcx, id, p))
                        && self.ref_into_iter_of_collection(bound);
                    // std's `IntoIterator` of an iterator's `&mut I`, where
                    // generic code holds it as concrete code does, in the
                    // box a `&mut` to an object is or as it is, not as the
                    // JS iterator its caller made (`ref_held`, ADR 0061,
                    // #2336).
                    let iterator_held = (self.iterator_ref(bound))
                        .then(|| self.ref_held(crossing))
                        .filter(|&held| held != RefHeld::Stepped);
                    // An extension's of a `T::IntoIter` generic code holds as a
                    // JS iterator (ADR 0480), of the crate's iterator this call
                    // gives made one (`made_into_iter_of`, #1604): the JS
                    // iterator's.
                    let made = crate::recognition::is_iterator_extension(self.tcx, declared.def_id)
                        .then(|| self.made_into_iter_of(id, args, declared.self_ty()))
                        .flatten();
                    // The same bound however it's spelled, `B: Extend<Self::Item>`
                    // of an impl's and `B: Extend<u32>` of its caller's (#2421).
                    let normalized = |tr: ty::TraitRef<'tcx>| {
                        let tr = self.tcx.erase_and_anonymize_regions(tr);
                        (self
                            .tcx
                            .try_normalize_erasing_regions(self.typing_env, ty::Unnormalized::new_wip(tr)))
                        .unwrap_or(tr)
                    };
                    let wanted = normalized(bound);
                    match given.iter().find(|(of, _)| {
                        self.tcx.erase_and_anonymize_regions(*of) == erased || normalized(*of) == wanted
                    }) {
                        Some((_, dictionary)) => values.push(dictionary.clone()),
                        None if let Some(made) = made => {
                            values.push(self.made_iterator_extension_dictionary(bound.def_id, made))
                        }
                        None if as_it_is => {
                            values.push(self.ref_into_iter_dictionary(bound, self.ref_held(crossing), span)?)
                        }
                        None if let Some(held) = iterator_held => {
                            let made = self.ref_into_iter_dictionary(bound, held, span)?;
                            values.push(self.kept(bound, made))
                        }
                        // This function's own, of a `&mut` it holds as it
                        // is, a `C: Iterator`'s, given where its callee holds
                        // it in its box (#2336).
                        None if self.mut_ref_in_box(bound, crossing)
                            && let Some(own) = self.evidence_for(bound) =>
                        {
                            values.push(self.mut_ref_through_box(bound, own))
                        }
                        // Of a type generic code holds in a place of its
                        // own, its entries read the place (#2255); of one
                        // whose entries give back a function generic code
                        // calls, read through (#2706).
                        None => {
                            let made = match self.placed_dictionary(id, (declared, bound), span)? {
                                Some(placed) => placed,
                                None => self.dictionary(bound, span)?,
                            };
                            values.push(self.dictionary_given_back(id, args, declared, made, span)?);
                        }
                    }
                    defaults.resize(values.len() - 1, None);
                    defaults.push(self.default_dictionary(id, declared.def_id));
                }
                Slot::Fact(index, fact) => {
                    let of = self.drop_slot_of(id, index, args);
                    // Of a `dyn`, generic code over a `T: ?Sized` resolves a
                    // blanket impl's method where rustc calls the `dyn`'s
                    // own, its value's type's (ADR 0145): refused, as its
                    // answer would be another's.
                    if matches!(of.kind(), ty::Dynamic(..)) {
                        return Err(self.unconverted(
                            span,
                            crate::refusal::Crossing::FactArgument,
                            &format!("a type's fact of `{of}` given to generic code"),
                        ));
                    }
                    // A built slot's layout no collect reads here, none (#737).
                    if !self.gives_slot(id, index, args) {
                        values.push(Expr::js_undefined());
                        continue;
                    }
                    // Of a value the body steps as a JS iterator, which reads
                    // nothing by index, its random access is the form's,
                    // `false` (`stepped_as_a_js_iterator`, #2434).
                    if matches!(fact, TypeFact::RandomAccess | TypeFact::RandomAccessNoCoerce)
                        && self.stepped_as_a_js_iterator((id, args, index), of)
                    {
                        values.push(Expr::bool(false));
                        continue;
                    }
                    // One the caller gives of the same type, however it's
                    // spelled, an own provided method's entry's (#2430).
                    let normalized = |ty: Ty<'tcx>| {
                        let ty = self.tcx.erase_and_anonymize_regions(ty);
                        (self
                            .tcx
                            .try_normalize_erasing_regions(self.typing_env, ty::Unnormalized::new_wip(ty)))
                        .unwrap_or(ty)
                    };
                    let wanted = normalized(of);
                    if let Some((_, _, given)) = given_facts
                        .iter()
                        .find(|(given, asked, _)| *asked == fact && normalized(*given) == wanted)
                    {
                        values.push(given.clone());
                        continue;
                    }
                    values.push(self.type_fact_value(of, fact, span)?);
                }
                Slot::Drop(index) if let Some((_, drop)) = dropped.iter().find(|(at, _)| *at == index) => {
                    drops.push(Some(drop.clone()));
                }
                Slot::Drop(index) => {
                    let ty = self.drop_slot_of(id, index, args);
                    let iterated = self.iterated_slot(id, index, args, ty);
                    drops.push(match takes_used {
                        true => Some(self.drop_argument(id, index, (ty, iterated), span)?),
                        false => self.held_drop_function(ty, iterated, span)?,
                    });
                }
            }
        }
        // Of none dropped after them, the dictionaries at the end the callee
        // takes where it's given none, left out (ADR 0995).
        defaults.resize(values.len(), None);
        if drops.iter().all(Option::is_none) {
            while let Some(last) = values.last()
                && let Some(Some(default)) = defaults.get(values.len() - 1)
                && is_plain_dictionary(last, *default)
            {
                values.pop();
            }
        }
        Ok(Expr::optional_args(values, drops))
    }

    /// What `id` asks of its type parameters, `TSize` and `KMap`, by their
    /// index: the crate's, or a library's as its manifest says (ADR 0145).
    /// The type parameters `id` takes a drop function of, by index: a
    /// library's as its manifest says, the crate's own as found (ADR 0098).
    pub(crate) fn drops_taken(&self, id: DefId) -> Vec<u32> {
        match self.krate.foreign.item(id) {
            Some(item) if !self.compiled_here(id) => item.calling.drop_params(),
            _ => self.krate.drop_params.get(&id).cloned().unwrap_or_default(),
        }
    }

    /// Whether `id` is compiled with this crate: its own, a std body
    /// compiled with it (ADR 0561), or a library's it compiles itself (ADR
    /// 0914), whose facts are this compile's.
    fn compiled_here(&self, id: DefId) -> bool {
        id.is_local()
            || self.krate.foreign.is_instance(id)
            || crate::recognition::compiled_std_body(self.tcx, id) && self.krate.fns.contains_key(&id)
            // An impl whose dictionary this build makes of the methods it
            // compiles, `Zip`'s `Debug` of `@rust-js/std`'s build: what they
            // ask of its parameters is this build's, never the contract its
            // previous build wrote (#2252).
            || (matches!(self.tcx.def_kind(id), rustc_hir::def::DefKind::Impl { .. })
                && (self.tcx.associated_item_def_ids(id).iter()).any(|&item| {
                    matches!(self.tcx.def_kind(item), rustc_hir::def::DefKind::AssocFn) && self.compiled_here(item)
                }))
    }

    /// `tr`'s impl, where it's a library's whose dictionary its JS exports.
    pub(crate) fn exported_impl(&self, tr: ty::TraitRef<'tcx>) -> Option<DefId> {
        match crate::traits::select(self.tcx, self.typing_env, self.tcx.erase_and_anonymize_regions(tr)) {
            Ok(ImplSource::UserDefined(imp)) if self.krate.foreign.item(imp.impl_def_id).is_some() => {
                Some(imp.impl_def_id)
            }
            _ => None,
        }
    }

    pub(crate) fn facts_asked(&self, id: DefId) -> Vec<(u32, TypeFact)> {
        // A std body compiled with this crate asks as the crate's own do
        // (ADR 0561).
        match self.compiled_here(id) {
            true => self.krate.type_facts.get(&id).cloned().unwrap_or_default(),
            false => super::foreign_facts(self.tcx, self.krate.foreign, id),
        }
    }

    /// Select user code before std intrinsics, so custom implementations win.
    /// A trait method call, or `None` if it isn't one rust-js dispatches.
    /// `out` gets what must run first, like a receiver computed once.
    /// Are an operator's types, `tr`'s, each a number or a `bool`: JS's own
    /// operator's (ADR 0108)?
    pub(super) fn primitive_operands(&self, tr: ty::TraitRef<'tcx>) -> bool {
        tr.args
            .types()
            .all(|t| crate::representation::Num::of(t.peel_refs()).is_some() || t.peel_refs().is_bool())
    }

    /// `a + b`, or `-a` where `b` is `None`, of `tr`'s numbers, as a number's
    /// `+` is (ADR 0108): a shift's amount of its own type, `Shl<u64>` of a `u32`.
    pub(super) fn number_operator(
        &mut self,
        op: Result<BinOp, UnOp>,
        a: Expr,
        b: Option<Expr>,
        tr: ty::TraitRef<'tcx>,
        at: Expr,
        span: Span,
    ) -> R<Expr> {
        // std's impl tracks its caller: where its panic is raised is what a
        // dictionary's entry is given, generic code's caller's (#2324).
        Expr::raised_at(at, || self.number_operator_at(op, a, b, tr, span))
    }

    /// `number_operator`'s, where its panics are raised given.
    fn number_operator_at(
        &mut self,
        op: Result<BinOp, UnOp>,
        a: Expr,
        b: Option<Expr>,
        tr: ty::TraitRef<'tcx>,
        span: Span,
    ) -> R<Expr> {
        let ty = tr.self_ty().peel_refs();
        match op {
            Ok(op) => {
                let b = crate::std_types::number::shift_amount_of(op, b.expect("two operands"), ty, tr.args.type_at(1));
                self.binary(op, a, b, None, ty, span)
            }
            Err(op) => self.unary(op, a, ty, span),
        }
    }

    /// A generic impl's constant of its parameters (ADR 0176): its initializer,
    /// `() => [TConstZero.ZERO]`, lowered in its dictionary, which has the
    /// impl's evidence.
    /// The impl's own, `id`, or the trait's default.
    pub(super) fn impl_const_getter(&mut self, id: DefId, span: Span) -> R<Expr> {
        let body = (self.krate.closures.get(&id).copied())
            .ok_or_else(|| self.unsupported(span, "a generic impl's constant of its parameters"))?;
        let nested = crate::Nested::Closure {
            names: self.names.borrow().clone(),
        };
        // From its MIR (ADR 0364), its value given back.
        let mut stmts = Vec::new();
        let (_, hoisted) = self.lowered_in(body, id, nested, |cx| match &body.mir {
            Some(mir) => cx.mir_hooks().mir_signature(cx, body, mir, &mut stmts),
            None => Err(cx.unsupported(span, "this constant, without its MIR")),
        })?;
        stmts.splice(0..0, hoisted);
        Ok(Expr::arrow(Vec::new(), stmts))
    }

    /// An operator trait's dictionary entry: its method, `add`, after its
    /// `Output`.
    pub(super) fn operator_entry(&self, trait_id: DefId) -> String {
        let method = self
            .tcx
            .associated_items(trait_id)
            .in_definition_order()
            .find(|item| item.is_fn())
            .expect("an operator trait has a method");
        bindings::fn_name(self.tcx, method.def_id)
    }

    /// Where std's operator entry of `tr` raises its panic: of a method that
    /// takes its caller's location (`std_raises_at_caller`), the location it's
    /// given, its parameter after `params`, as each call through a dictionary
    /// gives it (ADR 0427, #2324); of another, nowhere, `undefined`.
    pub(super) fn entry_location(&self, tr: ty::TraitRef<'tcx>, params: &mut Vec<js::Pattern>) -> Expr {
        let method = (self.tcx.associated_items(tr.def_id).in_definition_order())
            .find(|item| item.is_fn())
            .expect("an operator trait has a method");
        match self.entry_takes_location(method.def_id, tr.args) {
            true => {
                let location = self.fresh(Role::Location);
                params.push(location.clone().into());
                Expr::var(&location)
            }
            false => Expr::js_undefined(),
        }
    }

    /// Told of a `==` whether its two `Option`s' `None` MIR says is the
    /// same one alone (`same_none`, `eq_value`); `false` where no call of
    /// MIR's is asked.
    pub fn trait_call(
        &mut self,
        id: DefId,
        generic_args: ty::GenericArgsRef<'tcx>,
        values: Vec<Expr>,
        same_none: bool,
        span: Span,
        out: &mut Vec<js::Stmt>,
    ) -> R<Option<Expr>> {
        let Some(trait_id) = self.tcx.trait_of_assoc(id) else {
            return Ok(None);
        };
        if self.tcx.fn_trait_kind_from_def_id(trait_id).is_some() {
            return Ok(None);
        }
        // A method of a trait of classes, each class's prototype's: called
        // on its value, `root.render(children)` (rd283).
        if crate::classes::is_class_trait(self.tcx, trait_id) {
            let mut values = values;
            if self.takes_rest(id) {
                crate::calls::spread_rest(&mut values);
            }
            let this = values.remove(0);
            let method = Expr::member(this, bindings::fn_name(self.tcx, id));
            return Ok(Some(Expr::call(method, values)));
        }
        // A method of the binding's class a class extends, its prototype's
        // where its impl writes it: called on its value, `surface.render()`
        // (rd331). One it doesn't write, a lifecycle method's default, has
        // no JS, and its call is refused where the crate's calls are.
        if crate::classes::base_class(self.tcx, trait_id).is_some() && !bindings::is_binding(self.tcx, id) {
            let mut values = values;
            let this = values.remove(0);
            let method = Expr::member(this, bindings::fn_name(self.tcx, id));
            // A getter's, its read, `dependency.type`, which runs its
            // body, as a call does (rd679).
            if crate::classes::extended_getter(self.tcx, id) {
                return Ok(Some(method.answered_by_a_getter()));
            }
            return Ok(Some(Expr::call(method, values)));
        }
        // `x.to_string()` is std's, as its `Display` shows it, or a generic
        // `T: ToString`'s dictionary's, which the string call decides: of a
        // `dyn ToString` too, which has no pair to call through.
        if Some(trait_id) == self.to_string_trait() {
            return Ok(None);
        }
        // Whether the call's types are known where it's written, as MIR's
        // recognition reads them: not a copied default's `Self::Item`.
        let known_here = !generic_args.has_non_region_param();
        // In a copied default, `Self` is the impl's type: a call on it
        // resolves to the impl's method, called directly.
        let tr = ty::TraitRef::from_assoc(self.tcx, trait_id, generic_args);
        // Rest arguments as a value read, `args.iter()` through the js
        // crate's `Deref` of them: the array itself (ADR 0851).
        if bindings::reads_rest_value(self.tcx, trait_id, tr.self_ty()) {
            return Ok(values.into_iter().next());
        }
        // A std trait's provided method compiled into `@rust-js/std` is
        // that function of a `dyn` too, given the `dyn`'s own dictionary,
        // `read_line` of a `dyn BufRead` (#1156).
        let compiled_provided = crate::recognition::compiled_instance(self.tcx, id, generic_args);
        let of_dyn = matches!(tr.self_ty().kind(), ty::Dynamic(..));
        if of_dyn && !compiled_provided && operational(self.tcx, self.krate.foreign, trait_id) {
            // A std trait's dictionary has only what it's given: `Error`'s, its
            // `source` (ADR 0141), and none of the methods std provides.
            if !self.krate.foreign.compiled_by_rust_js(trait_id)
                && self.tcx.defaultness(id).has_value()
                && !in_std_dictionary(self.tcx, id)
            {
                let what = format!("`{}` of a `{}`", self.tcx.item_name(id), tr.self_ty());
                return Err(self.unsupported(span, &what));
            }
            let (dictionary, values) = self.dyn_entry((id, generic_args), tr, values, span, out)?;
            let called = Expr::call(Expr::member(dictionary, bindings::fn_name(self.tcx, id)), values);
            return Ok(Some(self.fmt_result_value(id, generic_args, called)));
        }
        // A std trait's provided method compiled into `@rust-js/std`,
        // `Iterator::peekable`'s, called on a type parameter: the library's
        // function over `Self`, given its dictionary and drops (ADR 0185,
        // ADR 0561).
        // One an impl in reach writes itself, which a call of it may reach:
        // the dictionary's own where its impl writes one, else the trait's
        // default over `Self`, Rust's dispatch, `$provided` (#2414). Each
        // array is built by its own owner: what an entry takes
        // (`through_dictionary`'s own evidence) and what the default does
        // (`evidence_args`), after the values both take crossed alike.
        // Of `Iterator`'s, but a `dyn`'s, where it's called, on the steps
        // generic code holds (`provided_dispatches`, #2421).
        let overridden = compiled_provided
            && crate::recognition::overridden_in_reach(self.tcx, id)
            && (of_dyn || !is_std_def(self.tcx, trait_id, StdItem::Iterator));
        if overridden && (of_dyn || self.resolve_self_instance(id, generic_args)?.is_none()) {
            // Each value read twice, once a list, so one that doesn't read the
            // same goes in a `const` first: each list is names, dictionaries
            // and drops, building both runs nothing.
            let values: Vec<Expr> = values
                .into_iter()
                .map(|value| match value.reads_same() {
                    true => value,
                    false => self.spill(Role::Arg, value, out),
                })
                .collect();
            let key = bindings::fn_name(self.tcx, id);
            let (dictionary, entry) = match of_dyn {
                // A `&mut dyn`'s receiver, read for the default, which takes
                // `&mut self` as a box of the pair (ADR 0099): the pair, its
                // held value, as a `dyn`'s call takes it.
                true => {
                    let mut given = values.clone();
                    if self.param_is_box(id, 0) {
                        given[0] = Expr::held(given[0].clone());
                    }
                    self.dyn_entry((id, generic_args), tr, given, span, out)?
                }
                false => {
                    let dictionary = self.dictionary(tr, span)?;
                    (
                        dictionary,
                        self.through_dictionary(id, generic_args, values.clone(), span, out)?,
                    )
                }
            };
            let default = self.compiled_default_args((id, generic_args), values, span, out)?;
            let by_default = Expr::call(self.fn_ref(id), default);
            let called = provided_call(dictionary, key, entry, (Vec::new(), by_default));
            return Ok(Some(self.fmt_result_value(id, generic_args, called)));
        }
        if compiled_provided && !overridden && (of_dyn || self.resolve_self_instance(id, generic_args)?.is_none()) {
            let values = self.compiled_default_args((id, generic_args), values, span, out)?;
            let called = Expr::call(self.fn_ref(id), values);
            return Ok(Some(self.fmt_result_value(id, generic_args, called)));
        }
        // A std trait's method whose impl rustc leaves to the caller's
        // type, `FuseImpl::next(self)` of a `Fuse<I>`: the impl its type
        // parameter's being a `FusedIterator` picks, by the caller's fact of
        // it, `IFused`, or a `OneShot`, `UOneShot`, and where rustc knows the
        // type whole, that one alone (ADRs 0473, 0543, 0561, 0899).
        // And where rustc resolves its default, as it does a `default fn`
        // specialized on a marker, `SpecFold`'s of a zip on `TrustedLen`,
        // which a fact picks all the same (#380).
        if let Some(spec) = crate::recognition::fact_specialization(self.tcx, self.typing_env, id, generic_args)
            && self
                .resolve_self_instance(id, generic_args)?
                .is_none_or(|instance| instance.def_id() == spec.selected.0)
        {
            let (selected, impl_args) = spec.selected;
            // The method's own arguments after its impl's, as the call gives
            // them after its trait's.
            let own = &generic_args[self.tcx.generics_of(id).parent_count..];
            let args = self.tcx.mk_args_from_iter(impl_args.iter().chain(own.iter().copied()));
            let call_of = |cx: &mut Self, method: DefId| -> R<Expr> {
                let mut values = values.clone();
                values.extend(cx.evidence_args(method, args, span)?);
                Ok(Expr::call(cx.fn_ref(method), values))
            };
            // The most general's, each more specific one's where its facts
            // all hold, the most specific's tested first (ADR 0975).
            let mut called = call_of(self, selected)?;
            for (method, facts) in spec.special.iter().rev() {
                let mut tested: Option<Expr> = None;
                for &(of, fact) in facts {
                    let holds = self.type_fact_value(of, fact, span)?;
                    tested = Some(match tested {
                        Some(both) => Expr::bin(Op::And, both, holds),
                        None => holds,
                    });
                }
                let special = call_of(self, *method)?;
                called = Expr::cond(tested.expect("a fact picks it"), special, called);
            }
            return Ok(Some(self.fmt_result_value(selected, args, called)));
        }
        // `a == b` of a type equal only to itself is `===`, as of references
        // to one, not a call of its `eq` (ADR 0864, amended).
        let identity = matches!(
            self.recognition().trait_call(id, trait_id),
            Some(TraitCall::Equality { .. })
        ) && tr.args.type_at(1) == tr.self_ty()
            && self.eq_by_address(tr.self_ty());
        // A library's function the call resolves to: an impl's method, or
        // a std trait's provided method compiled into `@rust-js/std`, which
        // is a function over `Self` (ADR 0185, 0561).
        if !identity
            && let Some(instance) = self.resolve_self_instance(id, generic_args)?
            && self.runs_rust_instance(instance)
            && (self.tcx.trait_of_assoc(instance.def_id()).is_none()
                // Not an instance: a library's default its exported
                // dictionary has is called through it (`through_dictionary`).
                || self.krate.foreign.item(instance.def_id()).is_some()
                || self.krate.foreign.compiles(instance.def_id()))
        {
            let mut values = values;
            self.crossing_into(
                (instance.def_id(), instance.args),
                &mut values,
                Arguments::Formed,
                span,
                out,
            )?;
            // A compiled std consumer of `Iterator`'s, which takes no
            // dictionary of its `Self` and steps it as a JS iterator,
            // `partition`'s: given the crate's iterator as one, as generic
            // code is, a compiled adapter its `Self` with its dictionary
            // (`given_self_iterator`, ADR 0061, #2387). A provided method of
            // the trait's, over `Self`: never an impl's own, `Bytes::next`,
            // whose `Self` is std's struct it reads, given as it is (#2567).
            if crate::recognition::compiled_instance(self.tcx, instance.def_id(), instance.args)
                && self.tcx.trait_of_assoc(id) == Some(crate::recognition::std_item(self.tcx, StdItem::Iterator))
                && self.tcx.trait_of_assoc(instance.def_id()).is_some()
                && !self.given_self_iterator(instance.def_id())
                && let Some(self_ty) = instance.args.types().next()
                && let Some(receiver) = values.first_mut()
            {
                *receiver = self.as_js_iterator(receiver.clone(), self_ty, span)?;
            }
            // Its arguments in the impl's terms, a copied default's, asked of
            // the impl's drops (ADR 0495).
            values.extend(self.evidence_args(instance.def_id(), instance.args, span)?);
            let called = Expr::call(self.fn_ref(instance.def_id()), values);
            return Ok(Some(self.fmt_result_value(instance.def_id(), instance.args, called)));
        }
        // A library's impl's method its JS reaches only through the impl's
        // dictionary, which it exports, called through it as the crate's own
        // impl's is called above, before std's own of what it's recognized
        // as: `a * b` of rust_decimal's `Decimal`, `pickyOrd.max(a, b)` of an
        // own `max` (ADR 0914, amended; #1023).
        if !identity && let Some((instance, entry)) = self.dictionary_entry(id, generic_args, values.len(), span)? {
            // Given as through any dictionary, its own bounds' evidence too,
            // `Self::Item: IntoIterator`'s dictionary of a `held` (#1080).
            let values = self.through_dictionary(id, generic_args, values, span, out)?;
            let called = Expr::call(entry, values);
            return Ok(Some(self.fmt_result_value(instance.def_id(), instance.args, called)));
        }
        // What rust-js writes itself, in place: `c.clone()` of a struct is a
        // copy of it, not a dictionary's `clone` (ADR 0052).
        let known = self.recognition().trait_call(id, trait_id);
        if matches!(known, Some(TraitCall::Clone)) {
            let mut values = values;
            return Ok(Some(self.clone_value(values.remove(0), tr.self_ty(), span, out)?));
        }
        if matches!(known, Some(TraitCall::Default)) {
            return Ok(Some(self.default_value(tr.self_ty(), span)?));
        }
        // `a != b` is `!(a == b)`, as Rust requires them to agree (ADR 0053).
        if let Some(TraitCall::Equality { negate }) = known {
            let [a, b]: [Expr; 2] = values.try_into().map_err(|_| self.unsupported(span, "this `==`"))?;
            // `a != b` is `PartialEq::ne`, which may be more than `!(a == b)`:
            // an impl's own, a type parameter's dictionary's, or std's that
            // asks its parts' (#962).
            let (lhs, rhs) = (tr.self_ty(), tr.args.type_at(1));
            if negate && !identity && self.own_ne_between(lhs, rhs) {
                return Ok(Some(self.ne_values(a, b, (lhs, rhs), span, out)?));
            }
            // A hand-written `PartialEq<Rhs>` is its own `eq`, whatever `Rhs`
            // is; but not one of a type equal only to itself.
            let eq = if self.is_user_impl(tr) && !identity {
                let eq = self.tcx.associated_item_def_ids(trait_id)[0];
                self.impl_call(eq, tr.args, vec![a, b], span)?
            } else {
                // A `Cow` beside what it borrows, `cow == "a"`: what it borrows (ADR 0400).
                let (lhs, rhs) = (tr.self_ty(), tr.args.type_at(1));
                let (a, lhs) = match lhs == rhs {
                    true => (a, lhs),
                    false => self.cow_side(a, lhs),
                };
                let (b, rhs) = match tr.self_ty() == rhs {
                    true => (b, rhs),
                    false => self.cow_side(b, rhs),
                };
                // An `OsStr` beside a path compares as a path (ADR 0401).
                match self.recognition().is_path(rhs) {
                    true => self.eq_value(a, b, rhs, same_none, span, out)?,
                    false => self.eq_values(a, b, (lhs, rhs), same_none, span, out)?,
                }
            };
            return Ok(Some(if negate { Expr::unary(js::UnaryOp::Not, eq) } else { eq }));
        }
        // `a < b`, `a.cmp(&b)`, `a.max(b)` (ADR 0057). Of numbers, they're
        // std's operators and `Math.max`, as before.
        let ordering = matches!(known, Some(TraitCall::Ordering));
        if let Some(call) = self.ordering_call(id, tr, values.clone(), span, out)? {
            return Ok(Some(call));
        }
        if ordering && crate::representation::Num::of(tr.self_ty().peel_refs()).is_some() {
            return Ok(None);
        }
        // Where the types are known, `"paren".into()` and `a.add(b)` are std's,
        // written in place, as ever: a dictionary is for generic code (ADR 0108).
        // A conversion no bound gives, `VecDeque::from(v)` of a `Vec<T>`, is
        // std's impl wherever it's called, written in place too (ADR 0477).
        let conversion = [StdItem::Into, StdItem::From, StdItem::TryInto, StdItem::TryFrom]
            .into_iter()
            .any(|item| is_std_def(self.tcx, trait_id, item));
        if (crate::recognition::value_operator(self.tcx, trait_id).is_some()
            || crate::recognition::assign_operator(self.tcx, trait_id).is_some()
            || conversion)
            && (!tr.args.has_non_region_param() || (conversion && self.evidence_for(tr).is_none()))
        {
            return Ok(None);
        }
        // `v[i]` of a type known here, generic code's `Vec<T>` too, is std's,
        // written in place; a dictionary's is of a type only bounds know,
        // `&self.slice[i]` of rand's `S: Index<usize>` (#1420).
        if self.tcx.is_lang_item(trait_id, LangItem::Index) && !crate::recognition::indexes_by_dictionary(self.tcx, tr)
        {
            return Ok(None);
        }
        // Not an `IntoIterator` whose `IntoIter` is held as it is, its
        // dictionary's (ADR 0552).
        if std_written_in_place(self.tcx, trait_id, tr.self_ty(), known_here) && !self.holds_into_iter(tr.self_ty()) {
            return Ok(None);
        }
        // A std trait's dictionary has only its required methods, and those
        // provided ones it's given.
        if operational(self.tcx, self.krate.foreign, trait_id)
            && !self.krate.foreign.compiled_by_rust_js(trait_id)
            && self.tcx.defaultness(id).has_value()
            && !in_std_dictionary(self.tcx, id)
        {
            return Err(crate::refusal::refuse(
                self.tcx,
                span,
                crate::refusal::Refused::Call(id),
            ));
        }
        if operational(self.tcx, self.krate.foreign, trait_id) {
            // Of the impl's terms, in a copied default (ADR 0495).
            let dictionary = self.dictionary(tr, span)?;
            let values = self.through_dictionary(id, generic_args, values, span, out)?;
            let called = Expr::call(Expr::member(dictionary, bindings::fn_name(self.tcx, id)), values);
            // A write's, `W::write_all`, which may fail as any dictionary's
            // may: its value is what `$writeTry` caught, where it's tested
            // (ADR 0187, amended; #1398).
            return Ok(Some(self.fmt_result_value(id, generic_args, called)));
        }
        Ok(None)
    }

    /// Whether generic code's call of `Iterator`'s provided method `id` of
    /// `self_ty` dispatches, of every call MIR lowers
    /// (`mir_call_values_of`'s): recognition's `dispatched_call`.
    pub fn provided_dispatches(&self, id: DefId, self_ty: Ty<'tcx>) -> bool {
        crate::recognition::dispatched_call(self.tcx, id, self_ty)
    }

    /// Whether std's adapter `made` writes a provided method that forwards
    /// to an impl's own, `Chain<C, R>`'s `find` to `C`'s
    /// (`recognition::forwards_an_override`), so its in-place form, which
    /// forwards it as it runs, `$lazyChain`, is given its items' drop
    /// (#2653).
    pub fn forwards_an_override(&self, made: Ty<'tcx>) -> bool {
        crate::recognition::forwards_an_override(self.tcx, self.typing_env, made)
    }

    /// Where the call of `id`, given `args`, which makes a `made`, runs std's
    /// body as it reaches an impl's own provided method that std's JS runs
    /// the default of (`recognition::forwarded_override`, #2653), of every
    /// call MIR lowers: `true` where it's that method, `C(0).rev().find(p)`'s
    /// `Rev::find`, of an adapter whose forms carry it (`forms_carry`), so
    /// the call is Rust's dispatch on the value, `$provided`; what it makes,
    /// a `Rev<C>`, carries it too. Refused of another until its forms carry
    /// it.
    pub fn dispatches_forwarded(
        &self,
        (id, args): (DefId, ty::GenericArgsRef<'tcx>),
        made: Ty<'tcx>,
        span: Span,
    ) -> R<bool> {
        use crate::recognition::Forwarded;
        use crate::recognition::Writers;
        // The in-place forms pass a call of `find` or `rfind` on to what
        // they hold as it's given, `$rev` the one as the other and
        // `$lazyChain` to each side, so each entry must take what the other's
        // call gives: `p` and its drop alone, no fact an override asks
        // (`provided_fact_convention`); else refused, never misread.
        let plain = std::cell::OnceCell::new();
        let entries_plain = || {
            *plain.get_or_init(|| {
                let iterator = crate::recognition::std_item(self.tcx, crate::recognition::StdItem::Iterator);
                let find = crate::recognition::trait_method(self.tcx, iterator, "find");
                let rfind = crate::recognition::reversed_provided(self.tcx, find);
                [Some(find), rfind]
                    .into_iter()
                    .flatten()
                    .all(|method| self.provided_fact_convention(method).is_empty())
            })
        };
        let carried =
            |of, provided| crate::iterators::in_place_forms::forms_carry(self.tcx, of, provided) && entries_plain();
        let found = |writers| {
            crate::recognition::forwarded_override(self.tcx, self.typing_env, (id, args), made, (writers, carried))
        };
        // Any impl's not std's, a library's too, where its value carries it;
        // refused of the crate's own alone where it doesn't (`Writers`).
        let forwarded = match found(Writers::NotStd) {
            None => return Ok(false),
            Some(Forwarded::Called(_, of)) if carried(of, id) => return Ok(true),
            Some(_) => match found(Writers::TheCrate) {
                None => return Ok(false),
                Some(Forwarded::Called(_, of)) if carried(of, id) => return Ok(true),
                Some(forwarded) => forwarded,
            },
        };
        let what = match forwarded {
            // Of a form that would carry it but for what its entry asks.
            Forwarded::Called(body, of) | Forwarded::Made(body, of)
                if crate::iterators::in_place_forms::forms_carry(self.tcx, of, body) =>
            {
                format!(
                    "a `{of}`, whose `{}` runs what it holds' own, where an iterator's own `find` or `rfind` asks a fact of what it's given, which rust-js's `{of}` doesn't pass on (#2653)",
                    self.tcx.def_path_str(body),
                )
            }
            Forwarded::Called(body, of) => format!(
                "a call of std's `{}` of `{of}`, which runs an iterator's own provided method, where rust-js runs std's default (#2653)",
                self.tcx.def_path_str(body),
            ),
            Forwarded::Made(body, of) => format!(
                "a `{of}`, whose `{}` runs what it holds' own, which rust-js's `{of}` doesn't carry (#2653)",
                self.tcx.def_path_str(body),
            ),
        };
        Err(self.unsupported(span, &what))
    }

    /// The steps generic code holds of `receiver`, of type `self_ty` (a type
    /// parameter), that `$provided` asks for its own, read once there: a JS
    /// iterator already, given no dictionary (ADR 0061), else what its
    /// dictionary carries of it, `$owned(it, IIterator)`, the one `$given`
    /// steps where that dictionary carries its own (`provided`, #2421) or
    /// it's a JS iterator, else none, made of nothing: std's compiled bodies
    /// ask it of each step that may dispatch, `Filter::next`'s `find`
    /// (#2653).
    pub fn provided_steps(&self, receiver: Expr, self_ty: Ty<'tcx>) -> Expr {
        // Std's adapter of a known type whose call dispatches as its forms
        // carry what it forwards, `C(0).rev().find(p)`'s: its value, a JS
        // iterator (`dispatches_forwarded`, #2653).
        if !crate::generic_facts::is_type_parameter(self_ty) {
            return receiver;
        }
        let iterator = crate::recognition::std_item(self.tcx, crate::recognition::StdItem::Iterator);
        let Some(dictionary) = self.iterator_evidence(self_ty, iterator) else {
            return receiver;
        };
        let boxed = self.iterator_item(self_ty).is_none_or(|item| self.boxed_payload(item));
        let mut args = vec![receiver, dictionary];
        args.extend(boxed.then(|| Expr::bool(true)));
        Expr::call_helper("$owned", args)
    }

    /// Generic code's call of `Iterator`'s provided method `id`, given
    /// `args`, Rust's dispatch: `$provided(steps, "own<Name>", [values..,
    /// its own bounds' evidence], () => { ..; return value; })`, the impl's
    /// own the steps carry where it writes one (`own_provided`), else std's
    /// lowering of it, `default`, its statements and its value, made only
    /// then: what it drops after it too, as the impl's own drops what it
    /// consumes itself (#2414, #2421).
    pub fn provided_on_steps(
        &mut self,
        (id, args): (DefId, ty::GenericArgsRef<'tcx>),
        steps: Expr,
        values: Vec<Expr>,
        default: (Vec<js::Stmt>, Expr),
        span: Span,
    ) -> R<Expr> {
        let location = self.caller_location(span);
        // The facts its overrides' entries take, each named where it's
        // called, or refused there, naming the override that asks it (#934,
        // #2430).
        let mut given = Vec::new();
        for (of, fact, method) in self.provided_fact_convention(id) {
            let of = ty::EarlyBinder::bind(self.tcx, of)
                .instantiate(self.tcx, args)
                .skip_normalization();
            match self.type_fact_value(of, fact, span) {
                Ok(value) => given.push(value),
                Err(_) => {
                    let what = format!(
                        "{} of `{of}`, which `{}` asks of its own `{}` and generic code here can't name, as its caller's dictionary doesn't carry it (#2442)",
                        fact.text(),
                        self.tcx.def_path_str(method),
                        self.tcx.item_name(id),
                    );
                    return Err(self.unconverted(span, crate::refusal::Crossing::FactDictionary, &what));
                }
            }
        }
        let mut entry = values;
        entry.extend(self.own_evidence_keeping(id, args, (Some(location), None), (&|_, _| false, given), span)?);
        Ok(provided_call(
            steps,
            crate::iterators::own_provided_key(self.tcx, id),
            entry,
            default,
        ))
    }

    /// What a std trait's provided method compiled into `@rust-js/std` is
    /// given, its function over `Self`: `values` crossed into it, then its
    /// evidence, `Self`'s dictionary, its own bounds' and its drops (ADR
    /// 0185, ADR 0561). The one list of the default's call, alone or in
    /// `$provided` (#2414).
    fn compiled_default_args(
        &mut self,
        (id, generic_args): (DefId, ty::GenericArgsRef<'tcx>),
        mut values: Vec<Expr>,
        span: Span,
        out: &mut Vec<js::Stmt>,
    ) -> R<Vec<Expr>> {
        self.crossing_into((id, generic_args), &mut values, Arguments::Formed, span, out)?;
        values.extend(self.evidence_args(id, generic_args, span)?);
        Ok(values)
    }

    /// A `dyn`'s method through its dictionary: that dictionary, the pair's
    /// `impl` or a supertrait's of it, and what its entry is given, the
    /// receiver as the entry takes it, then `values`' rest and its own
    /// evidence. The one form of a `dyn`'s call, which `$provided`'s entry of
    /// a `dyn` is too (#2414).
    fn dyn_entry(
        &mut self,
        (id, generic_args): (DefId, ty::GenericArgsRef<'tcx>),
        tr: ty::TraitRef<'tcx>,
        values: Vec<Expr>,
        span: Span,
        out: &mut Vec<js::Stmt>,
    ) -> R<(Expr, Vec<Expr>)> {
        let mut values = values;
        let receiver = values.remove(0);
        // A `&mut self` method its dictionary takes a box for is given the
        // pair, whose `value` a box's is: a number's impl writes the place
        // it reads (ADR 0099). One of a trait whose `Self` is an iterator,
        // `trait Summed: Iterator`'s, takes the value, as generic code holds
        // it (ADRs 0061, 0511).
        let by_mut = self.param_is_box(id, 0);
        // A pair made here of parts read the same, a struct's last field's
        // `{ value: x.ptr, impl: x.impl }` (ADR 0409), is its parts.
        let parts = match &receiver.kind {
            js::ExprKind::Object(props, ..) if !by_mut => match props.as_slice() {
                [Prop::Field(held, value), Prop::Field(dictionary, of)]
                    if held == js::HELD && dictionary == js::DICTIONARY && value.reads_same() && of.reads_same() =>
                {
                    Some((value.clone(), of.clone()))
                }
                _ => None,
            },
            _ => None,
        };
        let (this, impl_of) = match parts {
            Some(parts) => parts,
            None => {
                // The pair is read twice, so one that doesn't read the same,
                // made here or with effects, goes in a `const` first. It's
                // still first: `operands` put anything before it that needed
                // statements in `const`s of its own.
                let pair = if !receiver.reads_same() {
                    self.spill(Role::Receiver, receiver, out)
                } else {
                    receiver
                };
                let dictionary = Expr::member(pair.clone(), js::DICTIONARY);
                (if by_mut { pair } else { Expr::held(pair) }, dictionary)
            }
        };
        let principal = self.dyn_trait_ref(tr.self_ty(), tr.self_ty()).unwrap();
        let dictionary = self
            .super_evidence(principal, tr, impl_of)
            .ok_or_else(|| self.unsupported(span, "this trait object supertrait"))?;
        values.insert(0, this);
        // Where it's called, where its declaration tracks its caller; where
        // only an impl does, none, which its entry has as its definition's,
        // as rustc's shim gives it, and nothing comes after: a `dyn`'s
        // method has no type parameters of its own (ADR 0427).
        let location = tracks_caller(self.tcx, id).then(|| self.caller_location(span));
        values.extend(self.own_evidence(id, generic_args, location, None, span)?);
        Ok((dictionary, values))
    }

    /// `values`, the arguments of trait method `id` called through a
    /// dictionary, a type parameter's or one a library exports, as it takes
    /// them there: a range or an iterator of the crate's, or one given as it
    /// is, where a method's own generic `IntoIterator` goes, a JS iterator, as
    /// a function's (ADRs 0445, 0551), then its own bounds' evidence
    /// (`own_evidence`).
    fn through_dictionary(
        &mut self,
        id: DefId,
        generic_args: ty::GenericArgsRef<'tcx>,
        mut values: Vec<Expr>,
        span: Span,
        out: &mut Vec<js::Stmt>,
    ) -> R<Vec<Expr>> {
        // Its receiver is the impl's own value, as generic code holds it,
        // which its entry takes: never the form a compiled body of the trait
        // steps `self` in, `$given(w[0], LIterator)` (#2423).
        let receiver = (self.tcx.associated_item(id).is_method() && !values.is_empty()).then(|| values[0].clone());
        self.crossing_into((id, generic_args), &mut values, Arguments::Formed, span, out)?;
        if let Some(receiver) = receiver {
            values[0] = receiver;
        }
        let location = self.caller_location(span);
        values.extend(self.own_evidence(id, generic_args, Some(location), None, span)?);
        Ok(values)
    }

    /// What a trait's generic method is given where it's called through a
    /// dictionary, after its arguments: its own bounds' evidence, for this call
    /// (ADR 0106). None for one that isn't generic. Of `closed`, a type whose
    /// value it's given closed, `$closing`'s, which owns that value's own
    /// drop, its drop is the closing's, `(closing) => { closing.return(); }`,
    /// named for what it drops as a type's drop is, not the type's (#1286).
    pub(crate) fn own_evidence(
        &mut self,
        id: DefId,
        generic_args: ty::GenericArgsRef<'tcx>,
        location: Option<Expr>,
        closed: Option<Ty<'tcx>>,
        span: Span,
    ) -> R<Vec<Expr>> {
        self.own_evidence_keeping(id, generic_args, (location, closed), (&|_, _| true, Vec::new()), span)
    }

    /// `own_evidence`, of its fact slots those `keep` keeps alone, and
    /// `given` after them, before its drops: the calling convention of an
    /// override's entry, which keeps none and is given its facts
    /// (`provided_fact_convention`, #2430, #2449).
    pub(crate) fn own_evidence_keeping(
        &mut self,
        id: DefId,
        generic_args: ty::GenericArgsRef<'tcx>,
        (location, closed): (Option<Expr>, Option<Ty<'tcx>>),
        (keep, given): (&dyn Fn(u32, crate::recognition::TypeFact) -> bool, Vec<Expr>),
        span: Span,
    ) -> R<Vec<Expr>> {
        // Each of its own `evidence_slots`', of the types given for them:
        // where it's called, unless it's given none (ADR 0427); its own
        // consts', `repeat::<3>`'s `3` (ADR 0135), bounds' and type
        // parameters' facts (ADR 0466); and a drop for each of its own type
        // parameters the trait declares one for, none, left out at the end,
        // for one with nothing to drop (ADR 0163).
        self.check_drops_given(id, generic_args, span)?;
        let (mut values, mut drops) = (Vec::new(), Vec::new());
        let mut location = location;
        let slots = self.own_slots_through(id, generic_args);
        // Of a std method whose model raises at its caller, `Clone::clone`
        // of a `RefCell`, the location its entry is given where an impl that
        // tracks it may reach, first, its call's last: one given more after
        // it must say so (`location_followed`), or an entry that takes none
        // would read the rest out of place (#2457).
        if crate::recognition::model_raises_at_caller(self.tcx, id) {
            if !slots.is_empty() && !crate::recognition::location_followed(self.tcx, id) {
                return Err(self.unsupported(
                    span,
                    "a std method whose model raises at its caller, given more after its location than `location_followed` names (#2457)",
                ));
            }
            values.extend(self.model_location((id, generic_args), span));
        }
        for slot in slots {
            // One a library relayed past how deep a type may nest, which its
            // manifest can't say: refused, as a caller that would have to
            // give it is (ADR 0145, amended, #1713).
            if let Slot::Fact(index, _) | Slot::Drop(index) = slot
                && !self.slot_said(id, index)
            {
                return Err(self.unconverted(
                    span,
                    crate::refusal::Crossing::FactBoundary,
                    "a call of a library's generic function that asks of a type nested past what its contract can say",
                ));
            }
            match slot {
                Slot::Location => values.extend(location.take()),
                Slot::Const(index) => values.push(self.const_arg(generic_args.const_at(index as usize), span)?),
                // Of a type generic code holds in a place of its own, its
                // entries read the place, through a dictionary's method's own
                // bounds as through a call's (#2255, #2466).
                Slot::Bound(bound) => {
                    let instantiated = ty::EarlyBinder::bind(self.tcx, bound)
                        .instantiate(self.tcx, generic_args)
                        .skip_normalization();
                    let made = match self.placed_dictionary(id, (bound, instantiated), span)? {
                        Some(placed) => placed,
                        None => self.dictionary(instantiated, span)?,
                    };
                    values.push(self.dictionary_given_back(id, generic_args, bound, made, span)?);
                }
                Slot::Fact(index, fact) if !keep(index, fact) => {}
                Slot::Fact(index, _) if !self.gives_slot(id, index, generic_args) => values.push(Expr::js_undefined()),
                Slot::Fact(index, fact) => {
                    let of = self.drop_slot_of(id, index, generic_args);
                    values.push(self.type_fact_value(of, fact, span)?);
                }
                Slot::Drop(index) => {
                    let ty = self.drop_slot_of(id, index, generic_args);
                    drops.push(match closed == Some(ty) {
                        true => {
                            let closing = declared(Role::Closing);
                            let close = Expr::call(Expr::member(Expr::var(closing.clone()), "return"), Vec::new());
                            Some(Expr::arrow(
                                vec![closing.into()],
                                vec![StmtKind::Expr(close).at(js::Span::NONE)],
                            ))
                        }
                        // Of a value its caller made a JS iterator of, one
                        // that drops what it was made of, its `of` (#1511).
                        false => {
                            let iterated = self.iterated_slot(id, index, generic_args, ty);
                            self.held_drop_function(ty, iterated, span)?
                        }
                    });
                }
            }
        }
        values.extend(given);
        Ok(Expr::optional_args(values, drops))
    }

    /// `evidence_args` of an impl's generic method, for its dictionary's entry:
    /// its own bounds' evidence is the entry's caller's, `names`, given for the
    /// trait's, `declared`, each passed on as the impl's bound it is, which may
    /// be in another order; the impl's own are this dictionary's (ADR 0106).
    pub(super) fn method_evidence(
        &mut self,
        method: DefId,
        args: ty::GenericArgsRef<'tcx>,
        declared: &[ty::TraitRef<'tcx>],
        names: &[js::Name],
        location: Expr,
        span: Span,
    ) -> R<Vec<Expr>> {
        let own = own_bounds(self.tcx, self.krate.foreign, self.krate.given, method);
        // Each of its `evidence_slots`': where it's called, as
        // `evidence_args` gives it (ADR 0427); the impl's const parameters'
        // values and its own (ADR 0135); a bound of its own, its caller's,
        // passed on; what it asks of the impl's type parameters and its own
        // (ADRs 0145, 0466); its drops, the impl's type parameters' (ADR
        // 0098): its own, a caller through a dictionary gives none of, are
        // refused (`validate`).
        let (mut values, mut drops) = (Vec::new(), Vec::new());
        let mut location = Some(location);
        for slot in self.evidence_slots(method, Scope::Whole) {
            match slot {
                Slot::Location => values.extend(location.take()),
                Slot::Const(index) => values.push(self.const_arg(args.const_at(index as usize), span)?),
                Slot::Bound(bound) => {
                    let here = ty::EarlyBinder::bind(self.tcx, bound)
                        .instantiate(self.tcx, args)
                        .skip_normalization();
                    let here = self.tcx.erase_and_anonymize_regions(here);
                    if own.contains(&bound) {
                        let at = declared
                            .iter()
                            .position(|&d| self.tcx.erase_and_anonymize_regions(d) == here)
                            .ok_or_else(|| {
                                self.unsupported(span, "a generic method whose bound isn't one its trait declares")
                            })?;
                        values.push(Expr::var(&names[at]));
                    } else {
                        values.push(self.dictionary(here, span)?);
                    }
                }
                Slot::Fact(index, fact) => {
                    let of = self.drop_slot_of(method, index, args);
                    // What the entry is given of it, its caller's, first: of
                    // a slot a where clause of the method's own bounds,
                    // `<Self::Item as IntoIterator>::IntoIter` of `Self::Item:
                    // IntoIterator`, which the impl's bounds alone don't
                    // normalize, so it seems no type here (#1613).
                    let value = match self.given_fact_of(of, fact) {
                        Some(given) => given,
                        None if !self.gives_slot(method, index, args) => Expr::js_undefined(),
                        None => {
                            self.refuse_fact_untaken(method, (of, fact), args, span)?;
                            self.type_fact_value(of, fact, span)?
                        }
                    };
                    values.push(value);
                }
                Slot::Drop(index) => {
                    let ty = self.drop_slot_of(method, index, args);
                    drops.push(self.drop_function(ty, span)?);
                }
            }
        }
        Ok(Expr::optional_args(values, drops))
    }

    /// Refused, of `method`, an impl's method of a library's trait in its
    /// dictionary's entry, a fact of a type of its own type parameters its
    /// callers through the dictionary don't give, as the library's contract
    /// doesn't list it (`facts_through_dictionary`, #2285): the library's
    /// generic code gives what the contract lists, and nothing else can
    /// answer it. One of a type the impl fixes, or of its own type
    /// parameters, the dictionary's, it answers itself.
    fn refuse_fact_untaken(
        &self,
        method: DefId,
        (of, fact): (Ty<'tcx>, TypeFact),
        args: ty::GenericArgsRef<'tcx>,
        span: Span,
    ) -> R<()> {
        let Some(declared) = self.tcx.trait_item_of(method) else {
            return Ok(());
        };
        if self.krate.foreign.trait_method_facts(declared).is_none() {
            return Ok(());
        }
        let own = &args[self.tcx.generics_of(method).parent_count..];
        if !of.walk().any(|part| own.contains(&part)) {
            return Ok(());
        }
        let what = format!(
            "`{}` of `{of}` in `{}`, which its library's contract doesn't give through a dictionary of its trait, as none of its impls asks it: its generic code gives none (#2285)",
            fact.described(),
            self.tcx.def_path_str(declared),
        );
        Err(self.unconverted(span, crate::refusal::Crossing::FactBoundary, &what))
    }
}

/// What a call's caller gives of its evidence (`evidence_args_given`): a
/// dictionary for each bound it names, and a drop for each type parameter
/// it names by index.
#[derive(Default, Clone, Copy)]
pub struct GivenEvidence<'g, 'tcx> {
    pub(crate) bounds: &'g [(ty::TraitRef<'tcx>, Expr)],
    pub(crate) drops: &'g [(u32, Expr)],
    /// A fact of a type it names, the value it gives (#2430).
    pub(crate) facts: &'g [(Ty<'tcx>, crate::recognition::TypeFact, Expr)],
}

/// A provided method's call by Rust's dispatch, `$provided(dictionary, key,
/// entry, () => default)`: `dictionary`'s entry `key` where its impl writes
/// one, given `entry`; else `default`, std's, its statements and its value,
/// made only then (#2414, #2421), each of its cleanups guarded, as tidy
/// guards a body's, which never sees one made here (`guarded_cleanups`,
/// #2653). The one form of it, of a dictionary's call and of an iterator's
/// value's.
pub(crate) fn provided_call(
    dictionary: Expr,
    key: String,
    entry: Vec<Expr>,
    (mut made, default): (Vec<js::Stmt>, Expr),
) -> Expr {
    js::statement_lists(&mut made, &mut |stmts| crate::drops::guarded_cleanups(stmts));
    made.push(js::StmtKind::Return(Some(default)).at(js::Span::NONE));
    let by_default = Expr::arrow(Vec::new(), made);
    Expr::call_helper(
        "$provided",
        vec![dictionary, Expr::str(key), Expr::array(entry), by_default],
    )
}
