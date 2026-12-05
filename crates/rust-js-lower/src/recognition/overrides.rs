//! Which of a trait's provided methods an impl in reach writes itself
//! (#2414): std's, the crate's or a library's, every impl rustc loads. Where
//! one does, a call of it on a type parameter may reach that impl, so it
//! goes through the dictionary, and each dictionary of the trait carries it,
//! the impl's own or the default (`in_std_dictionary`); where none does,
//! the default over `Self` is what every call runs, which a call may call
//! itself (traits/calls.rs). The one answer of both.

use rustc_middle::ty::TyCtxt;
use rustc_span::def_id::DefId;

/// Whether an impl rustc loads of `provided`'s trait writes its own
/// `provided`, a trait's provided method: std's `Vec` its
/// `Extend::extend_reserve`, std's `&mut B` its `BufRead::read_line`, a
/// crate's iterator its `partition`. A crate built on this one, which may
/// write one too, its manifest says (#2414's second step).
pub(crate) fn overridden_in_reach(tcx: TyCtxt<'_>, provided: DefId) -> bool {
    let caches = crate::session::caches(tcx);
    if let Some(answer) = caches.overridden.get(&provided) {
        return answer;
    }
    let answer = tcx.trait_of_assoc(provided).is_some_and(|trait_id| {
        tcx.defaultness(provided).has_value()
            && tcx
                .all_impls(trait_id)
                .any(|imp| tcx.impl_item_implementor_ids(imp).contains_key(&provided))
    });
    caches.overridden.keep(provided, answer)
}

/// Whether generic code's call of `provided`, a provided method of
/// `Iterator` or of `DoubleEndedIterator`, is Rust's dispatch on the steps
/// it holds, `$provided` (#2414, #2421, #2653): it's `dispatchable`, and an
/// impl of the crate's or a library's writes its own of it. Where none does, every call of it runs std's
/// default, or std's own impl's, whose body may forward it (#2653). In
/// `@rust-js/std`'s build, whose consumers' impls it can't see, every
/// `dispatchable` one: std's bodies that forward it to what they hold,
/// `Fuse::find`'s `I::find`, run what that carries (#2653). And where one
/// writes its own of what std's `Rev` runs it as, `rfind` of `find`
/// (`reversed_provided`): generic code's `find` of a `rev()` of an iterator
/// that writes its `rfind` alone runs that, as Rust's `Rev::find` does
/// (#2653). The one answer of where a call dispatches and of what a crate's
/// iterator carries (`own_provided`).
pub(crate) fn dispatched_override(tcx: TyCtxt<'_>, provided: DefId) -> bool {
    dispatchable(tcx, provided)
        && (crate::session::caches(tcx).std_bodies
            || written_not_by_std(tcx, provided)
            || reversed_provided(tcx, provided).is_some_and(|reversed| written_not_by_std(tcx, reversed)))
}

/// Whether `provided` is a provided method of `Iterator` or of
/// `DoubleEndedIterator` generic code's call of which may dispatch, and an
/// impl's own of which std's body may reach where it calls it on what it
/// holds: `find`, which `Fuse::find` calls, and `rfind`, which `Rev::find`
/// and `Chain::rfind` call (#2653). None of the steps a JS iterator carries
/// of its own already (`OwnStep`, `ownFold`; `size_hint`, its `hint`),
/// which reach an impl's own however they're called. Nor one that isn't
/// stable, `advance_by`, which no impl a stable toolchain compiles writes.
/// The one rule of what a call dispatches, what a crate's iterator carries
/// (`own_provided`) and what an override walk looks for.
fn dispatchable(tcx: TyCtxt<'_>, provided: DefId) -> bool {
    let traits = [super::StdItem::Iterator, super::StdItem::DoubleEndedIterator];
    let name = tcx.item_name(provided);
    tcx.trait_of_assoc(provided)
        .is_some_and(|trait_id| traits.into_iter().any(|item| super::std_item(tcx, item) == trait_id))
        && tcx.defaultness(provided).has_value()
        && super::OwnStep::of_method(name.as_str()).is_none()
        && name.as_str() != "size_hint"
        && (tcx.lookup_stability(provided)).is_some_and(|stability| stability.is_stable())
}

