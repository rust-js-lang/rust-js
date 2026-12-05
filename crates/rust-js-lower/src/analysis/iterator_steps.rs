//! Which type parameters given as they are, with an `Iterator` dictionary
//! (ADR 0411), or an extension's, `DoubleEndedIterator`'s or
//! `ExactSizeIterator`'s (ADR 0487), each function steps by each: it's given
//! a dictionary only then, as a parameter nothing steps by it needs none.

use crate::iterators::{given_as_it_is, given_by_its_trait};
use crate::recognition::{
    StdItem, is_extension_entry, is_iterator_extension, is_std_crate, is_std_def, std_item, trait_method,
};
use crate::{Body, FnInfo, fn_def};
use rust_js_program::collections::{IndexMap, IndexSet};
use rustc_hir::def::DefKind;
use rustc_middle::thir::ExprKind;
use rustc_middle::ty::{self, TyCtxt};
use rustc_span::def_id::DefId;

/// A function's, or an impl's, type parameter, by its index.
type Param = (DefId, u32);

/// Each struct or enum a body read from its MIR alone makes, by its type:
/// what it holds of the body's parameters, its impls may step.
pub(super) fn body_aggregates<'tcx>(tcx: TyCtxt<'tcx>, body: &Body<'tcx>) -> Vec<ty::Ty<'tcx>> {
    if !body.thir.exprs.is_empty() {
        return Vec::new();
    }
    let Some(mir) = body.mir.as_ref() else {
        return Vec::new();
    };
    let mut made = Vec::new();
    for data in mir.body.basic_blocks.iter() {
        // And std's struct a std function makes where it's no iterator,
        // `StepBy::new`'s, which this body makes one (ADR 0917).
        if let Some(terminator) = &data.terminator
            && let rustc_middle::mir::TerminatorKind::Call { func, destination, .. } = &terminator.kind
            && func.const_fn_def().is_some_and(|(callee, args)| {
                crate::recognition::makes_no_iterator(tcx, mir.body.typing_env(tcx), callee, args)
            })
        {
            made.push(destination.ty(&mir.body.local_decls, tcx).ty);
        }
        for statement in &data.statements {
            if let rustc_middle::mir::StatementKind::Assign(assign) = &statement.kind
                && let rustc_middle::mir::Rvalue::Aggregate(kind, _) = &assign.1
                && let rustc_middle::mir::AggregateKind::Adt(..) = **kind
            {
                made.push(assign.0.ty(&mir.body.local_decls, tcx).ty);
            }
        }
    }
    made
}

/// Each closure a body read from its MIR alone makes whose own function
/// isn't the body's, as rustc's MIR inlines that function, std's
/// `flatten::<U, Acc>` into `FlattenCompat::rfold`: that function, and its
/// generics as the body gives them, the closure's parent args (ADR 0899).
pub(super) fn body_inlined_closures<'tcx>(
    tcx: TyCtxt<'tcx>,
    body: &Body<'tcx>,
) -> Vec<(DefId, ty::GenericArgsRef<'tcx>)> {
    let Some(mir) = body.mir.as_ref() else {
        return Vec::new();
    };
    let root = tcx.typeck_root_def_id(body.def_id);
    let mut made = Vec::new();
    for data in mir.body.basic_blocks.iter() {
        for statement in &data.statements {
            if let rustc_middle::mir::StatementKind::Assign(assign) = &statement.kind
                && let rustc_middle::mir::Rvalue::Aggregate(kind, _) = &assign.1
                && let rustc_middle::mir::AggregateKind::Closure(closure, args) = **kind
                && tcx.typeck_root_def_id(closure) != root
            {
                let own = tcx.typeck_root_def_id(closure);
                made.push((own, tcx.mk_args(args.as_closure().parent_args())));
            }
        }
    }
    made
}

/// Each function a body names, called or taken as a value, with its
/// arguments: of its THIR, each function value; of a body read from its
/// MIR alone, a std one's (ADR 0561), each constant of a
/// function's type.
pub(super) fn body_fn_defs<'tcx>(body: &Body<'tcx>) -> Vec<(DefId, ty::GenericArgsRef<'tcx>)> {
    if !body.thir.exprs.is_empty() {
        return (body.thir.exprs.iter())
            .filter_map(|expr| match (&expr.kind, fn_def(expr.ty)) {
                (ExprKind::ZstLiteral { .. }, Some(def)) => Some(def),
                _ => None,
            })
            .collect();
    }
    let Some(mir) = body.mir.as_ref() else {
        return Vec::new();
    };
    struct FnDefs<'tcx>(Vec<(DefId, ty::GenericArgsRef<'tcx>)>);
    impl<'tcx> rustc_middle::mir::visit::Visitor<'tcx> for FnDefs<'tcx> {
        fn visit_const_operand(
            &mut self,
            constant: &rustc_middle::mir::ConstOperand<'tcx>,
            _: rustc_middle::mir::Location,
        ) {
            if let Some(def) = fn_def(constant.ty()) {
                self.0.push(def);
            }
        }
    }
    let mut found = FnDefs(Vec::new());
    rustc_middle::mir::visit::Visitor::visit_body(&mut found, &mir.body);
    found.0
}

