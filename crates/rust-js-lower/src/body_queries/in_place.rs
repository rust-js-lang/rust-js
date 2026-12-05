//! Which of `HELD_COMPILED`'s adapters, `rev()`, `enumerate()`, `map()`,
//! `flatten()`, a body makes in place, what the recognizers make of them,
//! and which it holds, std's struct (ADR 0871): `in_place_adapters`, of
//! each body, decided across the crate's once its `Recognition` exists
//! (`decide`).
//! Split from body_queries.rs by concept, as a file is at most 1500 lines.

use super::{strip, tail};
use rust_js_program::collections::{IndexMap, IndexSet};
use rustc_hir::{BindingMode, ByRef};
use rustc_middle::thir::{self, ExprId, ExprKind, LocalVarId, PatKind, Thir};
use rustc_middle::ty::{self, TyCtxt};
use rustc_span::def_id::DefId;

/// A call's callee, its generic arguments and the index of what it's given.
type Called<'tcx> = (DefId, ty::GenericArgsRef<'tcx>, usize);

/// Which of `HELD_COMPILED`'s adapters each body makes in place, decided
/// once the crate's `Recognition` exists, before anything reads it
/// (`InPlace`): of each body, `in_place_adapters` given what the crate's
/// other bodies say, which functions ask the hint of what they're given
/// (`asked_of_own`) and which adapters the crate clones apart (ADR 0915);
/// then each closure the crate gives a `flat_map` made in place, which
/// steps what it gives there as a JS iterator, so what it gives is made in
/// place too; not one held, std's compiled `FlatMap`, which steps what it
/// gives as std's struct, its `next_back` too (#726). A collect or an
/// extend asks the hint of what it's given, std's, which the program sees
/// where it reaches a `size_hint` of the crate's own or a library's
/// (`collect_hint_seen`): a flatten given one there is held, std's struct,
/// which knows its items' constant size, which its callers or its trait's
/// dictionaries give (#1327, #1341); and of a crate that keeps capacities,
/// a `Vec`'s collect or extend, whose capacity is its iterator's hint's
/// lower bound, which JS's own `flatMap` hasn't (`grows_vec_by`, #1528). Of
/// the build of std's iterator structs, none (ADR 0908).
pub fn decide<'tcx>(
    recognition: crate::recognition::Recognition<'_, 'tcx>,
    bodies: &mut [crate::Body<'tcx>],
    (cloned, keeps_capacity): (&crate::analysis::Cloned<'tcx>, bool),
    std_iterators: bool,
) {
    let tcx = recognition.tcx;
    // Each collect's source `Vec`, once each body's MIR is the crate's, so a
    // call of its function that returns its argument's iterator is followed
    // (`returned_iterator`, #1934).
    for body in bodies.iter_mut() {
        body.facts.in_place_collect_sources = super::collect_sources::in_place_collect_sources(tcx, &body.thir);
    }
    if std_iterators {
        for body in bodies.iter_mut() {
            body.facts.in_place_adapters = super::InPlace::decided(IndexSet::default());
        }
        return;
    }
    let hint_asked = crate::analysis::asked_of_own(tcx, bodies);
    let made = |body: &crate::Body<'tcx>, stepped_result: Option<ExprId>| {
        let owner = body.def_id;
        let made_in = (tcx, ty::TypingEnv::post_analysis(tcx, owner));
        let cloned_apart = |ty| crate::iterators::cloned_apart(made_in, cloned, ty, owner);
        let observed = |(callee, args, index): Called<'tcx>, given: ty::Ty<'tcx>| {
            recognition.collect_hint_seen((callee, index), given)
                || keeps_capacity && recognition.grows_vec_by((callee, args, index), made_in.1)
        };
        let hint_lost = |made: ty::Ty<'tcx>| recognition.in_place_hint_lost(made);
        in_place_adapters(
            tcx,
            &body.thir,
            stepped_result,
            cloned_apart,
            (&hint_asked, &observed, &hint_lost),
        )
    };
    let mut sets: Vec<IndexSet<ExprId>> = bodies.iter().map(|body| made(body, None)).collect();
    // Each closure given a `flat_map` made in place.
    let mut given = IndexSet::default();
    for (body, set) in bodies.iter().zip(&sets) {
        for e in body.thir.exprs.iter() {
            // Of each call at its span, as its readers ask (`InPlace::made_at`).
            if let ExprKind::Call {
                fun, ref args, fn_span, ..
            } = e.kind
                && matches!(*body.thir[fun].ty.kind(), ty::FnDef(id, _) if crate::recognition::is_flat_map(tcx, id))
                && super::each_call_at(&body.thir, fn_span, |at| set.contains(&at))
                && let Some(&f) = args.get(1)
                && let ExprKind::Closure(ref closure) = body.thir[strip(&body.thir, f)].kind
            {
                given.insert(closure.closure_id.to_def_id());
            }
        }
    }
    for (body, set) in bodies.iter().zip(sets.iter_mut()) {
        if given.contains(&body.def_id) {
            *set = made(body, Some(body.expr));
        }
    }
    for (body, set) in bodies.iter_mut().zip(sets) {
        // A library's body its consumer compiles, of MIR alone, which has
        // no THIR call: its MIR's calls decided once what's made knowing its
        // hint is known (`decide_held`, #2631).
        body.facts.in_place_adapters = match body.root() {
            None => super::InPlace::decided_of_mir(),
            _ => super::InPlace::decided(set),
        };
    }
}