/// The provided method of `DoubleEndedIterator` or `Iterator` std's `Rev`
/// runs of what it holds as its own `provided`: `Rev::find` is its source's
/// `rfind`, `Rev::rfind` its `find` (core's `iter/adapters/rev.rs`), so a
/// `rev()`'s form carries the one as the other (#2653). `None` of one `Rev`
/// doesn't write, which runs std's default over its steps.
pub(crate) fn reversed_provided(tcx: TyCtxt<'_>, provided: DefId) -> Option<DefId> {
    let iterator = super::std_item(tcx, super::StdItem::Iterator);
    let double_ended = super::std_item(tcx, super::StdItem::DoubleEndedIterator);
    match (tcx.trait_of_assoc(provided)?, tcx.item_name(provided).as_str()) {
        (of, "find") if of == iterator => Some(super::trait_method(tcx, double_ended, "rfind")),
        (of, "rfind") if of == double_ended => Some(super::trait_method(tcx, iterator, "find")),
        _ => None,
    }
}

/// The call std's default of `provided`, a provided method of `Iterator`
/// or `DoubleEndedIterator` called with `args`, makes of another provided
/// method of `Self`'s, in the caller's terms, read from std's body:
/// `is_sorted`'s `self.is_sorted_by(|a, b| a <= b)`, of the closure std
/// makes; `is_sorted_by`'s `self.all(check(&mut last, compare))`, past
/// its first item, which `next`, a required method, steps (#2738). So the
/// call of `provided` runs that call, which runs an impl's own as Rust's
/// does, called of it or dispatched (#2653). `None` where std's default
/// makes none.
pub fn default_calls_own<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: rustc_middle::ty::TypingEnv<'tcx>,
    (provided, args): (DefId, rustc_middle::ty::GenericArgsRef<'tcx>),
) -> Option<(DefId, rustc_middle::ty::GenericArgsRef<'tcx>)> {
    use rustc_middle::{mir, ty};
    if !tcx.is_mir_available(provided) {
        return None;
    }
    let of = tcx.trait_of_assoc(provided);
    let self_param = ty::GenericArgs::identity_for_item(tcx, provided).type_at(0);
    let call = (tcx.optimized_mir(provided).basic_blocks.iter()).find_map(|data| {
        let mir::TerminatorKind::Call { func, .. } = &data.terminator().kind else {
            return None;
        };
        let (called, called_args) = func.const_fn_def()?;
        (tcx.trait_of_assoc(called) == of
            && tcx.defaultness(called).has_value()
            && called_args.types().next() == Some(self_param))
        .then_some((called, called_args))
    });
    let (called, called_args) = call?;
    let called_args = tcx
        .try_instantiate_and_normalize_erasing_regions(args, typing_env, ty::EarlyBinder::bind(tcx, called_args))
        .ok()?;
    Some((called, called_args))
}

/// Whether `call`, of a provided method of `Iterator` or
/// `DoubleEndedIterator`, runs an impl's own not std's: of a type it
/// resolves to one of, `C`'s `all`, or generic code's dispatched
/// (`dispatched_call`), which runs what its value carries. Not of std's
/// `&mut I` or `Box<I>`, whose impls write none of it, as they pass none
/// on. Of the call std's default makes (`default_calls_own`): whether
/// that default is lowered as its body is (#2738).
pub fn runs_an_own<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: rustc_middle::ty::TypingEnv<'tcx>,
    (id, args): (DefId, rustc_middle::ty::GenericArgsRef<'tcx>),
) -> bool {
    use rustc_middle::ty;
    let resolved = crate::traits::resolve(tcx, typing_env, id, args).ok().flatten();
    args.types().next().is_some_and(|self_ty| dispatched_call(tcx, id, self_ty))
        || resolved.is_some_and(|instance| {
            matches!(instance.def, ty::InstanceKind::Item(def) if def != id && !super::is_std_crate(tcx, def))
        })
}

/// Whose impls' own provided methods an override walk counts
/// (`reaches_an_override`): any not std's, a library's or the crate's, for
/// a library's export compiled before the impl was in its reach (#2414),
/// and for a call of std's body its adapter's value carries, which
/// dispatches (`forwarded_override`, #2653); or the crate's alone, for one
/// rust-js's forms don't carry yet, refused. A library's own there,
/// either's `Either` forwarding `find` to what it holds, is left as it was:
/// refusing it refused itertools' `chain()` of its generic `I`, which the
/// crate corpus runs.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Writers {
    NotStd,
    TheCrate,
}