/// Each `(function, parameter, trait)` whose dictionary is given: one given
/// as it is that the function steps by the trait, a method of it of a value
/// of it, `Iterator`'s of an `IntoIterator`'s, or of another iterator it's
/// given to, `chain(it)`'s; the crate's iterator holding it, or a function
/// it's passed to that does. An impl's, of its dictionary, if any of its
/// items does.
pub(crate) fn stepped_params<'tcx>(
    tcx: TyCtxt<'tcx>,
    all_bodies: &[&Body<'tcx>],
    fns: &IndexMap<DefId, FnInfo>,
    foreign: &crate::library::Foreign<'_, 'tcx>,
) -> IndexSet<(DefId, u32, DefId)> {
    let iterator = std_item(tcx, StdItem::Iterator);
    let next = trait_method(tcx, iterator, "next");
    let size_hint = trait_method(tcx, iterator, "size_hint");
    let into_iter = trait_method(tcx, std_item(tcx, StdItem::IntoIterator), "into_iter");
    let mut stepped: IndexSet<(DefId, u32, DefId)> = IndexSet::default();
    // A caller's parameter given on as a callee's, which steps it if that does.
    let mut passed: Vec<(Param, Param)> = Vec::new();
    for body in all_bodies {
        let caller = tcx.typeck_root_def_id(body.def_id);
        let typing_env = ty::TypingEnv::post_analysis(tcx, caller);
        // A caller's parameter given to a library's function, stepped by
        // what its manifest says (`library_steps`).
        let steps_through =
            |stepped: &mut IndexSet<(DefId, u32, DefId)>, callee: DefId, args: ty::GenericArgsRef<'tcx>| {
                let steps = library_steps(tcx, foreign, callee, args);
                stepped.extend(steps.into_iter().map(|(param, by)| (caller, param, by)));
            };
        let pass_on = |passed: &mut Vec<_>, callee: DefId, args: ty::GenericArgsRef<'tcx>| {
            for (index, arg) in args.iter().enumerate() {
                // Or a reference to one, `&mut Self` given as an `I:
                // IntoIterator`, made a JS iterator of it (ADR 0551).
                if let Some(ty) = arg.as_type()
                    && let ty::Param(param) = ty.peel_refs().kind()
                    && !given_by_its_trait(tcx, callee, index as u32)
                {
                    passed.push(((caller, param.index), (callee, index as u32)));
                }
            }
        };
        // What a call steps, as `followed` found it: what it's given, passed
        // on to it where it's compiled here; a library's, as its manifest
        // says. Whether it's either.
        let follow_of = |stepped: &mut IndexSet<(DefId, u32, DefId)>,
                         passed: &mut Vec<_>,
                         found: Option<Followed>,
                         callee: DefId,
                         args: ty::GenericArgsRef<'tcx>| {
            match found {
                Some(Followed::Here) => pass_on(passed, callee, args),
                Some(Followed::Library(steps)) => {
                    stepped.extend(steps.into_iter().map(|(param, by)| (caller, param, by)));
                }
                None => return false,
            }
            true
        };
        // Of a call of `callee` (`followed`).
        let follow = |stepped: &mut IndexSet<(DefId, u32, DefId)>,
                      passed: &mut Vec<_>,
                      callee: DefId,
                      args: ty::GenericArgsRef<'tcx>| {
            follow_of(stepped, passed, followed(tcx, fns, foreign, callee, args), callee, args)
        };
        // Of an iterator's `next` the caller holds a value of
        // (`followed_held`).
        let follow_held = |stepped: &mut IndexSet<(DefId, u32, DefId)>,
                           passed: &mut Vec<_>,
                           held: ty::Ty<'tcx>,
                           instance: ty::Instance<'tcx>| {
            let found = followed_held(tcx, fns, foreign, held, instance);
            follow_of(stepped, passed, found, instance.def_id(), instance.args)
        };
        // A closure it makes of a function rustc's MIR inlined: that
        // function's parameters, as if it were called (ADR 0899).
        for (own, args) in body_inlined_closures(tcx, body) {
            pass_on(&mut passed, own, args);
        }
        // A parameter a body read from its MIR holds in a struct, `Peekable {
        // iter: self, .. }` of std's `peekable` (ADR 0561):
        // stepped as the struct's impl steps it, its `next`'s and its
        // `size_hint`'s, which a compiled std iterator is made knowing: a
        // `Rev<I>`'s steps `I` by `DoubleEndedIterator` and hints by
        // `Iterator`.
        for held in body_aggregates(tcx, body) {
            for method in [next, size_hint] {
                if let Ok(Some(instance)) =
                    crate::items::resolve_instance_in(tcx, typing_env, method, tcx.mk_args(&[held.into()]))
                {
                    follow(&mut stepped, &mut passed, instance.def_id(), instance.args);
                }
            }
        }
        for (callee, args) in body_fn_defs(body) {
            let held_stepped = held_iterators_stepped(tcx, typing_env, fns, (callee, args));
            // `C::from_iter(items)`, which `items.collect()` is (ADR 0160):
            // `items` stepped as `into_iter()` makes an iterator of them and
            // `collect` steps it, the crate's own by its `next` (#838).
            let (callee, args) = match crate::recognition::from_iter_given(tcx, callee, args) {
                Some(given) => (into_iter, tcx.mk_args(&[given.into()])),
                None => (callee, args),
            };
            // Each library impl whose dictionary its bounds make of what the
            // caller gives, itertools' `impl<T: Iterator> Itertools for T` of
            // an `I` of the caller's, down through that impl's own bounds:
            // what the impl steps of it, as its manifest says, which its
            // dictionary then takes, the caller steps, as it makes that
            // dictionary, whether or not the method called steps it (#1409).
            let mut asked: Vec<(DefId, ty::GenericArgsRef<'tcx>)> = vec![(callee, args)];
            let mut seen: IndexSet<(DefId, ty::GenericArgsRef<'tcx>)> = IndexSet::default();
            while let Some((of, of_args)) = asked.pop() {
                if !seen.insert((of, of_args)) || seen.len() > 64 {
                    continue;
                }
                for (clause, _) in tcx.clauses_of(of).instantiate(tcx, of_args) {
                    let Some(bound) = clause.skip_normalization().as_trait_clause() else {
                        continue;
                    };
                    let bound = tcx.instantiate_bound_regions_with_erased(bound).trait_ref;
                    if !rustc_middle::ty::TypeVisitableExt::has_param(&bound) {
                        continue;
                    }
                    let Some((imp, impl_args)) = crate::traits::evidence_impl(tcx, typing_env, bound) else {
                        continue;
                    };
                    // The crate's own are followed where their methods are
                    // called (below); a library's it compiles itself, as the
                    // crate's own impls are, by what its analysis finds it
                    // steps (`lowered_impls`).
                    if imp.is_local() {
                        continue;
                    }
                    if !follow(&mut stepped, &mut passed, imp, impl_args) {
                        continue;
                    }
                    asked.push((imp, impl_args));
                }
            }
            // A std-private trait's method whose impl the caller's type picks,
            // `FuseImpl::next`'s of a `Fuse<I>` (ADR 0561): stepped as either
            // impl's method steps it.
            if let Some(spec) = crate::recognition::fact_specialization(tcx, typing_env, callee, args) {
                let impl_args = spec.selected.1;
                for method in spec.methods() {
                    follow(&mut stepped, &mut passed, method, impl_args);
                    // A std adapter of the caller's parameter it's given,
                    // `FlatMap`'s `Map<I, F>` that `FlattenCompat`'s back
                    // asks a `DoubleEndedIterator` of: what that adapter's
                    // impl asks of it, `I`'s (ADR 0903).
                    let Some(imp) = tcx.impl_of_assoc(method) else { continue };
                    for (clause, _) in tcx.clauses_of(imp).instantiate(tcx, impl_args) {
                        let Some(bound) = clause.skip_normalization().as_trait_clause() else {
                            continue;
                        };
                        let held = bound.self_ty().skip_binder();
                        if matches!(held.kind(), ty::Adt(..)) && is_iterator_extension(tcx, bound.def_id()) {
                            // And `Iterator`, which each extends.
                            let asked = impl_asks(tcx, typing_env, bound.def_id(), held).unwrap_or_default();
                            for (param, by) in asked {
                                stepped.extend([(caller, param, by), (caller, param, iterator)]);
                            }
                        }
                    }
                }
                continue;
            }
            // A std function rust-js lowers itself, no manifest's, given as
            // an iterable a caller's parameter given as it is, a `Debug`
            // builder's `entries(items)` or `Extend::extend(items)`: stepped
            // by `Iterator`, as std's body steps it, which only its
            // dictionary does (#1147).
            if is_std_crate(tcx, callee) && foreign.item(callee).is_none() {
                let iterables = (std_iterables_given(tcx, callee, args).into_iter()).filter(|&(param, theirs)| {
                    given_as_it_is(tcx, (caller, None), param) && iterable_bound(tcx, callee, theirs)
                });
                stepped.extend(iterables.map(|(param, _)| (caller, param.index, iterator)));
            }
            // What it steps by, as an iterator's method (`steps_by`).
            let by = steps_by(tcx, callee);
            if !by.is_empty()
                && let Some(self_ty) = args.types().next()
            {
                // Through a reference or a `Box`, what it steps, a `Box<I>`'s
                // `I` (`iterator_held`, #1611).
                let self_ty = crate::recognition::iterator_held(self_ty);
                // Another iterator it's given, `chain(other)`'s, stepped
                // with it.
                for given in args.types().skip(1) {
                    if let ty::Param(param) = given.peel_refs().kind() {
                        stepped.insert((caller, param.index, iterator));
                    }
                }
                // A value of the parameter itself, stepped; or a std adapter
                // of it, `it.map(f)`'s, stepped from its back or counted,
                // which asks that of it, as a `Map` is double-ended where its
                // source is (ADR 0488). Its `Iterator`'s, made where the
                // adapter's made, by `map`.
                if let ty::Param(param) = self_ty.kind() {
                    stepped.extend(by.iter().map(|&by| (caller, param.index, by)));
                    continue;
                }
                if let ty::Adt(adt, adapted) = self_ty.kind()
                    && is_std_crate(tcx, adt.did())
                {
                    for &by in by.iter().filter(|&&by| by != iterator) {
                        // A compiled std iterator's, `Peekable<I>`'s (ADR
                        // 0561): its compiled impl's, by what its manifest
                        // says it steps; a rewrite's, `len()`'s, nothing.
                        // Of std's own bodies being compiled, one of them,
                        // `Skip::rfold`'s `self.try_rfold(..)`: what it's given
                        // passed on, as it steps it (ADR 0927).
                        if crate::recognition::is_compiled_std_iterator(tcx, self_ty) {
                            // The extension's own method the adapter writes
                            // none of, `Map`'s `nth_back`, its trait's default,
                            // which steps the adapter from its back, by its
                            // `next_back` or its own `try_rfold`, each of which
                            // asks what `next_back` does of what it holds, `I`'s
                            // back: what its `next_back` steps (#811).
                            let mut defaulted = false;
                            if let Ok(Some(instance)) = crate::items::resolve_instance_in(tcx, typing_env, callee, args)
                            {
                                follow(&mut stepped, &mut passed, instance.def_id(), instance.args);
                                defaulted = tcx.trait_of_assoc(callee) == Some(by)
                                    && tcx.trait_of_assoc(instance.def_id()) == Some(by);
                            }
                            // And, where it's asked of it, `rev()`'s, what its
                            // compiled methods a use site gives `$knowing`
                            // step, its `next_back` and `nth_back`, and its
                            // `len`, by their manifests: a held
                            // `Enumerate<I>`'s back asks `I`'s length too (ADR
                            // 0871).
                            let asked = tcx.trait_of_assoc(callee) != Some(by);
                            if (asked || defaulted) && crate::recognition::is_double_ended(tcx, by) {
                                let exact = crate::recognition::exact_size_iterator_trait(tcx);
                                let given = match defaulted {
                                    true => vec![(Some(by), "next_back")],
                                    false => vec![(Some(by), "next_back"), (Some(by), "nth_back"), (exact, "len")],
                                };
                                for (tr, name) in given {
                                    let Some(tr) = tr else { continue };
                                    let method = trait_method(tcx, tr, name);
                                    if let Ok(Some(instance)) =
                                        crate::traits::resolve(tcx, typing_env, method, tcx.mk_args(&[self_ty.into()]))
                                        && foreign.item(instance.def_id()).is_some()
                                    {
                                        steps_through(&mut stepped, instance.def_id(), instance.args);
                                    }
                                }
                            }
                            continue;
                        }
                        // One not compiled, an adapter of its meaning alone, a
                        // `filter`'s: the same of each it holds, which is what
                        // each such impl asks (#382). One whose impl asks more,
                        // `Enumerate<I>`'s back `I`'s length, is compiled,
                        // above (ADR 0871).
                        stepped.extend(adapted.types().filter_map(|ty| match ty.peel_refs().kind() {
                            ty::Param(param) => Some((caller, param.index, by)),
                            _ => None,
                        }));
                    }
                }
                // The crate's iterator holding it, or a library's, stepped by
                // its impl's `next`, as `followed_held` says (#1420). A
                // compiled std iterator holding it, `Peekable<I>` (ADR 0561),
                // is a JS iterator, stepped with no dictionary of it; what its
                // compiled impl of an extension takes, `next_back`'s of `I:
                // DoubleEndedIterator`, its manifest says.
                for &(held, instance) in &held_stepped {
                    follow_held(&mut stepped, &mut passed, held, instance);
                }
                continue;
            }
            // A function of the crate's, or an impl's item, a dictionary's
            // made of the impl's evidence.
            let resolved = match crate::items::resolve_instance_in(tcx, typing_env, callee, args) {
                Ok(Some(instance)) if fns.contains_key(&instance.def_id()) => instance,
                // A library's, by what its manifest says it steps.
                Ok(Some(instance)) => {
                    follow(&mut stepped, &mut passed, instance.def_id(), instance.args);
                    continue;
                }
                // A trait's method of a type parameter, its dictionary's: what
                // it's given as the trait declares it, a parameter given as a
                // JS iterator made of one given on (ADR 0551).
                Ok(None) if tcx.trait_of_assoc(callee).is_some() => {
                    pass_on(&mut passed, callee, args);
                    continue;
                }
                _ => continue,
            };
            pass_on(&mut passed, resolved.def_id(), resolved.args);
            if let Some(imp) = tcx.trait_impl_of_assoc(resolved.def_id()) {
                pass_on(&mut passed, imp, resolved.args);
                // Each impl whose dictionary the impl's own bounds make of
                // what the caller gives it, a `Chain<Token<I>, _>: Parser`'s
                // `L: Parser` of a `Token<I>`, down to one given a parameter
                // of the caller's as it is: what that impl steps of it, the
                // caller steps, as it makes that dictionary (#1062).
                let mut asked: Vec<(DefId, ty::GenericArgsRef<'tcx>)> = vec![(imp, resolved.args)];
                let mut seen: IndexSet<(DefId, ty::GenericArgsRef<'tcx>)> = IndexSet::default();
                while let Some((imp, args)) = asked.pop() {
                    if !seen.insert((imp, args)) || seen.len() > 64 {
                        continue;
                    }
                    for (clause, _) in tcx.clauses_of(imp).instantiate(tcx, args) {
                        let Some(bound) = clause.skip_normalization().as_trait_clause() else {
                            continue;
                        };
                        let bound = tcx.instantiate_bound_regions_with_erased(bound).trait_ref;
                        let Ok(bound) = tcx.try_normalize_erasing_regions(typing_env, ty::Unnormalized::new_wip(bound))
                        else {
                            continue;
                        };
                        if !rustc_middle::ty::TypeVisitableExt::has_param(&bound) {
                            continue;
                        }
                        let Some((held, held_args)) = crate::traits::evidence_impl(tcx, typing_env, bound) else {
                            continue;
                        };
                        if !crate::traits::is_lowered_impl(foreign, held) {
                            continue;
                        }
                        pass_on(&mut passed, held, held_args);
                        asked.push((held, held_args));
                    }
                }
            }
            // The crate's iterator holding it, or a library's, given where a
            // generic iterator goes: a JS iterator, stepped by its impl's
            // `next` (ADR 0061), as `followed` says.
            for &(held, instance) in &held_stepped {
                follow_held(&mut stepped, &mut passed, held, instance);
            }
        }
    }
    // A trait's default an impl keeps is copied into it (ADR 0049): what it
    // steps of its `Self`, or of a trait's parameter, it steps of the impl's
    // argument for it, a type parameter of the impl's, `T` of `impl<T:
    // Iterator> Trait for T`, as a function steps one passed on; or, of the
    // crate's iterator holding them, `Holder<I>`, what its impl's `next`
    // steps, where it's stepped (ADR 0492).
    let mut kept_through: Vec<(Param, Kept)> = Vec::new();
    // The crate's impls, and its libraries' it compiles itself, whose
    // dictionaries it makes (ADR 0914, amended; #1409).
    let impls = crate::traits::lowered_impls(tcx, foreign);
    for &(trait_id, imp) in &impls {
        let typing_env = ty::TypingEnv::post_analysis(tcx, imp);
        let trait_ref = tcx.impl_trait_ref(imp).instantiate_identity().skip_normalization();
        let overridden = tcx.impl_item_implementor_ids(imp);
        let kept = (tcx.associated_items(trait_id).in_definition_order())
            .filter(|item| item.is_fn() && item.defaultness(tcx).has_value() && !overridden.contains_key(&item.def_id));
        for item in kept {
            for (index, arg) in trait_ref.args.iter().enumerate() {
                let Some(ty) = arg.as_type() else { continue };
                let default = (item.def_id, index as u32);
                if let ty::Param(param) = ty.kind() {
                    passed.push(((imp, param.index), default));
                } else if let Ok(Some(instance)) =
                    crate::items::resolve_instance_in(tcx, typing_env, next, tcx.mk_args(&[ty.into()]))
                {
                    match followed_held(tcx, fns, foreign, ty, instance) {
                        Some(Followed::Here) => {
                            for (at, held) in instance.args.iter().enumerate() {
                                if let Some(held) = held.as_type()
                                    && let ty::Param(param) = held.kind()
                                {
                                    let edge = ((imp, param.index), (instance.def_id(), at as u32));
                                    kept_through.push((default, Kept::Passed(edge)));
                                }
                            }
                        }
                        // A library's iterator holding them, by what its
                        // manifest says its `next` steps (#1420).
                        Some(Followed::Library(steps)) => kept_through.extend(
                            steps
                                .into_iter()
                                .map(|(param, by)| (default, Kept::Stepped((imp, param), by))),
                        ),
                        None => {}
                    }
                }
            }
        }
    }
    // An impl's associated type bound by `Iterator`, `IntoIterator`'s
    // `IntoIter`: its dictionary gives that type's, made of the impl's
    // evidence, so the impl steps what that type's `next` steps, of a
    // parameter passed on as it is, or held in a std adapter, `Fuse<I>`
    // (ADR 0527).
    for &(_, imp) in &impls {
        let typing_env = ty::TypingEnv::post_analysis(tcx, imp);
        for item in tcx
            .associated_items(imp)
            .in_definition_order()
            .filter(|item| item.is_type())
        {
            let Some(declared) = item.trait_item_def_id() else {
                continue;
            };
            let iterates = (tcx.item_bounds(declared).skip_binder().iter())
                .filter_map(|clause| clause.as_trait_clause())
                .any(|p| p.def_id() == iterator);
            let value = tcx.type_of(item.def_id).instantiate_identity().skip_normalization();
            // A method's `-> impl Iterator`, rustc's associated type of it:
            // the type its body hides, `I` of `self.0.clone()` (#2342).
            let value = match *value.kind() {
                ty::Alias(
                    _,
                    ty::AliasTy {
                        kind: ty::Opaque { def_id },
                        args,
                        ..
                    },
                ) if def_id.is_local() => tcx.type_of(def_id).instantiate(tcx, args).skip_normalization(),
                _ => value,
            };
            // The impl's own parameter, `type Iter = I`: its dictionary's
            // entries of the type's bounds are `I`'s, by each the trait
            // declares, `Iterator` and its extensions (ADR 0106, #972).
            if let ty::Param(param) = value.kind() {
                let extensions: Vec<DefId> = (tcx.item_bounds(declared).skip_binder().iter())
                    .filter_map(|clause| clause.as_trait_clause())
                    .map(|p| p.def_id())
                    .filter(|&tr| is_iterator_extension(tcx, tr))
                    .collect();
                if iterates || !extensions.is_empty() {
                    stepped.insert((imp, param.index, iterator));
                }
                stepped.extend(extensions.into_iter().map(|tr| (imp, param.index, tr)));
                continue;
            }
            let Ok(Some(instance)) =
                crate::items::resolve_instance_in(tcx, typing_env, next, tcx.mk_args(&[value.into()]))
            else {
                continue;
            };
            if !iterates {
                continue;
            }
            match followed_held(tcx, fns, foreign, value, instance) {
                Some(Followed::Here) => {}
                // A library's iterator holding them, by what its manifest
                // says its `next` steps (#1420).
                Some(Followed::Library(steps)) => {
                    stepped.extend(steps.into_iter().map(|(param, by)| (imp, param, by)));
                    continue;
                }
                None => continue,
            }
            for (at, held) in instance.args.iter().enumerate() {
                let Some(held) = held.as_type() else { continue };
                match held.kind() {
                    ty::Param(param) => passed.push(((imp, param.index), (instance.def_id(), at as u32))),
                    _ => stepped.extend(held.walk().filter_map(|part| match part.as_type()?.kind() {
                        ty::Param(param) => Some((imp, param.index, iterator)),
                        _ => None,
                    })),
                }
            }
        }
    }
    // An impl's, of each item's.
    let items: Vec<(DefId, DefId)> = fns
        .keys()
        .filter_map(|&id| Some((id, tcx.trait_impl_of_assoc(id)?)))
        .collect();
    // A parameter given as a JS iterator (ADR 0061), not as it is, takes
    // one made of the dictionaries its bounds ask: its `Iterator`'s, and its
    // extensions', its back and its length (ADR 0487).
    let as_js_iterator = |(id, index): (DefId, u32)| -> Vec<DefId> {
        let generics = tcx.generics_of(id);
        if !matches!(tcx.def_kind(id), DefKind::Fn | DefKind::AssocFn) || generics.count() <= index as usize {
            return Vec::new();
        }
        let param = generics.param_at(index as usize, tcx);
        if !matches!(param.kind, ty::GenericParamDefKind::Type { .. }) {
            return Vec::new();
        }
        let param = ty::ParamTy::new(param.index, param.name);
        let bounds: Vec<DefId> = (tcx.clauses_of(id).instantiate_identity(tcx).into_iter())
            .filter_map(|(clause, _)| clause.skip_normalization().as_trait_clause())
            .filter(|p| p.self_ty().skip_binder() == param.to_ty(tcx))
            .map(|p| p.def_id())
            .collect();
        // An `IntoIterator`'s too, given the JS iterator of what it's given.
        let iterates = bounds
            .iter()
            .any(|&tr| tr == iterator || is_iterator_extension(tcx, tr) || is_std_def(tcx, tr, StdItem::IntoIterator));
        if !iterates || given_as_it_is(tcx, (id, None), param) {
            return Vec::new();
        }
        let extensions = bounds.into_iter().filter(|&tr| is_iterator_extension(tcx, tr));
        std::iter::once(iterator).chain(extensions).collect()
    };
    let mut changed = true;
    while changed {
        changed = false;
        // The crate's iterator a kept default steps, its `Self`: its impl's
        // `next`'s, passed on.
        for &(default, kept) in &kept_through {
            if !stepped.iter().any(|&(id, index, _)| (id, index) == default) {
                continue;
            }
            match kept {
                Kept::Passed(edge) if !passed.contains(&edge) => {
                    passed.push(edge);
                    changed = true;
                }
                Kept::Stepped((id, index), by) if stepped.insert((id, index, by)) => changed = true,
                _ => {}
            }
        }
        for &(from, to) in &passed {
            let by: Vec<DefId> = (stepped.iter())
                .filter(|&&(id, index, _)| (id, index) == to)
                .map(|&(.., by)| by)
                .chain(as_js_iterator(to))
                .collect();
            for by in by {
                if stepped.insert((from.0, from.1, by)) {
                    changed = true;
                }
            }
        }
        for &(item, imp) in &items {
            let asked: Vec<(u32, DefId)> = (stepped.iter())
                .filter(|(id, ..)| *id == item)
                .map(|&(_, index, by)| (index, by))
                .collect();
            for (index, by) in asked {
                if stepped.insert((imp, index, by)) {
                    changed = true;
                }
            }
        }
    }
    stepped.retain(|&(id, index, _)| {
        matches!(tcx.def_kind(id), DefKind::Fn | DefKind::AssocFn | DefKind::Impl { .. })
            && tcx.generics_of(id).count() > index as usize
            && match tcx.generics_of(id).param_at(index as usize, tcx).kind {
                ty::GenericParamDefKind::Type { .. } => {
                    let param = tcx.generics_of(id).param_at(index as usize, tcx);
                    given_as_it_is(tcx, (id, None), ty::ParamTy::new(param.index, param.name))
                }
                _ => false,
            }
    });
    stepped
}

/// What a trait's default an impl keeps steps where it steps its `Self`, of
/// an iterator holding the impl's type parameters: a parameter passed on to
/// the crate's iterator's `next`, or one a library's steps (ADR 0492).
#[derive(Clone, Copy)]
enum Kept {
    Passed((Param, Param)),
    Stepped(Param, DefId),
}

/// What stepping `held` by `instance`, its `next`, steps, as `followed` says, of an iterator the caller holds a
/// value of, the crate's own or a library's (#1420). Not a std one's that
/// isn't compiled here, `Peekable<I>`'s: a JS iterator, which its compiled
/// impl steps with no dictionary of what it holds (ADR 0561).
fn followed_held<'tcx>(
    tcx: TyCtxt<'tcx>,
    fns: &IndexMap<DefId, FnInfo>,
    foreign: &crate::library::Foreign<'_, 'tcx>,
    held: ty::Ty<'tcx>,
    instance: ty::Instance<'tcx>,
) -> Option<Followed> {
    let of_std = matches!(held.kind(), ty::Adt(adt, _) if is_std_crate(tcx, adt.did()));
    match followed(tcx, fns, foreign, instance.def_id(), instance.args)? {
        Followed::Library(_) if of_std => None,
        found => Some(found),
    }
}

/// The iterators a call of `callee` with `args` holds that aren't a type
/// parameter of its caller's, each with its `next`, which the JS iterator
/// the call makes of it steps (ADR 0061): `self` of an iterator's method,
/// through a reference or a `Box` (`iterator_held`), the crate's
/// `Combinations<I>` of `it.by_ref().fold(..)`; and each type argument of a
/// call of a function compiled here, a `Pool<I>` given where a generic
/// iterator goes. The one answer of whose `next` a call steps, which
/// `stepped_params` follows for what it steps of the caller's parameters
/// (#1420) and the type-facts analysis for what it asks of them (#2327).
/// Not of a std trait's method whose impl a fact picks, followed as that
/// impl's methods are, `FuseImpl::next`'s (ADR 0561).
pub(super) fn held_iterators_stepped<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: ty::TypingEnv<'tcx>,
    fns: &IndexMap<DefId, FnInfo>,
    (callee, args): (DefId, ty::GenericArgsRef<'tcx>),
) -> Vec<(ty::Ty<'tcx>, ty::Instance<'tcx>)> {
    // `C::from_iter(items)`, which steps `items` as `into_iter()` makes an
    // iterator of them (ADR 0160).
    let (callee, args) = match crate::recognition::from_iter_given(tcx, callee, args) {
        Some(given) => (
            trait_method(tcx, std_item(tcx, StdItem::IntoIterator), "into_iter"),
            tcx.mk_args(&[given.into()]),
        ),
        None => (callee, args),
    };
    if crate::recognition::fact_specialization(tcx, typing_env, callee, args).is_some() {
        return Vec::new();
    }
    // Of each, a type parameter's resolves to no `next`, and is left out.
    let held: Vec<ty::Ty<'tcx>> = match args.types().next() {
        Some(self_ty) if !steps_by(tcx, callee).is_empty() => vec![crate::recognition::iterator_held(self_ty)],
        _ => match crate::items::resolve_instance_in(tcx, typing_env, callee, args) {
            Ok(Some(instance)) if fns.contains_key(&instance.def_id()) => instance.args.types().collect(),
            _ => Vec::new(),
        },
    };
    let next = trait_method(tcx, std_item(tcx, StdItem::Iterator), "next");
    (held.into_iter())
        .filter_map(|held| {
            let instance = crate::items::resolve_instance_in(tcx, typing_env, next, tcx.mk_args(&[held.into()]));
            Some((held, instance.ok()??))
        })
        .collect()
}