/// The adapters the held flip makes std's compiled struct, of
/// `HELD_COMPILED`'s: `enumerate()` and `map()` first (#1681's step iii),
/// then each family after them, one entry each (#1681's change 2, ADR
/// 1136's amendments). `back_stepped`, which the flip reads, asks whether a `rev()`
/// is made in place of the ground alone, before the flip: what it marks of
/// an in-place one, what it's given made knowing its back, a JS iterator,
/// blocks the `rev()`'s flip, as nothing flipped is given what the ground
/// made (`held_links`), so the flip never changes what decided it (ADR
/// 1136, amended).
pub(crate) const HELD_FLIPPED: [&str; 19] = [
    "chain",
    "cycle",
    "enumerate",
    "filter",
    "filter_map",
    "flat_map",
    "flatten",
    "inspect",
    "map",
    "map_while",
    "peekable",
    "rev",
    "scan",
    "skip",
    "skip_while",
    "step_by",
    "take",
    "take_while",
    "zip",
];

/// The second stage of which adapters each body makes in place
/// (`InPlace`), once the analysis knows what's stepped from its back: what
/// it takes out of the ground. A chain that starts on a variable holding an
/// iterator apart, `held`'s (`Transparency::Held`), whose value is std's
/// struct, not one of a type the body keeps hand-written
/// (`BackStepped::keeps_hand_written`, of `hinted`, the types made knowing
/// their hint wherever they're made, too), is std's compiled structs: its
/// `HELD_FLIPPED` adapters are taken out, std's body the meaning where the
/// hand-written form isn't proved to be it (#1681's step iii). Of each body,
/// the crate's and its initializers', the harness's too, as each is
/// lowered; none of the build of std's structs, which makes none in place.
pub fn decide_held<'tcx>(
    recognition: &crate::recognition::Recognition<'_, 'tcx>,
    bodies: &[crate::Body<'tcx>],
    (back_stepped, hinted, keeps_capacity): (
        &crate::analysis::BackStepped<'tcx>,
        &crate::analysis::Hinted<'tcx>,
        bool,
    ),
) {
    let tcx = recognition.tcx;
    let iterator = crate::recognition::std_item(tcx, crate::recognition::StdItem::Iterator);
    let flipped: Vec<DefId> = (HELD_FLIPPED.iter())
        .map(|&method| crate::recognition::trait_method(tcx, iterator, method))
        .collect();
    let meaning = crate::session::caches(tcx).meaning.get();
    // Which chains are transparent, counted where decisions are asked
    // (#1673), of the bodies the flip reads them of.
    if rust_js_program::decisions::path().is_some() && !meaning {
        for body in bodies {
            crate::iterators::count_chains(recognition, (&body.thir, body.def_id), keeps_capacity);
        }
    }
    let mut helds: Vec<IndexSet<ExprId>> = (bodies.iter())
        .map(|body| match (meaning, body.mir.as_ref()) {
            (false, Some(mir)) => held_links(
                recognition,
                body,
                (&mir.body, &flipped),
                (back_stepped, hinted, keeps_capacity),
            ),
            _ => IndexSet::default(),
        })
        .collect();
    // What each function makes held, of a type it's marked to make knowing
    // its hint, it makes held wherever it makes it (`hold_made_held`).
    let made_held = match meaning {
        false => hold_made_held(tcx, bodies, &mut helds, hinted),
        true => IndexSet::default(),
    };
    for (body, held) in bodies.iter().zip(helds) {
        let mir_made = match body.mir.as_ref() {
            Some(mir) if body.facts.in_place_adapters.of_mir => {
                made_knowing_of_mir(tcx, body.def_id, &mir.body, hinted)
            }
            _ => IndexSet::default(),
        };
        body.facts.in_place_adapters.decide_held(held, mir_made);
    }
    for (owner, ty) in made_held {
        hinted.made_held(owner, ty);
    }
}

