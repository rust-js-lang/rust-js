//! `Default` where rust-js writes the implementation: a derived one, a
//! std type's, or a bound's dictionary's (ADR 0052). A hand-written one is
//! called instead.

use crate::recognition::{self, StdItem, std_item};
use crate::representation::Num;
use crate::{FnCx, R, Shape, bindings, serde, std_types};
use rust_js_program::collections::IndexSet;
use rust_js_program::js::{self, Expr, Prop, StmtKind};
use rustc_hir as hir;
use rustc_hir::attrs::lang_items::LangItem;
use rustc_hir::def::{DefKind, Res};
use rustc_middle::traits::ImplSource;
use rustc_middle::ty::consts::ConstExt as _;
use rustc_middle::ty::{self, Ty};
use rustc_span::def_id::DefId;
use rustc_span::{Span, Symbol};

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// A derived `Default` of an enum is its `#[default]` variant, which
    /// has no fields: the constructor the derived body names, `Mode::Off`.
    fn default_variant(&self, default: DefId, ty: Ty<'tcx>) -> Option<DefId> {
        let tr = ty::TraitRef::new(self.tcx, default, [self.tcx.erase_and_anonymize_regions(ty)]);
        let Ok(ImplSource::UserDefined(imp)) = crate::traits::select(self.tcx, self.typing_env, tr) else {
            return None;
        };
        let method = self.tcx.associated_item_def_ids(imp.impl_def_id)[0].as_local()?;
        let mut expr = self.tcx.hir_body_owned_by(method).value;
        while let hir::ExprKind::Block(hir::Block { expr: Some(inner), .. }, _) = expr.kind {
            expr = inner;
        }
        let hir::ExprKind::Path(ref path) = expr.kind else {
            return None;
        };
        match self.tcx.typeck(method).qpath_res(path, expr.hir_id) {
            Res::Def(DefKind::Ctor(..), ctor) => Some(ctor),
            _ => None,
        }
    }

    /// Whether `Default::default()` of `ty` may panic, as `default_value`
    /// makes it: a hand-written one's, as its impl's methods may unwind,
    /// all but the crate's that never do (ADR 0902); a bound's
    /// dictionary's, anyone's; one made of others' defaults, a struct's of
    /// its fields', a tuple's or an array's of its items', or a `Box`'s, an
    /// `Rc`'s or a cell's of what it holds, as theirs may; any other's
    /// never, an empty collection's, a number's or an enum's `#[default]`
    /// variant (#902). The one answer what's made in turn asks.
    pub(crate) fn default_may_panic(&self, ty: Ty<'tcx>) -> bool {
        self.default_may_panic_in(ty, &mut IndexSet::default())
    }

    fn default_may_panic_in(&self, ty: Ty<'tcx>, seen: &mut IndexSet<Ty<'tcx>>) -> bool {
        if !seen.insert(ty) {
            return false;
        }
        if self.is_unknown(ty) || matches!(ty.kind(), ty::Param(_) | ty::Dynamic(..) | ty::Alias(..)) {
            return true;
        }
        let tr = ty::TraitRef::new(self.tcx, std_item(self.tcx, StdItem::Default), [ty]);
        let std = |item: StdItem| self.is_std_type(ty, item);

        match ty.kind() {
            _ if let Some(imp) = self.recognition().user_impl(tr) => self.impl_may_unwind(imp),
            ty::Array(item, _) => self.default_may_panic_in(*item, seen),
            ty::Tuple(parts) => parts.iter().any(|part| self.default_may_panic_in(part, seen)),
            ty::Adt(_, args)
                if ty.is_box()
                    || self.is_rc(ty)
                    || self.counted_rc(ty).is_some()
                    || std(StdItem::Cell)
                    || std(StdItem::UnsafeCell)
                    || std(StdItem::RefCell)
                    || std(StdItem::Atomic) =>
            {
                self.default_may_panic_in(args.type_at(0), seen)
            }
            ty::Adt(adt, args) if adt.is_struct() && self.krate.foreign.compiled_by_rust_js(adt.did()) => {
                (adt.all_fields()).any(|f| self.default_may_panic_in(self.field_ty(f, args), seen))
            }
            _ => false,
        }
    }

    /// `Default::default()` of `ty`: `0`, `""`, `[]`, a struct of its fields'
    /// defaults, or a call of a hand-written `default`.
    pub fn default_value(&mut self, ty: Ty<'tcx>, span: Span) -> R<Expr> {
        let default = std_item(self.tcx, StdItem::Default);
        // What a bound gave this function for it, a type parameter's or
        // a where clause's of one made of them, `[Self::Item; N]: Default`:
        // its dictionary's.
        let tr = ty::TraitRef::new(self.tcx, default, [ty]);
        if let Some(dictionary) = self.evidence_for(tr) {
            return Ok(Expr::call(Expr::member(dictionary, "default"), Vec::new()));
        }
        if self.is_unknown(ty) {
            return Err(self.no_evidence(span, tr));
        }
        // A range this build holds as std's struct, `a..b`'s in the build of
        // std's meaning: its bounds' defaults, held as its aggregate holds
        // one, std's compiled bodies stepping it (ADR 1206).
        if let ty::Adt(_, args) = ty.kind()
            && let Some(kind) = self.range_kind(ty)
            && self.helper_stepped(ty).is_none()
        {
            let mut bounds = Vec::new();
            for &name in kind.bounds() {
                bounds.push(Prop::Field(name.into(), self.default_value(args.type_at(0), span)?));
            }
            return self.std_struct_held(Expr::object(bounds), ty, span);
        }
        // A React element's, React's empty node (ADR 0192): the react
        // crate's `impl` has no JS of its own.
        if let ty::Adt(adt, _) = ty.kind()
            && self
                .tcx
                .get_attrs_by_path(adt.did(), &[Symbol::intern("rust_js"), Symbol::intern("jsx_element")])
                .next()
                .is_some()
        {
            return Ok(Expr::js_undefined());
        }
        // react's `Rest`: no props, `undefined`, which a spread spreads
        // nothing of, and a JSX attribute isn't written for (ADR 0195).
        if bindings::is_rest(self.tcx, ty) {
            return Ok(Expr::js_undefined());
        }
        if self.has_user_impl(default, ty) {
            let method = self.tcx.associated_item_def_ids(default)[0];
            return self.impl_call(method, self.args_of(default, ty), Vec::new(), span);
        }
        self.check_value_ty(ty, span)?;
        // serde_json's `Value` is `Null` (ADR 0083).
        if self.json_type(ty) == Some(serde::Json::Value) {
            return Ok(Expr::str("Null"));
        }
        let std = |item: StdItem| self.is_std_type(ty, item);
        Ok(match ty.kind() {
            _ if let Some(num) = Num::of(ty) => num.literal(0),
            ty::Bool => Expr::bool(false),
            ty::Char => Expr::str("\0"),
            // `&str`'s is `""`, a slice's `[]`, and an array's its items'.
            ty::Ref(_, inner, _) if inner.is_str() => Expr::str(""),
            ty::Ref(_, inner, _) if inner.is_slice() => Expr::array(Vec::new()),
            // A `Box<str>`'s and a `Box<[T]>`'s.
            ty::Str => Expr::str(""),
            ty::Slice(_) => Expr::array(Vec::new()),
            // std's of no size, `PhantomData`, `BuildHasherDefault` (#1155)
            // and `iter::Empty`, the one value its constructor makes.
            _ if let Some(std) = crate::representation::StdZeroSized::of(self.tcx, ty) => std.value(),
            // A C string's, its nul alone, a `&CStr`'s `c""` (#1157).
            _ if crate::recognition::is_c_string_like(self.tcx, ty.peel_refs()) => {
                Expr::literal_array(vec![Expr::int(0)])
            }
            ty::Array(item, len) => {
                let len = len
                    .try_to_target_usize(self.tcx)
                    .ok_or_else(|| self.unsupported(span, &format!("`Default` of `{ty}`")))?;
                let parts = vec![(*item, self.default_may_panic(*item)); len as usize];
                let (items, made) = self.parts_in_turn(&parts, span, |cx, _| cx.default_value(*item, span))?;
                Self::in_turn(Expr::array(items), made)
            }
            _ if ty.is_unit() || self.option_of(ty).is_some() => Expr::js_undefined(),
            _ if self.is_lang_adt(ty, LangItem::String) => Expr::str(""),
            _ if self.is_vec_like(ty) => Expr::array(Vec::new()),
            ty::Adt(_, args) if self.is_map(ty) => {
                let set = self.is_set(ty);
                let entry = (args.types().next(), args.types().nth(1).filter(|_| !set));
                let class = self.map_class(set, self.is_sorted(ty), entry, span)?;
                Expr::new_(class, Vec::new())
            }
            ty::Adt(_, args) if self.counted_rc(ty).is_some() => {
                let value = self.default_value(args.type_at(0), span)?;
                self.new_counted_rc(value, args.type_at(0), span)?
            }
            // A box that holds its value apart, `{ value }` of it (#2717).
            ty::Adt(_, args) if self.boxed_apart(ty).is_some() => {
                let held = self.default_value(args.type_at(0), span)?;
                self.box_apart(held)
            }
            ty::Adt(_, args) if ty.is_box() || self.is_rc(ty) => self.default_value(args.type_at(0), span)?,
            ty::Adt(..) if recognition::weak_pointee(self.tcx, ty).is_some() => self.weak_to_nothing(ty),
            ty::Adt(..) if std(StdItem::OnceCell) => {
                Expr::object(vec![Prop::Field(js::HELD.into(), Expr::js_undefined())])
            }
            // `LazyCell::new(T::default)` (ADR 0318).
            ty::Adt(_, args) if std(StdItem::LazyCell) => {
                let made = self.default_value(args.type_at(0), span)?;
                let init = Expr::arrow(vec![], vec![StmtKind::Return(Some(made)).at(js::Span::NONE)]);
                crate::std_types::lazy::lazy_of(init)
            }
            // A `RefCell` of an object, the object (ADR 0863).
            ty::Adt(_, args) if std(StdItem::RefCell) && self.is_value_cell(ty) => {
                self.default_value(args.type_at(0), span)?
            }
            ty::Adt(_, args)
                if std(StdItem::Cell) || std(StdItem::UnsafeCell) || std(StdItem::RefCell) || std(StdItem::Atomic) =>
            {
                Expr::object(vec![Prop::Field(
                    js::HELD.into(),
                    self.default_value(args.type_at(0), span)?,
                )])
            }
            ty::Adt(adt, _) if adt.is_enum() && !self.is_std(adt.did()) => {
                let variant = self
                    .default_variant(default, ty)
                    .ok_or_else(|| self.unsupported(span, &format!("`Default` of `{ty}`")))?;
                self.unit_variant(adt.did(), adt.variant_with_ctor_id(variant))
            }
            // A `RandomState`, which holds nothing JS sees (#1420).
            ty::Adt(..) if std(StdItem::RandomState) => Expr::js_undefined(),
            // A std hasher's, as its `new()` (ADR 0463).
            ty::Adt(..) if let Some(which) = self.recognition().std_hasher(ty) => {
                std_types::hash::new_hasher(which, Vec::new())
            }
            // A range is a struct as any is (ADR 0129), and std's `Default`
            // of one, `Range`'s and `RangeFull`'s, is derived: its fields'
            // defaults, `{ start: 0, end: 0 }`, and `..`'s `undefined`, as
            // below (#639). So is one of std's that's its fields in JS,
            // `Wrapping(x)`, `Saturating(x)` and `Reverse(x)`, whose derived
            // `Default` is `[0]` (#1434).
            ty::Adt(adt, _)
                if self.is_std(adt.did())
                    && self.range_kind(ty).is_none()
                    && !(recognition::struct_is_its_fields(self.tcx, adt.did())
                        && self.recognition().derives(default, ty)) =>
            {
                // Of an impl an open issue covers, that issue: a `Once`'s,
                // 1.100's (#1656).
                let issue = recognition::open_impl(self.tcx, default, ty).map(crate::refusal::issue_of);
                return Err(self.unsupported(span, &format!("`Default` of `{ty}`{}", issue.unwrap_or_default())));
            }
            ty::Adt(adt, _) if adt.is_struct() && adt.non_enum_variant().fields.is_empty() => Expr::js_undefined(),
            // A `#[repr(transparent)]` struct's is its field's (ADR 0584).
            ty::Adt(adt, args) if let Some(at) = recognition::transparent_field(self.tcx, *adt) => {
                let field = &adt.non_enum_variant().fields[rustc_abi::FieldIdx::from_usize(at)];
                self.default_value(field.ty(self.tcx, args).skip_normalization(), span)?
            }
            _ => match self.shape(ty) {
                // A flattened field's defaults are the struct's own (ADR 0204).
                // Each made in turn, those before one whose `default()`
                // unwinds dropped as it does, as a derived `Default`'s are
                // (`held_in_turn`, #902).
                Shape::Object(fields) => {
                    let parts: Vec<_> = (fields.iter()).map(|&(_, t)| (t, self.default_may_panic(t))).collect();
                    let (values, made) =
                        self.parts_in_turn(&parts, span, |cx, i| cx.field_default(ty, i, parts[i].0, span))?;
                    let props = (fields.into_iter().zip(values).enumerate())
                        .map(|(i, ((key, t), value))| {
                            let value = self.holding(value, self.struct_field_def(ty, i), t);
                            // One a symbol names, `[SYMBOL]: ..` (ADR 1051).
                            match key.symbol_item() {
                                Some((item, at)) => Prop::Keyed(self.field_symbol(item, at), value),
                                None => Prop::Field(key.text().to_owned(), value),
                            }
                        })
                        .collect();
                    // Of a type no other crate can make, branded (ADR 1196).
                    let object = self.flattened_object(Expr::object(props), ty);
                    Self::in_turn(self.branded(ty, object), made)
                }
                Shape::Array(tys) => {
                    let parts: Vec<_> = (tys.iter()).map(|&t| (t, self.default_may_panic(t))).collect();
                    let (items, made) = self.parts_in_turn(&parts, span, |cx, i| {
                        let part = cx.default_value(parts[i].0, span)?;
                        Ok(cx.holding_part(part, ty, i, parts[i].0))
                    })?;
                    Self::in_turn(self.branded(ty, Expr::array(items)), made)
                }
                Shape::Other => return Err(self.unsupported(span, &format!("`Default` of `{ty}`"))),
            },
        })
    }
}
