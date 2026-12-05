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
    /// and its write through lost (#2720). Not of what isn't a function, a
    /// struct an aggregate makes holding the `&mut`, which gives it back
    /// (`fn_like_sig`, #2061).
    fn only_called_param(&self, def_id: DefId, param: Ty<'tcx>) -> bool {
        let Some(sig) = crate::traits::fn_like_sig(self.tcx, def_id) else {
            return false;
        };
        let tcx = self.tcx;
        let bound_as_called = |clause: ty::Clause<'tcx>| match clause.as_trait_clause() {
            Some(bound) if bound.self_ty().skip_binder() == param => {
                let id = bound.def_id();
                tcx.fn_trait_kind_from_def_id(id).is_some() || tcx.trait_is_auto(id) || is_sizedness(tcx, id)
            }
            _ => clause.as_projection_clause().is_none_or(|equal| {
                let term = equal.skip_binder().projection_term;
                term.self_ty() != param || tcx.fn_trait_kind_from_def_id(term.trait_def_id(tcx)).is_some()
            }),
        };
        let mentions = |ty: Ty<'tcx>| ty.walk().any(|part| part.as_type() == Some(param));
        tcx.param_env(def_id).caller_bounds().all(bound_as_called)
            && !mentions(sig.output())
            && sig.inputs().iter().filter(|&&input| mentions(input)).count() <= 1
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

/// Whether trait `id` is `Sized`, `MetaSized` or `PointeeSized`, which a
/// type parameter's bound names of itself alone.
fn is_sizedness(tcx: TyCtxt<'_>, id: DefId) -> bool {
    [LangItem::Sized, LangItem::MetaSized, LangItem::PointeeSized]
        .into_iter()
        .any(|item| tcx.is_lang_item(id, item))
}