/// What a call of `callee`, an iterator's method, steps its `Self` by:
/// `Iterator`, of its own methods and `IntoIterator`'s, with the extensions
/// one asks of its `Self`, `rev()`'s `DoubleEndedIterator`; or an
/// extension, of `next_back` or `len`. None of another function.
fn steps_by(tcx: TyCtxt<'_>, callee: DefId) -> Vec<DefId> {
    let iterator = std_item(tcx, StdItem::Iterator);
    match tcx.trait_of_assoc(callee) {
        Some(tr) if is_std_def(tcx, tr, StdItem::Iterator) || is_std_def(tcx, tr, StdItem::IntoIterator) => {
            let self_param = ty::Ty::new_param(tcx, 0, rustc_span::symbol::kw::SelfUpper);
            let asked = (tcx.clauses_of(callee).instantiate_identity(tcx).into_iter())
                .filter_map(|(clause, _)| clause.skip_normalization().as_trait_clause())
                .filter(|p| p.self_ty().skip_binder() == self_param && is_iterator_extension(tcx, p.def_id()))
                .map(|p| p.def_id());
            std::iter::once(iterator).chain(asked).collect()
        }
        // One's own entry, by its dictionary alone; another of its
        // methods, run on a JS iterator made of it, by `Iterator` too
        // (ADR 0488).
        Some(tr) if is_iterator_extension(tcx, tr) => match is_extension_entry(tcx, callee) {
            true => vec![tr],
            false => vec![tr, iterator],
        },
        // Another std trait's method that asks its `Self` be an
        // iterator, `TrustedRandomAccessNoCoerce::size`'s `where Self:
        // Iterator`, compiled as a function over it (ADR 0975).
        Some(tr) if is_std_crate(tcx, tr) && asks_self_iterator(tcx, callee, iterator) => vec![iterator],
        _ => Vec::new(),
    }
}

