//! What a `Box`, an `Rc` or an `Arc` of a value JS holds as itself holds,
//! a number, a `bool`, a `char`, where a raw pointer the crate has may
//! point at it (#2717): an allocation of its own, as Rust's is, apart from
//! the place that holds the owner, and kept as the owner moves. JS holds
//! such a value in its slot, `[8, 6]`, so a pointer to it was the slot's,
//! and two clones of one `Rc` were two places. An `Rc` or an `Arc` of one is
//! counted, `{ value, strong, weak }` (ADR 0320), which its clones share; a
//! `Box` of one is `{ value }`, which `HeldApart` says. Each decided by what
//! it points at, a type and every type that may be it, as `Counted` is
//! (ADR 0852): generic code's `Box<T>` is one representation for every
//! instance its callers give.

use super::{decides, follows, head, may_be};
use crate::Body;
use crate::instances::{Fact, callers_of, instances_of};
use crate::pointers::raw_pointee;
use crate::recognition::is_std_crate;
use rust_js_program::collections::{IndexMap, IndexSet};
use rustc_middle::ty::{self, Ty, TyCtxt, TypeVisitableExt};
use rustc_span::def_id::DefId;

/// What the crate's raw pointers and `Box`es point at, which decides the
/// `Rc`s of a value JS holds as itself counted (`pointed_at`) and the
/// `Box`es held apart (`held_apart`).
pub(crate) struct Pointees<'tcx> {
    tcx: TyCtxt<'tcx>,
    held: Held<'tcx>,
    pointed: Pointed<'tcx>,
}

impl<'tcx> Pointees<'tcx> {
    /// Of the crate's bodies, `held`'s.
    pub(crate) fn of(tcx: TyCtxt<'tcx>, of: (&[&Body<'tcx>], &crate::call_graph::Names<'tcx>, bool)) -> Pointees<'tcx> {
        let held = held(tcx, of);
        let pointed = pointed(&held);
        Pointees { tcx, held, pointed }
    }

    /// Whether `pointee`, a value JS holds as itself before any `Rc` is
    /// counted, may be what a raw pointer the crate has points at: an `Rc`
    /// of it is counted, its clones one place.
    pub(crate) fn pointed_at(&self, recognition: crate::recognition::Recognition<'_, 'tcx>, pointee: Ty<'tcx>) -> bool {
        let uncounted = super::Counted::default();
        let objects = crate::representation::Objects {
            recognition,
            counted: &uncounted,
        };
        objects.held_as_itself(pointee) && self.pointed.may_point_at(self.tcx, pointee)
    }

    /// The `Box`es held apart, of the `Rc`s `counted` counts.
    pub(crate) fn held_apart(
        &self,
        recognition: crate::recognition::Recognition<'_, 'tcx>,
        counted: &super::Counted<'tcx>,
    ) -> HeldApart<'tcx> {
        let objects = crate::representation::Objects { recognition, counted };
        held_apart(self.tcx, &self.held, &self.pointed, &|pointee| {
            objects.held_as_itself(pointee)
        })
    }
}

/// What each raw pointer the crate has points at, of a type parameter's
/// each instance its callers give, or the parameter itself where they
/// can't all be seen, which may be any type.
#[derive(Default)]
pub struct Pointed<'tcx> {
    types: IndexSet<Ty<'tcx>>,
}

impl<'tcx> Pointed<'tcx> {
    /// Whether a raw pointer the crate has may point at a `ty`.
    pub(crate) fn may_point_at(&self, tcx: TyCtxt<'tcx>, ty: Ty<'tcx>) -> bool {
        self.types.iter().any(|&pointed| may_be(tcx, pointed, ty))
    }
}

/// What each `Box` held apart holds, `{ value }`: each type, and every type
/// that may be one of them, or every one, as `Counted`'s `Rc`s are.
#[derive(Default)]
pub struct HeldApart<'tcx> {
    all: bool,
    types: IndexSet<Ty<'tcx>>,
    resolved: IndexSet<Ty<'tcx>>,
    seen: IndexSet<Ty<'tcx>>,
}

impl<'tcx> HeldApart<'tcx> {
    /// Is a `Box` of `pointee` held apart, `{ value }`?
    pub(crate) fn holds(&self, tcx: TyCtxt<'tcx>, pointee: Ty<'tcx>) -> bool {
        let apart = decides(tcx, (self.all, &self.types, &self.resolved, &self.seen), pointee);
        rust_js_program::decisions::record("box-held-apart", if apart { "apart" } else { "itself" });
        apart
    }
}

/// What the crate's raw pointers and `Box`es point at, and where each that
/// holds a type parameter is, by the function whose parameter it is.
struct Held<'tcx> {
    raw: IndexSet<Ty<'tcx>>,
    boxed: IndexSet<Ty<'tcx>>,
    instances: IndexMap<Ty<'tcx>, Option<IndexSet<Ty<'tcx>>>>,
}

