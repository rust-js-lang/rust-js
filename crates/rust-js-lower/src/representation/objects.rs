//! Whether a value is a JS object (ADRs 0025, 0072, 0147): the one answer,
//! which a `&mut`'s form, the copies and the analysis of what's changed in
//! place each ask (#2685). It's asked of what's known before any body is
//! lowered, the crate's recognition and its `Rc`s counted, so the analysis
//! asks it as the lowering does: two rules of it, one a type's kind, the
//! other its JS value, disagreed, and a `Copy` struct's `Duration`, a
//! number, written `a.d += d` changed every copy that shared it.

use super::super::analysis::Counted;
use super::super::bindings::{self, field_key};
use super::super::recognition::{Recognition, StdItem};
use super::{Num, Shape, numbered_struct};
use rustc_hir::attrs::lang_items::LangItem;
use rustc_hir::def::CtorKind;
use rustc_middle::ty;
use rustc_middle::ty::{Ty, TyCtxt, TypeVisitableExt};

/// What's asked of a type's JS value: the crate's recognition, of the body
/// it's asked in, and its `Rc`s counted, which are objects (ADR 0320).
#[derive(Clone, Copy)]
pub struct Objects<'a, 'tcx> {
    pub recognition: Recognition<'a, 'tcx>,
    pub counted: &'a Counted<'tcx>,
}