impl Writers {
    /// Whether `def`, an impl or its method, is one it counts.
    fn count(self, tcx: TyCtxt<'_>, def: DefId) -> bool {
        match self {
            Writers::NotStd => !super::is_std_crate(tcx, def),
            Writers::TheCrate => def.is_local(),
        }
    }
}

/// Whether an impl rustc loads, not std's, writes its own of any provided
/// method of `Iterator` or `DoubleEndedIterator` that's `dispatchable`:
/// where none does, no std body reaches one, so `forwarded_override`
/// needn't walk any, whichever `Writers` it counts.
fn any_written_not_by_std(tcx: TyCtxt<'_>) -> bool {
    *crate::session::caches(tcx).dispatchable_written.get_or_init(|| {
        [super::StdItem::Iterator, super::StdItem::DoubleEndedIterator]
            .into_iter()
            .flat_map(|item| tcx.all_impls(super::std_item(tcx, item)))
            .filter(|imp| Writers::NotStd.count(tcx, *imp))
            .any(|imp| (tcx.impl_item_implementor_ids(imp).keys()).any(|provided| dispatchable(tcx, *provided)))
    })
}

/// Whether what `args` gives may hold an impl not std's: a type that isn't
/// std's, or one left generic, as an impl not std's is reached no other
/// way. Where none does, `reaches_an_override` of a call given them is
/// `None` without a walk.
pub(crate) fn may_hold_an_override<'tcx>(tcx: TyCtxt<'tcx>, args: rustc_middle::ty::GenericArgsRef<'tcx>) -> bool {
    use rustc_middle::ty;
    let not_std = |part: ty::Ty<'tcx>| matches!(part.kind(), ty::Adt(adt, _) if !super::is_std_crate(tcx, adt.did()));
    (args.iter().flat_map(|arg| arg.walk()).filter_map(|part| part.as_type()))
        .any(|part| crate::generic_facts::is_type_parameter(part) || not_std(part))
}

