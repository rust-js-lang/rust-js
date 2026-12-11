//! An iterator's clone: of one made in place, and of a `copied()`, which
//! is the iterator it copies or a JS iterator made of it; and which adapters
//! the crate clones apart (ADR 0525), split from stepping.rs by concept, as
//! a file is at most 1350 lines (#1334).

use super::*;

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// Whether an iterator of type `ty` is cloned apart (ADR 0525): an
    /// adapter made of two parts alone, a `Map` or a `Filter` of its source
    /// and function, a `Chain` or a `Zip` of its two sources (#181), the
    /// crate clones, made by a function of them that its clone calls again
    /// with a clone of each, `$cloning`'s, as a closure cloned apart is (ADR
    /// 0522). The one answer, of what's made and what's cloned, of one made
    /// in place: a `Map` held is std's struct (ADR 0871), whose clone is
    /// its compiled `Clone` (`clone_value`'s).
    /// Not a copy that's its source, of items whose copy is themselves
    /// (`is_its_source`), numbers, as it's made: a copy cloned apart is one
    /// made of a map of each item's copy, a struct's or generic code's
    /// (#1181).
    pub fn iterator_cloned_apart(&self, ty: ty::Ty<'tcx>) -> bool {
        self.iterator_cloned(ty) && !self.is_its_source(ty) && !self.copied_given(ty)
    }

    /// Whether the crate clones an iterator of type `ty` (`cloned_apart`'s
    /// analysis), however its clone is made.
    fn iterator_cloned(&self, ty: ty::Ty<'tcx>) -> bool {
        cloned_apart(
            (self.tcx, self.recognition().typing_env),
            self.krate.cloned,
            ty,
            self.frame.owner,
        )
    }

    /// `clone_value` of an iterator made in place, a part of an adapter
    /// cloned apart or what `cycle()` takes: the JS iterator it is, an adapter
    /// std compiles too, whose clone makes it again (ADR 0525, ADR 0871).
    pub(crate) fn clone_in_place(&mut self, place: Expr, ty: Ty<'tcx>, span: Span, out: &mut Vec<Stmt>) -> R<Expr> {
        match self.iterator_cloned_apart(ty) {
            true => Ok(Expr::call_helper("$clone", vec![place])),
            false => self.clone_value(place, ty, span, out),
        }
    }

    /// A clone of `place`, a `copied()` of a `source`. Of std's iterator, it
    /// is the iterator it copies (ADR 0480), its clone that one's. Of the
    /// crate's own, it's a JS iterator of it, `$iterator(value, next)`: one
    /// of a clone of its value, `copied.with({ ...copied.of })`; of what
    /// generic code was given, `$given`'s, that or the value, as `$given`
    /// made it, `$givenClone(copied, IClone.clone)` (#384).
    pub(crate) fn copied_clone(
        &mut self,
        place: Expr,
        (ty, source): (Ty<'tcx>, Ty<'tcx>),
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        // A copy of items something changes in place, `source.map((item) =>
        // ({ ...item }))`, a JS iterator of JS's, which nothing makes again.
        if !self.is_its_source(ty) && !self.copied_given(ty) {
            return Err(self.unsupported(span, &format!("cloning a `{ty}`, whose items are copied as it steps")));
        }
        if self.copy_is_its_source(source) {
            return self.clone_value(place, source, span, out);
        }
        // One closed to drop what it steps, `$closing($iterator(..), drop)`:
        // the crate's own with a destructor, or what generic code is given
        // its drop of (ADRs 0421, 0465).
        let dropped = match self.is_unknown(source) {
            true => self.given_drop(source).is_some(),
            false => self.drops(source) != crate::drops::Drops::Nothing,
        };
        if dropped {
            return Err(self.unsupported(span, &format!("cloning a `copied()` of a `{source}` it drops")));
        }
        if self.is_unknown(source) {
            let tr = ty::TraitRef::new(self.tcx, self.clone_trait(), [source]);
            let clone = match self.evidence_for(tr) {
                Some(dictionary) => Expr::member(dictionary, "clone"),
                None => self.clone_fn("value", source, span)?,
            };
            return Ok(Expr::call_helper("$givenClone", vec![place, clone]));
        }
        let of = self.clone_value(Expr::member(place.clone(), "of"), source, span, out)?;
        Ok(Expr::call(Expr::member(place, "with"), vec![of]))
    }

    /// Whether a `copied()` of a `source` is, in JS, the value `source` is:
    /// std's iterators', not the crate's own, which is a `$iterator` of it,
    /// nor what generic code was given, which may be a `$given` of it.
    fn copy_is_its_source(&self, source: Ty<'tcx>) -> bool {
        !self.is_user_iterator(source) && !self.is_unknown(source)
    }
}

