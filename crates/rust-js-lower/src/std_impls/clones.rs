//! `Clone` where rust-js writes the implementation: a derived one, a std
//! type's, or a bound's dictionary's (ADRs 0052, 0053). A hand-written
//! one is called instead. Whether a clone could be told apart from the
//! value, `needs_clone`, and the clone itself, `clone_value`.

use crate::recognition::StdItem;
use crate::recognition::models::rows::StdRow;
use crate::recursive_fns::Kind;
use crate::temporary_names::{Base, Role, declared};
use crate::{FnCx, R, Shape};
use rust_js_program::casing::lower_first;
use rust_js_program::collections::IndexSet;
use rust_js_program::js::{self, Expr, Op, Prop, Stmt, StmtKind};
use rustc_hir::attrs::lang_items::LangItem;
use rustc_middle::ty::{self, Ty, TypeVisitableExt};
use rustc_span::Span;
use rustc_span::def_id::DefId;

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    pub(crate) fn clone_trait(&self) -> DefId {
        self.tcx.require_lang_item(LangItem::Clone, rustc_span::DUMMY_SP)
    }

    /// Can a clone of `ty` be told apart from the value itself? Only if one
    /// of them can change in place, like a `Vec`, a cell, or a type in
    /// `mutated` (ADR 0020), or if cloning runs code: a hand-written `clone`,
    /// or a `T`'s, which might be one.
    pub fn needs_clone(&self, ty: Ty<'tcx>) -> bool {
        self.needs_clone_in(ty, &mut Vec::new())
    }

    fn needs_clone_in(&self, ty: Ty<'tcx>, seen: &mut Vec<Ty<'tcx>>) -> bool {
        // An uncounted `Weak` is shared, as what its `Rc` is, whatever's
        // changed of what it points at (ADR 0843).
        if self.uncounted_weak(ty).is_some() {
            return false;
        }
        // A `#[repr(transparent)]` struct of the program's is its field (ADR
        // 0584): one of what's no object, a function, is told apart from
        // its clone as that is, whatever's written over where it's kept,
        // `*task = next`, unless its own `clone` runs code.
        if let ty::Adt(adt, _) = ty.kind()
            && !self.is_std(adt.did())
            && let Some(held) = self.transparent(ty)
            && !self.may_be_object(held)
            && !self.has_user_impl(self.clone_trait(), ty)
        {
            return self.needs_clone_in(held, seen);
        }
        if self.contains_mutated(ty) {
            return true;
        }
        if let Some(&needs) = self.walks().clones.borrow().get(&ty) {
            return needs;
        }
        // A recursive type: its other fields decide, so what's found under
        // it is only as sure as the walk further out, as in `unsupported_in`.
        if let Some(at) = seen.iter().position(|&t| t == ty) {
            self.walks().clone_assumed.set(self.walks().clone_assumed.get().min(at));
            return false;
        }
        let depth = seen.len();
        let outer = self.walks().clone_assumed.replace(usize::MAX);
        seen.push(ty);
        let std = |item: StdItem| self.is_std_type(ty, item);
        let needs = match ty.kind() {
            // A clone of a `&T` is the same reference.
            ty::Ref(..) => false,
            ty::Tuple(tys) => tys.iter().any(|t| self.needs_clone_in(t, seen)),
            // Arrays and cells are JS objects that change in place, and so
            // is a `Vec` something takes `&mut` of.
            ty::Array(..) => true,
            // A slice a `Box<[T]>` holds, as a `Vec`'s items: where something
            // changes one in place, as a slice or as the `Vec` its
            // `into_vec()` makes, `items_changed`'s, or its items need a
            // clone (ADR 0530, amended).
            ty::Slice(item) => self.items_changed(*item) || self.needs_clone_in(*item, seen),
            // A `Vec`'s, of what `into_boxed_slice()` makes of it too.
            ty::Adt(_, args) if self.is_vec_like(ty) => {
                self.vec_changed(ty)
                    || (std(StdItem::Vec) && self.items_changed(args.type_at(0)))
                    || self.needs_clone_in(args.type_at(0), seen)
            }
            ty::Adt(..)
                if std(StdItem::Cell) || std(StdItem::RefCell) || std(StdItem::Atomic) || std(StdItem::OnceCell) =>
            {
                true
            }
            // A map or a set changes in place (ADR 0059).
            ty::Adt(..) if self.is_map(ty) => true,
            // A counted `Rc`'s clone counts one more, and a `Weak`'s (ADR 0320).
            ty::Adt(..) if self.counted_rc(ty).is_some() || self.counted_weak(ty).is_some() => true,
            // A path is its text, which JS never changes in place (ADR 0173),
            // and a parse error its message, or what it's made of, which
            // nothing changes (#118).
            ty::Adt(..)
                if self.is_rc(ty)
                    || self.is_lang_adt(ty, LangItem::String)
                    || self.recognition().is_path_like(ty)
                    || self.is_js_object(ty)
                    || self.is_parse_error(ty) =>
            {
                false
            }
            ty::Adt(..) if self.has_user_impl(self.clone_trait(), ty) => true,
            // A box that holds its value apart: a box of its own (#2717).
            ty::Adt(..) if self.boxed_apart(ty).is_some() => true,
            ty::Adt(adt, args)
                if ty.is_box()
                    || self.recognition().pinned(ty).is_some()
                    || !self.is_std(adt.did())
                    || self.is_known_std(ty) =>
            {
                adt.all_fields()
                    .any(|f| self.needs_clone_in(self.field_ty(f, args), seen))
            }
            // Another std type: `clone_value` says it can't.
            ty::Adt(..) => true,
            // A closure cloned apart makes itself again (ADR 0522).
            ty::Closure(id, _) => self.krate.closure_facts.clones_apart(*id),
            _ => false,
        };
        seen.pop();
        let assumed = self.walks().clone_assumed.get();
        self.walks().clone_assumed.set(outer.min(assumed));
        if needs || assumed >= depth {
            self.walks().clones.borrow_mut().insert(ty, needs);
        }
        needs
    }

    /// Whether a clone of `ty` gives its `None` as it is, `null` or
    /// `undefined`: an `Option`'s, which `clone_value` gives as the place
    /// itself, where its payload's clone is, or as `place == null ? place :
    /// some`, so a clone of what's `null` or a value already is too
    /// (`stored_given`).
    pub fn clone_keeps_none(&self, ty: Ty<'tcx>) -> bool {
        self.is_lang_adt(ty, LangItem::Option)
    }

    /// `Clone::clone` of the `ty` at `place`: the place itself when nothing
    /// could tell a clone from it, and otherwise a copy of the parts that
    /// could, calling each hand-written `clone` on the way.
    pub fn clone_value(&mut self, place: Expr, ty: Ty<'tcx>, span: Span, out: &mut Vec<Stmt>) -> R<Expr> {
        // Std's clone of what a call of its is given, at its line, a
        // `resize`'s of its value (`call_clone_site`, #2577).
        if let Some(at) = self.call_clone_site(ty) {
            return Expr::raised_at(at, || self.clone_value(place, ty, span, out));
        }
        self.unplaced_call_clone(ty, span)?;
        // What an `impl Trait` is arrives revealed, as MIR's types are
        // after analysis, a returned struct's or closure's, held or not
        // (`impl_trait_clone_held.rs`). A closure is its JS function, which shares what it captured: a
        // clone is the same function where nothing could tell (ADR 0522);
        // one cloned apart makes itself again, of a clone of what it took.
        // As the crate decided of each it clones, a library's as its library
        // did (#1202).
        if let ty::Closure(id, _) = *ty.kind() {
            match self.krate.closure_facts.clone_is_itself(id) {
                Some(true) => return Ok(place),
                Some(false) => return Ok(Expr::call_helper("$clone", vec![place])),
                None => {}
            }
            let drops = |t| self.drops(t) != crate::drops::Drops::Nothing;
            return match crate::analysis::clone_shares(self.tcx, self.typing_env, ty, drops) {
                true => Ok(place),
                false => Err(self.unsupported(span, "cloning a closure where it isn't seen to be cloned")),
            };
        }
        // An iterator cloned apart makes itself again (ADR 0525); a copy of
        // one is the iterator it copies (ADR 0480), its clone that one's.
        // So does memchr's iterator, which carries its clone (ADR 0529).
        // Not a held one std compiles, a `Map`, its struct (ADR 0871), whose
        // clone is its compiled `Clone`: one made in place is part of what
        // `clone_in_place` clones.
        // Unless this body made it in place, a JS iterator of that type,
        // which its maker clones (#1973): asked of what decides how each
        // link is made, never of the type alone.
        let held_compiled = crate::recognition::is_held_compiled(self.tcx, ty)
            && !(self.frame.facts.in_place_adapters).makes_in_place(self.tcx, self.frame.thir, ty);
        if (self.iterator_cloned_apart(ty) && !held_compiled) || self.recognition().is_memchr_iter(ty) {
            return Ok(Expr::call_helper("$clone", vec![place]));
        }
        // A `copied()` std compiles held, `--std-iterators`', its struct too.
        if let Some(source) = crate::recognition::copied_source(self.tcx, ty)
            && !held_compiled
        {
            return self.copied_clone(place, (ty, source), span, out);
        }
        // A channel's sender: one more, of the same queue (ADR 0142).
        if self.recognition().channel_end(ty) == Some(crate::recognition::ChannelEnd::Sender) {
            return Ok(Expr::call(Expr::helper("$cloneSender"), vec![place]));
        }
        // A counted `Rc`, or a `Weak`: one more, of the same value (ADR 0320).
        if self.counted_rc(ty).is_some() || self.counted_weak(ty).is_some() {
            let clone = if self.counted_weak(ty).is_some() {
                "$weakClone"
            } else {
                "$rcClone"
            };
            return Ok(Expr::call(Expr::helper(clone), vec![place]));
        }
        // A flattened struct that may be its parent's object, whose derived
        // clone is its own fields alone (#1820).
        if self.krate.flattened.is_projected(ty) && !self.has_user_impl(self.clone_trait(), ty) {
            return Ok(self.projection(place, ty));
        }
        // A path is its text, which nothing changes in place (ADR 0173).
        if !self.needs_clone(ty) || self.recognition().is_path_like(ty) {
            return Ok(place);
        }
        if self.is_unknown(ty) {
            let tr = ty::TraitRef::new(self.tcx, self.clone_trait(), [ty]);
            if let Some(dictionary) = self.evidence_for(tr) {
                return Ok(self.clone_through(dictionary, place, tr, span));
            }
            // A `T: Copy` alone: its dictionary's supertrait `Clone`'s where
            // its caller gives it one, else its copy (ADR 0049; ADR 0623,
            // amended, #1451).
            return Ok(self.cloned_by_copy_bound(place, ty));
        }
        if self.has_user_impl(self.clone_trait(), ty) {
            let method = self.tcx.require_lang_item(LangItem::CloneFn, span);
            let args = self.args_of(self.clone_trait(), ty);
            return self.impl_call(method, args, vec![place], span);
        }
        // A bound on the type itself, `Peekable<I>: Clone`'s, whose dictionary
        // the caller gives (ADR 0049): its `clone`.
        let tr = ty::TraitRef::new(self.tcx, self.clone_trait(), [ty]);
        if ty.has_param()
            && let Some(dictionary) = self.evidence_for(tr)
        {
            return Ok(self.clone_through(dictionary, place, tr, span));
        }
        // A constant, like `"Dot"`, is a value no one else holds.
        if place.is_constant() {
            return Ok(place);
        }
        // serde_json's `Value` and `Map`, inside themselves (ADR 0083).
        if let Some(clone) = self.json_value_clone(place.clone(), ty) {
            return Ok(clone);
        }
        if self.is_copy(ty) && !self.copy_clone_runs_code(ty) {
            return Ok(self.copy(place, ty));
        }
        // A type inside itself, `Value` in `Obj(BTreeMap<String, Value>)`: its
        // clone is a function, which calls itself for the ones inside
        // (`recursive_fns`).
        if self.is_recursive(ty) {
            let ty::Adt(adt, _) = ty.kind() else {
                unreachable!("a recursive type is an ADT");
            };
            let type_name = self.tcx.item_name(adt.did()).to_string();
            let (base, param) = (format!("clone{type_name}"), lower_first(&type_name));
            let name = self.recursive_fn(
                (Kind::Clone, ty, &base),
                &[Base::Named(&param)],
                |cx, params, body| cx.branded_clone_parts(params[0].clone(), ty, span, body),
                out,
            )?;
            return Ok(Expr::call(Expr::var(&name), vec![place]));
        }
        self.branded_clone_parts(place, ty, span, out)
    }

    /// How each entry of the map or set `ty` is cloned, of std's `(K, V)`,
    /// its key's clone then its value's, the key dropped as its value's
    /// clone unwinds (#897): `[key, value] => [..]` or `item => ..`, the
    /// entry's type, and whether a clone may panic; `None` where neither
    /// needs one. Each key that needs one, whatever finds it: a primitive
    /// one never does, and one found by value (ADR 0121), by a B-tree's
    /// `cmp` or a caller's class may (#924). A clone's, and a hashed map's
    /// `clone_from`'s (#922).
    pub(crate) fn entry_clone(
        &mut self,
        ty: Ty<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Option<(Expr, Ty<'tcx>, bool)>> {
        let ty::Adt(_, args) = ty.kind() else {
            unreachable!("a map's or a set's type")
        };
        let set = self.is_set(ty);
        let (key_ty, value_ty) = (args.type_at(0), (!set).then(|| args.type_at(1)));
        let key = Some(key_ty).filter(|&k| self.needs_clone(k));
        let value = value_ty.filter(|&v| self.needs_clone(v));
        if key.is_none() && value.is_none() {
            return Ok(None);
        }
        let mut cloned = |this: &mut Self, name: &js::Name, ty: Option<Ty<'tcx>>| match ty {
            Some(ty) => this.clone_value(Expr::var(name), ty, span, out),
            None => Ok(Expr::var(name)),
        };
        let may_panic = |this: &Self, ty: Option<Ty<'tcx>>| ty.is_some_and(|t| this.clone_may_panic(t));
        let (params, item, entry) = if set {
            let item = declared(Role::Item);
            let cloned = cloned(self, &item, key)?;
            (vec![item.into()], cloned, key_ty)
        } else {
            let parts = [
                (key_ty, may_panic(self, key)),
                (value_ty.expect("a map's"), may_panic(self, value)),
            ];
            let param = self.unspelled("value");
            let key_name = declared(Role::Key);
            let named = [(key_name.clone(), key), (param.clone(), value)];
            let (pair, made) = self.parts_in_turn(&parts, span, |cx, i| cloned(cx, &named[i].0, named[i].1))?;
            let pattern = js::Pattern::Array(vec![Some(key_name.into()), Some(param.clone().into())]);
            let entry = Ty::new_tup(self.tcx, &[key_ty, parts[1].0]);
            (vec![pattern], Self::in_turn(Expr::array(pair), made), entry)
        };
        let f = Expr::arrow(params, vec![StmtKind::Return(Some(item)).at(js::Span::NONE)]);
        Ok(Some((f, entry, may_panic(self, key) || may_panic(self, value))))
    }

    /// Whether `Clone::clone` of a `Copy` `ty` runs code, so isn't its bits:
    /// a hand-written `clone` of it, or one a part's clone calls, as std's
    /// clone of a tuple, an array, an `Option` or a derived one of a generic
    /// type clones each part (ADR 0623, amended). Not one std's own impls
    /// say is its bits, `TrivialClone`, rustc's answer of this toolchain's
    /// std: `#[derive(Clone, Copy)]`'s, a reference's, an array of such.
    pub(crate) fn copy_clone_runs_code(&self, ty: Ty<'tcx>) -> bool {
        if trivially_cloned(self.tcx, self.recognition().typing_env, ty) {
            return false;
        }
        match ty.kind() {
            ty::Tuple(tys) => tys.iter().any(|t| self.copy_clone_runs_code(t)),
            ty::Array(item, _) => self.copy_clone_runs_code(*item),
            ty::Adt(adt, args) => {
                self.has_user_impl(self.clone_trait(), ty)
                    || adt
                        .all_fields()
                        .any(|f| self.copy_clone_runs_code(self.field_ty(f, args)))
            }
            _ => false,
        }
    }

    /// Whether a clone of `ty` shows, beyond what changes in place, which
    /// `needs_clone` asks: a hand-written `clone` of it, or of a part a
    /// derived one or std's clones, whose value or effects may differ from
    /// what it was given; an `Rc`'s or a `Weak`'s that counts one more; a
    /// type only a caller knows. Not a `Copy` value's bits
    /// (`copy_clone_runs_code` asks whether those are its clone). Where it
    /// doesn't, a clone made later can't be told from one made sooner: a
    /// `cycle()`'s of an array's items (#1630).
    pub fn clone_shows(&self, ty: Ty<'tcx>) -> bool {
        self.clone_shows_in(ty, &mut IndexSet::default())
    }

    fn clone_shows_in(&self, ty: Ty<'tcx>, seen: &mut IndexSet<Ty<'tcx>>) -> bool {
        if self.is_copy(ty) {
            return self.copy_clone_runs_code(ty);
        }
        if !seen.insert(ty) {
            return false;
        }

        match ty.kind() {
            ty::Ref(..) => false,
            _ if crate::generic_facts::clone_given_by_caller(ty) => true,
            ty::Tuple(parts) => parts.iter().any(|part| self.clone_shows_in(part, seen)),
            ty::Array(item, _) | ty::Slice(item) => self.clone_shows_in(*item, seen),
            ty::Closure(_, args) => {
                (args.as_closure().upvar_tys().iter()).any(|upvar| self.clone_shows_in(upvar, seen))
            }
            ty::Adt(..) if self.counted_rc(ty).is_some() || self.counted_weak(ty).is_some() => true,
            ty::Adt(..)
                if self.has_user_impl(self.clone_trait(), ty) && !self.is_derived_impl(self.clone_trait(), ty) =>
            {
                true
            }
            ty::Adt(adt, args) if !self.is_std(adt.did()) => adt
                .all_fields()
                .any(|f| self.clone_shows_in(self.field_ty(f, args), seen)),
            ty::Adt(_, args) => args.types().any(|arg| self.clone_shows_in(arg, seen)),
            _ => false,
        }
    }

    /// Is `ty`, one of the crate's own or a library's (ADR 0100), inside
    /// itself, through its fields or what a std type holds? A std type that
    /// holds one is cloned in place.
    pub(crate) fn is_recursive(&self, ty: Ty<'tcx>) -> bool {
        let mut seen = Vec::new();
        matches!(ty.kind(), ty::Adt(adt, _) if self.krate.foreign.compiled_by_rust_js(adt.did()))
            && self.holds(ty, ty, &mut seen)
    }

    /// Does `outer` hold `target` anywhere inside it?
    fn holds(&self, outer: Ty<'tcx>, target: Ty<'tcx>, seen: &mut Vec<Ty<'tcx>>) -> bool {
        let parts: Vec<Ty<'tcx>> = match outer.kind() {
            ty::Adt(adt, args) if self.krate.foreign.compiled_by_rust_js(adt.did()) => {
                adt.all_fields().map(|f| self.field_ty(f, args)).collect()
            }
            ty::Adt(_, args) => args.types().collect(),
            ty::Tuple(tys) => tys.to_vec(),
            ty::Array(item, _) | ty::Slice(item) | ty::Ref(_, item, _) => vec![*item],
            _ => Vec::new(),
        };
        parts.into_iter().any(|part| {
            if part == target {
                return true;
            }
            if seen.contains(&part) {
                return false;
            }
            seen.push(part);
            self.holds(part, target, seen)
        })
    }

    /// `clone_parts`, of a type no other crate can make a value Rust made,
    /// branded (#2403 2c, ADR 1196).
    fn branded_clone_parts(&mut self, place: Expr, ty: Ty<'tcx>, span: Span, out: &mut Vec<Stmt>) -> R<Expr> {
        let made = self.clone_parts(place, ty, span, out)?;
        Ok(self.branded(ty, made))
    }

    /// `clone_value` of a `ty` that needs a copy, part by part: each part's
    /// clone raising its panic where `ty`'s own clone clones it, as rustc's
    /// does of a `RefCell`'s clone, which tracks its caller (`clone_site`,
    /// #2471).
    fn clone_parts(&mut self, place: Expr, ty: Ty<'tcx>, span: Span, out: &mut Vec<Stmt>) -> R<Expr> {
        match self.clone_site(ty, None) {
            Some(at) => {
                self.cell_holders.set(self.cell_holders.get() + 1);
                let made = Expr::raised_at(at, || self.clone_parts_of(place, ty, span, out));
                self.cell_holders.set(self.cell_holders.get() - 1);
                made
            }
            None => self.clone_parts_of(place, ty, span, out),
        }
    }

    /// Where `ty`'s clone of a `RefCell` its part at `position` is, a
    /// variant's or a map's key or value, else of the one part that may be
    /// a `RefCell`, raises, as std's does (#2509): a tuple's, the `Clone`
    /// shim's (`tupleClone`); the crate's own derive's, its span; of std's
    /// impl rustc resolves the clone to, the row `bun run std` writes of it,
    /// `$stdSites.clonedAt[key][position]`, which `cloned_at_site` is the one
    /// owner of. None where no part is a `RefCell` or may be one, whose
    /// clone a nearer one places, `Vec<Vec<RefCell>>`'s inner's, or where
    /// std's clone never calls one's there, a `slice::Iter`'s, of which `bun
    /// run std` wrote none, as std-sites.test.ts holds it to std's MIR.
    fn clone_site(&self, ty: Ty<'tcx>, position: Option<usize>) -> Option<Expr> {
        if let ty::Tuple(parts) = ty.kind()
            && !parts.is_empty()
        {
            return Some(StdRow::TupleClone.site(0));
        }
        let (key, parts) = match crate::recognition::cloned_by(self.tcx, self.typing_env, ty) {
            crate::recognition::ClonedBy::Std { key, parts } => (key, parts),
            // The crate's own derive, which rustc resolves its `clone` to.
            crate::recognition::ClonedBy::Derive(imp) => return Some(self.location_at(self.tcx.def_span(imp))),
            crate::recognition::ClonedBy::Other => return None,
        };
        let cell_at = |at: usize| {
            parts
                .get(at)
                .copied()
                .flatten()
                .is_some_and(|part| self.part_may_be_cell(part))
        };
        let at = match position {
            Some(at) => at,
            None => {
                let mut cells = (0..parts.len()).filter(|&at| cell_at(at));
                match (cells.next(), cells.next()) {
                    (Some(at), None) => at,
                    _ => return None,
                }
            }
        };
        // Of none written, std's clone never calls a `RefCell`'s there, a
        // `slice::Iter`'s of what it lends: no panic to place.
        (cell_at(at) && StdRow::ClonedAt.written(&key, at)).then(|| StdRow::ClonedAt.site_of(&key, at))
    }

    /// Whether `part`, what a std clone clones, may be a `RefCell`, whose
    /// clone tracks its caller: one, or a type only its bounds know that a
    /// tracking impl may be, by this body's bounds (#2457, #2509).
    fn part_may_be_cell(&self, part: Ty<'tcx>) -> bool {
        let clone = self.tcx.require_lang_item(LangItem::CloneFn, rustc_span::DUMMY_SP);
        self.is_std_type(part, StdItem::RefCell)
            || (crate::recognition::known_by_bounds(part)
                && crate::recognition::tracking_impl_may_be(
                    self.tcx,
                    self.frame.owner,
                    clone,
                    self.tcx.mk_args(&[part.into()]),
                ))
    }

    /// Where the std function the call the lowering makes is of clones
    /// `item`, the site of its row of `clonedAt`, where `item` is a
    /// `RefCell` or may be one, whose clone tracks its caller: of the
    /// function rustc resolves the call to, its row by its path
    /// (`call_key`), at the position of its generics `item` is given at,
    /// `Vec::<T, A>::resize`'s `T`, `<T as ToOwned>::to_owned`'s, which
    /// `bun run std` walks of every std function a program may call
    /// (`cloned_calls`); of a call that makes an iterator, `repeat_n`'s
    /// `RepeatN` or a `cloned()`'s `Cloned`, its struct's path's row of
    /// each step asked of what it makes (`made_asked_steps`) where they're
    /// one line. Where they're several, or what's asked isn't known, a
    /// `cloned()` collected, returned, stored or handed to generic code,
    /// every step, whose rows are three lines: none, the call's line, as
    /// before, until std's `Cloned` and `collect` are compiled (#1458),
    /// `located-otherwise` against #1458 (Tu's decision). Asked of each
    /// clone made under the call till one is placed, which takes it: std's
    /// of a cell it's given, the cell one of its arguments; a clone of what
    /// holds a cell, an `Option`'s or a `Vec`'s, places its own
    /// (`clone_site`). None of one `bun run std` wrote no row of (#2509,
    /// #2577).
    pub(crate) fn call_clone_site(&self, item: Ty<'tcx>) -> Option<Expr> {
        if !self.part_may_be_cell(item) {
            return None;
        }
        let (callee, args) = self.calling.get()?;
        if let Some((key, at)) = self.called_row(StdRow::ClonedAt, item) {
            self.calling.take();
            return Some(StdRow::ClonedAt.site_of(&key, at));
        }
        // The position `item` is given at, of the call's own arguments: a
        // clone of what holds it, an `Option`'s whose own clone places it,
        // has none.
        let erased = self.tcx.erase_and_anonymize_regions(item);
        let given_at = |given: ty::GenericArgsRef<'tcx>| {
            (given.iter()).position(|arg| {
                arg.as_type()
                    .is_some_and(|arg| self.tcx.erase_and_anonymize_regions(arg) == erased)
            })
        };
        given_at(args)?;
        let sig = self.tcx.fn_sig(callee).instantiate_identity().skip_normalization();
        let made = (self.tcx.instantiate_bound_regions_with_erased(sig).output()).ty_adt_def()?;
        let path = crate::recognition::models::path_of(self.tcx, made.did())?;
        let mut row: Option<(String, &'static str)> = None;
        for step in self.made_asked_steps().names() {
            let key = format!("{path}::{step}");
            let Some(site) = StdRow::ClonedAt.text(&key, 0) else {
                continue;
            };
            match &row {
                None => row = Some((key, site)),
                Some((_, kept)) if *kept == site => {}
                Some(_) => return None,
            }
        }
        let (row, _) = row?;
        self.calling.take();
        Some(StdRow::ClonedAt.site_of(&row, 0))
    }

    /// Refused: a clone of a cell, `item`, a `RefCell` or what may be one,
    /// that the std function the call being lowered is resolved to makes of
    /// a cell inside what it's given, never given itself, where `bun run std`
    /// wrote no row and no clone of what holds the cell places it: a
    /// `Cow<[T]>`'s `into_owned` or `to_mut`, a slice's `join`, whose sites
    /// its walk can't say, std's of what it's given and of its separator two
    /// lines (#2627). Never silently the call's line. A cell given itself,
    /// which std's code clones at no line of its own, a `RefCell`'s own
    /// `clone`'s, and a `Clone` impl's, `clone_site`'s, are left.
    fn unplaced_call_clone(&self, item: Ty<'tcx>, span: Span) -> R<()> {
        let Some((callee, args)) = self.calling.get() else {
            return Ok(());
        };
        if self.cell_holders.get() > 0
            || !self.part_may_be_cell(item)
            || crate::recognition::std_crate(self.tcx, callee.krate).is_none()
        {
            return Ok(());
        }
        let (resolved, given) = self.resolved_call((callee, args));
        let clone = self.tcx.lang_items().clone_trait();
        if self.tcx.trait_of_assoc(callee) == clone
            || self
                .tcx
                .impl_of_assoc(resolved)
                .is_some_and(|imp| self.tcx.impl_opt_trait_id(imp) == clone)
        {
            return Ok(());
        }
        let erased = self.tcx.erase_and_anonymize_regions(item);
        let types = || {
            given
                .types()
                .chain(args.types())
                .map(|arg| self.tcx.erase_and_anonymize_regions(arg))
        };
        if types().any(|arg| arg == erased) {
            return Ok(());
        }
        let Some(holder) = types().find(|arg| arg.walk().any(|part| part.as_type() == Some(erased))) else {
            return Ok(());
        };
        Err(self.unsupported(
            span,
            &format!(
                "`{}` cloning the `RefCell`s a `{holder}` holds, as where std's code of it raises a borrowed cell's clone isn't known (#2627): clone them with `to_vec()` or `extend_from_slice`, whose lines it knows",
                self.tcx.def_path_str(resolved)
            ),
        ))
    }

    /// The function rustc resolves the call of `callee` given `args` to,
    /// and what it's given: a trait's method's impl's, else the callee's
    /// own (#2509, #2627).
    fn resolved_call(&self, (callee, args): (DefId, ty::GenericArgsRef<'tcx>)) -> (DefId, ty::GenericArgsRef<'tcx>) {
        crate::traits::resolve(self.tcx, self.typing_env, callee, args)
            .ok()
            .flatten()
            .map_or((callee, args), |instance| (instance.def_id(), instance.args))
    }

    /// Of the std function rustc resolves the call being lowered to, its
    /// row's key in `row`, `clonedAt` or `clonedFromAt`, and the position
    /// of its generics `item`, a cell or what may be one, its callers ask, is
    /// given at, where `bun run std` wrote a site there (`call_key`, #2509,
    /// #2627). A clone of what holds the cell, an `Option`'s, has no
    /// position.
    pub(crate) fn called_row(&self, row: StdRow, item: Ty<'tcx>) -> Option<(String, usize)> {
        let (resolved, given) = self.resolved_call(self.calling.get()?);
        let erased = self.tcx.erase_and_anonymize_regions(item);
        let at = (given.iter()).position(|arg| {
            arg.as_type()
                .is_some_and(|arg| self.tcx.erase_and_anonymize_regions(arg) == erased)
        })?;
        let key = crate::recognition::call_key(self.tcx, resolved);
        row.written(&key, at).then_some((key, at))
    }

    /// `clone_value` of `ty`, whose `item` the std item the call being made
    /// is of clones (`call_clone_site`): an `Option<&T>`'s `cloned`'s, `ty`
    /// the `Option<T>`, `map(T::clone)`, each part at that line, never
    /// `Option`'s own clone's (#2509). Of `ty` the item, `clone_value`
    /// reads it itself.
    pub(crate) fn clone_value_given(
        &mut self,
        place: Expr,
        (ty, item): (Ty<'tcx>, Ty<'tcx>),
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        let Some(at) = self.call_clone_site(item) else {
            return self.clone_value(place, ty, span, out);
        };
        Expr::raised_at(at, || match ty == item {
            true => self.clone_value(place, ty, span, out),
            false => self.clone_parts_of(place, ty, span, out),
        })
    }

    /// The position of `ty`'s, a std enum's, `variant`'s part, the type
    /// parameter its first field of one is, as `clonedAt` indexes it:
    /// `Result`'s `Err`'s `E`, 1 (#2509).
    fn variant_position(&self, ty: Ty<'tcx>, variant: &ty::VariantDef) -> Option<usize> {
        let ty::Adt(adt, _) = ty.kind() else { return None };
        let identity = self.tcx.type_of(adt.did()).instantiate_identity().skip_normalization();
        let ty::Adt(_, params) = identity.kind() else {
            return None;
        };
        let held = (variant.fields.iter()).find_map(|field| {
            crate::generic_facts::type_parameter_of(
                self.tcx.type_of(field.did).instantiate_identity().skip_normalization(),
            )
        })?;
        (params.iter()).position(|arg| arg.as_type().and_then(crate::generic_facts::type_parameter_of) == Some(held))
    }

    /// `clone_value` of a `ty` that needs a copy, part by part.
    fn clone_parts_of(&mut self, place: Expr, ty: Ty<'tcx>, span: Span, out: &mut Vec<Stmt>) -> R<Expr> {
        let std = |item: StdItem| self.is_std_type(ty, item);
        // Each read once.
        match ty.kind() {
            // An array, or a slice a `Box<[T]>` holds, a JS array (ADR 0530).
            ty::Array(item, _) | ty::Slice(item) => return self.clone_items(place, *item, span),
            ty::Adt(_, args) if self.is_vec_like(ty) => return self.clone_items(place, args.type_at(0), span),
            // A box that holds its value apart, a box of its own (#2717).
            ty::Adt(_, args) if self.boxed_apart(ty).is_some() => {
                let held = self.clone_value(self.boxed_value(place), args.type_at(0), span, out)?;
                return Ok(self.box_apart(held));
            }
            ty::Adt(_, args) if ty.is_box() || self.recognition().pinned(ty).is_some() => {
                return self.clone_value(place, args.type_at(0), span, out);
            }
            // A `ManuallyDrop`'s, its value's (ADR 0584).
            ty::Adt(..) if let Some(held) = self.recognition().std_wrapped(ty) => {
                return self.clone_value(place, held, span, out);
            }
            // A `RefCell` of an object's, the object's clone (ADR 0863),
            // while it's borrowed: checked free to, and held where its
            // clone may ask (ADR 0328).
            ty::Adt(_, args) if std(StdItem::RefCell) && self.is_value_cell(ty) => {
                if !self.recognition().std_alone(args.type_at(0)) {
                    let param = self.fresh(Role::Value);
                    let mut body = Vec::new();
                    let value = self.clone_value(Expr::var(&param), args.type_at(0), span, &mut body)?;
                    body.push(StmtKind::Return(Some(value)).at(js::Span::NONE));
                    return Ok(Expr::call(
                        Expr::helper("$withBorrow"),
                        vec![place, Expr::arrow(vec![param.clone().into()], body), Expr::bool(true)],
                    ));
                }
                let cell = match self.quiet_ref_cell(ty, false) {
                    true => place,
                    false => Expr::call(Expr::helper("$borrow"), vec![place]),
                };
                return self.clone_value(cell, args.type_at(0), span, out);
            }
            // A `RefCell`'s, while it's borrowed (ADR 0328): checked free to,
            // and held where its value's clone may ask.
            ty::Adt(_, args) if std(StdItem::RefCell) && !self.recognition().std_alone(args.type_at(0)) => {
                // Its parameter named apart from what its body names, a
                // part read more than once of a `RefCell` inside (#200).
                let param = self.fresh(Role::Value);
                let mut body = Vec::new();
                let value = self.clone_value(Expr::var(&param), args.type_at(0), span, &mut body)?;
                body.push(StmtKind::Return(Some(value)).at(js::Span::NONE));
                let value = Expr::call(
                    Expr::helper("$withBorrow"),
                    vec![place, Expr::arrow(vec![param.clone().into()], body)],
                );
                return Ok(Expr::object(vec![Prop::Field(js::HELD.into(), value)]));
            }
            ty::Adt(_, args) if std(StdItem::Cell) || std(StdItem::RefCell) => {
                let cell = match std(StdItem::RefCell) {
                    true => Expr::call(Expr::helper("$borrow"), vec![place]),
                    false => place,
                };
                let value = self.clone_value(Expr::held(cell), args.type_at(0), span, out)?;
                return Ok(Expr::object(vec![Prop::Field(js::HELD.into(), value)]));
            }
            // A `OnceCell` holds an `Option` (ADR 0317), its parts cloned at
            // the `OnceCell`'s clone's row, never the `Option`'s own clone's,
            // which std's never calls (#2509).
            ty::Adt(_, args) if std(StdItem::OnceCell) => {
                let option = Ty::new_option(self.tcx, args.type_at(0));
                let value = match self.needs_clone(option) {
                    true => self.clone_parts_of(Expr::held(place), option, span, out)?,
                    false => Expr::held(place),
                };
                return Ok(Expr::object(vec![Prop::Field(js::HELD.into(), value)]));
            }
            _ => {}
        }
        // Read more than once below.
        let written = place.clone();
        let place = if !place.reads_same() {
            self.spill(Role::Value, place, out)
        } else {
            place
        };
        match ty.kind() {
            // `new Map(m)`, cloning each value and each key that needs it,
            // whatever finds it: a primitive one never does, and one found
            // by value (ADR 0121), by a B-tree's `cmp` or a caller's class
            // may (#924).
            ty::Adt(_, args) if self.is_map(ty) => {
                let set = self.is_set(ty);
                let key = args.types().next();
                let value = args.types().nth(1).filter(|_| !set);
                let sorted = self.is_sorted(ty);
                let class = self.map_class(set, sorted, (key, value), span)?;
                let key_ty = args.type_at(0);
                // A B-tree of keys found by their own `cmp`, or its caller's,
                // made of its entries in their order, asking it nothing, as
                // std's `clone_subtree` asks nothing (#924): `ofSorted`; of
                // std's nodes, in its source's shape (#926).
                let nodes = sorted && self.tree_of_nodes(key_ty, value);
                let in_order = sorted && self.found_by_cmp(key_ty) || nodes;
                let shape = nodes.then(|| place.clone());
                // A hash map's or set's of keys found by their own `Hash`,
                // each entry under the bytes its source holds it by, asking
                // no key's `Hash`, as std's table clone copies its buckets:
                // `ofHashed` (#2543).
                let hashed = !sorted && self.found_by_hash(key_ty);
                // Of a key of a type parameter, the class its caller gives,
                // or composes of what its callers give, which finds the keys
                // by their `Hash` or by value as the caller's key is found:
                // asked of the class, `$cloneOfClass`; a `Set` of numbers has
                // no `ofHashed` (#2625).
                let callers = crate::recognition::mentions_param(crate::recognition::class_key(key_ty));
                let source = place.clone();
                let made_in_order = |made: Expr| match (in_order, hashed) {
                    (true, _) => Expr::call(
                        Expr::member(class.clone(), "ofSorted"),
                        [made].into_iter().chain(shape.clone()).collect(),
                    ),
                    (false, true) if callers => {
                        Expr::call_helper("$cloneOfClass", vec![class.clone(), made, source.clone()])
                    }
                    (false, true) => Expr::call(Expr::member(class.clone(), "ofHashed"), vec![made, source.clone()]),
                    (false, false) => Expr::new_(class.clone(), vec![made]),
                };
                let Some((f, entry, may_panic)) = self.entry_clone(ty, span, out)? else {
                    return Ok(made_in_order(place));
                };
                let made = match may_panic && self.drops(entry) != crate::drops::Drops::Nothing {
                    // Of std's nodes, given its key's and value's drops (#926).
                    true if shape.is_some() && !set => self.made_each_of_nodes(place, f, entry, args, span)?,
                    true => self.made_each(place, f, (entry, true), span)?,
                    false => {
                        let all = Expr::builtin(Expr::js_global("Array"), "from", vec![place]);
                        Expr::builtin(all, "map", vec![f])
                    }
                };
                Ok(made_in_order(made))
            }
            // `{ start: r.start, end: r.end }` (ADR 0129); of an inclusive one
            // of numbers or `char`s, which a step may leave exhausted, `{ ...r
            // }`, its `exhausted` too (#414).
            ty::Adt(_, args)
                if self.range_kind(ty) == Some(crate::std_types::range::RangeKind::Inclusive)
                    && (args.type_at(0).is_integral() || args.type_at(0).is_char())
                    && !self.never_exhausted(&place) =>
            {
                Ok(Expr::object(vec![Prop::Spread(place)]))
            }
            // A range std's struct holds in this build is std's `Clone`'s,
            // compiled, as any of those is (ADR 1206).
            ty::Adt(_, args) if let Some(kind) = self.helper_stepped(ty).map(|steps| steps.kind()) => {
                let props = kind
                    .bounds()
                    .iter()
                    .map(|&name| {
                        let bound = self.clone_value(Expr::member(place.clone(), name), args.type_at(0), span, out)?;
                        Ok(Prop::Field(name.into(), bound))
                    })
                    .collect::<R<_>>()?;
                Ok(Expr::object(props))
            }
            ty::Adt(_, args) if self.is_lang_adt(ty, LangItem::Option) => {
                let inner = args.type_at(0);
                let some = if self.boxed_payload(inner) {
                    let value = self.some_value(place.clone());
                    let clone = self.clone_value(value, inner, span, out)?;
                    self.some(clone)
                } else {
                    self.clone_value(place.clone(), inner, span, out)?
                };
                // Of a payload whose clone is itself, the `Option` itself,
                // not `key == null ? key : key`; as it's written, not held
                // first to be read once, `items.at(-1)` (#587).
                if some == place {
                    if written != place
                        && let js::ExprKind::Var(held) = &place.kind
                        && out
                            .last()
                            .is_some_and(|s| matches!(&s.kind, StmtKind::Const(name, _) if name == held))
                    {
                        held.release_in(&mut self.names.borrow_mut());
                        out.pop();
                        return Ok(written);
                    }
                    return Ok(place);
                }
                let none = Expr::bin(Op::LooseEq, place.clone(), Expr::null());
                Ok(Expr::cond(none, place, some))
            }
            // An untagged enum's variant is its payload (ADR 0214): one that
            // needs it gets the payload's clone, told by its kind: being changed
            // in place, as a tagged one's object is, is the payload's.
            // One whose array is changed in place itself (rd490) gets a
            // copy of each payload, and of arrays of what needs no clone of
            // its own, the array's `slice()`.
            ty::Adt(adt, args) if self.untagged(ty).is_some() => {
                let itself = self.untagged_changed_itself(ty);
                if itself && self.sliced_untagged(ty, &|t| self.needs_clone(t)) {
                    return Ok(Expr::builtin(place, "slice", Vec::new()));
                }
                let mut value = place.clone();
                for variant in adt.variants().iter().rev() {
                    let Some(field) = variant.fields.iter().next() else {
                        continue;
                    };
                    let payload = self.field_ty(field, args);
                    let copy = match self.needs_clone(payload) {
                        true => self.clone_value(place.clone(), payload, span, out)?,
                        false if itself => self.copy(place.clone(), payload),
                        false => continue,
                    };
                    let test = self.untagged_variant_test(ty, &[variant], &[], &place, false);
                    value = Expr::cond(test, copy, value);
                }
                Ok(value)
            }
            // A `Cow`'s is too: its `Owned`'s clone is the `to_owned()` of what it borrows.
            ty::Adt(adt, args)
                if adt.is_enum()
                    && (!self.is_std(adt.did())
                        || self.is_known_std(ty)
                        || self.std_enum_derives_clone(ty)
                        || self.recognition().cow_parts(ty).is_some()) =>
            {
                // `{ TAG: "Line", _0: .. }` (ADR 0033): a variant with fields
                // that need it gets a copy, and every other value is itself.
                // A variant with a cell that's the property it holds, set in
                // place, is copied, of what it holds a clone (#503).
                let cells = |cx: &Self, variant: &ty::VariantDef, fields: &[(String, Ty<'tcx>)]| {
                    (variant.fields.iter().zip(fields)).any(|(def, &(_, t))| cx.property_cell(Some(def), t).is_some())
                };
                let itself = self.mutated_itself(ty);
                // Whether a variant's field needs a clone of its own: of such a
                // cell, what it holds.
                let needs = |cx: &Self, variant: &ty::VariantDef, fields: &[(String, Ty<'tcx>)]| {
                    (variant.fields.iter().zip(fields)).any(|(def, &(_, t))| {
                        (cx.property_cell(Some(def), t)).map_or(cx.needs_clone(t), |item| cx.needs_clone(item))
                    })
                };
                // Each variant copied whole, with no field to clone: one `{ ...place }`.
                let fields: Vec<_> = adt.variants().iter().map(|v| self.variant_fields(v, args)).collect();
                let variants = || adt.variants().iter().zip(&fields);
                if (itself || variants().any(|(v, f)| cells(self, v, f)))
                    && !fields.is_empty()
                    && variants().all(|(v, f)| !f.is_empty() && !needs(self, v, f))
                {
                    return self.clone_fields(place, (ty, None), fields[0].clone(), span, out);
                }
                // Of variants of the same fields, one clone and one test, so a
                // nested enum's is made once, not once a variant (#1821); a
                // variant with a cell its field's definition says is its own.
                let copied = |v: &ty::VariantDef, f: &[(String, Ty<'tcx>)]| {
                    !f.is_empty() && (itself || cells(self, v, f) || needs(self, v, f))
                };
                let groups = self.variant_groups(adt, args, &copied, &|v, f| cells(self, v, f));
                let mut copies = Vec::new();
                for crate::copies::VariantGroup {
                    indices,
                    first: variant,
                    fields,
                } in groups.copied
                {
                    // Of a std enum, each variant's where its clone clones its
                    // part, a `Result`'s `Ok` and `Err` each its own (#2471,
                    // #2509): variants of the same fields cloned at another
                    // line each, `Result<RefCell<_>, RefCell<_>>`'s, apart.
                    let site_of = |this: &Self, index: rustc_abi::VariantIdx| {
                        (this.variant_position(ty, adt.variant(index))).and_then(|at| this.clone_site(ty, Some(at)))
                    };
                    let sites: Vec<Option<Expr>> = indices.iter().map(|&index| site_of(self, index)).collect();
                    let parts: Vec<(Vec<rustc_abi::VariantIdx>, Option<Expr>, &ty::VariantDef)> =
                        match sites.iter().all(|site| *site == sites[0]) {
                            true => vec![(indices, sites[0].clone(), variant)],
                            false => (indices.iter().zip(sites))
                                .map(|(&index, site)| (vec![index], site, adt.variant(index)))
                                .collect(),
                        };
                    for (indices, site, variant) in parts {
                        let copy = match site {
                            Some(at) => Expr::raised_at(at, || {
                                self.clone_fields(place.clone(), (ty, Some(variant)), fields.clone(), span, out)
                            })?,
                            None => self.clone_fields(place.clone(), (ty, Some(variant)), fields.clone(), span, out)?,
                        };
                        copies.push((indices, copy));
                    }
                }
                Ok(self.variants_tested((place.clone(), place), (ty, *adt), copies, &groups.others))
            }
            // What clones itself: a std hasher, a `$SipHasher`, one of its
            // state (ADR 0463); a string's `chars()` or `char_indices()`, the
            // runtime's `$chars` where it's cloned, one where it is (#1186).
            ty::Adt(..)
                if self.recognition().std_hasher(ty).is_some()
                    || self.recognition().is_str_chars(ty)
                    || self.recognition().is_char_indices(ty) =>
            {
                Ok(Expr::call(Expr::member(place, "clone"), Vec::new()))
            }
            // A `BuildHasherDefault`, which holds nothing, `undefined` (#1155):
            // itself, a `HashMap<K, V, S>`'s `S: Clone` given one (#1420).
            ty::Adt(..) if self.is_std_type(ty, crate::recognition::StdItem::BuildHasherDefault) => Ok(place),
            // And a `RandomState`, which holds nothing JS sees (#1420).
            ty::Adt(..) if self.is_std_type(ty, crate::recognition::StdItem::RandomState) => Ok(place),
            // A C-variadic function's `VaList`, the array of what it hasn't
            // read: a copy, read on its own (ADR 0428).
            ty::Adt(..) if crate::recognition::is_va_list(self.tcx, ty) => {
                Ok(Expr::builtin(place, "slice", Vec::new()))
            }
            // A `repeat(x)`'s and a `repeat_n(x, n)`'s: the one it carries,
            // std's derived `Clone`, of a clone of its value, a `repeat_n`'s
            // count copied (repeat.rs:71, repeat_n.rs:68, #1139, #1579).
            ty::Adt(..)
                if crate::recognition::is_repeat(self.tcx, ty) || crate::recognition::is_repeat_n(self.tcx, ty) =>
            {
                Ok(Expr::call_helper("$clone", vec![place]))
            }
            // std's iterator over an array is a `$iter` that knows where it is
            // (ADR 0364): a clone, a `$iter` of what it has left, each item a
            // clone of one where the iterator owns them. A `Rev`'s is std's,
            // its compiled `Clone` (ADR 0871).
            // So is one of its items alone, an `Option`'s `into_iter()` and
            // `once(x)`, which owns them: a borrowing one's, `&T` or `Copy`,
            // need no clone.
            ty::Adt(..) if self.steps_an_array(ty) => {
                let owns = self.array_source(ty).unwrap_or(false) || self.recognition().iterates_items(ty);
                let left = self.stepped_left(place, ty, owns, span)?;
                Ok(self.stepped_items_of(left, ty))
            }
            _ if self.cloned_by_shape(ty) => match self.shape(ty) {
                Shape::Object(fields) => self.clone_fields(place, (ty, None), Self::named_fields(fields), span, out),
                // Each part's clone in turn, those made before one that
                // unwinds dropped (`held_in_turn`).
                Shape::Array(tys) => {
                    let parts: Vec<_> = (tys.iter())
                        .map(|&t| (t, self.needs_clone(t) && self.clone_may_panic(t)))
                        .collect();
                    let (items, made) = self.parts_in_turn(&parts, span, |cx, i| {
                        let part = cx.held_part(Expr::index(place.clone(), Expr::int(i as i128)), ty, i, tys[i]);
                        let part = cx.clone_value(part, tys[i], span, out)?;
                        Ok(cx.holding_part(part, ty, i, tys[i]))
                    })?;
                    Ok(Self::in_turn(Expr::array(items), made))
                }
                Shape::Other => Err(self.uncloned(ty, span)),
            },
            _ => Err(self.uncloned(ty, span)),
        }
    }

    /// The refusal of a clone of `ty`.
    fn uncloned(&self, ty: Ty<'tcx>, span: Span) -> crate::refusal::Refusal {
        self.unsupported(span, &format!("cloning `{ty}`"))
    }

    /// Whether a clone of `ty` is its parts', by its shape: of a type of the
    /// crate's, or of one of std's whose fields are what JS has, a C
    /// string's error (ADR 1119).
    fn cloned_by_shape(&self, ty: Ty<'tcx>) -> bool {
        !matches!(ty.kind(), ty::Adt(adt, _) if self.is_std(adt.did()) && !self.is_known_std(ty))
    }

    /// `{ ...place, v: <clone of place.v> }`: a new object, with a clone of
    /// each field that needs one, of `fields`, those of a `ty`, a struct, or
    /// of its `variant`, an enum's (#503). Each field's clone in turn, in
    /// `$madeInTurn` where a later one's may unwind past one made before it
    /// with a destructor, each such given to `made` though it needs no clone
    /// of its own, as a derived `Clone` drops them (`held_in_turn`, #897).
    fn clone_fields(
        &mut self,
        place: Expr,
        (ty, variant): (Ty<'tcx>, Option<&'tcx ty::VariantDef>),
        fields: Vec<(String, Ty<'tcx>)>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        // A cell in a field is what it holds (`property_cell`): a clone of
        // one is a copy of that, which the spread makes if it needs none.
        // A struct with a flattened field, its object's own keys (#1847).
        let own = variant.is_none().then(|| self.own_object_fields(ty)).flatten();
        let (fields, own_defs): (Vec<(String, Ty<'tcx>)>, Option<Vec<&'tcx ty::FieldDef>>) = match own {
            Some(own) => {
                let defs = own.iter().map(|&(_, _, def)| def).collect();
                (own.into_iter().map(|(name, t, _)| (name, t)).collect(), Some(defs))
            }
            None => (fields, None),
        };
        let def = |cx: &Self, i: usize| match (&own_defs, variant) {
            (Some(defs), _) => defs.get(i).copied(),
            (None, Some(variant)) => variant.fields.get(rustc_abi::FieldIdx::from_usize(i)),
            (None, None) => cx.struct_field_def(ty, i),
        };
        // A `RefCell` field that holds its value, some borrow of which is
        // counted (`quiet_field`): cloned as std's `RefCell::clone` does,
        // borrowed while what it holds is cloned, so a clone of one mutably
        // borrowed panics, never copied by the spread (#2479).
        let checked: Vec<bool> = (fields.iter().enumerate())
            .map(|(i, &(_, t))| {
                self.is_std_type(t, StdItem::RefCell)
                    && self.property_cell(def(self, i), t).is_some()
                    && def(self, i).is_some_and(|field| !self.quiet_field(field.did))
            })
            .collect();
        let needs: Vec<bool> = (fields.iter().enumerate())
            .map(|(i, &(_, t))| {
                checked[i]
                    || self
                        .property_cell(def(self, i), t)
                        .map_or(self.needs_clone(t), |item| self.needs_clone(item))
            })
            .collect();
        let parts: Vec<_> = (fields.iter().zip(&needs))
            .map(|(&(_, t), &needs)| (t, needs && self.clone_may_panic(t)))
            .collect();
        let held = self.held_in_turn(&parts);
        let made = held.contains(&true).then(|| self.fresh(Role::Made));
        let mut props = vec![Prop::Spread(place.clone())];
        for (i, (name, t)) in fields.into_iter().enumerate() {
            if !needs[i] && !held[i] {
                continue;
            }
            let def = def(self, i);
            let read = self.held(Expr::member(place.clone(), name.clone()), def, t);
            let mut field = match (needs[i], checked[i]) {
                // Of what needs no clone, a `Copy` number, a check alone, as
                // nothing runs while it's borrowed: `$borrow(cell).value`.
                (true, true)
                    if !self.needs_clone(self.property_cell(def, t).expect("a field's cell holds its value")) =>
                {
                    Expr::held(Expr::call_helper("$borrow", vec![read]))
                }
                (true, true) => {
                    let item = self.property_cell(def, t).expect("a field's cell holds its value");
                    let param = self.fresh(Role::Value);
                    let mut body = Vec::new();
                    let value = self.clone_value(Expr::var(&param), item, span, &mut body)?;
                    body.push(StmtKind::Return(Some(value)).at(js::Span::NONE));
                    Expr::call_helper("$withBorrow", vec![read, Expr::arrow(vec![param.into()], body)])
                }
                (true, false) => self.clone_value(read, t, span, out)?,
                (false, _) => read,
            };
            if let (Some(made), true) = (&made, held[i]) {
                field = self.made_part(made, field, t, span)?;
            }
            // A checked cell's clone is what the field holds already.
            let held = match checked[i] {
                true => field,
                false => self.holding(field, def, t),
            };
            props.push(Prop::Field(name, held));
        }
        Ok(Self::in_turn(Expr::object(props), made))
    }

    /// A clone of an array: `items.slice()`, or `items.map((item) => ..)`
    /// if its items need cloning too, `$madeEach`'s where an item's clone
    /// may panic past those made before it (`made_each`).
    pub(crate) fn clone_items(&mut self, items: Expr, item: Ty<'tcx>, span: Span) -> R<Expr> {
        if !self.needs_clone(item) {
            // An array made here, which nothing else holds: itself.
            return Ok(crate::iterators::owned_items(items));
        }
        let clone = self.clone_fn("item", item, span)?;
        let may_panic = self.clone_may_panic(item);
        self.made_each(items, clone, (item, may_panic), span)
    }

    /// `items`, each a copy where it needs one, a `Copy` struct something
    /// changes in place: `items.map((item) => ..)`; else `items` itself.
    pub(crate) fn copies_of(&mut self, items: Expr, ty: Ty<'tcx>, span: Span) -> R<Expr> {
        if !self.needs_clone(ty) {
            return Ok(items);
        }
        let clone = self.clone_fn("item", ty, span)?;
        Ok(Expr::builtin(items, "map", vec![clone]))
    }

    /// `items` of `from`s put in a collection of `into`s, as `Extend<&T>`
    /// puts a `&T`: each a copy of what it refers to where that's the
    /// collection's own `T`, `copies_of`; else `items` itself.
    pub(crate) fn copied_into(&mut self, items: Expr, from: Ty<'tcx>, into: Option<Ty<'tcx>>, span: Span) -> R<Expr> {
        match *from.kind() {
            ty::Ref(_, item, _) if into == Some(item) => self.copies_of(items, item, span),
            _ => Ok(items),
        }
    }

    /// A clone function of `ty`, for a helper that clones, or `undefined`
    /// where a clone is the value itself.
    pub fn clone_arg(&mut self, ty: Ty<'tcx>, span: Span) -> R<Expr> {
        match self.needs_clone(ty) {
            true => self.clone_fn("value", ty, span),
            false => Ok(Expr::js_undefined()),
        }
    }

    /// `(base) => <clone of base>`, its parameter a name not spelled yet
    /// (`FnCx::unspelled`, #1681 change 3, M2).
    /// A clone of `place` through `dictionary`, its `Clone`'s, `tr`: given
    /// the caller's location after it where an impl whose clone raises at its
    /// caller may reach, a `RefCell`'s (`model_location`, #2457).
    fn clone_through(&mut self, dictionary: Expr, place: Expr, tr: ty::TraitRef<'tcx>, span: Span) -> Expr {
        let clone = self.tcx.require_lang_item(LangItem::CloneFn, span);
        let mut given = vec![place];
        given.extend(self.model_location((clone, tr.args), span));
        Expr::call(Expr::member(dictionary, "clone"), given)
    }

    /// A clone a std iterator's step makes, `$repeating`'s, given where
    /// that step clones it, `(value, at) => ..`, the site the runtime reads
    /// of its step's row of `clonedAt` (repeating.js): of an item that is
    /// a `RefCell` or may be one, whose clone tracks its caller, its clone
    /// raised there; of another, `clone_fn`'s, which needs no site. The one
    /// form of a clone a step makes (#2577).
    pub fn stepped_clone_fn(&mut self, base: &str, ty: Ty<'tcx>, span: Span) -> R<Expr> {
        // The call's own row is the steps', which the runtime gives.
        self.calling.take();
        if !self.part_may_be_cell(ty) {
            return self.clone_fn(base, ty, span);
        }
        let name = self.unspelled(base);
        let at = self.unspelled("at");
        let mut body = Vec::new();
        let value = Expr::raised_at(Expr::var(&at), || {
            self.clone_value(Expr::var(&name), ty, span, &mut body)
        });
        body.push(StmtKind::Return(Some(value?)).at(js::Span::NONE));
        // Its site where its clone reads it: a generic `T`'s dictionary
        // clone that takes no location reads none, `(value) => ..`.
        let mut reads = false;
        js::visit_stmt_names(&body, &mut |read| reads |= *read == at);
        let params = match reads {
            true => vec![name.clone().into(), at.clone().into()],
            false => vec![name.clone().into()],
        };
        Ok(Expr::arrow(params, body))
    }

    pub fn clone_fn(&mut self, base: &str, ty: Ty<'tcx>, span: Span) -> R<Expr> {
        // Its parameter unspelled, spelled by preparation apart from the
        // body's own names, so it's `value` where it can be, `const value$1 =
        // $someValue(value)` of a nested `Option` (#1246, #1681).
        let name = self.unspelled(base);
        let mut body = Vec::new();
        let value = self.clone_value(Expr::var(&name), ty, span, &mut body);
        body.push(StmtKind::Return(Some(value?)).at(js::Span::NONE));
        Ok(Expr::arrow(vec![name.clone().into()], body))
    }
}

/// Whether std's own impls say a clone of `ty` is its bits, `TrivialClone`,
/// rustc's answer of this toolchain's std: `#[derive(Clone, Copy)]`'s, a
/// reference's, an array of such. What `copy_clone_runs_code` asks first,
/// and `copies_itself` of a value JS holds as a primitive.
pub(crate) fn trivially_cloned<'tcx>(tcx: ty::TyCtxt<'tcx>, typing_env: ty::TypingEnv<'tcx>, ty: Ty<'tcx>) -> bool {
    (tcx.lang_items().get(LangItem::TrivialClone))
        .is_some_and(|trivial| crate::recognition::trait_holds_in(tcx, typing_env, ty, trivial) == Some(true))
}
