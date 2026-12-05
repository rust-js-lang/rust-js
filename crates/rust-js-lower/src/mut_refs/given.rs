//! What a type parameter is given for a `&mut` to a function or an
//! iterator: the value itself where generic code only calls or steps it,
//! through what refers to it, `lent.value` (#992, #1909), and where it
//! can't be, refused; and what std's own JS is given for one, the
//! function (#2670). Split from `mut_refs.rs` by concept.

use super::*;
use rustc_hir::attrs::lang_items::LangItem;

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
    /// through a type parameter (`called_param`) that's only called there
    /// (`only_called_param`): what it's given is only called (#1909,
    /// #2698).
    fn only_called(&self, def_id: DefId, declared: Ty<'tcx>) -> bool {
        (self.called_param(def_id, declared)).is_some_and(|param| self.only_called_param(def_id, param))
    }

    /// Whether `param`, a type parameter of `def_id`'s bound by a function
    /// trait, is only called there, so a function given for it through a
    /// boxed `&mut`, given as the function, loses no write: in at most one
    /// of its parameters' types, and not in what it returns, which could
    /// give the `&mut` back; and bound by nothing but function traits, auto
    /// traits and sizedness, as another bound's impl, `F: FnMut() +
    /// Rearm`'s, made for what its caller holds, would be given the function
    /// and its write through lost (#2720); and no other bound's associated
    /// type, `S: Sink<Item = F>`, whose impl generic code may give it to
    /// (#2723). Of an `I` stepped, not called, so too of `Iterator` and its
    /// items, `I::Item`, which aren't `I` (#2724). Not of what isn't a function, a
    /// struct an aggregate makes holding the `&mut`, which gives it back
    /// (`fn_like_sig`, #2061).
    fn only_called_param(&self, def_id: DefId, param: Ty<'tcx>) -> bool {
        let Some(sig) = crate::traits::fn_like_sig(self.tcx, def_id) else {
            return false;
        };
        let tcx = self.tcx;
        // Of an `I` stepped, not called, `Iterator` is its own trait, and
        // its items, `I::Item`, aren't it (#2724).
        let stepped = self.called_param(def_id, param).is_none();
        let own_trait = |id: DefId| {
            tcx.fn_trait_kind_from_def_id(id).is_some()
                || stepped && crate::recognition::is_std_def(tcx, id, crate::recognition::StdItem::Iterator)
        };
        let mentions = |ty: Ty<'tcx>| {
            let mut walk = ty.walk();
            while let Some(part) = walk.next() {
                let Some(part) = part.as_type() else {
                    continue;
                };
                if let ty::Alias(
                    _,
                    alias @ ty::AliasTy {
                        kind: ty::Projection { def_id },
                        ..
                    },
                ) = *part.kind()
                    && stepped
                    && alias.self_ty() == param
                    && own_trait(tcx.parent(def_id))
                {
                    walk.skip_current_subtree();
                    continue;
                }
                if part == param {
                    return true;
                }
            }
            false
        };
        let bound_as_called = |clause: ty::Clause<'tcx>| match clause.as_trait_clause() {
            Some(bound) if bound.self_ty().skip_binder() == param => {
                let id = bound.def_id();
                own_trait(id) || tcx.trait_is_auto(id) || is_sizedness(tcx, id)
            }
            // Nor another's associated type, `S: Sink<Item = F>`, through
            // which its impl, made for what its caller holds, takes it
            // (#2723).
            _ => clause.as_projection_clause().is_none_or(|equal| {
                let equal = equal.skip_binder();
                let term = equal.projection_term;
                (term.self_ty() != param || own_trait(term.trait_def_id(tcx)))
                    && !equal.term.as_type().is_some_and(mentions)
            }),
        };
        tcx.param_env(def_id).caller_bounds().all(bound_as_called)
            && !mentions(sig.output())
            && sig.inputs().iter().filter(|&&input| mentions(input)).count() <= 1
    }

    /// The type parameter of `def_id`'s bound by a function trait that
    /// `declared`, one of its parameters' types, calls what it's given
    /// through: `F` of `F`, and of `&mut F`, which generic code holds as
    /// the function, `f()` (ADR 0099), so what it's given for a `&mut` to
    /// a function in a box is the function too (#2698); and of a `&mut` to
    /// that, at any depth, `&mut &mut F`, the function too (#2704).
    fn called_param(&self, def_id: DefId, declared: Ty<'tcx>) -> Option<Ty<'tcx>> {
        let mut param = declared;
        while let ty::Ref(_, pointee, Mutability::Mut) = *param.kind() {
            param = pointee;
        }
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
        self.called_param(def_id, declared).is_some()
            && self.called_held_apart(instantiated)
            && !self.given_as_the_value(def_id, declared, instantiated)
    }

    /// Whether `instantiated`, a caller's type for a function-bound type
    /// parameter, is a `&mut` to a function JS holds in a cell, `&mut
    /// Box<dyn FnMut()>`'s `{ get value() .. }`, which generic code, which
    /// holds the type parameter as the function (ADR 0099), can't call
    /// (#1909).
    fn called_held_apart(&self, instantiated: Ty<'tcx>) -> bool {
        matches!(*instantiated.kind(), ty::Ref(_, pointee, Mutability::Mut)
            if self.called_through(pointee) && self.mut_ref_form(pointee).is_cell())
    }

    /// A type parameter of `def_id`'s that `ty` names, bound by a function
    /// trait, whose caller's type in its call of `args` is held apart from
    /// the function (`called_held_apart`).
    fn called_apart_in(&self, def_id: DefId, args: ty::GenericArgsRef<'tcx>, ty: Ty<'tcx>) -> Option<Ty<'tcx>> {
        (ty.walk().filter_map(|part| part.as_type())).find(|&part| {
            crate::generic_facts::is_type_parameter(part)
                && self.called_param(def_id, part) == Some(part)
                && self.called_held_apart(self.instantiated(part, args))
        })
    }

    /// The `dictionary` of `declared`, a bound of `def_id`'s, `G:
    /// Lend<F>`, in `def_id`'s call of `args`, as generic code reads what it
    /// gives back: each entry giving back a `&mut F` of a function-bound
    /// `F` its caller gives a function JS holds in a cell, read through
    /// (`given_back_entries`, `given_back_called`), or refused (#2706).
    pub fn dictionary_given_back(
        &self,
        def_id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        declared: ty::TraitRef<'tcx>,
        dictionary: Expr,
        span: Span,
    ) -> R<Expr> {
        let entries = (self.given_back_entries(def_id, args, declared, &[]))
            .map_err(|what| self.given_back_refused(def_id, &what, span))?;
        Ok(match entries.is_empty() {
            true => dictionary,
            false => self.given_back_called(dictionary, &entries),
        })
    }

    /// Of a `dyn` that `def_id` takes, `declared`, one of its parameters'
    /// types, `&mut dyn Lend<F>` or `&dyn Lend<F>`, in its call of `args`:
    /// each entry of its trait giving back a `&mut F` of a function-bound
    /// `F` its caller gives a function JS holds in a cell, to be read
    /// through (`given_back_entries`, `pair_given_back`), or refused; and
    /// one held otherwise, `Box<dyn Lend<F>>`, refused (#2706).
    pub fn dyn_given_back_through(
        &self,
        def_id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        declared: Ty<'tcx>,
        span: Span,
    ) -> R<Option<Vec<(DefId, Ty<'tcx>)>>> {
        let lent = match *declared.kind() {
            ty::Ref(_, pointee, _) => pointee,
            _ => declared,
        };
        let entries = match *lent.kind() {
            ty::Dynamic(predicates, ..) if let Some(principal) = predicates.principal() => {
                let tr = self
                    .tcx
                    .instantiate_bound_regions_with_erased(principal.with_self_ty(self.tcx, lent));
                let projected: Vec<Ty<'tcx>> = (predicates.projection_bounds())
                    .flat_map(|equal| {
                        let equal = equal.skip_binder();
                        equal.args.types().chain(equal.term.as_type()).collect::<Vec<_>>()
                    })
                    .collect();
                self.given_back_entries(def_id, args, tr, &projected)
            }
            _ => match (declared.walk().filter_map(|part| part.as_type()))
                .filter(|part| matches!(part.kind(), ty::Dynamic(..)))
                .find_map(|part| Some((part, self.called_apart_in(def_id, args, part)?)))
            {
                Some((held, param)) => Err(format!(
                    "a `{}` given for `{param}` of a `{held}` held otherwise than behind a reference",
                    self.instantiated(param, args)
                )),
                None => Ok(Vec::new()),
            },
        };
        let entries = entries.map_err(|what| self.given_back_refused(def_id, &what, span))?;
        Ok((!entries.is_empty()).then_some(entries))
    }

    /// The refusal of what `def_id` would be given back, `what`, said as
    /// #1909's of a `&mut` given back is.
    fn given_back_refused(&self, def_id: DefId, what: &str, span: Span) -> crate::refusal::Refusal {
        let what = format!(
            "{what}: `{}` calls it, so what's given back would have to be both the function it calls and the place a write through it changes (#2706)",
            self.tcx.item_name(def_id)
        );
        self.unconverted(span, crate::refusal::Crossing::BoxOnMir, &what)
    }

    /// Of `declared`, a trait `def_id`'s generic code is given a dictionary
    /// of, as a bound's or a `dyn`'s, in its call of `args`, and `elsewhere`,
    /// the types a `dyn`'s associated types are: where an argument of it is
    /// a function-bound type parameter whose caller's type is a function JS
    /// holds in a cell (`called_apart_in`), `F` of `Lend<F>` given `&mut
    /// Box<dyn FnMut()>`, generic code reads a `&mut F` an entry gives back
    /// as the function (ADR 0099), where the entry, made for what its caller
    /// holds, gives the cell. Each method whose entry gives back a `&mut F`,
    /// and its caller's type for `F`, to be read through, where generic code
    /// can't write a whole `F` through what's given back, which read through
    /// would lose: `F` only called there (`only_called_param`), and the
    /// trait's entries none that takes or gives it otherwise
    /// (`entries_giving_back`). Else what's refused, said; and so of one
    /// named inside an argument, `Lend<Option<F>>`, or elsewhere.
    fn given_back_entries(
        &self,
        def_id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        declared: ty::TraitRef<'tcx>,
        elsewhere: &[Ty<'tcx>],
    ) -> Result<Vec<(DefId, Ty<'tcx>)>, String> {
        let tcx = self.tcx;
        if tcx.fn_trait_kind_from_def_id(declared.def_id).is_some() {
            return Ok(Vec::new());
        }
        // Named only where it's refused: printing a path forces rustc's
        // walk of every crate's modules (#2314).
        let trait_name = || tcx.def_path_str(declared.def_id);
        let given = (declared.args.types().enumerate().skip(1)).map(|(at, given)| (Some(at), given));
        let mut entries = Vec::new();
        for (at, given) in given.chain(elsewhere.iter().map(|&ty| (None, ty))) {
            let Some(param) = self.called_apart_in(def_id, args, given) else {
                continue;
            };
            let instantiated = self.instantiated(param, args);
            let Some(at) = at.filter(|_| given == param) else {
                return Err(format!(
                    "a `{instantiated}` given for `{param}` inside `{given}`, of a `{}`'s",
                    trait_name()
                ));
            };
            if !self.only_called_param(def_id, param) {
                return Err(format!(
                    "a `{instantiated}` given for `{param}`, an argument of `{}`, which `{}` takes or gives elsewhere, or bounds by another trait",
                    trait_name(),
                    tcx.item_name(def_id)
                ));
            }
            let methods = (self.entries_giving_back(declared.def_id, at))
                .map_err(|why| format!("a `{instantiated}` given for `{param}`, an argument of {why}"))?;
            entries.extend(methods.into_iter().map(|method| (method, instantiated)));
        }
        Ok(entries)
    }

    /// Of trait `trait_id`'s type parameter `at`, `T`, each method whose
    /// entry gives back a `&mut T`: where no method takes a `T` or gives one
    /// otherwise, and nothing else of the trait names it, a bound, its
    /// supertraits' among them, a method's own bound or an associated item,
    /// so generic code given a function for `T` gets none from it to write
    /// whole through what's given back (#2706). Else what does, said.
    fn entries_giving_back(&self, trait_id: DefId, at: usize) -> Result<Vec<DefId>, String> {
        let tcx = self.tcx;
        let param = ty::GenericArgs::identity_for_item(tcx, trait_id).type_at(at);
        let names = |ty: Ty<'tcx>| ty.walk().any(|part| part.as_type() == Some(param));
        // Named only where it's refused (#2314).
        let trait_name = || tcx.def_path_str(trait_id);
        let items: Vec<&ty::AssocItem> = tcx.associated_items(trait_id).in_definition_order().collect();
        let methods = (items.iter())
            .filter(|item| tcx.def_kind(item.def_id) == rustc_hir::def::DefKind::AssocFn)
            .map(|item| item.def_id);
        // Every bound of the trait's and its methods', but the trait's own,
        // `Self: Lend<T>`, and sizedness; and what its associated items are.
        let bound_names = |clause: ty::Clause<'tcx>| match clause.as_trait_clause() {
            Some(bound) => {
                let bound = bound.skip_binder().trait_ref;
                bound.def_id != trait_id && !is_sizedness(tcx, bound.def_id) && bound.args.types().any(names)
            }
            None => clause.as_projection_clause().is_some_and(|equal| {
                let equal = equal.skip_binder();
                equal
                    .projection_term
                    .args
                    .types()
                    .chain(equal.term.as_type())
                    .any(names)
            }),
        };
        let bounds = (std::iter::once(trait_id).chain(methods.clone()))
            .flat_map(|id| tcx.clauses_of(id).clauses.iter().map(|&(clause, _)| clause));
        let associated = items.iter().any(|item| match tcx.def_kind(item.def_id) {
            rustc_hir::def::DefKind::AssocFn => false,
            rustc_hir::def::DefKind::AssocTy => {
                tcx.item_bounds(item.def_id).skip_binder().iter().any(bound_names)
                    || (tcx.defaultness(item.def_id).has_value())
                        && names(tcx.type_of(item.def_id).instantiate_identity().skip_normalization())
            }
            _ => names(tcx.type_of(item.def_id).instantiate_identity().skip_normalization()),
        });
        if bounds.clone().any(bound_names) || associated {
            return Err(format!(
                "`{}`, a bound or an associated item of which names `{param}`",
                trait_name()
            ));
        }
        let mut giving_back = Vec::new();
        for method in methods {
            let sig = tcx
                .instantiate_bound_regions_with_erased(tcx.fn_sig(method).instantiate_identity().skip_normalization());
            let output = sig.output();
            let gives_it_back = matches!(*output.kind(), ty::Ref(_, lent, Mutability::Mut) if lent == param);
            if sig.inputs().iter().any(|&input| names(input)) || !gives_it_back && names(output) {
                return Err(format!(
                    "`{}`, whose `{}` takes or gives a `{param}` otherwise than giving back a `&mut {param}`",
                    trait_name(),
                    tcx.item_name(method)
                ));
            }
            if gives_it_back {
                giving_back.push(method);
            }
        }
        Ok(giving_back)
    }

    /// `dictionary` given generic code where each of `entries`
    /// (`given_back_entries`) gives back a `&mut` to what its
    /// caller's type, a function JS holds in a cell, refers to, as generic
    /// code reads the box it gives back: each read through, as `called_value`
    /// reads it, `$givingBack(tLendT, { lend: (given) => ({ value:
    /// given.value.value }) })` (#2706).
    pub fn given_back_called(&self, dictionary: Expr, entries: &[(DefId, Ty<'tcx>)]) -> Expr {
        let props = entries.iter().map(|&(method, instantiated)| {
            let given = self.fresh(Role::Given);
            let called = self.called_value(Expr::member(Expr::var(given.clone()), js::HELD), instantiated);
            let back = Expr::object(vec![Prop::Field(js::HELD.into(), called)]);
            let arrow = Expr::arrow(
                vec![given.into()],
                vec![StmtKind::Return(Some(back)).at(js::Span::NONE)],
            );
            Prop::Field(crate::bindings::fn_name(self.tcx, method), arrow)
        });
        Expr::call_helper("$givingBack", vec![dictionary, Expr::object(props.collect())])
    }

    /// `pair`, a `dyn`'s `{ value, impl }` given generic code, its
    /// dictionary's `entries` read through where they give back a function
    /// (`dyn_given_back_through`, `given_back_called`): a pair made here
    /// given the dictionary so; another, a pair on its `value` (#2706).
    pub fn pair_given_back(&mut self, pair: Expr, entries: &[(DefId, Ty<'tcx>)], out: &mut Vec<Stmt>) -> Expr {
        match pair.kind {
            js::ExprKind::Pair(place, dictionary, storage) => {
                Expr::stored_pair(*place, self.given_back_called(*dictionary, entries), storage)
            }
            js::ExprKind::Object(mut props, layout)
                if (props.iter()).any(|prop| matches!(prop, Prop::Field(name, _) if name == js::DICTIONARY)) =>
            {
                for prop in &mut props {
                    if let Prop::Field(name, dictionary) = prop
                        && name == js::DICTIONARY
                    {
                        *dictionary = self.given_back_called(std::mem::replace(dictionary, Expr::taken()), entries);
                    }
                }
                Expr {
                    kind: js::ExprKind::Object(props, layout),
                    ..pair
                }
            }
            kind => {
                let pair = Expr { kind, ..pair };
                let pair = match pair.reads_same() {
                    true => pair,
                    false => self.spill(Role::Receiver, pair, out),
                };
                let dictionary = self.given_back_called(Expr::member(pair.clone(), js::DICTIONARY), entries);
                self.pair_made(Expr::held(pair), dictionary, out)
            }
        }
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
        (0..self.held_reads(ty)).fold(value, |value, _| Expr::member(value, js::HELD))
    }

    /// How many boxes `ty`, a function through references and boxes, is
    /// read through to the function (`called_value`): one of each `&mut`
    /// JS holds in a cell, `lent.value`, none of a shared one or a `Box`,
    /// the value itself (#1909).
    fn held_reads(&self, ty: Ty<'tcx>) -> usize {
        match ty.kind() {
            ty::Ref(_, inner, Mutability::Mut) if self.mut_ref_form(*inner).is_cell() => 1 + self.held_reads(*inner),
            ty::Ref(_, inner, _) => self.held_reads(*inner),
            _ if let Some(inner) = ty.boxed_ty() => self.held_reads(inner),
            _ => 0,
        }
    }

    /// What `def_id`'s parameter of `declared` type, in its call of `args`,
    /// is given where it names a function-bound type parameter inside
    /// another type, `Option<F>`, `(F, u32)`, `Vec<F>`, whose caller's value
    /// there JS holds apart from the function, `&mut Box<dyn FnMut()>`'s
    /// `{ get value() .. }`, where generic code holds `F`, and a `&mut F`,
    /// as the function it calls (ADR 0099) (#2721). Not `F`, `&F` or
    /// `&mut F` itself, #1909's and #2698's (`given_as_the_value`). Each read
    /// through (`ReadThrough`), as `called_value` reads it, where `F` is
    /// only called there (`only_called_param`) and each part holding it is
    /// a tuple, an array, a `Vec`, an `Option` or a `Box` taken by value,
    /// made anew where nothing else holds them: generic code can then only
    /// call it, move it and drop it, and a write through a `&mut F` of its
    /// own is refused (ADR 0099), so no write through the caller's `&mut`
    /// is lost. Elsewhere, given back or kept, behind a reference or in a
    /// struct, its caller's place is what generic code holds: as it is
    /// where generic code never calls it (`may_call`), which then holds it
    /// as its caller does, `fn first<F: FnMut()>(v: Vec<F>) -> Option<F>`;
    /// else refused.
    pub fn called_within(
        &self,
        def_id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        declared: Ty<'tcx>,
        span: Span,
    ) -> R<Option<ReadThrough>> {
        if self.called_leaf(def_id, declared).is_some() {
            return Ok(None);
        }
        let mut read = Vec::new();
        let shape = self.read_through(def_id, args, declared, (None, 0), &mut read);
        let Some(&(_, leaf)) = read.first() else {
            return Ok(None);
        };
        let params: Vec<Ty<'tcx>> = read.iter().map(|&(param, _)| param).collect();
        // What holds it otherwise, behind a reference or in a struct, if
        // that's why it isn't read through.
        let held_otherwise = match shape {
            Ok(Some(shape)) if params.iter().all(|&param| self.only_called_param(def_id, param)) => {
                return Ok(Some(shape));
            }
            Ok(_) => None,
            Err(holder) => Some(holder),
        };
        if !self.may_call(def_id, &params) {
            return Ok(None);
        }
        // Its words are made only here, where it's refused: a type printed
        // forces rustc's walk of every crate's modules, which a lowering
        // that keeps it as its caller holds it never asks (#2314). An
        // iterator's are of a type parameter stepped, not called (#2724).
        let called = (read.iter()).any(|&(param, _)| self.called_param(def_id, param).is_some());
        let (calls, value) = match called {
            true => ("calls", "the function it calls"),
            false => ("steps", "the iterator it steps"),
        };
        let why = match held_otherwise {
            None => format!(
                "inside `{declared}`, which `{}` {calls} and gives back or takes in another parameter, or bounds by another trait (#2720) or names as another's associated type (#2723)",
                self.tcx.item_name(def_id)
            ),
            Some(holder) => format!(
                "inside `{holder}`, which holds it as its caller does where `{}` {calls} it",
                self.tcx.item_name(def_id)
            ),
        };
        let what = format!(
            "a `{}` given for `{leaf}` {why}: what's given would have to be both {value} and the place a write through it changes (#2721, #2724)",
            self.instantiated(leaf, args)
        );
        Err(self.unconverted(span, crate::refusal::Crossing::BoxOnMir, &what))
    }

    /// How a value of `declared`, a type of `def_id`'s parameters or a part
    /// of one, its call's `args`, is read through to the functions of
    /// function-bound type parameters inside it whose caller's value JS
    /// holds apart (`called_within`), each such `F`, `&F` or `&mut F` and
    /// its type parameter put in `read`: `None` where none is; each part
    /// by value, a tuple's, an array's, a `Vec`'s, an `Option`'s, a
    /// `Box`'s and a struct's, the value itself; else `held`, the type that
    /// holds one otherwise, behind a reference or in an enum, `Err`. Of
    /// `boxed`, the boxes a struct's field holds it in where its caller's
    /// type is known, `$cellOf(c)` of a `&mut` to a closure or an iterator
    /// (#1405), which generic code holds as the value itself, a function or
    /// an iterator, `F` bound by a function trait, `I` by `Iterator` (ADRs
    /// 0061, 0099): each read through too (#2724).
    fn read_through(
        &self,
        def_id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        declared: Ty<'tcx>,
        (held, boxed): (Option<Ty<'tcx>>, usize),
        read: &mut Vec<(Ty<'tcx>, Ty<'tcx>)>,
    ) -> Result<Option<ReadThrough>, Ty<'tcx>> {
        let tcx = self.tcx;
        let leaf = match self.called_leaf(def_id, declared) {
            Some(param) => Some((param, self.held_reads(self.instantiated(declared, args)) + boxed)),
            None => (boxed > 0)
                .then(|| self.held_as_itself_leaf(def_id, declared))
                .flatten()
                .map(|param| (param, boxed)),
        };
        if let Some((param, reads)) = leaf {
            if reads == 0 {
                return Ok(None);
            }
            read.push((param, declared));
            return match held {
                Some(held) => Err(held),
                None => Ok(Some(ReadThrough::Reads(reads))),
            };
        }
        let each = |part: Ty<'tcx>, read: &mut Vec<_>| self.read_through(def_id, args, part, (held, 0), read);
        match *declared.kind() {
            ty::Tuple(parts) if held.is_none() => {
                let parts = (parts.iter())
                    .map(|part| each(part, read))
                    .collect::<Result<Vec<_>, _>>()?;
                Ok(parts.iter().any(Option::is_some).then_some(ReadThrough::Parts(parts)))
            }
            ty::Array(item, _) if held.is_none() => Ok(each(item, read)?.map(|item| ReadThrough::Each(Box::new(item)))),
            ty::Adt(adt, adt_args) if held.is_none() && is_std_path(tcx, adt.did(), StdPath::Vec) => {
                Ok(each(adt_args.type_at(0), read)?.map(|item| ReadThrough::Each(Box::new(item))))
            }
            ty::Adt(adt, adt_args) if held.is_none() && tcx.is_lang_item(adt.did(), LangItem::Option) => {
                Ok(each(adt_args.type_at(0), read)?.map(|held| ReadThrough::Some(Box::new(held))))
            }
            _ if held.is_none()
                && let Some(inner) = declared.boxed_ty() =>
            {
                each(inner, read)
            }
            // A struct of the crate's by value, of fields its JS keys by
            // name or by index: each field read through, made anew (#2724).
            // Not one that holds itself, `List<F>`'s `Option<Box<List<F>>>`,
            // held otherwise, whose every link no shape says.
            ty::Adt(adt, adt_args)
                if held.is_none()
                    && adt.is_struct()
                    && !self.is_std(adt.did())
                    && !self.holds_itself(adt.did())
                    && let Some(keys) = self.struct_keys(self.instantiated(declared, args)) =>
            {
                let instantiated = self.instantiated(declared, args);
                let mut fields = Vec::new();
                for (at, field) in adt.non_enum_variant().fields.iter_enumerated() {
                    let part = field.ty(tcx, adt_args).skip_normalization();
                    fields.push(
                        match self.field_boxed(def_id, (instantiated, field, part), rustc_abi::VariantIdx::ZERO, at) {
                            FieldBox::Read(boxed) => self.read_through(def_id, args, part, (None, boxed), read)?,
                            FieldBox::Own => None,
                            FieldBox::Apart(param) => {
                                read.push((param, part));
                                return Err(declared);
                            }
                        },
                    );
                }
                Ok(match fields.iter().any(Option::is_some) {
                    false => None,
                    true => Some(match keys {
                        None => ReadThrough::Parts(fields),
                        Some(keys) => ReadThrough::Fields(
                            (keys.into_iter().zip(fields))
                                .filter_map(|(key, field)| Some((key, field?)))
                                .collect(),
                        ),
                    }),
                })
            }
            // Held otherwise: each `F` it holds, as it's held, and each a
            // type parameter's bound says its associated type is, the items
            // of an `impl IntoIterator<Item = F>`. Not one a `dyn`'s trait,
            // a projection or a function pointer names, of no value of it,
            // a `dyn`'s entries #2706's (`dyn_given_back_through`). And each
            // a field of the crate's own type holds in its box, through its
            // other fields (`fields_boxed`, #2724).
            _ => {
                let held = held.or(Some(declared));
                let env = tcx.param_env(def_id);
                let mut walk = declared.walk();
                let mut seen = IndexSet::default();
                while let Some(part) = walk.next() {
                    let Some(part) = part.as_type() else {
                        continue;
                    };
                    let of_no_value = matches!(
                        part.kind(),
                        ty::Dynamic(..) | ty::Alias(..) | ty::FnPtr(..) | ty::FnDef(..)
                    ) || matches!(part.kind(), ty::Adt(marker, _) if marker.is_phantom_data());
                    if of_no_value {
                        walk.skip_current_subtree();
                        continue;
                    }
                    if part != declared && self.called_leaf(def_id, part).is_some() {
                        walk.skip_current_subtree();
                        self.read_through(def_id, args, part, (held, 0), read)?;
                        continue;
                    }
                    self.fields_boxed(def_id, args, part, held, &mut seen, read)?;
                    if !crate::generic_facts::is_type_parameter(part) {
                        continue;
                    }
                    let associated = (env.caller_bounds())
                        .filter_map(|clause| clause.as_projection_clause())
                        .filter(|equal| equal.skip_binder().projection_term.self_ty() == part)
                        .filter_map(|equal| equal.skip_binder().term.as_type());
                    for named in associated.flat_map(|term| term.walk().filter_map(|named| named.as_type())) {
                        if self.called_leaf(def_id, named).is_some() {
                            self.read_through(def_id, args, named, (held, 0), read)?;
                        }
                    }
                }
                Ok(None)
            }
        }
    }

    /// Whether `adt`, a type of the crate's, holds a value of itself,
    /// through its fields and the types of the crate's they hold, as a
    /// list's link does, `Option<Box<List<F>>>` (`read_through`, #2724).
    fn holds_itself(&self, adt: DefId) -> bool {
        let tcx = self.tcx;
        let mut work = vec![adt];
        let mut seen: IndexSet<DefId> = IndexSet::default();
        while let Some(id) = work.pop() {
            if !seen.insert(id) {
                continue;
            }
            let def = tcx.adt_def(id);
            let identity = ty::GenericArgs::identity_for_item(tcx, id);
            for field in def.all_fields() {
                for part in (field.ty(tcx, identity).skip_normalization().walk()).filter_map(|part| part.as_type()) {
                    if let ty::Adt(held, _) = *part.kind()
                        && !self.is_std(held.did())
                    {
                        if held.did() == adt {
                            return true;
                        }
                        work.push(held.did());
                    }
                }
            }
        }
        false
    }

    /// The keys of `ty`'s fields, a struct's whose JS is an object, by
    /// name, `Some` each; `None` of one whose JS is an array, by index.
    /// `None` of one JS holds otherwise, or of a field keyed by a symbol,
    /// which isn't read through (#2724).
    fn struct_keys(&self, ty: Ty<'tcx>) -> Option<Option<Vec<String>>> {
        match self.shape(ty) {
            crate::Shape::Array(_) => Some(None),
            crate::Shape::Object(fields) => (fields.iter())
                .map(|(key, _)| key.name().map(str::to_owned))
                .collect::<Option<Vec<_>>>()
                .map(Some),
            crate::Shape::Other => None,
        }
    }

    /// The boxes a field of `ty`, `field` of `variant` at `at`, `part` as
    /// `def_id` has it, holds what its caller gives in, past those generic
    /// code reads itself (`FieldBox`): one of a `&mut` to a closure or an
    /// iterator in the box a field of a type parameter holds it in wherever
    /// its type is, `$cellOf(c)` (`field_crossing`, #1405), which generic
    /// code bound by a function trait or `Iterator` holds as the function
    /// or the iterator itself (`in_generic_box`, ADRs 0061, 0099) (#2724).
    fn field_boxed(
        &self,
        def_id: DefId,
        (ty, field, part): (Ty<'tcx>, &ty::FieldDef, Ty<'tcx>),
        variant: rustc_abi::VariantIdx,
        at: rustc_abi::FieldIdx,
    ) -> FieldBox<'tcx> {
        let tcx = self.tcx;
        let ty::Adt(adt, _) = *ty.kind() else {
            return FieldBox::Read(0);
        };
        let mut seen = part;
        while let ty::Ref(_, inner, Mutability::Not) = *seen.kind() {
            seen = inner;
        }
        let declared = field
            .ty(tcx, ty::GenericArgs::identity_for_item(tcx, adt.did()))
            .skip_normalization();
        if matches!(*seen.kind(), ty::Ref(_, _, Mutability::Mut))
            && self.held_as_itself_leaf(def_id, seen).is_some()
            && self.declares_box(adt.did(), declared)
        {
            return FieldBox::Own;
        }
        let Some((_, _, mut given)) = self.field_crossing(ty, variant, at) else {
            return FieldBox::Read(0);
        };
        while let ty::Ref(_, inner, Mutability::Not) = *given.kind() {
            given = inner;
        }
        match (self.in_generic_box(given), self.held_as_itself_leaf(def_id, part)) {
            (false, _) => FieldBox::Read(1),
            (true, Some(param)) => FieldBox::Apart(param),
            (true, None) => FieldBox::Read(0),
        }
    }

    /// Of `ty`, a part of a type `def_id`'s parameter holds otherwise,
    /// `held`, a type of the crate's own: each of its fields' that holds a
    /// function or an iterator generic code holds as the value in its box
    /// (`field_boxed`), and so of each type of the crate's its fields hold,
    /// `seen` once, `Err(held)` (`read_through`, #2724).
    fn fields_boxed(
        &self,
        def_id: DefId,
        args: ty::GenericArgsRef<'tcx>,
        ty: Ty<'tcx>,
        held: Option<Ty<'tcx>>,
        seen: &mut IndexSet<Ty<'tcx>>,
        read: &mut Vec<(Ty<'tcx>, Ty<'tcx>)>,
    ) -> Result<(), Ty<'tcx>> {
        let ty::Adt(adt, adt_args) = *ty.kind() else {
            return Ok(());
        };
        // Of a type that holds a larger one of itself, `S<(T, T)>` in an
        // `S<T>`, no more than so many.
        if adt.is_union() || self.is_std(adt.did()) || seen.len() > 64 || !seen.insert(ty) {
            return Ok(());
        }
        let instantiated = self.instantiated(ty, args);
        for (variant, def) in adt.variants().iter_enumerated() {
            for (at, field) in def.fields.iter_enumerated() {
                let part = field.ty(self.tcx, adt_args).skip_normalization();
                match self.field_boxed(def_id, (instantiated, field, part), variant, at) {
                    FieldBox::Read(boxed @ 1..)
                        if (self.called_leaf(def_id, part))
                            .or_else(|| self.held_as_itself_leaf(def_id, part))
                            .is_some() =>
                    {
                        self.read_through(def_id, args, part, (held, boxed), read)?;
                    }
                    FieldBox::Apart(param) => {
                        read.push((param, part));
                        return Err(held.unwrap_or(ty));
                    }
                    _ => {}
                }
                for inner in part.walk().filter_map(|inner| inner.as_type()) {
                    self.fields_boxed(def_id, args, inner, held, seen, read)?;
                }
            }
        }
        Ok(())
    }

    /// The type parameter of `def_id`'s that `ty`, a part of one of its
    /// parameters' types, is the value of where generic code holds it as
    /// the value itself, not its box: `F`, `&F` or `&mut F` of an `F`
    /// bound by a function trait, `Iterator` or `IntoIterator` (ADR 0061,
    /// `is_generic_boxed`), a field's that its caller holds in a box
    /// (`field_boxed`, #2724).
    fn held_as_itself_leaf(&self, def_id: DefId, ty: Ty<'tcx>) -> Option<Ty<'tcx>> {
        let param = match *ty.kind() {
            ty::Ref(_, param, _) => param,
            _ => ty,
        };
        let tcx = self.tcx;
        (crate::generic_facts::is_type_parameter(param)
            && (self.declared_bounds(param, tcx.param_env(def_id)).into_iter()).any(|id| {
                tcx.fn_trait_kind_from_def_id(id).is_some()
                    || crate::recognition::is_std_def(tcx, id, crate::recognition::StdItem::Iterator)
                    || crate::recognition::is_std_def(tcx, id, crate::recognition::StdItem::IntoIterator)
            }))
        .then_some(param)
    }

    /// The function-bound type parameter of `def_id`'s that `ty`, a part
    /// of one of its parameters' types, is the value of, as generic code
    /// holds it, the function (ADR 0099): `F`, `&F` or `&mut F` of an `F`
    /// `called_param` names.
    fn called_leaf(&self, def_id: DefId, ty: Ty<'tcx>) -> Option<Ty<'tcx>> {
        let param = match *ty.kind() {
            ty::Ref(_, param, _) => param,
            _ => ty,
        };
        self.called_param(def_id, param)
    }

    /// Whether `def_id`'s code may call a value of one of `params`, type
    /// parameters of its bound by function traits, as a function, or step
    /// one bound by `Iterator` (#2724): its own body or a closure's in it,
    /// one it holds in a local or gives on as it makes it (#2721, #2724). It may where it calls one through
    /// its function trait, `f(2)`; where it makes a `dyn` of what names
    /// one; where it gives one, or what names one, to code that may rely
    /// on what it knows of it, a function whose bounds, as its call
    /// instantiates them, don't hold of `params` known only to be sized,
    /// `G: FnMut()` of a `G = F`, or one it can't tell, a type parameter's
    /// trait's method, given one through its associated type too; and
    /// where its code can't be read. A function generic code calls can
    /// call its type parameter only through a bound that says it may, so
    /// a function of none, `Vec::into_iter`, can't.
    fn may_call(&self, def_id: DefId, params: &[Ty<'tcx>]) -> bool {
        use rustc_middle::mir::{CastKind, Rvalue, StatementKind, TerminatorKind};
        use rustc_middle::ty::adjustment::PointerCoercion;
        use rustc_trait_selection::infer::TyCtxtInferExt;
        use rustc_trait_selection::traits::query::evaluate_obligation::InferCtxtExt;
        let tcx = self.tcx;
        let named = |arg: ty::GenericArg<'tcx>| {
            arg.walk()
                .any(|part| part.as_type().is_some_and(|t| params.contains(&t)))
        };
        let names = |ty: Ty<'tcx>| named(ty.into());
        let clause_names = |clause: ty::Clause<'tcx>| match clause.kind().skip_binder() {
            ty::ClauseKind::Trait(bound) => bound.trait_ref.args.iter().any(named),
            ty::ClauseKind::Projection(equal) => {
                equal.projection_term.args.iter().any(named) || equal.term.as_type().is_some_and(names)
            }
            ty::ClauseKind::TypeOutlives(outlives) => names(outlives.0),
            _ => false,
        };
        // Its bounds, but of `params` only sizedness and auto traits.
        let sized_only = |clause: &ty::Clause<'tcx>| match clause.as_trait_clause() {
            Some(bound) if params.contains(&bound.self_ty().skip_binder()) => {
                is_sizedness(tcx, bound.def_id()) || tcx.trait_is_auto(bound.def_id())
            }
            _ => !clause_names(*clause),
        };
        let env = tcx.param_env(def_id);
        let unknown = ty::ParamEnv::new(tcx, env.caller_bounds().filter(sized_only));
        let infcx = tcx.infer_ctxt().build(ty::TypingMode::non_body_analysis());
        let holds_unknown = |clause: ty::Clause<'tcx>| {
            let obligation = rustc_trait_selection::traits::Obligation::new(
                tcx,
                rustc_trait_selection::traits::ObligationCause::dummy(),
                unknown,
                clause,
            );
            infcx.predicate_must_hold_modulo_regions(&obligation)
        };
        let typing_env = ty::TypingEnv::post_analysis(tcx, def_id);
        // Whether a call of `callee` of `callee_args`, `given_one` where
        // what it's given names one, may rely on it.
        let relies = |callee: DefId, callee_args: ty::GenericArgsRef<'tcx>, given_one: bool| {
            if !callee_args.iter().any(named) {
                return given_one;
            }
            match crate::traits::resolve(tcx, typing_env, callee, callee_args) {
                Ok(Some(instance)) if matches!(instance.def, ty::InstanceKind::Item(_)) => {
                    let bounds = tcx.clauses_of(instance.def_id()).instantiate(tcx, instance.args);
                    (bounds.into_iter())
                        .map(|(clause, _)| clause.skip_normalization())
                        .any(|clause| clause_names(clause) && !holds_unknown(clause))
                }
                _ => true,
            }
        };
        let mut work = vec![def_id];
        let mut seen: IndexSet<DefId> = IndexSet::default();
        while let Some(id) = work.pop() {
            if !seen.insert(id) {
                continue;
            }
            if !tcx.is_mir_available(id) {
                return true;
            }
            let body = tcx.optimized_mir(id);
            // Each closure it makes, whose body may call one it captures: of
            // its locals' types and its constants', a closure given as it's
            // made, `map_or(0, |f| ..)`, of no local (#2724).
            for part in (named_types(body).into_iter()).flat_map(|ty| ty.walk().filter_map(|part| part.as_type())) {
                if let ty::Closure(closure, _) | ty::CoroutineClosure(closure, _) | ty::Coroutine(closure, _) =
                    *part.kind()
                {
                    work.push(closure);
                }
            }
            for data in body.basic_blocks.iter() {
                let made_dyn = (data.statements.iter()).any(|statement| {
                    matches!(&statement.kind, StatementKind::Assign(assign)
                        if matches!(&assign.1, Rvalue::Cast(CastKind::PointerCoercion(PointerCoercion::Unsize, _), op, _)
                            if names(op.ty(body, tcx))))
                });
                if made_dyn {
                    return true;
                }
                if let TerminatorKind::Call { func, args, .. } = &data.terminator().kind {
                    let given_one = (args.iter()).any(|arg| names(arg.node.ty(body, tcx)));
                    let calls_one = match *func.ty(body, tcx).kind() {
                        ty::FnDef(callee, callee_args) => relies(callee, callee_args.skip_binder(), given_one),
                        _ => given_one,
                    };
                    if calls_one {
                        return true;
                    }
                }
            }
            // Each function it names as a value, which may be called later.
            if (crate::instances::called(body).into_iter())
                .any(|(callee, callee_args)| relies(callee, callee_args, false))
            {
                return true;
            }
        }
        false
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

/// How a value generic code takes is read through to the functions inside
/// it it calls (`called_within`, #2721), as `$readThrough` takes it: a
/// function through boxes read through so many of them, the parts of a
/// tuple, each item of an array or a `Vec`, and what an `Option` holds;
/// and a struct's fields, of a function or an iterator its caller holds
/// in a field's box (#2724).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ReadThrough {
    Reads(usize),
    Parts(Vec<Option<ReadThrough>>),
    Each(Box<ReadThrough>),
    Some(Box<ReadThrough>),
    /// A struct's fields by name, each read through (#2724).
    Fields(Vec<(String, ReadThrough)>),
}