/// What a call of a resolved function, or an impl whose dictionary is
/// made, steps of its caller's type parameters: the one answer of each
/// place `stepped_params` follows one (ADR 0411, amended, #1420). One
/// compiled here, the crate's own or a library's it compiles itself (ADR
/// 0914), `Here`, steps what it's given as its own analysis finds, which
/// its caller passes on; a library's, `Library`, what its manifest says,
/// `library_steps`; `None` of any other, std's, which rust-js lowers itself.
enum Followed {
    Here,
    Library(Vec<(u32, DefId)>),
}

fn followed<'tcx>(
    tcx: TyCtxt<'tcx>,
    fns: &IndexMap<DefId, FnInfo>,
    foreign: &crate::library::Foreign<'_, 'tcx>,
    callee: DefId,
    args: ty::GenericArgsRef<'tcx>,
) -> Option<Followed> {
    let impl_here = matches!(tcx.def_kind(callee), DefKind::Impl { of_trait: true })
        && crate::traits::is_lowered_impl(foreign, callee);
    if fns.contains_key(&callee) || impl_here {
        return Some(Followed::Here);
    }
    (foreign.item(callee).is_some()).then(|| Followed::Library(library_steps(tcx, foreign, callee, args)))
}

/// Each of a caller's type parameters, by its index, that it gives
/// `callee`, a library's function, a compiled std body's among them (ADR
/// 0561), as one its manifest says it steps by a trait of its bounds, or a
/// supertrait of one, `Iterator` of an `I: DoubleEndedIterator`, and by
/// which: stepped by it in the caller.
fn library_steps<'tcx>(
    tcx: TyCtxt<'tcx>,
    foreign: &crate::library::Foreign<'_, 'tcx>,
    callee: DefId,
    args: ty::GenericArgsRef<'tcx>,
) -> Vec<(u32, DefId)> {
    let mut steps = Vec::new();
    for (index, arg) in args.iter().enumerate() {
        let Some(ty) = arg.as_type() else { continue };
        // Of what it holds through a reference or a `Box`, an
        // `Enumerate<Box<I>>`'s `I`, which `Box<I>`'s impls step as they're
        // stepped, by the same trait (`iterator_held`, #2369).
        let ty::Param(param) = crate::recognition::iterator_held(ty).kind() else {
            continue;
        };
        let generics = tcx.generics_of(callee);
        if generics.count() <= index {
            continue;
        }
        let theirs = generics.param_at(index, tcx);
        let theirs = ty::Ty::new_param(tcx, theirs.index, theirs.name);
        for (clause, _) in tcx.clauses_of(callee).instantiate_identity(tcx) {
            let Some(bound) = clause.skip_normalization().as_trait_clause() else {
                continue;
            };
            if bound.self_ty().skip_binder() != theirs {
                continue;
            }
            // And of an `IntoIterator`, `Iterator`'s of what it makes, its
            // `IntoIter`, which the dictionary the caller makes of it gives
            // (`IntoIterIterator`, ADR 0552): of a caller's `I: Iterator`,
            // `I` itself, stepped by the `Iterator` dictionary it's given,
            // never a JS iterator's (#2598).
            let made = is_std_def(tcx, bound.def_id(), StdItem::IntoIterator).then(|| std_item(tcx, StdItem::Iterator));
            for by in rustc_middle::ty::elaborate::supertrait_def_ids(tcx, bound.def_id()).chain(made) {
                if foreign.steps(callee, index as u32, by) {
                    steps.push((param.index, by));
                }
            }
        }
    }
    steps
}

