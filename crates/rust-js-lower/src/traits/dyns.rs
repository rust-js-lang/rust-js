//! A `dyn`: its `{ value, impl }` pair, made by an unsizing, of a cell, an
//! error, or a struct whose last field is one.

use super::*;
use crate::drops::call_once::{OnceDrop, call_once_drop, dyn_call_once_drop};
use crate::generic_facts::Form;
use crate::temporary_names::{Base, Role};

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// A `dyn` given for one of `id`'s type parameters that its signature,
    /// or its impl's type, holds in a cell, `RefCell<T>`, or a guard of one,
    /// a function's or an impl's: a cell of a `dyn` is its pair (ADR 0397),
    /// which generic code would read as a cell of a value (ADR 0451).
    pub(super) fn dyn_in_generic_cell(&self, id: DefId, args: ty::GenericArgsRef<'tcx>) -> Option<Ty<'tcx>> {
        let tcx = self.tcx;
        let held: Vec<Ty<'tcx>> = match tcx.def_kind(id) {
            DefKind::Impl { .. } => {
                let mut tys = vec![tcx.type_of(id).instantiate_identity().skip_normalization()];
                if let Some(tr) = tcx.impl_opt_trait_ref(id) {
                    tys.extend(tr.instantiate_identity().skip_normalization().args.types());
                }
                tys
            }
            DefKind::Fn | DefKind::AssocFn => {
                let sig = tcx.fn_sig(id).instantiate_identity().skip_normalization().skip_binder();
                sig.inputs_and_output.iter().collect()
            }
            _ => return None,
        };
        let mut seen = Vec::new();
        held.into_iter().find_map(|ty| self.celled_dyn(ty, args, &mut seen))
    }

    /// `dyn_in_generic_cell`'s, of `ty` and what it's made of, the crate's
    /// structs' fields too, `seen` once each.
    fn celled_dyn(&self, ty: Ty<'tcx>, args: ty::GenericArgsRef<'tcx>, seen: &mut Vec<DefId>) -> Option<Ty<'tcx>> {
        let cells = [StdItem::RefCell, StdItem::Mutex, StdItem::RwLock];
        ty.walk().filter_map(|part| part.as_type()).find_map(|part| {
            let ty::Adt(adt, part_args) = part.kind() else {
                return None;
            };
            let cell = cells.into_iter().any(|item| self.is_std_type(part, item)) || self.recognition().is_guard(part);
            if cell
                && let Some(&ty::Param(param)) = part_args.types().next().map(|t| t.kind())
                && let Some(given) = args.get(param.index as usize).and_then(|a| a.as_type())
                && self.cell_dyn_trait(given).is_some()
            {
                return Some(given);
            }
            if adt.did().is_local() && !seen.contains(&adt.did()) {
                seen.push(adt.did());
                let fields: Vec<Ty<'tcx>> = adt.all_fields().map(|f| self.field_ty(f, part_args)).collect();
                return fields.into_iter().find_map(|field| self.celled_dyn(field, args, seen));
            }
            None
        })
    }

    /// The trait of a `RefCell<dyn T>` that `ty` is or points at: the
    /// crate's own `T` (ADR 0397).
    pub fn dyn_cell_trait(&self, ty: Ty<'tcx>) -> Option<DefId> {
        let cell = self.pointee(ty);
        if !self.is_std_type(cell, StdItem::RefCell) {
            return None;
        }
        let ty::Adt(_, args) = cell.kind() else { return None };
        self.cell_dyn_trait(args.type_at(0))
    }

    /// The trait of `held`, a `dyn` whose `RefCell` is its pair, `{ value,
    /// impl }`, its guard too: the crate's own (ADR 0397). A `dyn FnMut`'s
    /// holds the function.
    pub(crate) fn cell_dyn_trait(&self, held: Ty<'tcx>) -> Option<DefId> {
        match held.kind() {
            ty::Dynamic(predicates, ..) => predicates
                .principal_def_id()
                .filter(|&id| self.krate.foreign.compiled_by_rust_js(id)),
            _ => None,
        }
    }

    /// Another of the crate's traits that `held`, in a cell made a `dyn` of
    /// `trait_id`, has, with a method named as one of `trait_id`'s: neither
    /// the other's supertrait. A cell made a `dyn` of two has one `impl`,
    /// both's methods (ADR 0397), which two of one name can't be.
    fn dyn_cell_clash(&self, held: Ty<'tcx>, trait_id: DefId) -> Option<DefId> {
        let methods = |id: DefId| -> IndexSet<Symbol> {
            supertrait_def_ids(self.tcx, id)
                .flat_map(|of| self.tcx.associated_items(of).in_definition_order())
                .filter(|item| item.is_fn())
                .map(|item| item.name())
                .collect()
        };
        let under = |sub: DefId, of: DefId| supertrait_def_ids(self.tcx, sub).any(|id| id == of);
        let named = methods(trait_id);
        let bounds = self.declared_bounds(held, self.typing_env.param_env);
        self.tcx.all_traits_including_private().find(|&other| {
            self.krate.foreign.compiled_by_rust_js(other)
                && !under(trait_id, other)
                && !under(other, trait_id)
                && (bounds.contains(&other) || self.has_user_impl(other, held))
                && !methods(other).is_disjoint(&named)
        })
    }

    /// The trait a `dyn` of `ty` is a pair of, `{ value, impl }` (ADR 0049):
    /// one rust-js compiled, or std's `Display` or `Error`, whose
    /// dictionaries it makes (ADR 0141). A `dyn Debug` is a string instead.
    /// Is `ty`, through its pointer, a `dyn` that's a pair, its value and
    /// its dictionary: of a pair trait, or of none, `dyn Send`.
    pub fn is_pair_dyn(&self, ty: Ty<'tcx>) -> bool {
        matches!(self.pointee(ty).kind(), ty::Dynamic(predicates, ..) if self.recognition().is_pair_dyn(predicates))
    }

    pub fn dynamic_trait(&self, ty: Ty<'tcx>) -> Option<DefId> {
        let inner = self.pointee(ty);
        match inner.kind() {
            ty::Dynamic(predicates, ..) => predicates
                .principal_def_id()
                .filter(|&id| self.recognition().is_pair_trait(id)),
            _ => None,
        }
    }

    /// `{}` or `{:?}` of `pair`, a `dyn` of `ty`, as `writer`, `Display` or
    /// `Debug`, says: through its dictionary, `d.impl.fmt(d.value)`, or a
    /// supertrait's, `e.impl.Display().fmt(e.value)` (ADR 0141), given
    /// `options` (ADR 0058). None if `ty` isn't such a `dyn`.
    pub(crate) fn dyn_written(
        &self,
        pair: Expr,
        (ty, writer): (Ty<'tcx>, DefId),
        options: Option<Expr>,
        span: Span,
    ) -> R<Option<Expr>> {
        if !matches!(ty.kind(), ty::Dynamic(..)) || self.dynamic_trait(ty).is_none() {
            return Ok(None);
        }
        let from = self.dyn_trait_ref(ty, ty).expect("a principal");
        let to = ty::TraitRef::new(self.tcx, writer, [ty]);
        let Some(dictionary) = self.super_evidence(from, to, Expr::member(pair.clone(), js::DICTIONARY)) else {
            return Ok(None);
        };
        // Read twice: once for its dictionary, once for its value.
        if !pair.parts_read_same() {
            return Err(self.unsupported(span, &format!("showing a `{ty}` made where it's shown")));
        }
        let mut values = vec![Expr::held(pair)];
        values.extend(options);
        Ok(Some(Expr::call(Expr::member(dictionary, "fmt"), values)))
    }

    /// What `From::from` or `Into::into` makes, and from what
    /// (`recognition::conversion`).
    pub fn converted(&self, def_id: DefId, args: ty::GenericArgsRef<'tcx>) -> Option<(Ty<'tcx>, Ty<'tcx>)> {
        crate::recognition::conversion(self.tcx, def_id, args)
    }

    /// The dictionary of a `Box<dyn Error>`, `to`, made from a `from` by std's
    /// `From` (ADR 0141): the error's own `Error`, or a message's,
    /// `$stringError()`. None if `to` isn't one.
    pub fn dyn_error_from(&mut self, to: Ty<'tcx>, from: Ty<'tcx>, span: Span) -> R<Option<Expr>> {
        let is_error = |id: DefId| is_std_def(self.tcx, id, StdItem::Error);
        let Some(inner) = to.boxed_ty() else {
            return Ok(None);
        };
        if !matches!(inner.kind(), ty::Dynamic(traits, ..) if traits.principal_def_id().is_some_and(is_error)) {
            return Ok(None);
        }
        self.error_dictionary(from, span).map(Some)
    }

    /// The `Error` dictionary of a `from` made a `dyn Error` (ADR 0141): the
    /// error's own `Error`, or a message's, `$stringError()`, a std error's
    /// its own.
    pub(crate) fn error_dictionary(&mut self, from: Ty<'tcx>, span: Span) -> R<Expr> {
        if self.is_string_like(from) {
            return Ok(Expr::call(Expr::helper("$stringError"), Vec::new()));
        }
        if let Some(dictionary) = self.std_error_dictionary(from) {
            return Ok(dictionary);
        }
        let error = std_item(self.tcx, StdItem::Error);
        let tr = ty::TraitRef::new(self.tcx, error, [from]);
        self.dictionary(tr, span)
    }

    /// The `Error` dictionary of one of std's errors rust-js holds as its own
    /// value, shown as std shows it: a parse error's, its message (ADR
    /// 0063), serde_json's, an `io::Error`'s (ADR 0462), and a qualified
    /// getrandom's, its code (#2326). Each given its
    /// type's `TypeId`, its `type_id`'s, which a `dyn Error`'s downcasts
    /// compare (ADR 0331, amended); a parse error's names it too.
    pub(super) fn std_error_dictionary(&self, ty: Ty<'tcx>) -> Option<Expr> {
        // A qualified getrandom's, its code shown as its version shows it
        // (#2326).
        if let Some(version) = self.recognition().getrandom_error(ty) {
            let args = vec![Expr::str(self.type_id_key(ty)), Expr::str(version.key())];
            return Some(Expr::call(Expr::helper("$getrandomErrorDyn"), args));
        }
        let helper = match () {
            _ if self.is_parse_error(ty) => "$parseErrorDyn",
            _ if self.is_json_error(ty) => "$jsonErrorDyn",
            // serde_path_to_error's, as it shows it (ADR 1188).
            _ if self.recognition().json_path_type(ty) == Some(crate::recognition::JsonPathType::Error) => {
                "$jsonPathErrorDyn"
            }
            _ if self.recognition().is_io_error(ty) => "$ioErrorDyn",
            _ => return None,
        };
        Some(Expr::call(Expr::helper(helper), vec![Expr::str(self.type_id_key(ty))]))
    }

    /// `Error::source`, which a `dyn Error`'s dictionary has (ADR 0141).
    pub(super) fn is_error_source(&self, id: DefId) -> bool {
        is_std_method(self.tcx, id, StdItem::Error, "source")
    }

    pub(crate) fn dyn_trait_ref(&self, ty: Ty<'tcx>, self_ty: Ty<'tcx>) -> Option<ty::TraitRef<'tcx>> {
        match self.pointee(ty).kind() {
            // `dyn for<'a> AsStr<'a, 'a>`: its lifetimes erased, as a
            // dictionary is the same for any.
            ty::Dynamic(predicates, ..) => predicates.principal().map(|p| {
                self.tcx
                    .instantiate_bound_regions_with_erased(p.with_self_ty(self.tcx, self_ty))
            }),
            _ => None,
        }
    }

    pub fn pointee(&self, ty: Ty<'tcx>) -> Ty<'tcx> {
        match ty.kind() {
            ty::Ref(_, inner, _) => *inner,
            _ if let Some((inner, _)) = crate::pointers::raw_pointee(self.tcx, ty) => inner,
            ty::Adt(_, args) if self.is_std_wrapper(ty) => args.type_at(0),
            _ => ty,
        }
    }

    /// `holder`, what holds a `dyn`'s value as its last field, a `RefCell`
    /// or a struct, given `dictionary`, the `impl` of `held`'s `trait_id`,
    /// in place (ADRs 0397, 0409): one made here, `{ value: .. }`, made with
    /// it; another, which may be a `dyn` of another trait already, given
    /// both's methods, unless they share a name.
    fn given_impl(
        &self,
        holder: Expr,
        (held, trait_id): (Ty<'tcx>, Option<DefId>),
        dictionary: Expr,
        target: Ty<'tcx>,
        span: Span,
    ) -> R<Expr> {
        if let js::ExprKind::Object(props, ..) = &holder.kind
            && matches!(props.as_slice(), [Prop::Field(name, _)] if name == js::HELD)
        {
            let mut props = props.clone();
            props.push(Prop::Field(js::DICTIONARY.into(), dictionary));
            return Ok(Expr::object(props));
        }
        if let Some(other) = trait_id.and_then(|trait_id| self.dyn_cell_clash(held, trait_id)) {
            return Err(self.unsupported(
                span,
                &format!(
                    "a `{target}` of a value that may be a `dyn {}` too: its one `impl` can't hold two methods of one name",
                    self.tcx.def_path_str(other)
                ),
            ));
        }
        Ok(Expr::call(Expr::helper("$dynCell"), vec![holder, dictionary]))
    }

    /// Of `source` unsized as `target`, a reference to, or a `Box` of, a
    /// struct of the crate's whose last field, or its last field's, is a
    /// `dyn` that's a pair: the type that field is in `source`, and the `dyn`
    /// (ADRs 0409, 0436). Not a `dyn FnMut`, the JS function: the same struct
    /// either way.
    pub fn dyn_tail(&self, source: Ty<'tcx>, target: Ty<'tcx>) -> Option<(Ty<'tcx>, Ty<'tcx>)> {
        let (from, to) = (self.tail_holder(source), self.tail_holder(target));
        if !self.holds_a_dyn_tail(target) || !self.is_own_struct(to) {
            return None;
        }
        let (concrete, tail) = self.tcx.struct_lockstep_tails_for_codegen(from, to, self.typing_env);
        matches!(tail.kind(), ty::Dynamic(traits, ..) if self.recognition().is_pair_dyn(traits))
            .then_some((concrete, tail))
    }

    /// The struct a pointer `ty` to one whose last field is a `dyn` points
    /// to: its pointee, or of a `RefCell` that's the struct it holds
    /// (`is_value_cell`), `Rc<RefCell<Framed<dyn Shape>>>`'s, that struct,
    /// which the cell is (#375).
    pub(crate) fn tail_holder(&self, ty: Ty<'tcx>) -> Ty<'tcx> {
        let pointee = self.pointee(ty);
        match pointee.kind() {
            ty::Adt(_, args) if self.is_value_cell(pointee) => args.type_at(0),
            _ => pointee,
        }
    }

    fn is_own_struct(&self, ty: Ty<'tcx>) -> bool {
        matches!(ty.kind(), ty::Adt(adt, _) if adt.is_struct() && self.krate.foreign.compiled_by_rust_js(adt.did()))
    }

    /// The fields from a `ty` to the struct its last `dyn` field is in, each
    /// a struct and its index: none where it's `ty`'s own, or its last
    /// field's, `fat.inner`.
    pub(crate) fn tail_path(&self, mut ty: Ty<'tcx>) -> Vec<(Ty<'tcx>, usize)> {
        let mut path = Vec::new();
        loop {
            let ty::Adt(adt, args) = ty.kind() else { return path };
            let Some(last) = adt.non_enum_variant().fields.iter().last() else {
                return path;
            };
            // A `ManuallyDrop` is the value it holds, a `dyn` the struct holds.
            let field = self.unwrapped(self.field_ty(last, args));
            if matches!(field.kind(), ty::Dynamic(..)) || !matches!(field.kind(), ty::Adt(..)) {
                return path;
            }
            path.push((ty, adt.non_enum_variant().fields.len() - 1));
            ty = field;
        }
    }

    /// Whether a `target` pointer to a struct whose last field is a `dyn`
    /// can hold it (ADR 0409): a reference, a `Box` or an `Rc`, each the
    /// struct, or a counted `Rc` the cell that holds it (ADR 0320).
    fn holds_a_dyn_tail(&self, target: Ty<'tcx>) -> bool {
        target.is_ref() || target.is_box() || self.is_rc(target)
    }

    /// Does a function of type `function` own a JS function that carries its
    /// drop, which is the function's: a `dyn Fn`, a closure that carries its
    /// drop (ADR 0521), or a `Box` of one?
    fn carries_own_drop(&self, function: Ty<'tcx>) -> bool {
        match *function.kind() {
            ty::Closure(id, _) => self.krate.closure_facts.carries_its_drop(self.tcx, id),
            ty::Dynamic(..) => true,
            _ if function.is_box() => self.carries_own_drop(function.expect_boxed_ty()),
            _ => false,
        }
    }

    /// May a function of type `function`, borrowed, be a JS function that
    /// carries a drop: one that carries its own, a borrowed one's, or a
    /// type parameter's, which may be either?
    fn may_carry_a_drop(&self, function: Ty<'tcx>) -> bool {
        match *function.kind() {
            ty::Ref(_, borrowed, _) => self.may_carry_a_drop(borrowed),
            ty::Param(..) | ty::Alias(..) => true,
            _ => self.carries_own_drop(function),
        }
    }

    /// A function of its own that calls `f` with what a `dyn Fn` of
    /// `predicates` is given, `(arg0) => f(arg0)`: an allocation's, apart
    /// from every other's, as Rust's two are (#1053).
    fn own_function(
        &mut self,
        predicates: &'tcx ty::List<ty::PolyExistentialPredicate<'tcx>>,
        f: Expr,
        out: &mut Vec<js::Stmt>,
    ) -> Expr {
        let given = (predicates.principal()).and_then(|principal| {
            self.tcx
                .instantiate_bound_regions_with_erased(principal)
                .args
                .types()
                .next()
        });
        let count = match given.map(|given| *given.kind()) {
            Some(ty::Tuple(args)) => args.len(),
            _ => 0,
        };
        self.own_function_of(count, f, out)
    }

    /// `Rc::new(f)` or `Arc::new(f)` of a closure another `Rc` may be made
    /// of too, where the crate reads a `dyn Fn`'s address
    /// (`Counted::own_function_given`): a function of its own that calls it,
    /// carrying its drop, as each `Rc` is apart to Rust (#1053).
    pub(crate) fn given_own_function(
        &mut self,
        closure: Ty<'tcx>,
        value: Expr,
        span: Span,
        out: &mut Vec<js::Stmt>,
    ) -> R<Expr> {
        let ty::Closure(id, args) = *closure.kind() else {
            return Ok(value);
        };
        let inputs = args.as_closure().sig().inputs().skip_binder();
        let count = match inputs {
            [given] if let ty::Tuple(given) = given.kind() => given.len(),
            _ => inputs.len(),
        };
        let carried = self.krate.closure_facts.carries_its_drop(self.tcx, id);
        if self.drops(closure) == crate::drops::Drops::Nothing {
            return Ok(self.own_function_of(count, value, out));
        }
        let f = match value.reads_same() {
            true => value,
            false => self.spill(Role::F, value, out),
        };
        let mut dropped = Vec::new();
        match carried {
            true => dropped.push(StmtKind::Expr(Expr::call_helper("$dispose", vec![f.clone()])).at(js::Span::NONE)),
            false => self.drop_value(f.clone(), closure, span, &mut dropped)?,
        }
        let own = self.own_function_of(count, f, out);
        Ok(Expr::call_helper(
            "$dropping",
            vec![own, Expr::arrow(Vec::new(), dropped)],
        ))
    }

    /// A function of its own that calls `f` with its `count` parameters,
    /// `(arg0) => f(arg0)`.
    fn own_function_of(&mut self, count: usize, f: Expr, out: &mut Vec<js::Stmt>) -> Expr {
        let f = match f.reads_same() {
            true => f,
            false => self.spill(Role::F, f, out),
        };
        let params: Vec<rust_js_program::js::Name> =
            (0..count).map(|i| self.fresh(Base::Numbered(Role::Arg, i))).collect();
        let call = Expr::call(f, params.iter().map(Expr::var).collect());
        Expr::arrow(
            params.into_iter().map(Into::into).collect(),
            vec![StmtKind::Return(Some(call)).at(js::Span::NONE)],
        )
    }

    /// `rc`, a counted `Rc` made a `dyn Fn`'s, its function made one of its
    /// own (`own_function`) in its cell: `{ value: (arg0) => f(arg0),
    /// strong: 1, weak: 0 }` of one made here.
    fn held_own_function(
        &mut self,
        predicates: &'tcx ty::List<ty::PolyExistentialPredicate<'tcx>>,
        mut rc: Expr,
        out: &mut Vec<js::Stmt>,
    ) -> Expr {
        if let js::ExprKind::Object(props, _) = &mut rc.kind
            && let Some(js::Prop::Field(_, held)) =
                (props.iter_mut()).find(|prop| matches!(prop, js::Prop::Field(name, _) if name == js::HELD))
        {
            let function = std::mem::replace(held, Expr::taken());
            *held = self.own_function(predicates, function, out);
            return rc;
        }
        let rc = match rc.reads_same() {
            true => rc,
            false => self.spill(Role::Rc, rc, out),
        };
        // What it held, read before its cell holds the function that calls it.
        let f = self.spill(Role::F, Expr::held(rc.clone()), out);
        let own = self.own_function(predicates, f, out);
        out.push(StmtKind::Assign(Expr::held(rc.clone()), own).at(js::Span::NONE));
        rc
    }

    /// An unsizing JS can't make: of a pointer of the crate's own, or to a
    /// struct whose last field is a `dyn`.
    pub fn check_unsize(&self, target: Ty<'tcx>, span: Span) -> R<()> {
        // A pointer of the crate's own, as `#[derive(CoercePointee)]` makes
        // one, would hold a `dyn`'s value and impl where it holds the value.
        if let ty::Adt(adt, _) = target.kind()
            && self.krate.foreign.compiled_by_rust_js(adt.did())
        {
            return Err(self.unsupported(span, &format!("unsizing a `{target}`")));
        }
        // A `RefCell<dyn T>` is its cell with its `impl`, a pair (ADR 0397).
        if self.dyn_cell_trait(target).is_some() {
            return Ok(());
        }
        // `&Fat<Bar>` to `&Fat<dyn ToBar>`: the struct given its last field's
        // `impl` (ADR 0409), behind a reference or a `Box`, which drops its
        // last field through it (ADR 0436); an `Rc`'s, which may be counted,
        // not yet. A `dyn Debug`'s would be the string it shows, which the
        // field isn't. One ending in a slice, or a `dyn FnMut`, the JS
        // function, is the same value either way.
        // A counted `Rc` of a `dyn Debug`: its value would be the string
        // shown, which its count isn't (ADR 0320).
        if self.counted_rc(target).is_some() && self.is_dyn_debug(self.pointee(target)) {
            return Err(self.unsupported(span, &format!("a counted `{target}`")));
        }
        let pointee = self.pointee(target);
        let tail = self.tcx.struct_tail_for_codegen(pointee, self.typing_env);
        if pointee.is_adt()
            && matches!(tail.kind(), ty::Dynamic(traits, ..)
                if self.recognition().is_pair_dyn(traits) || self.is_dyn_debug(tail))
            && (!self.holds_a_dyn_tail(target)
                || self.is_dyn_debug(tail)
                || !self.is_own_struct(self.tail_holder(target)))
        {
            return Err(self.unsupported(span, &format!("a `{pointee}`, whose last field is a `dyn`")));
        }
        Ok(())
    }

    /// `x as &dyn Trait`: `{ value, impl }`, or for a trait object, the same
    /// value with its supertrait's dictionary. `out` gets a value computed once.
    pub fn unsize_trait(
        &mut self,
        source: Ty<'tcx>,
        target: Ty<'tcx>,
        value: Expr,
        span: Span,
        out: &mut Vec<js::Stmt>,
    ) -> R<Expr> {
        self.check_unsize(target, span)?;
        // serde's `&dyn Expected` is its text (ADR 0459).
        if crate::recognition::is_dyn_expected(self.tcx, target)
            && !crate::recognition::is_dyn_expected(self.tcx, source)
        {
            return self.expected_text(value, self.pointee(source), span);
        }
        // A `()` as a `dyn` is `undefined`, as it is, or a list of none,
        // `[]`, of a list's: `use_effect(f, Some(&()))`'s (ADR 0775).
        let value = match self.pointee(source).is_unit() {
            true => {
                crate::representation::unit_given(self.tcx, crate::representation::UnitTo::Dyn(self.pointee(target)))
                    .unwrap_or(value)
            }
            false => value,
        };
        // A `RefCell<C>` as a `RefCell<dyn T>`: the same cell, given its
        // `impl`, in place, so an `Rc` of it before is the same (ADR 0397).
        if self.dyn_cell_trait(target).is_some()
            && let (ty::Adt(_, from), ty::Adt(_, to)) = (self.pointee(source).kind(), self.pointee(target).kind())
            && let Some(tr) = self.dyn_trait_ref(to.type_at(0), from.type_at(0))
        {
            // A `dyn` of its supertrait, whose dictionary would be the cell's
            // `impl`'s: not yet.
            if matches!(from.type_at(0).kind(), ty::Dynamic(..)) {
                return Err(self.unsupported(span, &format!("a `{source}` as a `{target}`")));
            }
            let dictionary = self.dictionary(tr, span)?;
            // A `Weak`'s of one, whose `dyn` is a pair around it: not yet.
            if self.counted_weak(target).is_some() {
                return Err(self.unsupported(span, &format!("a counted `{target}`")));
            }
            // A counted `Rc`'s (ADR 0320): its cell given the `impl`, as
            // every owner shares it, and the same `Rc`, its counts theirs.
            if self.counted_rc(target).is_some() {
                let rc = match value.reads_same() {
                    true => value,
                    false => self.spill(Role::Rc, value, out),
                };
                let cell = self.counted_pointee(rc.clone(), self.pointee(source));
                let given = self.given_impl(cell, (from.type_at(0), Some(tr.def_id)), dictionary, target, span)?;
                out.push(StmtKind::Expr(given).at(js::Span::NONE));
                return Ok(rc);
            }
            return self.given_impl(value, (from.type_at(0), Some(tr.def_id)), dictionary, target, span);
        }
        // `&Fat<Bar>` as a `&Fat<dyn ToBar>`: the same struct, the one its
        // last field is in given `Bar`'s `ToBar` as its `impl`, as a
        // `RefCell`'s is (ADR 0409).
        if let Some((concrete, tail)) = self.dyn_tail(source, target) {
            // Of a `dyn` already, the same struct; as another trait's, its
            // supertrait's, not yet.
            if matches!(concrete.kind(), ty::Dynamic(..)) {
                let erased = |ty| self.tcx.erase_and_anonymize_regions(ty);
                if erased(concrete) == erased(tail) {
                    return Ok(value);
                }
                return Err(self.unsupported(span, &format!("a `{source}` as a `{target}`")));
            }
            let trait_id = self.dyn_trait_ref(tail, concrete).map(|tr| tr.def_id);
            let dictionary = self.dyn_dictionary(tail, concrete, span)?;
            // The struct itself holds it: given its `impl` as it's made.
            let path = self.tail_path(self.tail_holder(target));
            let counted = self.counted_rc(target).is_some();
            if path.is_empty() && !counted {
                return self.given_impl(value, (concrete, trait_id), dictionary, target, span);
            }
            let value = match value.reads_same() {
                true => value,
                false => self.spill(if counted { Role::Rc } else { Role::Value }, value, out),
            };
            // A counted `Rc`'s struct, in its cell.
            let root = match counted {
                true => self.counted_pointee(value.clone(), self.pointee(source)),
                false => value.clone(),
            };
            let parent = (path.into_iter()).fold(root, |parent, (ty, i)| self.project(parent, ty, i));
            let given = self.given_impl(parent, (concrete, trait_id), dictionary, target, span)?;
            out.push(StmtKind::Expr(given).at(js::Span::NONE));
            return Ok(value);
        }
        // A function made a `dyn Fn`, holding a value with a destructor: the
        // function carrying its drop, `$dropping(f, drop)`, which the `dyn`'s
        // drop runs, `$dispose(f)` (ADR 0521). One that carries it already,
        // itself; and a closure made one only to hand it to JS, which Rust
        // never drops (ADR 0873), none.
        if let ty::Dynamic(predicates, ..) = self.pointee(target).kind()
            && crate::recognition::is_fn_dyn(self.tcx, predicates)
        {
            let function = self.pointee(source);
            // A `&mut` to a function JS holds in a cell, `&mut Box<dyn
            // FnMut>`'s `{ value }` (ADR 1086): the `dyn FnMut` is the
            // function it holds, which a call through it only calls, as
            // the box can't be written while it's lent (#1222).
            let value = match *source.kind() {
                ty::Ref(_, _, Mutability::Mut) if self.mut_ref_form(function).is_cell() => Expr::held(value),
                _ => value,
            };
            // A `Box`, an `Rc` or an `Arc` made one of a function another
            // may hold too, where the crate reads a `dyn Fn`'s address: a
            // function of its own that calls it, as two are two allocations
            // to Rust, `(arg0) => f(arg0)` (#1053).
            let own = self.krate.counted.own_function(self.tcx, source);
            // One of an `Rc` it may share before, whose two would be two
            // functions of one allocation: refused (the user's decision).
            if self.krate.counted.shared_before_apart(self.tcx, source) {
                let what = format!(
                    "a `dyn Fn` made of a `{source}` that may be shared before, a clone of it or a `Weak`'s, where the crate reads a `dyn Fn`'s address"
                );
                return Err(self.unsupported(span, &what));
            }
            // A counted `Rc`'s, in its cell, which its clones share.
            let (own, value) = match own && self.counted_rc(source).is_some() {
                true => (false, self.held_own_function(predicates, value, out)),
                false => (own, value),
            };
            let facts = &self.krate.closure_facts;
            let handed = matches!(function.kind(), ty::Closure(id, _) if facts.handed_to_js(*id));
            // One whose JS function carries its drop, a `Box<dyn Fn>` boxed
            // again too: the same function, its drop the one it carries.
            let carried = self.carries_own_drop(function);
            // A borrowed one, `Rc::new(&f)`'s, drops nothing, where the
            // function it borrows may carry a drop, which `$dispose` would
            // run: a function of its own that calls it, `$borrowed(f)`,
            // where the crate's `dyn Fn`s drop (ADR 0521, amended). A
            // counted `Rc`'s, in its cell, which its clones share.
            if let ty::Ref(_, borrowed, _) = *function.kind()
                && facts.fn_dyns_drop.any()
                && self.may_carry_a_drop(borrowed)
            {
                if self.counted_rc(source).is_none() {
                    return Ok(Expr::call_helper("$borrowed", vec![value]));
                }
                // One made here, `{ value: $borrowed(f), strong: 1, weak: 0 }`.
                let mut value = value;
                if let js::ExprKind::Object(props, _) = &mut value.kind
                    && let Some(js::Prop::Field(_, held)) =
                        (props.iter_mut()).find(|prop| matches!(prop, js::Prop::Field(name, _) if name == js::HELD))
                {
                    *held = Expr::call_helper("$borrowed", vec![std::mem::replace(held, Expr::taken())]);
                    return Ok(value);
                }
                let rc = match value.reads_same() {
                    true => value,
                    false => self.spill(Role::Rc, value, out),
                };
                let held = Expr::held(rc.clone());
                out.push(StmtKind::Assign(held.clone(), Expr::call_helper("$borrowed", vec![held])).at(js::Span::NONE));
                return Ok(rc);
            }
            // Of a `Fn` or an `FnMut` made a `dyn FnOnce`, whose call
            // consumes it, as std's `call_once` shim does: what it took
            // dropped as the call returns, or unwinds, `$droppingOnce(f,
            // drop)`; one called by `FnOnce` alone drops what it holds as
            // its body ends (#409, ADR 0470): an `FnOnce` closure, a `dyn
            // FnOnce`, and a type parameter bound by `FnOnce` alone, whose
            // caller gives it so (`drops::call_once`), each as a box of it is
            // (#1221).
            let called = std::iter::successors(Some(function), |ty| ty.boxed_ty())
                .last()
                .unwrap_or(function);
            let once = dyn_call_once_drop(self.tcx, predicates) == Some(OnceDrop::Body)
                && !matches!(called.kind(), ty::Dynamic(of, ..) if dyn_call_once_drop(self.tcx, of) == Some(OnceDrop::Body))
                && call_once_drop(self.tcx, self.frame.owner, called) != Some(OnceDrop::Body);
            // A `dyn Fn`'s drop, of one only where the program makes one of
            // what has something to drop (ADR 0626, amended).
            let dropping = match function.kind() {
                ty::Dynamic(of, ..) => facts.fn_dyns_drop.drops(self.tcx, of),
                ty::Closure(..) => carried || self.drops(function) != crate::drops::Drops::Nothing,
                _ => self.drops(function) != crate::drops::Drops::Nothing,
            };
            if once && !handed && dropping {
                let f = self.spill(Role::F, value, out);
                let mut dropped = Vec::new();
                match carried {
                    true => {
                        dropped.push(StmtKind::Expr(Expr::call_helper("$dispose", vec![f.clone()])).at(js::Span::NONE))
                    }
                    false => self.drop_value(f.clone(), function, span, &mut dropped)?,
                }
                return Ok(Expr::call_helper(
                    "$droppingOnce",
                    vec![f, Expr::arrow(Vec::new(), dropped)],
                ));
            }
            if handed || self.drops(function) == crate::drops::Drops::Nothing {
                return Ok(match own {
                    true => self.own_function(predicates, value, out),
                    false => value,
                });
            }
            if carried && !own {
                return Ok(value);
            }
            let f = match own && value.reads_same() {
                true => value,
                false => self.spill(Role::F, value, out),
            };
            let mut dropped = Vec::new();
            match carried {
                true => dropped.push(StmtKind::Expr(Expr::call_helper("$dispose", vec![f.clone()])).at(js::Span::NONE)),
                false => self.drop_value(f.clone(), function, span, &mut dropped)?,
            }
            // Of its own, the function that calls it carries its drop.
            let held = match own {
                true => self.own_function(predicates, f, out),
                false => f,
            };
            return Ok(Expr::call_helper(
                "$dropping",
                vec![held, Expr::arrow(Vec::new(), dropped)],
            ));
        }
        if !self.is_pair_dyn(target) {
            return Ok(value);
        }
        self.check_value_ty(target, span)?;
        // A counted `Rc` as an `Rc<dyn T>` is its pair, `{ value, impl,
        // strong, weak }` (ADRs 0320, 0520): of one made here; of one made
        // elsewhere, which its other owners share as what it is, not yet.
        if self.counted_rc(source).is_some() || self.counted_weak(source).is_some() {
            return self.counted_unsized(source, target, value, span, out);
        }
        if self.is_pair_dyn(source) {
            let self_ty = self.pointee(source);
            let from = self.dyn_trait_ref(source, self_ty);
            // The same trait (a `Box<dyn T>` to a `Box<dyn T>`), or none, a
            // `dyn T + Send` as a `dyn Send`, whose dictionary is its drop,
            // which the first's has: the same pair.
            let Some(to) = self.dyn_trait_ref(target, self_ty) else {
                return Ok(value);
            };
            let from = from.expect("a `dyn` of no trait made one of a trait");
            if self.tcx.erase_and_anonymize_regions(from) == self.tcx.erase_and_anonymize_regions(to) {
                return Ok(value);
            }
            // Read twice, so one with effects goes in a `const` first.
            let pair = if value.has_effects() {
                self.spill(Role::Receiver, value, out)
            } else {
                value
            };
            let dictionary = self
                .super_evidence(from, to, Expr::member(pair.clone(), js::DICTIONARY))
                .ok_or_else(|| self.unsupported(span, "this trait upcast"))?;
            // A `&mut dyn Sub` as a `&mut dyn Super`: a pair on the first's
            // `value`, which its `&mut self` methods write (ADR 0099).
            if matches!(target.kind(), ty::Ref(_, _, Mutability::Mut)) {
                return Ok(self.pair_made(Expr::held(pair), dictionary, out));
            }
            return Ok(Expr::object(vec![
                Prop::Field(js::HELD.into(), Expr::held(pair)),
                Prop::Field(js::DICTIONARY.into(), dictionary),
            ]));
        }
        let dictionary = self.dyn_dictionary(target, self.pointee(source), span)?;
        // A box that holds its value apart (#2717): itself, given its
        // `impl`, the pair (#2747).
        if self.boxed_apart(source).is_some() {
            return Ok(self.box_apart_as_dyn(value, dictionary));
        }
        // `&mut c as &mut dyn Trait` of a function given a handle on its
        // place, where its impl may write it whole (#2748): the pair on
        // that place, as a number's below, so the write is the caller's.
        if !self.is_cell(source)
            && let js::ExprKind::Handle(place, storage) = value.kind
        {
            return Ok(Expr::stored_pair(
                self.place_where_made(*place, out),
                dictionary,
                storage,
            ));
        }
        // `&mut n as &mut dyn Trait` of a number: the pair reads and writes
        // the place the cell does (ADR 0099), as it is where it's made
        // (`place_where_made`, #968). A temporary's box is the pair's.
        if self.is_cell(source) {
            // A place that holds a `&mut` to an object, `&mut r` of `r =
            // &mut v`, whose `Self`, that `&mut`, its impl takes as generic
            // code's box, `impl<T: Trait> Trait for &mut T`'s or std's
            // `Write for &mut [u8]`: the place's held cell, `$heldCellOf`
            // (`held_self`), as generic code given `&mut r` has it, so a
            // write of the whole re-points the place (#2662). The pair below
            // of a `&mut` to an object held elsewhere is so too (#1414).
            let pointee = self.pointee(source);
            if let Some(tr) = self.dyn_trait_ref(target, pointee)
                && let Some(crossing) = self.held_self(tr.def_id, pointee)
            {
                let holder = match value.kind {
                    js::ExprKind::Handle(place, storage) => {
                        Expr::stored_handle(self.place_where_made(*place, out), storage)
                    }
                    kind => Expr { kind, ..value },
                };
                let held = self.form_given(Form::HeldBox, crossing, holder, span)?;
                return self.given_impl(held, (pointee, Some(tr.def_id)), dictionary, target, span);
            }
            return Ok(match value.kind {
                js::ExprKind::Handle(place, storage) => {
                    Expr::stored_pair(self.place_where_made(*place, out), dictionary, storage)
                }
                js::ExprKind::Object(mut props, ..) if matches!(props.as_slice(), [Prop::Field(name, _)] if name == js::HELD) =>
                {
                    props.push(Prop::Field(js::DICTIONARY.into(), dictionary));
                    Expr::object(props)
                }
                _ => {
                    let cell = if value.reads_same() {
                        value
                    } else {
                        self.spill(Role::Cell, value, out)
                    };
                    self.pair_made(Expr::held(cell), dictionary, out)
                }
            });
        }
        // `&mut c as &mut dyn Trait` of an object given to an impl whose
        // `&mut self` is generic code's box, `impl<T> Trait for T`'s: a pair
        // whose write of the whole changes the object in place, as an
        // in-place cell's does (ADR 0454), `*self = v` and a write through
        // the `&mut T` it gives back alike; a box's would leave it as it was
        // (#968).
        let pointee = self.pointee(source);
        if matches!(target.kind(), ty::Ref(_, _, Mutability::Mut))
            && self.mut_ref_form(pointee).written_in_place()
            && self.pair_written_whole(target, pointee)
        {
            let object = match value.reads_same() {
                true => self.place_where_made(value, out),
                false => self.spill(Role::Object, value, out),
            };
            return self.in_place_pair(object, dictionary, pointee, span);
        }
        // Of a `&mut` to an object, the `Self` its impl takes as generic
        // code's box, a `impl<T: Trait> Trait for &mut T`'s or std's that
        // passes it on (ADR 0454): the box, its in-place cell, as a type
        // parameter given it is (#1414). Not of a `&mut` to an iterator or
        // a function, which a type parameter given it holds as it is, as
        // the impl's dictionary and generic code that steps or calls it
        // read it (`in_generic_box`, ADR 0061): `by_ref()`'s lender (#1571).
        let value = match self.dyn_trait_ref(target, pointee) {
            Some(tr) if self.in_generic_box(pointee) => {
                let declared = ty::GenericArgs::identity_for_item(self.tcx, tr.def_id).type_at(0);
                self.form_given(Form::Box, (tr.def_id, declared, pointee), value, span)?
            }
            _ => value,
        };
        Ok(Expr::object(vec![
            Prop::Field(js::HELD.into(), value),
            Prop::Field(js::DICTIONARY.into(), dictionary),
        ]))
    }

    /// Whether a `self_ty` made a `target`, a `dyn`, has a `&mut self`
    /// method, of its trait or of a supertrait, given the pair as its box
    /// (ADR 0099) by an entry that gives its method the box as it is
    /// (`entry_gives_box`, ADR 0454, amended): a blanket impl's, `impl<T>
    /// Trait for T`'s, whose write of the whole is to the pair's `value`
    /// (#968).
    fn pair_written_whole(&self, target: Ty<'tcx>, self_ty: Ty<'tcx>) -> bool {
        let Some(tr) = self.dyn_trait_ref(target, self_ty) else {
            return false;
        };
        rustc_middle::ty::elaborate::supertraits(self.tcx, ty::Binder::dummy(tr)).any(|tr| {
            let tr = self.tcx.instantiate_bound_regions_with_erased(tr);
            (self.tcx.associated_items(tr.def_id).in_definition_order())
                .filter(|item| self.tcx.def_kind(item.def_id) == DefKind::AssocFn)
                .any(|item| self.param_is_box(item.def_id, 0) && self.entry_gives_box(item.def_id, tr.args, 0))
        })
    }

    /// The dictionary a `self_ty` made a `target`, a `dyn`, is given: its
    /// trait's, or of a `dyn` of no trait, `dyn Send`, its drop alone,
    /// `{ $drop }`, or nothing, `{}`.
    fn dyn_dictionary(&mut self, target: Ty<'tcx>, self_ty: Ty<'tcx>, span: Span) -> R<Expr> {
        match self.dyn_trait_ref(target, self_ty) {
            Some(tr) => self.dictionary(tr, span),
            None => Ok(Expr::object(self.dictionary_drop(self_ty, span)?.into_iter().collect())),
        }
    }

    /// A counted `Rc` made here, `{ value: x, strong: 1, weak: 0 }`, as an
    /// `Rc<dyn T>`: the pair itself, `{ value: x, impl, strong: 1, weak: 0
    /// }`, as `counted_pointee` reads it (ADRs 0320, 0520); one of the same
    /// `dyn` already, itself.
    /// One of a `dyn Sub` as an `Rc<dyn Super>`: `$rcUpcast` of it, its
    /// pair of the supertrait's dictionary whose value and counts are its
    /// own, shared (#186). Another made elsewhere, of another `dyn`, or a
    /// `Weak`, is refused: its other owners share it as the type it is.
    fn counted_unsized(
        &mut self,
        source: Ty<'tcx>,
        target: Ty<'tcx>,
        value: Expr,
        span: Span,
        out: &mut Vec<js::Stmt>,
    ) -> R<Expr> {
        // Of the same `dyn` already, a slice's unsized: itself.
        if self.tcx.erase_and_anonymize_regions(source) == self.tcx.erase_and_anonymize_regions(target) {
            return Ok(value);
        }
        if let Some(pointee) = self.counted_rc(source)
            && self.is_pair_dyn(pointee)
            && let (Some(from), Some(to)) = (self.dyn_trait_ref(source, pointee), self.dyn_trait_ref(target, pointee))
        {
            // Of its own trait, an auto trait left out, `dyn Sub + Send` as
            // `dyn Sub`: itself.
            if from == to {
                return Ok(value);
            }
            // Read twice, its dictionary and itself.
            let rc = if value.reads_same() {
                value
            } else {
                self.spill(Role::Rc, value, out)
            };
            let dictionary = self
                .super_evidence(from, to, Expr::member(rc.clone(), js::DICTIONARY))
                .ok_or_else(|| self.unsupported(span, "this trait upcast"))?;
            let key = Expr::str(self.tcx.def_path_str(to.def_id));
            return Ok(Expr::call_helper("$rcUpcast", vec![rc, key, dictionary]));
        }
        let what = || format!("a counted `{source}` made elsewhere as a `{target}`");
        let made_here = match (self.counted_rc(source), value.kind) {
            (Some(pointee), js::ExprKind::Object(props, ..)) => Some((pointee, props)),
            _ => None,
        };
        let Some((pointee, mut props)) = made_here else {
            return Err(self.unsupported(span, &what()));
        };
        let dictionary = self.dyn_dictionary(target, pointee, span)?;
        let Some(at) = props
            .iter()
            .position(|p| matches!(p, Prop::Field(name, _) if name == js::HELD))
        else {
            return Err(self.unsupported(span, &what()));
        };
        props.insert(at + 1, Prop::Field(js::DICTIONARY.into(), dictionary));
        Ok(Expr::object(props))
    }

    /// Can a `dyn` of the trait `id` be a pair (ADR 0049): its items are
    /// methods, and neither it nor a supertrait has type parameters. A `&mut
    /// self` method is given the pair, whose `value` a box's is (ADR 0099).
    pub(crate) fn dyn_supported(&self, id: DefId) -> bool {
        self.tcx
            .associated_items(id)
            .in_definition_order()
            .all(|item| match self.tcx.def_kind(item.def_id) {
                DefKind::AssocFn => true,
                // A `dyn Source<Item = u32>` says what it is (ADR 0106).
                DefKind::AssocTy => self.tcx.generics_of(item.def_id).own_params.is_empty(),
                _ => false,
            })
            && self
                .tcx
                .explicit_super_clauses_of(id)
                .iter_identity_copied()
                .map(|item| item.skip_normalization())
                .all(|(clause, _)| match clause.kind().skip_binder() {
                    ty::ClauseKind::Trait(p) if operational(self.tcx, self.krate.foreign, p.trait_ref.def_id) => {
                        self.dyn_supported(p.trait_ref.def_id)
                    }
                    _ => true,
                })
    }
}