impl ReadThrough {
    /// Its runtime code: the number of boxes read through, a list of a
    /// tuple's parts, each `0` as it is, `{ each }` of the items, `{
    /// some }` of what an `Option` holds and `{ fields }` of a struct's.
    fn code(&self) -> Expr {
        match self {
            ReadThrough::Reads(reads) => Expr::int(*reads as i128),
            ReadThrough::Parts(parts) => Expr::array(
                (parts.iter())
                    .map(|part| part.as_ref().map_or_else(|| Expr::int(0), ReadThrough::code))
                    .collect(),
            ),
            ReadThrough::Each(item) => Expr::object(vec![Prop::Field("each".into(), item.code())]),
            ReadThrough::Some(held) => Expr::object(vec![Prop::Field("some".into(), held.code())]),
            ReadThrough::Fields(fields) => {
                let fields = (fields.iter()).map(|(key, field)| Prop::Field(key.clone(), field.code()));
                Expr::object(vec![Prop::Field("fields".into(), Expr::object(fields.collect()))])
            }
        }
    }

    /// `value` read through so, `$readThrough(fs, { each: 1 })`.
    pub fn given(&self, value: Expr) -> Expr {
        Expr::call_helper("$readThrough", vec![value, self.code()])
    }
}

/// What a field of a type of the crate's own holds what its caller gives
/// in, as generic code has it (`field_boxed`, #2724).
enum FieldBox<'tcx> {
    /// So many boxes generic code doesn't read, each read through: `1` of
    /// a closure's or an iterator's `$cellOf(c)` where generic code holds
    /// the type parameter as the value itself.
    Read(usize),
    /// The box generic code reads itself, of a field it has as `&mut F`.
    Own,
    /// A box generic code holds as the value, `I` bound by `IntoIterator`,
    /// of what's no value it holds so, a `&mut Vec<u32>`'s `$cellOf(v)`,
    /// which no read through gives: refused where generic code may step it.
    Apart(Ty<'tcx>),
}

/// Every type `body` names: its locals' and its constants', a function's
/// a call names, `Option::map_or::<_, _, {closure}>`, among them (#2724).
fn named_types<'tcx>(body: &rustc_middle::mir::Body<'tcx>) -> Vec<Ty<'tcx>> {
    use rustc_middle::mir::visit::{TyContext, Visitor};
    struct Named<'tcx>(Vec<Ty<'tcx>>);
    impl<'tcx> Visitor<'tcx> for Named<'tcx> {
        fn visit_ty(&mut self, ty: Ty<'tcx>, _: TyContext) {
            self.0.push(ty);
        }
    }
    let mut named = Named(Vec::new());
    named.visit_body(body);
    named.0
}

/// Whether trait `id` is `Sized`, `MetaSized` or `PointeeSized`, which a
/// type parameter's bound names of itself alone.
fn is_sizedness(tcx: TyCtxt<'_>, id: DefId) -> bool {
    [LangItem::Sized, LangItem::MetaSized, LangItem::PointeeSized]
        .into_iter()
        .any(|item| tcx.is_lang_item(id, item))
}