/// Of the bodies of THIR, each type of `HELD_COMPILED`'s adapters a
/// function, by its root, makes held, of both stages, std's compiled
/// struct, which knows its hint as std's does, `$sizeHint`, but has no
/// `len()` of rust-js's form, where its function's readers see it as
/// itself, cloned, copied or lent, held by a `let`, a `Box`, an `Option`,
/// a tuple or a closure's arguments: told to `hinted`
/// (`Hinted::made_held`), so it never says that function makes that type
/// knowing its hint (`made_knowing`). Not one given where it's stepped
/// (`stepped_where_given`), an inner link of a held chain,
/// `v.iter().skip(1).step_by(2)`'s `skip(1)`, which only the struct that
/// holds it steps, as the marks of its type hold of its other makes. A `skip(1)` held and cloned, `let c = s.clone()`, is
/// std's struct, but its `Skip<..>` was marked made knowing as what's
/// asked holds it, `c.copied().size_hint()`, and the lowering asked
/// `it.len()` of it: `it.len is not a function` (#2734). As the mark is
/// the type's in its maker, each other call there that makes one of a
/// type it's marked to make knowing is held too, std's struct, which knows
/// its hint, never a JS iterator made in place whose hint was its form's:
/// added to `helds`, from its source outward, as the held flip's links
/// are, never one given an adapter made in place (`held_links`): one that
/// is, which neither form can give its hint, is refused.
fn hold_made_held<'tcx>(
    tcx: TyCtxt<'tcx>,
    bodies: &[crate::Body<'tcx>],
    helds: &mut [IndexSet<ExprId>],
    hinted: &crate::analysis::Hinted<'tcx>,
) -> IndexSet<(DefId, ty::Ty<'tcx>)> {
    let of_thir = |body: &crate::Body<'tcx>| !body.facts.in_place_adapters.of_mir;
    // What a call of `HELD_COMPILED`'s makes, regions erased.
    let made = |thir: &Thir<'tcx>, at: ExprId| match thir[at].kind {
        ExprKind::Call { fun, fn_span, .. } => match *thir[fun].ty.kind() {
            ty::FnDef(callee, _) if crate::recognition::makes_held_compiled(tcx, callee, thir[at].ty) => {
                Some((fn_span, tcx.erase_and_anonymize_regions(thir[at].ty)))
            }
            _ => None,
        },
        _ => None,
    };
    let mut made_held: IndexSet<(DefId, ty::Ty<'tcx>)> = IndexSet::default();
    for (body, held) in bodies.iter().zip(helds.iter()).filter(|(body, _)| of_thir(body)) {
        let root = tcx.typeck_root_def_id(body.def_id);
        let ground = body.facts.in_place_adapters.ground();
        let stepped = stepped_where_given(tcx, &body.thir);
        for at in body.thir.exprs.indices().filter(|at| !stepped.contains(at)) {
            if let Some((span, ty)) = made(&body.thir, at)
                && !super::each_call_at(&body.thir, span, |call| ground.contains(&call) && !held.contains(&call))
            {
                made_held.insert((root, ty));
            }
        }
    }
    // Each call made in place whose type its maker makes held and is marked
    // to make knowing its hint, held, once what it's given is held too, a
    // chain's from its source outward, as std's struct is given none made
    // in place (ADR 0871, `held_links`' `in_place`); each it holds so a
    // type its maker makes held, to the fixed point.
    let mut given_in_place: Vec<(rustc_span::Span, ty::Ty<'tcx>)> = Vec::new();
    loop {
        given_in_place.clear();
        let marked = |root: DefId, ty: ty::Ty<'tcx>| {
            made_held.contains(&(root, ty)) && hinted.made_knowing(tcx, root, ty).is_some()
        };
        let mut added: Vec<(DefId, ty::Ty<'tcx>)> = Vec::new();
        for (body, held) in bodies.iter().zip(helds.iter_mut()).filter(|(body, _)| of_thir(body)) {
            let thir = &body.thir;
            let root = tcx.typeck_root_def_id(body.def_id);
            let ground = body.facts.in_place_adapters.ground();
            let lets = let_made(tcx, thir);
            let wanted: Vec<(ExprId, ty::Ty<'tcx>)> = (thir.exprs.indices())
                .filter(|&at| ground.contains(&at) && !held.contains(&at))
                .filter_map(|at| made(thir, at).map(|(_, ty)| (at, ty)))
                .filter(|&(_, ty)| marked(root, ty))
                .collect();
            for (at, ty) in wanted {
                let ExprKind::Call { ref args, .. } = thir[at].kind else {
                    continue;
                };
                let in_place = |given: ExprId| {
                    let given = match thir[strip(thir, given)].kind {
                        ExprKind::Borrow { arg, .. } => strip(thir, arg),
                        _ => strip(thir, given),
                    };
                    match thir[given].kind {
                        ExprKind::VarRef { id } => lets
                            .get(&id)
                            .is_some_and(|init| ground.contains(init) && !held.contains(init)),
                        ExprKind::Call { .. } => ground.contains(&given) && !held.contains(&given),
                        _ => false,
                    }
                };
                match args.iter().any(|&arg| in_place(arg)) {
                    true => given_in_place.push((thir[at].span, ty)),
                    false => {
                        held.insert(at);
                        added.push((root, ty));
                    }
                }
            }
        }
        if added.is_empty() {
            break;
        }
        made_held.extend(added);
    }
    // One given what's made in place and not held, which std's struct
    // can't be given and whose hint its form no longer knows: refused.
    for (span, ty) in given_in_place {
        let what = format!(
            "a `{ty}` made of an adapter made in place where its function holds another `{ty}`, std's struct, and asks the hint of what holds one (#2734)"
        );
        crate::refusal::refuse(tcx, span, crate::refusal::Refused::Feature(&what));
    }
    made_held
}

/// Each value `thir` gives where it's stepped, or held by what steps it,
/// never seen as itself in its function: given to a method of std's
/// iterator traits, `skip(1).step_by(2)`'s `skip(1)`, an inner link of a
/// chain, or a consumer's receiver, or to a function of the crate's or a
/// library's, whose own body asks what it asks (`hold_made_held`). Not one
/// a `let` binds, a `Box`, an `Option`, a tuple, an array, a field or a
/// closure's arguments hold, which its function's readers see, cloned,
/// copied or lent (#2734).
fn stepped_where_given<'tcx>(tcx: TyCtxt<'tcx>, thir: &Thir<'tcx>) -> IndexSet<ExprId> {
    let into_iterator = crate::recognition::std_item(tcx, crate::recognition::StdItem::IntoIterator);
    let mut stepped = IndexSet::default();
    for e in thir.exprs.indices() {
        let ExprKind::Call { fun, ref args, .. } = thir[e].kind else {
            continue;
        };
        let Some((callee, _)) = crate::fn_def(thir[fun].ty) else {
            continue;
        };
        let steps = !crate::recognition::is_std_crate(tcx, callee)
            || (tcx.trait_of_assoc(callee)).is_some_and(|tr| {
                crate::recognition::is_iterator_trait(tcx, tr)
                    || crate::recognition::is_iterator_extension(tcx, tr)
                    || tr == into_iterator
            });
        if !steps {
            continue;
        }
        for &arg in args.iter() {
            // Through what lends it there, `&chain`'s borrow and the
            // reborrow a call gives.
            let mut given = strip(thir, arg);
            while let ExprKind::Borrow { arg, .. } | ExprKind::Deref { arg } = thir[given].kind {
                given = strip(thir, arg);
            }
            stepped.insert(given);
        }
    }
    stepped
}

/// Of a body of MIR alone, a library's function its consumer compiles
/// (ADR 0914), each call whose adapter its maker makes knowing its hint,
/// as `hinted` says of the body (`Hinted::made_knowing`), by its span:
/// made in place, a `skip(n)`'s `$skipping`, as it is in a body of THIR,
/// so what asks its hint asks what's made. It was std's compiled struct,
/// as no THIR call said it was made in place, of which a `copied()`'s JS
/// `map` keeps no length, and the length it was taken to know was asked of
/// it, `it.len is not a function` (#2631).
fn made_knowing_of_mir<'tcx>(
    tcx: TyCtxt<'tcx>,
    owner: DefId,
    mir: &rustc_middle::mir::Body<'tcx>,
    hinted: &crate::analysis::Hinted<'tcx>,
) -> IndexSet<rustc_span::Span> {
    let root = tcx.typeck_root_def_id(owner);
    (mir.basic_blocks.iter())
        .filter_map(|data| match &data.terminator().kind {
            rustc_middle::mir::TerminatorKind::Call {
                destination, fn_span, ..
            } => {
                let made = tcx.erase_and_anonymize_regions(destination.ty(&mir.local_decls, tcx).ty);
                hinted.made_knowing(tcx, root, made).map(|_| *fn_span)
            }
            _ => None,
        })
        .collect()
}