/// What std's impl of `by`, an iterator's extension, for `adapter` asks of
/// the type parameters it holds, as rustc proves it: `I: ExactSizeIterator`
/// and `I: DoubleEndedIterator` of `Enumerate<I>: DoubleEndedIterator` (ADR
/// 0542). `None` where rustc names no impl.
fn impl_asks<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: ty::TypingEnv<'tcx>,
    by: DefId,
    adapter: ty::Ty<'tcx>,
) -> Option<Vec<(u32, DefId)>> {
    let tr = ty::TraitRef::new(tcx, by, [adapter]);
    let Ok(rustc_middle::traits::ImplSource::UserDefined(imp)) = crate::traits::select(tcx, typing_env, tr) else {
        return None;
    };
    let clauses = tcx.clauses_of(imp.impl_def_id).instantiate(tcx, imp.args);
    Some(
        (clauses.into_iter())
            .filter_map(|(clause, _)| clause.skip_normalization().as_trait_clause())
            .filter(|p| is_iterator_extension(tcx, p.def_id()))
            .filter_map(|p| match p.self_ty().skip_binder().kind() {
                ty::Param(param) => Some((param.index, p.def_id())),
                _ => None,
            })
            .collect(),
    )
}

/// Whether `method`, a trait's, bounds its `Self` by `iterator`, `where
/// Self: Iterator`.
fn asks_self_iterator(tcx: TyCtxt<'_>, method: DefId, iterator: DefId) -> bool {
    let self_param = ty::Ty::new_param(tcx, 0, rustc_span::symbol::kw::SelfUpper);
    (tcx.clauses_of(method).instantiate_identity(tcx).into_iter())
        .filter_map(|(clause, _)| clause.skip_normalization().as_trait_clause())
        .any(|bound| bound.self_ty().skip_binder() == self_param && bound.def_id() == iterator)
}