/// Where the crate's call runs std's body as it reaches an impl's own not
/// std's (`forwarded_override`): what that body is.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Forwarded<'tcx> {
    /// The call is std's body `.0`, given `.1`, `C(0).fuse().find(p)`'s
    /// `Fuse::find`, or what it runs reaches one, as std's own impls
    /// forward a provided method to what they hold.
    Called(DefId, rustc_middle::ty::Ty<'tcx>),
    /// What it makes, `.1`, std's type, writes its own `.0` that forwards
    /// one to what it holds, `Fuse<C>`'s `find`, which generic code given
    /// it dispatches to, and its JS value doesn't carry.
    Made(DefId, rustc_middle::ty::Ty<'tcx>),
}

/// Whether the crate's call of `callee`, given `args`, which makes a
/// `made`, runs std's body where it reaches an impl's own provided method
/// not std's (`reaches_an_override`), which std's JS, compiled where no
/// such impl is in reach, and std's iterators' JS forms, which carry none
/// of them, run the default of (#2653): the call itself, std's own of a
/// type `Fuse<C>`, `C(0).fuse().find(p)`'s `Fuse::find`, which forwards
/// `find` to `C`'s own; or the value it makes, std's type whose impl
/// writes a provided method that forwards to an override, which generic
/// code given it dispatches to, but one its value carries, `carried`
/// (`forms_carry`). Refused where it's called until each is run as Rust
/// runs it (#2653). Generic code's dispatched call (`dispatched_call`) is
/// none of them.
pub(crate) fn forwarded_override<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: rustc_middle::ty::TypingEnv<'tcx>,
    (callee, args): (DefId, rustc_middle::ty::GenericArgsRef<'tcx>),
    made: rustc_middle::ty::Ty<'tcx>,
    (writers, carried): (Writers, impl Fn(rustc_middle::ty::Ty<'tcx>, DefId) -> bool),
) -> Option<Forwarded<'tcx>> {
    use rustc_middle::ty;
    if !any_written_not_by_std(tcx) {
        return None;
    }
    let reached = |call: (DefId, ty::GenericArgsRef<'tcx>)| {
        may_hold_an_override(tcx, call.1) && reaches_an_override(tcx, typing_env, call, writers) != OverrideReach::None
    };
    let self_ty = args.types().next();
    // Generic code's own call, on its type parameter: dispatched where it's
    // `dispatchable` (`dispatched_call`), `DoubleEndedIterator`'s `rfind`
    // too, which a library forwarding it to what it holds calls, either's
    // `Either`.
    if self_ty.is_some_and(crate::generic_facts::is_type_parameter) && dispatchable(tcx, callee) {
        return None;
    }
    if let Ok(Some(instance)) = crate::traits::resolve(tcx, typing_env, callee, args)
        && let ty::InstanceKind::Item(def) = instance.def
        && super::is_std_crate(tcx, def)
        && reached((def, instance.args))
    {
        return Some(Forwarded::Called(def, self_ty.unwrap_or(made)));
    }
    forwarding(tcx, typing_env, made, (reached, carried)).map(|def| Forwarded::Made(def, made))
}

/// Whether std's type `made` writes a provided method that forwards to an
/// impl's own not std's, a library's too (`Writers::NotStd`), `Chain<C,
/// R>`'s `find` to `C`'s: what a form that forwards it as it runs,
/// `$lazyChain`, is given its items' drop for, which the default of a side
/// that writes none drops what it passes over by (#2653).
pub(crate) fn forwards_an_override<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: rustc_middle::ty::TypingEnv<'tcx>,
    made: rustc_middle::ty::Ty<'tcx>,
) -> bool {
    let reached = |call: (DefId, rustc_middle::ty::GenericArgsRef<'tcx>)| {
        may_hold_an_override(tcx, call.1)
            && reaches_an_override(tcx, typing_env, call, Writers::NotStd) != OverrideReach::None
    };
    any_written_not_by_std(tcx) && forwarding(tcx, typing_env, made, (reached, |_, _| false)).is_some()
}

/// Whether std's compiled body `call`, a provided method std's adapter
/// writes, `Fuse<C>::rfind`, may reach an impl's own not std's, which a
/// value of it then carries (`std_own_provided`), so one that can't,
/// `Fuse<Range<u32>>`'s, carries nothing it would run as the default does;
/// any in std's build, whose consumers it can't see (#2653).
pub(crate) fn may_forward_an_override<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: rustc_middle::ty::TypingEnv<'tcx>,
    call: (DefId, rustc_middle::ty::GenericArgsRef<'tcx>),
) -> bool {
    crate::session::caches(tcx).std_bodies
        || may_hold_an_override(tcx, call.1)
            && reaches_an_override(tcx, typing_env, call, Writers::NotStd) != OverrideReach::None
}

/// Of std's type `made`, std's own provided method of `Iterator` or
/// `DoubleEndedIterator`, not one its value carries, `carried`, whose body
/// reaches an override, `reached`: `forwarded_override`'s `Made`.
fn forwarding<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: rustc_middle::ty::TypingEnv<'tcx>,
    made: rustc_middle::ty::Ty<'tcx>,
    (reached, carried): (
        impl Fn((DefId, rustc_middle::ty::GenericArgsRef<'tcx>)) -> bool,
        impl Fn(rustc_middle::ty::Ty<'tcx>, DefId) -> bool,
    ),
) -> Option<DefId> {
    use rustc_middle::ty;
    let ty::Adt(adt, _) = made.kind() else {
        return None;
    };
    if !super::is_std_crate(tcx, adt.did()) {
        return None;
    }
    let traits = [super::StdItem::Iterator, super::StdItem::DoubleEndedIterator];
    for trait_id in traits.map(|item| super::std_item(tcx, item)) {
        for item in tcx.associated_items(trait_id).in_definition_order() {
            let provided = item.def_id;
            // Not one with a `const` parameter of its own, `next_chunk::<N>`,
            // which no typing environment here can say the type of.
            let own_const = (tcx.generics_of(provided).own_params.iter())
                .any(|param| matches!(param.kind, ty::GenericParamDefKind::Const { .. }));
            if !matches!(item.kind, ty::AssocKind::Fn { .. })
                || !dispatchable(tcx, provided)
                || own_const
                || carried(made, provided)
            {
                continue;
            }
            let given = ty::GenericArgs::for_item(tcx, provided, |param, _| match param.kind {
                ty::GenericParamDefKind::Lifetime => tcx.lifetimes.re_erased.into(),
                _ if param.index == 0 => made.into(),
                _ => tcx.mk_param_from_def(param),
            });
            if let Ok(Some(instance)) = crate::traits::resolve(tcx, typing_env, provided, given)
                && let ty::InstanceKind::Item(def) = instance.def
                && def != provided
                && super::is_std_crate(tcx, def)
                && reached((def, instance.args))
            {
                return Some(def);
            }
        }
    }
    None
}

/// Whether an impl rustc loads, not std's, writes its own `provided`.
fn written_not_by_std(tcx: TyCtxt<'_>, provided: DefId) -> bool {
    written_by(tcx, provided, Writers::NotStd)
}

/// Whether an impl rustc loads that `writers` counts writes its own
/// `provided`.
fn written_by(tcx: TyCtxt<'_>, provided: DefId, writers: Writers) -> bool {
    let Some(trait_id) = tcx.trait_of_assoc(provided) else {
        return false;
    };
    (tcx.all_impls(trait_id))
        .any(|imp| writers.count(tcx, imp) && tcx.impl_item_implementor_ids(imp).contains_key(&provided))
}

/// The most bodies `reaches_an_override` walks of one call: past it, the
/// question is refused, never answered from what it walked (#2414).
pub(crate) const OVERRIDE_WALK_BOUND: usize = 4096;

/// What `reaches_an_override` found.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum OverrideReach {
    /// No call it reaches is an override.
    None,
    /// A call of a dispatchable provided method on what's a type parameter
    /// where it's called runs an impl's own, not std's, or what the call
    /// leaves generic, of which an impl in reach writes one.
    Override,
    /// It walked `OVERRIDE_WALK_BOUND` bodies without an answer.
    TooFar,
}

/// Whether the body of `callee`, a library's function or std's, given
/// `args`, reaches a call of `Iterator`'s provided method on what's a type
/// parameter there, generic code's call, that Rust's dispatch runs as an
/// impl's own that isn't std's (#2414): through the functions and closures
/// it calls, the library's and std's, std's own impls' methods, which may
/// forward the method to what they hold, `Fuse::find` its inner's (#2653),
/// each instantiated as the call gives it. A body compiled before that impl
/// was in its reach called the default there, as `dispatched_override` of
/// its compile said, so its caller compiles its own of it, whose own call
/// then dispatches (ADR 0914). The crate's own bodies aren't walked: each
/// dispatches itself.
pub(crate) fn reaches_an_override<'tcx>(
    tcx: TyCtxt<'tcx>,
    typing_env: rustc_middle::ty::TypingEnv<'tcx>,
    (callee, args): (DefId, rustc_middle::ty::GenericArgsRef<'tcx>),
    writers: Writers,
) -> OverrideReach {
    use rustc_middle::{mir, ty};
    let mut todo = vec![(callee, args)];
    let mut seen: rust_js_program::collections::IndexSet<(DefId, ty::GenericArgsRef<'tcx>)> = Default::default();
    while let Some((id, given)) = todo.pop() {
        if id.is_local() || !seen.insert((id, given)) || !tcx.is_mir_available(id) {
            continue;
        }
        if seen.len() > OVERRIDE_WALK_BOUND {
            return OverrideReach::TooFar;
        }
        let instantiated = |args: ty::GenericArgsRef<'tcx>| {
            tcx.try_instantiate_and_normalize_erasing_regions(given, typing_env, ty::EarlyBinder::bind(tcx, args))
                .ok()
        };
        for data in tcx.optimized_mir(id).basic_blocks.iter() {
            for statement in &data.statements {
                if let mir::StatementKind::Assign(assign) = &statement.kind
                    && let mir::Rvalue::Aggregate(kind, _) = &assign.1
                    && let mir::AggregateKind::Closure(closure, closure_args) = **kind
                    && let Some(closure_args) = instantiated(closure_args)
                {
                    todo.push((closure, closure_args));
                }
            }
            let mir::TerminatorKind::Call { func, .. } = &data.terminator().kind else {
                continue;
            };
            let Some((called, called_args)) = func.const_fn_def() else {
                continue;
            };
            let Some(now) = instantiated(called_args) else {
                continue;
            };
            let resolved = crate::traits::resolve(tcx, typing_env, called, now).ok().flatten();
            // Generic code's own call, on its type parameter.
            if dispatchable(tcx, called)
                && called_args
                    .types()
                    .next()
                    .is_some_and(crate::generic_facts::is_type_parameter)
            {
                let runs_own = match resolved {
                    // Still generic where the walk began: an impl in reach
                    // may be given.
                    None => written_by(tcx, called, writers),
                    Some(instance) => instance.def_id() != called && writers.count(tcx, instance.def_id()),
                };
                if runs_own {
                    return OverrideReach::Override;
                }
            }
            match resolved.map(|instance| (instance.def, instance.args)) {
                Some((ty::InstanceKind::Item(def), def_args)) => todo.push((def, def_args)),
                Some(_) => {}
                None if tcx.trait_of_assoc(called).is_none() => todo.push((called, now)),
                None => {}
            }
        }
    }
    OverrideReach::None
}

/// Whether generic code's call of `Iterator`'s provided method `id` of
/// `self_ty`, its `Self`, is Rust's dispatch on the steps it holds: `Self`
/// a type parameter, never a `&mut I` or a `Box<I>`, which pass none on, as
/// std's don't, where an impl not std's writes its own
/// (`dispatched_override`, #2414, #2421). The one answer of the lowering's
/// (`provided_dispatches`) and of the facts analysis's, which asks what the
/// dispatched call's own bounds' dictionaries ask, a `collect()`'s
/// `FromIterator` its override's entry is given (`collects_run`, #2430).
pub(crate) fn dispatched_call<'tcx>(tcx: TyCtxt<'tcx>, id: DefId, self_ty: rustc_middle::ty::Ty<'tcx>) -> bool {
    crate::generic_facts::is_type_parameter(self_ty) && dispatched_override(tcx, id)
}

/// Whether `ty`, of which an override of `provided` asks a fact, in the
/// terms of `provided`'s own parameters, is built of the method's own type
/// parameters alone, `B` of `collect<B>`'s `size_of::<B>()`, which only a
/// call knows: a fact of it is the dispatched call's to give the override's
/// entry (`provided_fact_convention`), and its caller's to give the call
/// where it's the caller's own (the facts analysis's, #2449). Not one that
/// names the impl's own parameters too, which the entry's maker gives.
pub(crate) fn given_by_dispatch<'tcx>(tcx: TyCtxt<'tcx>, provided: DefId, ty: rustc_middle::ty::Ty<'tcx>) -> bool {
    let generics = tcx.generics_of(provided);
    let own: Vec<rustc_middle::ty::Ty<'tcx>> = (generics.own_params.iter())
        .filter_map(|param| tcx.mk_param_from_def(param).as_type())
        .collect();
    let params: Vec<rustc_middle::ty::Ty<'tcx>> = (ty.walk())
        .filter_map(|part| part.as_type())
        .filter(|part| crate::generic_facts::is_type_parameter(*part))
        .collect();
    !params.is_empty() && params.iter().all(|param| own.contains(param))
}