/// `iterator_cloned_apart`'s, of `ty`, revealed, made in the body whose
/// typing environment `typing_env` is, and the types the crate clones,
/// `cloned`: the one answer, of what the lowering makes, of what the
/// analysis marks made knowing its back by its maker (#1002), and of what
/// a body makes in place or holds to clone (`body_queries`, #1243). A cloned type
/// that generic code's `ty` can't be, its bounds say, isn't one of it: a
/// `Map<I, F>` of an `I: DoubleEndedIterator<Item = u32>` is none of
/// another function's cloned `Map`s of `slice::Iter<'_, i32>` (#955). Of
/// `owner`'s own type parameters, each instance its callers give it, where
/// all are seen (`Cloned::instances_of`, #1119).
pub(crate) fn cloned_apart<'tcx>(
    (tcx, typing_env): (ty::TyCtxt<'tcx>, ty::TypingEnv<'tcx>),
    cloned: &crate::analysis::Cloned<'tcx>,
    ty: ty::Ty<'tcx>,
    owner: rustc_span::def_id::DefId,
) -> bool {
    // A closure as generic code makes it, which stands for each its
    // callers' instances of it.
    let generic_closures = |ty: ty::Ty<'tcx>| {
        rustc_middle::ty::TypeFoldable::fold_with(
            ty,
            &mut ty::BottomUpFolder {
                tcx,
                ty_op: |t: ty::Ty<'tcx>| match *t.kind() {
                    ty::Closure(id, _) => tcx.type_of(id).instantiate_identity().skip_normalization(),
                    _ => t,
                },
                lt_op: |r| r,
                ct_op: |c| c,
            },
        )
    };
    let adapter = |ty| crate::recognition::cloned_parts(tcx, ty).is_some();
    let cloned_as = |ty: ty::Ty<'tcx>| {
        cloned.iter().any(|&cloned_ty| {
            adapter(cloned_ty)
                && crate::copies::instance_within_bounds(
                    tcx,
                    typing_env,
                    generic_closures(cloned_ty),
                    generic_closures(ty),
                )
        })
    };
    // A type that isn't `Clone` where it's made is cloned by none: generic
    // code's `Map<I, F>` cloned, its `I` any type, is never a `Map` of a
    // `vec::IntoIter` of items that aren't `Clone`, so that map is made as
    // one not cloned apart is, closed to drop what its source holds
    // (nightly #2757).
    let may_clone = |ty: ty::Ty<'tcx>| {
        use rustc_trait_selection::infer::{InferCtxtExt, TyCtxtInferExt};
        let Some(clone) = tcx.lang_items().clone_trait() else {
            return true;
        };
        let infcx = tcx.infer_ctxt().build(ty::TypingMode::PostAnalysis);
        let ty = tcx.erase_and_anonymize_regions(ty);
        infcx
            .type_implements_trait(clone, [ty], typing_env.param_env)
            .may_apply()
    };
    // Of generic code's own type parameters, as each instance its callers
    // give it, so another generic function's adapter of its own
    // parameters, which rustc names alike, isn't taken for it (#1119).
    adapter(ty) && may_clone(ty) && cloned.as_any_instance(tcx, ty, owner, cloned_as)
}