/// Each `flipped` link of `body`'s chains that start on a
/// variable holding std's struct apart (`decide_held`), from the source
/// outward while each is one: what a compiled adapter is given is std's
/// struct, the variable's or another flipped one's, never a hand-written
/// form, as ADR 0871 says of what's given to a compiled body. Past a link
/// that isn't flipped, `src.chain(v).map(f)`'s `chain`, a `$lazyChain` in
/// place, none is: the compiled `Map` stepped it as std's `Chain` struct,
/// which it isn't, and folded nothing (#1780).
fn held_links<'tcx>(
    recognition: &crate::recognition::Recognition<'_, 'tcx>,
    body: &crate::Body<'tcx>,
    (mir, flipped): (&rustc_middle::mir::Body<'tcx>, &[DefId]),
    (back_stepped, hinted, keeps_capacity): (
        &crate::analysis::BackStepped<'tcx>,
        &crate::analysis::Hinted<'tcx>,
        bool,
    ),
) -> IndexSet<ExprId> {
    let thir = &body.thir;
    let held_apart = |source: ExprId| {
        matches!(thir[strip(thir, source)].kind, ExprKind::VarRef { .. })
            && !back_stepped.keeps_hand_written(*recognition, (body.def_id, mir), thir[source].ty, hinted)
    };
    let flipped_link = |link: ExprId| match thir[link].kind {
        ExprKind::Call { fun, .. } if matches!(*thir[fun].ty.kind(), ty::FnDef(callee, _) if flipped.contains(&callee)) => {
            Some(link)
        }
        _ => None,
    };
    let hand_written =
        |source: ExprId| back_stepped.keeps_hand_written(*recognition, (body.def_id, mir), thir[source].ty, hinted);
    // What the ground made in place, a JS iterator: a call, or a variable
    // a `let` binds one to, `let a = v.iter().map(f)`, made in place as
    // what it's given to, `a.zip(b)`, was (`let_made`). A link given one,
    // its receiver or another iterator, `zip`'s `b`, isn't flipped, nor
    // what's past it: std's `Zip` would read a JS iterator by index.
    let ground = body.facts.in_place_adapters.ground();
    let made = let_made(recognition.tcx, thir);
    let in_place = |given: ExprId, flipped: &IndexSet<ExprId>| {
        let given = match thir[strip(thir, given)].kind {
            ExprKind::Borrow { arg, .. } => strip(thir, arg),
            _ => strip(thir, given),
        };
        match thir[given].kind {
            ExprKind::VarRef { id } => made.get(&id).is_some_and(|init| ground.contains(init)),
            ExprKind::Call { .. } => ground.contains(&given) && !flipped.contains(&given),
            _ => false,
        }
    };
    let chains = crate::iterators::chains(recognition, (thir, body.def_id), keeps_capacity);
    let mut held = IndexSet::default();
    (chains.into_iter())
        .filter(|chain| match chain.answer {
            crate::iterators::Transparency::Admitted => false,
            crate::iterators::Transparency::Held => chain.source.is_some_and(held_apart),
            // Nor one whose value is made knowing its back or length where
            // it's held, `let shifted = (1..6).map(f); shifted.enumerate()
            // .rfold(..)`'s, `$mapEnds` as it is, which std's struct would
            // be given that knowing only by each of std's back dictionaries,
            // three times its JS.
            _ => !chain.source.is_some_and(hand_written) && !hand_written(chain.links[0]),
        })
        // Its links are from what's called last to what's called on the
        // source.
        .for_each(|chain| {
            for link in chain.links.into_iter().rev() {
                let given = match thir[link].kind {
                    ExprKind::Call { ref args, .. } => args.iter().any(|&arg| in_place(arg, &held)),
                    _ => true,
                };
                // Nor a zip of sides only its callers know, a type
                // parameter's (`zip_asks_its_callers`).
                let callers = crate::recognition::zip_asks_its_callers(recognition.tcx, thir[link].ty);
                match flipped_link(link) {
                    Some(link) if !given && !callers => _ = held.insert(link),
                    _ => break,
                }
            }
        });
    held
}