/// An override in reach of a trait's provided method (`overrides_in_reach`):
/// its method, its impl's type, and its instance's arguments.
#[derive(Clone, Copy)]
pub(crate) struct Override<'tcx> {
    pub(crate) method: DefId,
    pub(crate) self_ty: rustc_middle::ty::Ty<'tcx>,
    pub(crate) args: rustc_middle::ty::GenericArgsRef<'tcx>,
}

/// Each override in reach of `provided`, a trait's provided method: each
/// impl not std's that writes it, its method, the impl's type, and the
/// instance's arguments `provided` resolves to of that type, the method's
/// own parameters as `provided`'s, so what the method asks of them is in
/// `provided`'s own terms. The one list of the lowering's calling convention
/// (`provided_fact_convention`) and of the facts analysis's relay of what
/// a dispatched call gives its overrides (#2449).
pub(crate) fn overrides_in_reach<'tcx>(tcx: TyCtxt<'tcx>, provided: DefId) -> Vec<Override<'tcx>> {
    use rustc_middle::ty;
    let Some(trait_id) = tcx.trait_of_assoc(provided) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for imp in tcx.all_impls(trait_id) {
        if super::is_std_crate(tcx, imp) {
            continue;
        }
        let Some(&method) = tcx.impl_item_implementor_ids(imp).get(&provided) else {
            continue;
        };
        let self_ty = tcx.type_of(imp).instantiate_identity().skip_normalization();
        let args = ty::GenericArgs::for_item(tcx, provided, |param, _| match param.kind {
            ty::GenericParamDefKind::Lifetime => tcx.lifetimes.re_erased.into(),
            _ if param.index == 0 => self_ty.into(),
            _ => tcx.mk_param_from_def(param),
        });
        if let Ok(Some(instance)) =
            crate::traits::resolve(tcx, ty::TypingEnv::non_body_analysis(tcx, method), provided, args)
        {
            found.push(Override {
                method,
                self_ty,
                args: instance.args,
            });
        }
    }
    found
}