/// Each raw pointer's and `Box`'s pointee in what the crate's bodies hold:
/// their parameters', their expressions', a body of MIR alone's locals',
/// and the fields of the crates' types they hold; of one that holds a type
/// parameter, what its callers give it (`instances_of`), where seen.
fn held<'tcx>(
    tcx: TyCtxt<'tcx>,
    (all_bodies, names, library): (&[&Body<'tcx>], &crate::call_graph::Names<'tcx>, bool),
) -> Held<'tcx> {
    let erased = |ty: Ty<'tcx>| super::pointee_key(tcx, ty);
    let (mut raw, mut boxed) = (IndexSet::default(), IndexSet::default());
    let mut origins: IndexMap<Ty<'tcx>, IndexSet<DefId>> = IndexMap::default();
    for body in all_bodies {
        let owner = tcx.typeck_root_def_id(body.def_id);
        // Of a body of MIR alone, another crate's optimized MIR, its `Box`es
        // but not its raw pointers, which are its boxes' derefs as rustc
        // elaborates them, `_3 = copy (_2.0: Unique<T>) as *const T`, no
        // pointer the crate has (#2717).
        let mut held: Vec<(Ty<'tcx>, bool)> = body.thir.params.iter().map(|param| (param.ty, true)).collect();
        held.extend(body.thir.exprs.iter().map(|expr| (expr.ty, true)));
        if body.root().is_none()
            && !is_std_crate(tcx, body.def_id)
            && let Some(mir) = &body.mir
        {
            held.extend(mir.body.local_decls.iter().map(|decl| (decl.ty, false)));
        }
        let mut seen = IndexSet::default();
        while let Some((ty, pointers)) = held.pop() {
            if !seen.insert((ty, pointers)) {
                continue;
            }
            for part in ty.walk().filter_map(|part| part.as_type()) {
                let (set, pointee) = match raw_pointee(tcx, part) {
                    Some(_) if !pointers => continue,
                    Some((pointee, _)) => (&mut raw, pointee),
                    None => match part.boxed_ty() {
                        Some(pointee) => (&mut boxed, pointee),
                        None => {
                            if let ty::Adt(adt, args) = *part.kind()
                                && !is_std_crate(tcx, adt.did())
                            {
                                let fields = adt.all_fields().map(|field| field.ty(tcx, args).skip_normalization());
                                held.extend(fields.map(|field| (field, pointers)));
                            }
                            continue;
                        }
                    },
                };
                set.insert(erased(pointee));
                if pointee.has_non_region_param() {
                    origins.entry(erased(pointee)).or_default().insert(owner);
                }
            }
        }
    }
    let callers = (!origins.is_empty()).then(|| callers_of(tcx, names, all_bodies));
    let instances = (origins.iter())
        .map(|(&pointee, owners)| {
            let callers = callers.as_ref().expect("callers of what has origins");
            let mut all = IndexSet::default();
            let listed = owners.iter().try_for_each(|&owner| {
                let these = instances_of(tcx, (callers, Fact::Counted { library }), pointee, owner).listed_or_any()?;
                all.extend(these);
                Some(())
            });
            (pointee, listed.map(|()| all))
        })
        .collect();
    Held { raw, boxed, instances }
}

/// What the crate's raw pointers point at: each pointee, a type parameter's
/// by its instances where they're all seen.
fn pointed<'tcx>(held: &Held<'tcx>) -> Pointed<'tcx> {
    let mut types = IndexSet::default();
    for &pointee in &held.raw {
        match held.instances.get(&pointee) {
            Some(Some(instances)) => types.extend(instances.iter().copied()),
            _ => _ = types.insert(pointee),
        }
    }
    Pointed { types }
}

/// The `Box`es held apart: each of a value JS holds as itself, `alone`
/// says, that a raw pointer the crate has may point at; then, to a fixed
/// point, each that may be one of them (ADR 0852), generic code's `Box<T>`
/// where an instance of it is, and each instance of it then, so a `Box<P>`
/// generic code is given is held as its `Box<u32>` is.
fn held_apart<'tcx>(
    tcx: TyCtxt<'tcx>,
    held: &Held<'tcx>,
    pointed: &Pointed<'tcx>,
    alone: &dyn Fn(Ty<'tcx>) -> bool,
) -> HeldApart<'tcx> {
    let instances = &held.instances;
    let pointees: IndexSet<Ty<'tcx>> = (held.boxed.iter().copied())
        .chain(
            (held.boxed.iter())
                .filter_map(|t| instances.get(t))
                .flatten()
                .flatten()
                .copied(),
        )
        .collect();
    let mut types: IndexSet<Ty<'tcx>> = (pointees.iter().copied())
        .filter(|&t| !t.has_non_region_param() && alone(t) && pointed.may_point_at(tcx, t))
        .collect();
    loop {
        let more: IndexSet<Ty<'tcx>> = (pointees.iter().copied())
            .filter(|t| !types.contains(t) && follows(tcx, &types, instances, *t))
            .collect();
        if more.is_empty() {
            break;
        }
        types.extend(more);
    }
    let wild = |t: Ty<'tcx>| t.has_non_region_param() && !matches!(instances.get(&t), Some(Some(_)));
    let seen: IndexSet<Ty<'tcx>> = (held.boxed.iter().copied())
        .filter(|t| matches!(instances.get(t), Some(Some(_))))
        .collect();
    HeldApart {
        all: types.iter().any(|&t| wild(t) && head(tcx, t).is_none()),
        resolved: seen.iter().copied().filter(|t| types.contains(t)).collect(),
        seen,
        types,
    }
}