/// Each of `callee`'s own type parameters, not its impl's, that `args`
/// gives a caller's own, by value, and the callee's: what it may step as
/// an iterable it's given, `entries`' `I` (#1147); not what a type it's a
/// method of holds, `Peekable<I>`'s, which its own lowering steps.
fn std_iterables_given<'tcx>(
    tcx: TyCtxt<'tcx>,
    callee: DefId,
    args: ty::GenericArgsRef<'tcx>,
) -> Vec<(ty::ParamTy, ty::Ty<'tcx>)> {
    let generics = tcx.generics_of(callee);
    (args.iter().enumerate())
        .filter(|&(index, _)| generics.parent_count <= index && index < generics.count())
        .filter_map(|(index, arg)| match *arg.as_type()?.kind() {
            ty::Param(param) => {
                let theirs = generics.param_at(index, tcx);
                Some((param, ty::Ty::new_param(tcx, theirs.index, theirs.name)))
            }
            _ => None,
        })
        .collect()
}

/// Whether `callee` bounds its type parameter `theirs` by `IntoIterator` or
/// `Iterator`, which its body steps.
fn iterable_bound<'tcx>(tcx: TyCtxt<'tcx>, callee: DefId, theirs: ty::Ty<'tcx>) -> bool {
    let (iterator, into_iterator) = (std_item(tcx, StdItem::Iterator), std_item(tcx, StdItem::IntoIterator));
    (tcx.clauses_of(callee).instantiate_identity(tcx).into_iter())
        .filter_map(|(clause, _)| clause.skip_normalization().as_trait_clause())
        .any(|b| b.self_ty().skip_binder() == theirs && (b.def_id() == iterator || b.def_id() == into_iterator))
}