/// Each variable a `let` binds to an adapter call, `HELD_COMPILED`'s
/// (`makes_held_compiled`), `let mut it = s.chars().enumerate()`, and that
/// call: the ground makes it in place where every read steps it as a JS
/// iterator (`in_place_adapters`), and the held flip gives a compiled
/// adapter none it made so (`held_links`).
fn let_made<'tcx>(tcx: TyCtxt<'tcx>, thir: &Thir<'tcx>) -> IndexMap<LocalVarId, ExprId> {
    (thir.stmts.iter())
        .filter_map(|stmt| match stmt.kind {
            thir::StmtKind::Let {
                ref pattern,
                initializer: Some(init),
                else_block: None,
                ..
            } => match (&pattern.kind, &thir[strip(thir, init)].kind, thir[strip(thir, init)].ty) {
                (
                    &PatKind::Binding {
                        var,
                        mode: BindingMode(ByRef::No, _),
                        subpattern: None,
                        ..
                    },
                    &ExprKind::Call { fun, .. },
                    made,
                ) if matches!(*thir[fun].ty.kind(), ty::FnDef(id, _) if crate::recognition::makes_held_compiled(tcx, id, made)) => {
                    Some((var, strip(thir, init)))
                }
                _ => None,
            },
            _ => None,
        })
        .collect()
}