impl<'a, 'tcx> Objects<'a, 'tcx> {
    /// How a struct or tuple type looks in JS.
    pub fn shape(&self, ty: Ty<'tcx>) -> Shape<'tcx> {
        let recognition = &self.recognition;
        if let Some(held) = self.always_holds(ty) {
            return self.shape(held);
        }
        // A path is its text, a string (ADR 0173), whatever its fields, and a
        // `TypeId` its type's key, a string too (ADR 0331, #2676); and a
        // struct of std's that's a number, a `Duration`'s nanoseconds (ADRs
        // 0177, 0188, 0447), or a qualified getrandom's error, its code
        // (#2326), has none in JS.
        if recognition.is_std_wrapper(ty)
            || recognition.is_js_object(ty)
            || recognition.is_symbol_for(ty)
            || recognition.is_path_like(ty)
            || recognition.is_type_id(ty)
            || Num::of(ty).is_some()
            || recognition.getrandom_error(ty).is_some()
        {
            return Shape::Other;
        }
        match ty.kind() {
            ty::Tuple(tys) if !tys.is_empty() => Shape::Array(tys.to_vec()),
            ty::Adt(adt, args) if adt.is_struct() => {
                let variant = adt.non_enum_variant();
                let fields = variant
                    .fields
                    .iter()
                    .map(|f| (field_key(recognition.tcx, f), recognition.field_ty(f, args)));
                match variant.ctor_kind() {
                    _ if numbered_struct(*adt) => Shape::Array(fields.map(|(_, ty)| ty).collect()),
                    None => Shape::Object(fields.collect()),
                    Some(CtorKind::Fn | CtorKind::Const) => Shape::Other,
                }
            }
            _ => Shape::Other,
        }
    }

    /// A type that's the value it holds, which it always does: a
    /// `ManuallyDrop`, what `pin!` pins. Not a `MaybeUninit`, which may hold
    /// none yet, a cell to be written (ADR 0332).
    pub(crate) fn always_holds(&self, ty: Ty<'tcx>) -> Option<Ty<'tcx>> {
        (self.recognition.transparent(ty)).filter(|_| self.recognition.uninit_of(ty).is_none())
    }

    /// Is a `ty` value a JS object? Then a reference to it, even `&mut`, can
    /// be the object itself: changes through it change the one object (ADR 0025).
    /// A value that a `&mut` to must be a box to change (ADR 0072): one that
    /// isn't a JS object, as a `String`, a number or a fieldless enum is.
    pub fn is_object(&self, ty: Ty<'tcx>) -> bool {
        let recognition = &self.recognition;
        let tcx = recognition.tcx;
        // An `impl Trait` a function returns is the value it stands for: a
        // `&mut` to an `impl Iterator`'s array is the array.
        let ty = recognition.reveal(ty);
        // What's the value it holds is an object as that value is: a
        // `&mut` to a transparent struct of an array is the array (ADR 0584).
        if let Some(held) = self.always_holds(ty) {
            return self.is_object(held);
        }
        matches!(self.shape(ty), Shape::Object(_) | Shape::Array(_))
            || recognition.is_js_object(ty)
            // A slice or an array is a JS array: `&mut` to one, as `sort` takes, is it.
            || ty.is_slice()
            // A `dyn Iterator` is a JS iterator, which steps itself.
            || recognition.is_dyn_iter(ty)
            || ty.is_array()
            || [StdItem::Cell, StdItem::RefCell, StdItem::Atomic, StdItem::OnceCell, StdItem::LazyCell]
                .into_iter()
                .any(|item| recognition.is_std_type(ty, item))
            // A counted `Rc`, and its `Weak`, are `{ value, strong, weak }` (ADR 0320).
            || self.shared_by_owners(ty)
            // A `Box` that holds its value apart, `{ value }` (#2717).
            || self.boxed_apart(ty).is_some()
            // A lock, and a guard, which is its cell (ADR 0328).
            || recognition.is_borrowed_cell(ty)
            || recognition.is_guard(ty)
            || recognition.is_vec_like(ty)
            || recognition.is_map(ty)
            // A union, the object of the field it holds (ADR 0406).
            || self.is_union(ty)
            // A `dyn` that's a pair is an object (ADR 0049): a `&mut` to one
            // is the pair, whose `value` its `&mut self` methods write.
            || matches!(ty.kind(), ty::Dynamic(predicates, ..) if recognition.is_pair_dyn(predicates))
            // An enum each of whose variants has fields: each is an object
            // (ADR 0033). One with a fieldless variant isn't, the crate's,
            // std's, `Bound`'s `Unbounded`, or serde_json's `Value`'s `Null`
            // (ADR 0083): that variant is a string, which can't become
            // another in place, so `*r = ..` is its place's, as a number's
            // is (ADR 0147). `Option` is its value itself (ADR 0030), not an
            // object.
            || matches!(ty.kind(), ty::Adt(adt, args) if adt.is_enum()
                && !tcx.is_lang_item(adt.did(), LangItem::Option)
                // An untagged enum is its payload (ADR 0214), which `*r = v`
                // can't make another's in place: a number isn't an object,
                // an array no plain object, and a class's instance keeps its
                // prototype (#347). A `&mut` to one is a place; but to one
                // each of whose values is an array it holds itself, the
                // array, which `*r = v` makes `v`'s items (rd490).
                && (!bindings::is_untagged(tcx, adt.did())
                    || super::super::untagged::arrays_in_place(tcx, *adt, args))
                && adt.variants().iter().all(|v| !v.fields.is_empty()))
    }

    /// Might a `ty` value be a JS object something changes in place? An
    /// object, or an enum with a fieldless variant: not an object for a `&mut`
    /// (ADR 0147), its variants with fields are objects all the same.
    pub fn may_be_object(&self, ty: Ty<'tcx>) -> bool {
        let tcx = self.recognition.tcx;
        self.is_object(ty)
            || matches!(self.recognition.reveal(ty).kind(), ty::Adt(adt, _) if adt.is_enum()
                && !tcx.is_lang_item(adt.did(), LangItem::Option)
                && !bindings::is_untagged(tcx, adt.did())
                && adt.variants().iter().any(|v| !v.fields.is_empty()))
            // An untagged enum's, its payload, where one may be an object.
            || self.untagged_payloads(ty).is_some_and(|payloads| payloads.iter().any(|&p| self.may_be_object(p)))
    }

    /// Whether a `ty` value is an object its owners share, a counted `Rc`
    /// or its `Weak`, `{ value, strong, weak }` (ADRs 0320, 0523): no write
    /// changes it in place, as a `&mut` to one is a cell, whose `*r = v`
    /// gives the place another (ADR 0147, amended), and a copy of it apart
    /// would count apart.
    pub fn shared_by_owners(&self, ty: Ty<'tcx>) -> bool {
        let tcx = self.recognition.tcx;
        let counts = |pointee| self.counted.counts(tcx, pointee);
        (crate::recognition::rc_pointee(tcx, ty)).is_some_and(counts)
            || (crate::recognition::weak_pointee(tcx, ty)).is_some_and(counts)
    }

    /// What a `Box` that holds its value apart holds, if `ty` is one: `{
    /// value }`, a place of its own a raw pointer may point at, kept as the
    /// box moves (#2717). Every other `Box` is its value (ADR 0023).
    pub fn boxed_apart(&self, ty: Ty<'tcx>) -> Option<Ty<'tcx>> {
        ty.boxed_ty().filter(|&pointee| self.holds_apart(pointee))
    }

    /// Whether a `Box` of `pointee` holds it apart, `{ value }`, as the
    /// crate's raw pointers decide (`Counted::held_apart`): never a
    /// function, whose JS is the function, called as it is, though every
    /// box is held apart where generic code's `Box<T>` may hold any type
    /// (`is_function_value`).
    pub fn holds_apart(&self, pointee: Ty<'tcx>) -> bool {
        !self.is_function_value(pointee) && self.counted.held_apart(self.recognition.tcx, pointee)
    }

    /// Whether a `ty` value, of no type parameter, is one JS holds as
    /// itself, with no place of its own a pointer could tell apart from
    /// where it's held: no object, nor a function, which `===` tells apart
    /// (ADR 0653), nor of no size, whose address Rust promises nothing of,
    /// nor unsized. A number, a `bool`, a `char`, text, an `Option` of one:
    /// what a `Box`, an `Rc` or an `Arc` holds apart where a raw pointer
    /// may point at it (#2717).
    pub fn held_as_itself(&self, ty: Ty<'tcx>) -> bool {
        let recognition = &self.recognition;
        let tcx = recognition.tcx;
        // What a wrapper that's the value it holds holds, a `MaybeUninit`'s,
        // `vec!`'s `Box<MaybeUninit<[T; N]>>`'s array (ADR 0584).
        if let Some(held) = recognition.transparent(ty) {
            return self.held_as_itself(held);
        }
        let function = self.is_function_value(ty);
        // Nor an `impl Trait` or a projection, which may be any type, so one
        // decided apart would be every type that may be it.
        let unknown = matches!(ty.kind(), ty::Alias(..) | ty::Dynamic(..) | ty::Foreign(..));
        if ty.has_non_region_param() || function || unknown || self.is_object(ty) {
            return false;
        }
        let env = ty::TypingEnv::fully_monomorphized();
        (tcx.layout_of(env.as_query_input(tcx.erase_and_anonymize_regions(ty))))
            .is_ok_and(|layout| layout.is_sized() && !layout.is_zst())
    }

    /// Whether a `ty` value's JS is a function: a closure, a function, a
    /// coroutine, and what's one, a `dyn Fn` and a reference, a `Box` or an
    /// uncounted `Rc` of one, which is the function it points at (ADR 0023),
    /// `Box<dyn Fn>`'s too: so a raw pointer to a `Box<dyn Fn>`, which a
    /// `thread_local!` of one makes, decides no box of it held apart.
    fn is_function_value(&self, ty: Ty<'tcx>) -> bool {
        let tcx = self.recognition.tcx;
        match *ty.kind() {
            ty::Closure(..) | ty::CoroutineClosure(..) | ty::Coroutine(..) | ty::FnDef(..) | ty::FnPtr(..) => true,
            ty::Dynamic(predicates, ..) => crate::recognition::is_fn_dyn(tcx, predicates),
            ty::Ref(_, inner, _) => self.is_function_value(inner),
            _ => (ty.boxed_ty().or_else(|| crate::recognition::rc_pointee(tcx, ty)))
                .is_some_and(|inner| !self.is_object(ty) && self.is_function_value(inner)),
        }
    }

    /// Whether a `ty` value may be a JS object a write changes in place, so
    /// a copy of what holds it is made where it's read (ADR 0052): one
    /// `may_be_object` says, but one its owners share (`shared_by_owners`).
    /// The analysis's one question of a type it sees written (#2685): never
    /// a `Duration`'s number, a path's string, a fieldless enum's name or a
    /// `TypeId`'s key, whose write is its place's, the object holding it
    /// changed in place; nor a `String`, an `Option`, a `Box` or an uncounted
    /// `Rc`, each the value it holds, nor a unit struct's one value.
    /// And an iterator JS holds as no object, which generic code and a
    /// generic field hold in a place of its own, `{ value }`, a step
    /// changing that place in place (`placed_by_generic_code`, #2255): but a
    /// unit struct's, whose one value no write changes (`one_valued`, #2251).
    pub fn may_be_written_in_place(&self, ty: Ty<'tcx>) -> bool {
        let tcx = self.recognition.tcx;
        (self.may_be_object(ty) && !self.shared_by_owners(ty))
            || (placed_by_generic_code(tcx, ty) && !super::one_valued(tcx, ty))
    }

    /// Each variant's payload of `ty`, an untagged enum, `None` where one has
    /// none, its name's string or `undefined` (ADR 0676), or `ty` is no such
    /// enum.
    fn untagged_payloads(&self, ty: Ty<'tcx>) -> Option<Vec<Ty<'tcx>>> {
        let tcx = self.recognition.tcx;
        let (adt, args) = super::super::untagged::untagged_adt(tcx, self.recognition.reveal(ty))?;
        (adt.variants().iter())
            .map(|v| match v.fields.iter().collect::<Vec<_>>()[..] {
                [field] => Some(field.ty(tcx, args).skip_normalization()),
                _ => None,
            })
            .collect()
    }

    /// Whether `ty` is a union, the object of the field it holds (ADR 0406).
    fn is_union(&self, ty: Ty<'tcx>) -> bool {
        super::super::unions::compiled_union(self.recognition.foreign, ty).is_some()
    }
}

/// Whether generic code may hold a value of `ty`, one JS holds as itself
/// (`copies_itself`), in a place of its own, as it does an iterator that's
/// no object (`Form::Placed`, `placed_iterator`'s of such a type, #2255):
/// a copy or a clone of the place is a new place, never the place itself,
/// and a write of the value through it changes the place in place.
pub(crate) fn placed_by_generic_code<'tcx>(tcx: TyCtxt<'tcx>, ty: Ty<'tcx>) -> bool {
    let iterator = crate::recognition::std_item(tcx, StdItem::Iterator);
    matches!(ty.kind(), ty::Adt(..))
        && crate::recognition::trait_holds_in(tcx, ty::TypingEnv::fully_monomorphized(), ty, iterator) == Some(true)
}