/// Each `rev()`, `enumerate()` or `map()`, `HELD_COMPILED`'s, whose adapter
/// is given, as what's called or an argument, where it's stepped as a JS
/// iterator, or a variable holds that it's stepped through alone, or by
/// another of them made in place of it: to another of them made in place,
/// to a std function or method not
/// compiled, `v.iter().rev().filter(f)`'s `filter`, an iterator trait's
/// method on it, `rfold`, a `for` loop's `into_iter`,
/// `zip(a, v.iter().rev())`, or to a type parameter of the crate's
/// function given a JS iterator, not as it is (ADR 0061): its THIR call,
/// and that call's. No one else holds it, so it's what the recognizers
/// make of it, `v.toReversed()`; one held, by a `let`, a field, a
/// parameter of its own type or one given as it is, or given to a compiled
/// std body, `fuse()`'s, is std's struct, `{ iter }` (ADR 0871).
pub(super) fn in_place_adapters<'tcx>(
    tcx: TyCtxt<'tcx>,
    thir: &Thir<'tcx>,
    stepped_result: Option<ExprId>,
    cloned_apart: impl Fn(ty::Ty<'tcx>) -> bool,
    (hint_asked, observed, hint_lost): (
        &IndexSet<DefId>,
        &impl Fn(Called<'tcx>, ty::Ty<'tcx>) -> bool,
        &impl Fn(ty::Ty<'tcx>) -> bool,
    ),
) -> IndexSet<ExprId> {
    use crate::recognition::{StdItem, std_item};
    let iterator_traits = [std_item(tcx, StdItem::Iterator), std_item(tcx, StdItem::IntoIterator)];
    // `cycle()`, which holds what it's given and clones it, as std's
    // `Cycle` does (ADR 0915).
    let cycle = crate::recognition::trait_method(tcx, iterator_traits[0], "cycle");
    // `rev()`, and what steps from the back alone, `DoubleEndedIterator`'s
    // methods: given a zip that folds apart, each reaches its `fold` only as
    // its `rfold`, which `$zipEnds` folds as std does (#812).
    let rev = crate::recognition::trait_method(tcx, iterator_traits[0], "rev");
    let into_iter = crate::recognition::trait_method(tcx, iterator_traits[1], "into_iter");
    let from_its_back = |callee: DefId| {
        callee == rev || (tcx.trait_of_assoc(callee)).is_some_and(|tr| crate::recognition::is_double_ended(tcx, tr))
    };
    // Each call of a `rev()`, an `enumerate()` or a `map()` given, as what's called or
    // an argument, borrowed for it or not, to another call: it, and the
    // call, its callee, and the argument's place.
    let mut given = Vec::new();
    for e in thir.exprs.indices() {
        let ExprKind::Call { fun, ref args, .. } = thir[e].kind else {
            continue;
        };
        let Some((callee, callee_args)) = crate::fn_def(thir[fun].ty) else {
            continue;
        };
        for (index, &arg) in args.iter().enumerate() {
            // Or borrowed for it, `rev().nth(n)`'s `&mut`, which it steps
            // there too.
            let arg = match thir[strip(thir, arg)].kind {
                ExprKind::Borrow { arg, .. } => strip(thir, arg),
                _ => strip(thir, arg),
            };
            let ExprKind::Call { fun, .. } = thir[arg].kind else {
                continue;
            };
            // Not one held to be cloned, by `cycle()` or as a part of an
            // adapter cloned apart, which its maker holds: std's struct,
            // which its compiled `Clone` clones, but one cloned apart
            // itself, a `map()`'s, made by its own maker (ADRs 0525, 0915).
            let held_to_clone = (callee == cycle || cloned_apart(thir[e].ty)) && !cloned_apart(thir[arg].ty);
            // Not a zip std folds otherwise than it steps (ADR 0997), but
            // where what it's given to steps it from its back (#812).
            if let ty::FnDef(maker, _) = *thir[fun].ty.kind()
                && crate::recognition::makes_held_compiled(tcx, maker, thir[arg].ty)
                && !held_to_clone
                && (!crate::recognition::folds_apart(tcx, thir[arg].ty) || from_its_back(callee))
            {
                given.push((arg, e, (callee, callee_args, thir[e].ty), index, (maker, thir[arg].ty)));
            }
        }
    }
    // `size_hint()`, which a JS iterator, once made, can't answer as Rust
    // does: of what the recognizers size where it's made, `rev()`'s, or of
    // std's struct, which knows it, a variable's or a `flatten()`'s (ADR
    // 0899).
    let size_hint = crate::recognition::trait_method(tcx, iterator_traits[0], "size_hint");
    // One is sized in place where its maker's form knows its hint; a
    // `rev()` of a zip is, `$rev($zipEnds(..))`, whatever its source is
    // (#400, #740).
    let sized = |maker: DefId, made: ty::Ty<'tcx>| crate::recognition::sized_in_place(tcx, maker, made);
    let flattens = |maker: DefId| {
        let made = tcx.fn_sig(maker).instantiate_identity().skip_binder().output();
        crate::recognition::flattened_source(tcx, made).is_some()
    };
    // A variable a `let` binds one to, `let mut it = s.chars().enumerate()`,
    // read only where `Iterator`'s methods step it as a JS iterator, `next()`,
    // a `for` loop's `into_iter`, a `by_ref()` whose `&mut` they step, or
    // `drop`, never given anywhere else: nothing tells what it is, so it's
    // what the recognizers make of it too, `s.entries()`.
    let made = let_made(tcx, thir);
    // A variable that holds a flatten, or an adapter of one, `rev()`'s,
    // given where its hint is asked, `let mut it = v.iter().flat_map(f);
    // it.next(); it.collect()` of a crate that keeps capacities
    // (`observed`): the variable isn't made in place, so neither is the
    // flatten it holds, std's struct, as one given there at once is
    // (`hint_seen`, #1528).
    let holds_flatten = |held: ty::Ty<'tcx>| {
        (held.peel_refs().walk().filter_map(|part| part.as_type()))
            .any(|part| crate::recognition::flattened_source(tcx, part).is_some())
    };
    // What's given where its hint is asked: to `size_hint()`, to a function
    // of the crate's that asks the hint of what it's given (`asked_of_own`,
    // the hint's owner's), or to a library's, whose body, which the crate
    // can't see, may ask it, as `hint_asked.rs` takes it; to a collect or
    // an extend, where the program sees what it asks (`collect_hint_seen`,
    // hint_asks.rs', #1327); or
    // as an iterator an iterator's method whose own call is holds, which
    // gives its hint of it: its receiver, `flat_map(f).filter(g)`'s, or
    // another it's given, a `chain`'s or a `zip`'s, whose hint sums or takes
    // the fewer of both (#1528): to the fixed point (#1323), each call, and
    // each variable `hint_seen`.
    let library = |callee: DefId| !callee.is_local() && !crate::recognition::is_std_crate(tcx, callee);
    // The type parameter `callee` is given what's at `index` for, `zip`'s
    // `U`, whatever it's bound by.
    let param_at = |callee: DefId, index: usize| {
        let inputs = tcx.fn_sig(callee).instantiate_identity().skip_binder().inputs();
        match inputs.get(index).map(|input| *input.peel_refs().kind()) {
            Some(ty::Param(param)) => Some(param),
            _ => None,
        }
    };
    let mut wanted: IndexSet<ExprId> = IndexSet::default();
    let mut hint_seen: IndexSet<LocalVarId> = IndexSet::default();
    loop {
        let before = wanted.len() + hint_seen.len();
        for e in thir.exprs.indices() {
            let ExprKind::Call { fun, ref args, .. } = thir[e].kind else {
                continue;
            };
            let Some((callee, generic_args)) = crate::fn_def(thir[fun].ty) else {
                continue;
            };
            let inputs = tcx.fn_sig(callee).instantiate_identity().skip_binder().inputs();
            let adapts = callee != size_hint && tcx.trait_of_assoc(callee) == Some(iterator_traits[0]);
            for (index, &arg) in args.iter().enumerate() {
                let arg = match thir[strip(thir, arg)].kind {
                    ExprKind::Borrow { arg, .. } => strip(thir, arg),
                    _ => strip(thir, arg),
                };
                let held_iterator = index == 0
                    || param_at(callee, index)
                        .is_some_and(|param| crate::iterators::bound_as_iterator(tcx, callee, param));
                let asks = match inputs.get(index) {
                    _ if observed((callee, generic_args, index), thir[arg].ty) => true,
                    _ if adapts && held_iterator => wanted.contains(&e),
                    Some(_) => callee == size_hint || hint_asked.contains(&callee) || library(callee),
                    None => false,
                };
                match thir[arg].kind {
                    ExprKind::Call { .. } if asks => _ = wanted.insert(arg),
                    ExprKind::VarRef { id } if asks && made.contains_key(&id) && holds_flatten(thir[arg].ty) => {
                        _ = hint_seen.insert(id)
                    }
                    _ => {}
                }
            }
        }
        if wanted.len() + hint_seen.len() == before {
            break;
        }
    }
    // Whether the call `at` is made in place as its readers ask it, of each
    // THIR call at its span (`InPlace::made_at`): what's asked of another
    // to make one in place, the call it's given to, or that a variable's
    // made of, is what the lowering makes of that one, never a node's of
    // two a macro's repetition writes there whose other is held (#1791).
    let joined = |found: &IndexSet<ExprId>, at: ExprId| match thir[at].kind {
        ExprKind::Call { fn_span, .. } => super::each_call_at(thir, fn_span, |call| found.contains(&call)),
        _ => found.contains(&at),
    };
    let steps_as_js = |(callee, callee_args, called): (DefId, ty::GenericArgsRef<'tcx>, ty::Ty<'tcx>),
                       index: usize,
                       in_place: &IndexSet<ExprId>,
                       at: ExprId,
                       (made, maker, made_ty): (ExprId, DefId, ty::Ty<'tcx>)| {
        // A flatten whose hint is asked where it's given (`wanted`): held,
        // std's struct, which knows its items' constant size, as of
        // `size_hint()` itself; JS's own `flatMap` knows none (ADR 0899,
        // #1323).
        if flattens(maker) && wanted.contains(&made) {
            return false;
        }
        // One a `cycle()` holds, whose JS made in place loses std's hint, a
        // `map` of a string's `chars()`: held, std's struct, whose hint asks
        // its source's, as the cycle's own asks it, wherever its hint is
        // asked, a `String`'s collect's reserve, a crate's iterator that
        // holds the cycle (`in_place_hint_lost`, #1367).
        if callee == cycle && hint_lost(made_ty) {
            return false;
        }
        // Another of them, itself made in place, `enumerate().rev()`'s: in
        // place too.
        if crate::recognition::makes_held_compiled(tcx, callee, called) {
            return joined(in_place, at);
        }
        if callee == size_hint && !sized(maker, made_ty) {
            return false;
        }
        // `IntoIterator::into_iter` of an iterator gives it itself on,
        // unstepped, `iproduct!`'s to `cartesian_product`, which may hold
        // and clone it: in place only where a `for` loop's steps it there
        // (#1409).
        let for_loop = matches!(thir[at].kind,
            ExprKind::Call { fn_span, .. } if fn_span.is_desugaring(rustc_span::DesugaringKind::ForLoop));
        if callee == into_iter && !for_loop {
            return false;
        }
        // std's own, but one compiled; and of those, a `partition()` or an
        // `unzip()` into sides its helper fills, which steps its source as a
        // JS iterator (`filled_by_its_helper`, #2395).
        let std = crate::recognition::is_std_crate(tcx, callee)
            && !crate::recognition::compiled_ahead_of_place(tcx, callee, callee_args);
        // What it's given for, a type parameter bound by `Iterator` or
        // `IntoIterator`, which steps it, `filter`'s `Self`, `zip`'s `U`,
        // `next_back()`'s and `len()`'s too: not one that holds it,
        // `mem::replace`'s `T`, `Vec::push`'s, `clone()`'s or `fmt`'s
        // `Self`, its own compiled impl's, of its struct (#537).
        let Some(param) = param_at(callee, index) else {
            return false;
        };
        crate::iterators::bound_as_iterator(tcx, callee, param)
            && (std || callee.is_local() && !crate::iterators::given_as_it_is(tcx, (callee, Some(callee_args)), param))
    };
    let mut found = IndexSet::default();
    // What a closure gives that's stepped where it's given, `flat_map`'s:
    // made in place, as one given to it would be.
    if let Some(result) = stepped_result.map(|e| tail(thir, e))
        && let ExprKind::Call { fun, .. } = thir[result].kind
        && matches!(*thir[fun].ty.kind(), ty::FnDef(id, _) if crate::recognition::makes_held_compiled(tcx, id, thir[result].ty))
    {
        found.insert(result);
    }

    let mut reads: IndexMap<LocalVarId, usize> = IndexMap::default();
    for e in thir.exprs.iter() {
        if let ExprKind::VarRef { id } = e.kind
            && made.contains_key(&id)
        {
            *reads.entry(id).or_default() += 1;
        }
    }
    // Each call that steps what it's given as a JS iterator, by `Iterator`'s
    // methods but `by_ref()`, and `mem::drop`, which closes either: what
    // it's given.
    let mut js_steps: Vec<(ExprId, ExprId)> = Vec::new();
    let mut lent: Vec<(ExprId, ExprId)> = Vec::new();
    let mut makers: Vec<(ExprId, ExprId)> = Vec::new();
    for e in thir.exprs.indices() {
        let ExprKind::Call { fun, ref args, .. } = thir[e].kind else {
            continue;
        };
        let Some((callee, callee_args)) = crate::fn_def(thir[fun].ty) else {
            continue;
        };
        let by_iterator = tcx
            .trait_of_assoc(callee)
            .is_some_and(|tr| iterator_traits.contains(&tr))
            && !crate::recognition::compiled_ahead_of_place(tcx, callee, callee_args)
            && callee != size_hint;
        let by_ref = by_iterator && crate::recognition::is_by_ref(tcx, callee);
        for &arg in args.iter() {
            let arg = match thir[strip(thir, arg)].kind {
                ExprKind::Borrow { arg, .. } => strip(thir, arg),
                _ => strip(thir, arg),
            };
            match () {
                // `it.by_ref()`, lent where it's stepped as a JS iterator
                // too, `for c in it.by_ref()`.
                _ if by_ref => lent.push((e, arg)),
                // Another of them made of it, `it.rev()`, which steps it as
                // a JS iterator where that's made in place.
                _ if crate::recognition::makes_held_compiled(tcx, callee, thir[e].ty) => makers.push((arg, e)),
                _ if by_iterator || crate::recognition::is_mem_drop(tcx, callee) => js_steps.push((arg, e)),
                _ => {}
            }
        }
    }
    let stepped_at: IndexMap<ExprId, ExprId> = js_steps.iter().copied().collect();
    let mut stepped: IndexMap<LocalVarId, Vec<ExprId>> = IndexMap::default();
    let mut note = |e: ExprId, at: ExprId| {
        if let ExprKind::VarRef { id } = thir[e].kind
            && made.contains_key(&id)
        {
            stepped.entry(id).or_default().push(at);
        }
    };
    for &(arg, at) in &js_steps {
        note(arg, at);
    }
    for &(by_ref, arg) in &lent {
        if let Some(&at) = stepped_at.get(&by_ref) {
            note(arg, at);
        }
    }
    let mut made_of: IndexMap<LocalVarId, Vec<ExprId>> = IndexMap::default();
    for &(arg, at) in &makers {
        if let ExprKind::VarRef { id } = thir[arg].kind
            && made.contains_key(&id)
        {
            made_of.entry(id).or_default().push(at);
        }
    }
    // Each given to another made in place, through a chain of them,
    // `rev().rev()`'s first, and each variable whose reads are all such
    // steps, those of another made of it in place too, to the fixed point.
    loop {
        let before = found.len();
        for &(made, at, callee, index, (maker, made_ty)) in &given {
            if steps_as_js(callee, index, &found, at, (made, maker, made_ty)) {
                found.insert(made);
            }
        }
        for (&var, &at) in &made {
            let uses = stepped.get(&var).map_or(&[][..], Vec::as_slice);
            let of = made_of.get(&var).map_or(&[][..], Vec::as_slice);
            let all = uses.len() + of.len();
            if !found.contains(&at)
                && !hint_seen.contains(&var)
                && all > 0
                && reads.get(&var) == Some(&all)
                && of.iter().all(|&maker| joined(&found, maker))
            {
                found.insert(at);
            }
        }
        if found.len() == before {
            return found;
        }
    }
}
