//! An `Option`'s or a `Result`'s method, and `bool::then` (ADRs 0030, 0062).

use crate::calls::{Call, apply};
use crate::drops::Drops;
use crate::temporary_names::{Base, Role};
use rust_js_program::js;
use rust_js_program::js::{Expr, Op, Prop, Stmt, StmtKind};

use crate::recognition::Std;
use crate::{FnCx, R};
use rust_js_program::js::result;
use rustc_hir::attrs::lang_items::LangItem;
use rustc_middle::ty::{self, Ty};
use rustc_span::Span;

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// Whether an `Option::map` by the function of type `f`, of what's
    /// `(from, to)`, is the option itself in JS: by a function each call of
    /// which is what it's given, `section.map(Section::as_str)` (ADR 0264),
    /// `lane.map(EventPriority::from)` (ADR 0584, amended), or a binding
    /// that's its argument, `map(js::unknown)` (`JsForm::This`), an
    /// untagged enum's variant, its payload, `map(InitializedReason::ArrayRoot)`
    /// (`constructs_payload`, #1933 step 4 (E)), or a closure that gives
    /// it as it is, `|parent| &**parent` (rd632,
    /// `closure_gives_its_argument`); of neither boxed. The one answer, of
    /// the map's lowering and of what a nullable place stores of it as
    /// given (the port's gap rd94).
    pub fn maps_to_itself(&self, f: Ty<'tcx>, (from, to): (Ty<'tcx>, Ty<'tcx>)) -> bool {
        // An untagged enum's variant of a payload that never looks like
        // `None`, `map(Maybe::Root)` of an `Rc`: its value, which `$some`
        // never boxes, even where the enum's other values are (ADR 0051).
        let constructs_unboxed = |function, args| {
            self.constructs_payload(function, args) && !crate::representation::may_look_like_none(self.tcx, from)
        };
        let (itself, unboxed) = match crate::fn_def(f) {
            Some((function, args)) => (
                (super::super::bindings::is_binding(self.tcx, function)
                    && matches!(
                        super::super::bindings::js_form(self.tcx, function),
                        super::super::bindings::JsForm::This
                    ))
                    || self.constructs_payload(function, args)
                    || self.gives_its_argument(self.callee(function, args).0)
                    || self.call_gives_its_argument(function, args),
                constructs_unboxed(function, args),
            ),
            None => (self.closure_gives_its_argument(f), false),
        };
        itself && !self.boxed_payload(from) && (unboxed || !self.boxed_payload(to))
    }

    /// Whether a call of `function` given `args` is what it's given as the
    /// same JS value: one that's the value itself (`Std::Same`,
    /// `Std::Pointee`), or `to_string` of text, a `str`'s or a `String`'s,
    /// whose `Display` is itself, `locale.map_or_else(runtime,
    /// str::to_string)`'s `locale ?? runtime()` (the vercel-ui SDK's port,
    /// G4).
    fn call_gives_its_argument(&self, function: rustc_span::def_id::DefId, args: ty::GenericArgsRef<'tcx>) -> bool {
        match self.recognition().classify(function, args) {
            // But one between a box held apart and what it holds, a
            // `Result`'s `as_deref()` of one, which reads its `value` (#2750).
            Some(Std::Same | Std::Pointee) => {
                let sig = self.called_sig(function, args);
                (sig.inputs().first()).is_none_or(|&given| self.held_alike(given, sig.output()))
            }
            Some(Std::ToString) => args.types().next().is_some_and(|text| {
                let text = text.peel_refs();
                text.is_str() || self.recognition().is_lang_adt(text, LangItem::String)
            }),
            _ => false,
        }
    }

    /// Whether `f` is a closure that captures nothing and does nothing but
    /// give its one argument back as the same JS value: each step a copy, a
    /// reborrow, `&*p`, or a call that's the value itself (`Std::Same`, a
    /// JS object's `Deref` to its class's base, ADR 0024; `Std::Pointee`),
    /// React DOM's `parent_node().map(|parent_node| &**parent_node)`
    /// (rd632). No branch, no other call or statement; a drop only of a
    /// local a step moved out whole (#787).
    fn closure_gives_its_argument(&self, f: Ty<'tcx>) -> bool {
        let ty::Closure(def_id, args) = *f.kind() else {
            return false;
        };
        if !args.as_closure().upvar_tys().is_empty() {
            return false;
        }
        let Some(mir) = self.krate.closures.get(&def_id).and_then(|body| body.mir.as_ref()) else {
            return false;
        };
        let body = &mir.body;
        if body.arg_count != 2 {
            return false;
        }
        use rustc_middle::mir::{self, Operand, Rvalue, StatementKind, TerminatorKind};
        // What writes a local whole: an assignment's value, or a call.
        type Written<'b, 'tcx> =
            Result<&'b Rvalue<'tcx>, (&'b Operand<'tcx>, &'b [rustc_span::Spanned<Operand<'tcx>>])>;
        let mut writes: Vec<(mir::Local, Written<'_, 'tcx>)> = Vec::new();
        // The locals dropped whole, each of which a step must move out.
        let mut dropped: Vec<mir::Local> = Vec::new();
        for data in body.basic_blocks.iter() {
            for statement in &data.statements {
                match &statement.kind {
                    StatementKind::Assign(assign) if assign.0.projection.is_empty() => {
                        writes.push((assign.0.local, Ok(&assign.1)));
                    }
                    StatementKind::StorageLive(_) | StatementKind::StorageDead(_) | StatementKind::Nop => {}
                    StatementKind::FakeRead(_) | StatementKind::PlaceMention(_) => {}
                    _ => return false,
                }
            }
            match &data.terminator().kind {
                TerminatorKind::Call {
                    func,
                    args,
                    destination,
                    ..
                } if destination.projection.is_empty() => writes.push((destination.local, Err((func, args)))),
                TerminatorKind::Drop { place, .. } if place.projection.is_empty() => dropped.push(place.local),
                TerminatorKind::Goto { .. } | TerminatorKind::Return | TerminatorKind::UnwindResume => {}
                _ => return false,
            }
        }
        // Each step back from what it returns, to its argument.
        let argument = mir::Local::from_usize(2);
        let mut at = mir::RETURN_PLACE;
        let mut steps = 0;
        while at != argument {
            let mut of = writes.iter().filter(|(local, _)| *local == at);
            let (Some((_, write)), None) = (of.next(), of.next()) else {
                return false;
            };
            let from = match write {
                Ok(Rvalue::Use(Operand::Copy(p) | Operand::Move(p), _))
                | Ok(Rvalue::CopyForDeref(p))
                | Ok(Rvalue::Ref(_, mir::BorrowKind::Shared, p)) => *p,
                Err((func, [arg])) => {
                    let gives = (func.const_fn_def())
                        .is_some_and(|(def_id, generic_args)| self.call_gives_its_argument(def_id, generic_args));
                    match (gives, arg.node.place()) {
                        (true, Some(p)) => p,
                        _ => return false,
                    }
                }
                _ => return false,
            };
            // Of a place whole, or what a reference refers to: of a `&mut`,
            // only where its read is itself, not a cell's `value`, `|x| *x`
            // of a `&mut i32` (#1311).
            match from.projection.as_slice() {
                [] => {}
                [mir::PlaceElem::Deref] => {
                    if let ty::Ref(_, pointee, ty::Mutability::Mut) = *body.local_decls[from.local].ty.kind()
                        && !self.mut_ref_form(pointee).read_is_itself()
                    {
                        return false;
                    }
                }
                _ => return false,
            }
            at = from.local;
            steps += 1;
            // Every write steps back to one written before, so a step more
            // than its writes is a cycle.
            if steps > writes.len() {
                return false;
            }
        }
        // A drop of a local a step moved out whole is nothing, as drop
        // elaboration makes it: `_0 = move _2; drop(_2)` of `|name| name`
        // of a `String` (#787). One of a local a step only read through,
        // `_0 = (*_2); drop(_2)` of `|n| *n` of an `Rc`, drops it, so the
        // closure does more than give its argument.
        let moved_whole = |local: mir::Local| {
            writes.iter().any(|(_, write)| match write {
                Ok(Rvalue::Use(Operand::Move(p), _)) => p.local == local && p.projection.is_empty(),
                Err((_, [arg])) => {
                    matches!(&arg.node, Operand::Move(p) if p.local == local && p.projection.is_empty())
                }
                _ => false,
            })
        };
        // Each write is a step, or it does something else.
        steps == writes.len() && dropped.iter().all(|&local| moved_whole(local))
    }

    /// `Some(value)` where `present` holds, else `None`: a `Some` not boxed
    /// is its value, there, which a nullable place stores as it is
    /// (`ExprKind::SomeWhere`); of a payload that may look like `None`, its box
    /// (ADR 0051). What `map` makes, and `copied()` of an `Option<&mut T>`.
    pub(crate) fn some_where(&mut self, present: Expr, value: Expr, mapped: Ty<'tcx>) -> Expr {
        let value = if self.boxed_payload(mapped) {
            self.some(value)
        } else {
            value
        };
        // Of an `Option` never falsy, `!!o`, as of `o != null`: `o?.m(x)`,
        // which `Expr::cond` reads (`null_test`, ADR 0298).
        match Expr::some_where(present.clone(), value) {
            Expr {
                kind: js::ExprKind::SomeWhere(_, value),
                span,
                ..
            } => Expr {
                facts: js::Facts::NONE,
                kind: js::ExprKind::SomeWhere(Box::new(present), value),
                span,
                held_as: Default::default(),
            },
            chain => chain,
        }
    }

    /// An `Option`'s or a `Result`'s method, and `bool::then` (ADRs 0030, 0062): `None` if `known` is another.
    pub(crate) fn option_call(
        &mut self,
        known: Std,
        call: Call<'_, 'tcx>,
        values: &mut std::vec::IntoIter<Expr>,
        boxed: bool,
        out: &mut Vec<Stmt>,
    ) -> R<Option<Expr>> {
        let Call {
            def_id,
            generic_args,
            tys,
            span,
            ..
        } = call;
        let mut arg = || values.next().expect("rustc checked the arguments");
        Ok(Some(match known {
            Std::Then => Expr::bin(Op::Or, arg(), arg()),
            // `Some(x)`, boxed where it may look like `None` (ADR 0051).
            Std::OptionFrom if boxed => self.some(arg()),
            Std::OptionFrom => arg(),
            Std::ThenWith => {
                let (first, next) = (arg(), arg());
                // `then_with(|| a.cmp(b))` is `first || $cmp(a, b)`: the closure's body in place.
                let then = match next.kind {
                    js::ExprKind::Arrow(ref params, ref body) if params.is_empty() => match body.as_slice() {
                        [
                            js::Stmt {
                                kind: StmtKind::Return(Some(value)),
                                ..
                            },
                        ] => value.clone(),
                        _ => Expr::call(next.clone(), vec![]),
                    },
                    _ => Expr::call(next.clone(), vec![]),
                };
                Expr::bin(Op::Or, first, then)
            }
            Std::IsOk(ok) => result::is(arg(), ok),
            Std::UnwrapOk => {
                let mut list: Vec<Expr> = (0..tys.len()).map(|_| arg()).collect();
                if let Some(value) = result::unwrapped_made(&list[0], &list[1..]) {
                    return Ok(Some(value));
                }
                // A lock's, its guard, or what it holds (#1438).
                if let Some(value) = super::cell::unwrapped_lock(&list[0], list.get(1)) {
                    return Ok(Some(value));
                }
                // `.unwrap()` of a throwing JS call's `Result` is the call: what
                // it throws goes on as JS threw it (ADR 0643). An `.expect(msg)`
                // keeps its message, `$unwrapOk`'s.
                if let [result] = list.as_slice()
                    && let Some(call) = result.uncaught()
                {
                    return Ok(Some(call));
                }
                // The error by its own `Debug`, where `$debug`, which knows no
                // types, would show it otherwise: `Missing { name: "ink" }`, not
                // `{ TAG: "Missing", name: "ink" }`, and a parse error, which is
                // its message (ADR 0063), as `ParseIntError { kind: .. }`.
                if let Some(error) = generic_args.types().nth(1) {
                    self.typed_debug(&mut list, error, span)?;
                    self.panicked_over_dropped(&mut list, error, span)?;
                }
                Expr::call(Expr::helper("$unwrapOk"), list)
            }
            Std::UnwrapErr => {
                let mut list: Vec<Expr> = (0..tys.len()).map(|_| arg()).collect();
                if let Some(value) = generic_args.types().next() {
                    self.typed_debug(&mut list, value, span)?;
                    self.panicked_over_dropped(&mut list, value, span)?;
                }
                Expr::call(Expr::helper("$unwrapErr"), list)
            }
            // `r.TAG === "Ok" ? r._0 : d`, with `r` computed once, and `d` too,
            // before the test, as Rust does.
            // An `Err` with a destructor is dropped (ADR 0179), `ok()`'s and
            // `unwrap_or(d)`'s (ADR 0490).
            Std::ResultOk | Std::ResultOr if self.drops(generic_args.type_at(1)) != Drops::Nothing => {
                let result = arg();
                let result = if result.reads_same() {
                    result
                } else {
                    self.spill(Role::Result, result, out)
                };
                let otherwise = match (known == Std::ResultOr).then(arg) {
                    Some(d) if d.has_effects() => self.spill(Role::Fallback, d, out),
                    Some(d) => d,
                    None => Expr::js_undefined(),
                };
                let ok = result::is(result.clone(), true);
                let value = result::held(result.clone());
                let value = if boxed { self.some(value) } else { value };
                let name = self.fresh(Role::Value);
                let then = vec![StmtKind::Assign(Expr::var(&name), value).at(js::Span::NONE)];
                let error = (result::held(result), generic_args.type_at(1));
                self.or_dropped(ok, name, then, error, otherwise, span, out)?
            }
            Std::ResultOk | Std::ResultOr => {
                let mut result = arg();
                let fallback = (known == Std::ResultOr).then(arg);
                if let Some(d) = &fallback
                    && let Some(value) = result::unwrapped_made(&result, std::slice::from_ref(d))
                {
                    return Ok(Some(value));
                }
                if result.has_effects() {
                    result = self.spill(Role::Result, result, out);
                }
                let otherwise = match fallback {
                    Some(d) if d.has_effects() => self.spill(Role::Fallback, d, out),
                    Some(d) => d,
                    None => Expr::js_undefined(),
                };
                let ok = result::is(result.clone(), true);
                let value = result::held(result);
                let value = if boxed { self.some(value) } else { value };
                Expr::cond(ok, value, otherwise)
            }
            Std::IsSome => Expr::presence(arg(), true, call.receiver_none),
            Std::IsNone => Expr::presence(arg(), false, call.receiver_none),
            Std::Unwrap => {
                // `expect` has a message too.
                let list: Vec<Expr> = (0..tys.len()).map(|_| arg()).collect();
                // Of a cell's `get` read right after it's set to a `Some`,
                // which nothing could take out between: its value (rd331e).
                // And of one MIR proves is there, by a test of it every path
                // takes first (`proved_present`, #1933).
                let unwrap = crate::body_queries::the_call_at(self.frame.thir, span);
                if (unwrap.is_some_and(|id| self.frame.facts.set_then_unwrapped.contains(&id))
                    || call.receiver == crate::analysis::mir_reads::presence::Presence::Present)
                    && !list[1..].iter().any(Expr::has_effects)
                {
                    let value = list.into_iter().next().expect("the `Option`");
                    return Ok(Some(match self.boxed_payload(generic_args.type_at(0)) {
                        true => self.some_value(value),
                        false => value,
                    }));
                }
                // Of a binding getter's function or object called, or the
                // `this` of a method, where it's unwrapped: the getter's read,
                // whose `None` JS's call throws on, a `TypeError` (rd519, the
                // user's decision; semantics.md).
                if unwrap.is_some_and(|id| self.frame.facts.getter_unwraps.contains(&id))
                    && list.len() == 1
                    && !self.boxed_payload(generic_args.type_at(0))
                {
                    return Ok(list.into_iter().next());
                }
                let unwrapped = Expr::call(Expr::helper("$unwrap"), list);
                if self.boxed_payload(generic_args.type_at(0)) {
                    self.some_value(unwrapped)
                } else {
                    unwrapped
                }
            }
            // Rust leaves a `None` undefined behavior: the value, as `o!` is.
            Std::UnwrapUnchecked => {
                let value = arg();
                if self.boxed_payload(generic_args.type_at(0)) {
                    self.some_value(value)
                } else {
                    value
                }
            }
            // `??` skips its right side when it isn't needed, and Rust
            // evaluates it either way: one with effects runs first, in order.
            Std::UnwrapOr => {
                let (mut option, mut default) = (arg(), arg());
                // Of one a test proved there, `proved_present`'s, its value:
                // the default, which does nothing and whose drop does nothing,
                // never read (#1933 step 4).
                if call.receiver == crate::analysis::mir_reads::presence::Presence::Present
                    && !default.has_effects()
                    && self.drops(generic_args.type_at(0)) == crate::drops::Drops::Nothing
                {
                    return Ok(Some(match self.boxed_payload(generic_args.type_at(0)) {
                        true => self.some_value(option),
                        false => option,
                    }));
                }
                if default.has_effects() {
                    if option.has_effects() {
                        option = self.spill(Role::Option, option, out);
                    }
                    default = self.spill(Role::Fallback, default, out);
                }
                // Of a generic `T` (ADR 0051): `$someValue(o ?? $some(d))`.
                if self.boxed_payload(generic_args.type_at(0)) {
                    let default = self.some(default);
                    self.some_value(Expr::bin(Op::Coalesce, option, default))
                } else {
                    or_fallback(option, default)
                }
            }
            // `o.map(|x| value)` is `o != null ? value : undefined`, with the
            // option for `x`, read once: `const h = half(n); h != null ? h + 1 : undefined`.
            // A function, or a closure of statements, is called with it.
            Std::OptionMap => {
                let (option, f) = (arg(), arg());
                if self.maps_to_itself(tys[1], (generic_args.type_at(0), generic_args.type_at(1))) {
                    return Ok(Some(option));
                }
                // By what gives it as it is, `map(String::as_str)`, or a binding
                // that's the value itself, `map(js::unknown)`: the option.
                if f.is_identity() {
                    return Ok(Some(option));
                }
                let mapped = generic_args.type_at(1);
                // `|_| 7` has no parameter left (ADR 0038): `Some(None)`.
                let param = match &f.kind {
                    js::ExprKind::Arrow(params, _) if params.len() <= 1 => Some(params.first().cloned()),
                    _ => None,
                };
                let body = match &f.kind {
                    js::ExprKind::Arrow(_, body) => match body.as_slice() {
                        [
                            js::Stmt {
                                kind: StmtKind::Return(Some(value)),
                                ..
                            },
                        ] => Some(value.clone()),
                        _ => None,
                    },
                    _ => None,
                };
                let base = match &param {
                    Some(Some(js::Pattern::Name(name))) => Base::Derived(name),
                    _ => Base::Role(Role::Option),
                };
                // What a `filter` kept is its variable, where its test holds.
                let fused = match self.boxed_payload(generic_args.type_at(0)) {
                    false => filtered(&option),
                    true => None,
                };
                // A `filter`'s test is what it keeps, never its presence alone:
                // `!!s` fails an empty string.
                let (option, present) = match fused {
                    Some((kept, value)) => (value, kept),
                    None => {
                        // A property of what's in it, `o.map(|e| e.id)`, is `o?.id`,
                        // which reads `o` once, as a `const` of it would.
                        if let (Some(Some(js::Pattern::Name(p))), Some(b)) = (&param, &body)
                            && !self.boxed_payload(generic_args.type_at(0))
                            && !self.boxed_payload(mapped)
                            && let Some(chain) = optional_chain(&option, b, p)
                        {
                            return Ok(Some(chain));
                        }
                        // Read twice where no getter can answer it, as it is
                        // (`subject_read_twice`, #1908), and the body inlined
                        // between, a closure called is given it read first,
                        // writes nothing of it (#2543); else in a `const`
                        // first, as Rust reads it once.
                        let option = match self.subject_read_twice(&option, body.as_slice()) {
                            true => option,
                            false => self.spill_subject(base, option, (true, base != Base::Role(Role::Option)), out),
                        };
                        let present = Expr::presence(option.clone(), true, call.receiver_none);
                        (option, present)
                    }
                };
                // Of a generic `T`, the closure gets what's inside (ADR 0051).
                let option = if self.boxed_payload(generic_args.type_at(0)) {
                    self.some_value(option)
                } else {
                    option
                };
                // Each variable its parameter binds, the part of the option's
                // value it is, however deep (`calls::pattern_parts`): `[[k],
                // x]`'s `k`, `o[0][0]` (#1900). None where no part is, the
                // closure called.
                let value = param.zip(body).and_then(|(param, body)| {
                    let parts = match &param {
                        None => Vec::new(),
                        Some(param) => crate::calls::pattern_parts(param, &option)?,
                    };
                    body.substitute_names(&|name: &js::Name| parts.iter().find(|(n, _)| *n == name).map(|(_, part)| part.clone()))
                });
                let value = match value {
                    Some(value) => value,
                    // Not `((h) => { .. })(h)`: the closure gets a name first.
                    None if matches!(f.kind, js::ExprKind::Arrow(..)) => {
                        let f = self.spill(Role::Map, f, out);
                        Expr::call(f, vec![option.clone()])
                    }
                    None => Expr::call(f, vec![option.clone()]),
                };
                self.some_where(present, value, mapped)
            }
            // Of a number or text, a handle on the `Option`'s own place: `Some(x)`
            // of one is `x` (ADR 0030), so writing it writes the `Option`.
            Std::OptionIterMut => {
                let item = self.option_of(tys[0].peel_refs()).expect("an `Option` has a `T`");
                let option = arg();
                self.option_items_mut(option, tys[0], item, span, out)?
            }
            Std::OptionIter => {
                let item = self.option_of(tys[0].peel_refs()).expect("an `Option` has a `T`");
                let option = arg();
                self.option_items(option, item, out)
            }
            // An `Option` of an `Option` is the inner one, or its box one
            // level deeper (ADR 0051): `$someValue` takes a level off,
            // `Some(None)` to `None`, and `None` is itself.
            Std::OptionFlatten => self.some_value(arg()),
            // `Some(&x)` is `x`, and its clone is `x`'s. Of a `&mut` whose form
            // is a cell, `Option<&mut i32>`'s, what it holds, its `value`, as
            // `map(|x| *x)` reads it (#1311).
            Std::OptionCloned
                if self
                    .option_of(tys[0])
                    .is_some_and(|r| matches!(*r.kind(), ty::Ref(_, pointee, ty::Mutability::Mut) if !self.mut_ref_form(pointee).read_is_itself())) =>
            {
                let item = generic_args.types().next().expect("`Option<T>` has a `T`");
                let option = arg();
                let option = match &option.kind {
                    js::ExprKind::Var(_) => option,
                    _ => self.spill_subject(Role::Option, option, (true, false), out),
                };
                let present = Expr::presence(option.clone(), true, call.receiver_none);
                let value = match crate::recognition::option_cloned_kind(self.tcx, def_id) == Some(true) {
                    true => self.copy_if_needed(Expr::held(option), item),
                    false => self.clone_value(Expr::held(option), item, span, out)?,
                };
                self.some_where(present, value, item)
            }
            Std::OptionCloned => {
                let item = generic_args.types().next().expect("`Option<T>` has a `T`");
                let value = arg();
                let ty = ty::Ty::new_adt(
                    self.tcx,
                    self.tcx.adt_def(self.tcx.require_lang_item(LangItem::Option, span)),
                    self.tcx.mk_args(&[item.into()]),
                );
                // `copied()`'s, its bits (ADR 0623).
                // `cloned()`'s, `map(T::clone)`'s, each part at that line
                // (#2509).
                match crate::recognition::option_cloned_kind(self.tcx, def_id) == Some(true) {
                    true => self.copy_if_needed(value, ty),
                    false => self.clone_value_given(value, (ty, item), span, out)?,
                }
            }
            _ => return Ok(None),
        }))
    }

    /// The `debug` a `$unwrapOk` or a `$unwrapErr` is given, after its
    /// message: `ty`'s own `Debug`, unless `$debug`, which knows no types,
    /// shows it as Rust does already, an integer, a `bool`, `()` or a string.
    fn typed_debug(&mut self, list: &mut Vec<Expr>, ty: Ty<'tcx>, span: rustc_span::Span) -> R<()> {
        let peeled = ty.peel_refs();
        if peeled.is_integral()
            || peeled.is_bool()
            || peeled.is_unit()
            || peeled.is_str()
            || self.is_lang_adt(peeled, LangItem::String)
        {
            return Ok(());
        }
        let e = self.fresh(Role::E);
        let shown = self.debug_string(Expr::var(&e), ty, span)?;
        if list.len() == 1 {
            list.push(Expr::js_undefined());
        }
        // `stockErrorDebug_fmt` itself, not `(e) => stockErrorDebug_fmt(e)`.
        let debug = match &shown.kind {
            js::ExprKind::Call(callee, args)
                if matches!(callee.kind, js::ExprKind::Var(_))
                    && matches!(args.as_slice(), [arg] if matches!(&arg.kind, js::ExprKind::Var(name) if *name == e)) =>
            {
                (**callee).clone()
            }
            _ => Expr::arrow(vec![e.into()], vec![StmtKind::Return(Some(shown)).at(js::Span::NONE)]),
        };
        list.push(debug);
        Ok(())
    }

    /// The drop a `$unwrapOk` or a `$unwrapErr` is given, after its message
    /// and its `debug`, of the value of type `ty` it panics over, where that
    /// has a destructor: std's `unwrap_failed(msg, &e)` panics while `e` is
    /// a local of `unwrap`'s frame, so it's dropped as the panic unwinds,
    /// once its message is made, caught or not (#1505).
    fn panicked_over_dropped(&mut self, list: &mut Vec<Expr>, ty: Ty<'tcx>, span: rustc_span::Span) -> R<()> {
        let Some(drop) = self.std_drop_function(ty, span)? else {
            return Ok(());
        };
        while list.len() < 3 {
            list.push(Expr::js_undefined());
        }
        list.push(drop);
        Ok(())
    }

    /// `Some` of `items[index]`, or `None` if there's none (ADR 0051).
    pub(crate) fn some_at(&mut self, items: Expr, index: Expr) -> Expr {
        Expr::call(Expr::helper("$someAt"), vec![items, index])
    }

    /// `Some(value)` of what could look like `None` (ADR 0051): `$some(value)`,
    /// or a literal itself where it can't, as `$some(4)` is `4`.
    pub fn some(&self, value: Expr) -> Expr {
        let nullish = matches!(value.kind, js::ExprKind::Undefined | js::ExprKind::Null);
        let literal = matches!(
            value.kind,
            js::ExprKind::Array(..) | js::ExprKind::Object(..) | js::ExprKind::Template(..)
        );
        if (value.is_constant() && !nullish) || literal {
            return value;
        }
        Expr::call(Expr::helper("$some"), vec![value])
    }

    /// An `Option<T>`'s items, as its `iter()` gives them (ADR 0128):
    /// `option == null ? [] : [option]`. What holds an `Option` read
    /// twice there, `const option = someOf(items);`, is a temporary of
    /// MIR's lowering's (`Made::fixed`), read in place where it's read
    /// once, its count's `option == null ? 0 : 1` (#588).
    pub(crate) fn option_items(&mut self, option: Expr, item: Ty<'tcx>, out: &mut Vec<Stmt>) -> Expr {
        let option = if option.reads_same() {
            option
        } else {
            self.held_in_place(Role::Option, option, out)
        };
        let value = if self.boxed_payload(item) {
            self.some_value(option.clone())
        } else {
            option.clone()
        };
        Expr::cond(
            Expr::bin(Op::LooseEq, option, Expr::null()),
            Expr::array(vec![]),
            Expr::array(vec![value]),
        )
    }

    /// The `&mut`s to what's in an `Option`, of its `&mut`, `option`: of a
    /// number or text a handle on its own place, as `Some(x)` of one is `x`
    /// (ADR 0030), so writing it writes the `Option`; of an object, the
    /// object (ADR 0343).
    pub(crate) fn option_items_mut(
        &mut self,
        option: Expr,
        option_ref: Ty<'tcx>,
        item: Ty<'tcx>,
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        if !self.mut_ref_form(item).is_cell() {
            // The `Option` the `&mut` is to, through its cell.
            let (option, _) = self.through_refs(option, option_ref);
            return Ok(self.option_items(option, item, out));
        }
        if self.boxed_payload(item) {
            return Err(self.unsupported(span, "a `&mut` to what's in an `Option` of an `Option`"));
        }
        let (place, cell) = match option.kind {
            js::ExprKind::Handle(place, storage) => (*place.clone(), Expr::stored_handle(*place, storage)),
            // A name, which reads the same each time: itself.
            js::ExprKind::Var(_) => (Expr::held(option.clone()), option),
            _ => {
                let cell = self.spill(Role::Option, option, out);
                (Expr::held(cell.clone()), cell)
            }
        };
        Ok(Expr::cond(
            Expr::bin(Op::LooseEq, place, Expr::null()),
            Expr::array(vec![]),
            Expr::array(vec![cell]),
        ))
    }

    /// What's in an `Option` of a generic `T` (ADR 0051): `$someValue(option)`.
    pub fn some_value(&mut self, option: Expr) -> Expr {
        // What a `Some` just made holds, `$some(x)`'s `x`; and of `t ?
        // $some(x) : undefined`, a `then`'s, `flatten()` say, `t ? x :
        // undefined`, as `None` is `undefined` either way (ADR 0647).
        let made = |e: &Expr| e.helper_call_of("$some").and_then(|some| some.arg("x")).cloned();
        if let Some(x) = made(&option) {
            return x;
        }
        // A map's value it holds, `$someGet(map, key)`'s, flattened: the
        // map's own `get`, `map.get(key)`, its `undefined` where the key
        // isn't there, and what's there, `None`'s `null` too, as it is
        // (ADR 0950).
        if let Some(get) = option.helper_call_of("$someGet")
            && let (Some(map), Some(key)) = (get.arg("map"), get.arg("key"))
        {
            return Expr::call(Expr::member(map.clone(), "get"), vec![key.clone()]);
        }
        // An optional call's, `$someDefined(hop.closest?.(selector))`,
        // flattened: the call itself, its `undefined` and its `null` a
        // `None` alike (ADR 0950, amended, #1859).
        if let Some(called) = option
            .helper_call_of("$someDefined")
            .and_then(|defined| defined.arg("value"))
        {
            return called.clone();
        }
        if let Some((test, then, _)) = option.some_where_parts()
            && let Some(x) = made(then)
        {
            return Expr::cond(test.clone(), x, Expr::js_undefined());
        }
        Expr::call(Expr::helper("$someValue"), vec![option])
    }
}

/// What `$someValue(option)` reads, of an `Option` of a generic `T`.
pub fn some_value_of(e: &Expr) -> Option<&Expr> {
    e.helper_call_of("$someValue")?.arg("x")
}

/// Of `$unwrap(option)` or `$unwrap(option, "message")`, an `unwrap()`'s
/// or an `expect(..)`'s of a `Some` that's its value: the test that it
/// panics, `option == null`, as `$unwrap`'s is, the option, its value
/// where it doesn't, and the panic it throws where it does.
pub fn unwrap_tested(e: &Expr) -> Option<(Expr, &Expr, Expr)> {
    let unwrap = e.helper_call_of("$unwrap")?;
    let (option, at) = (unwrap.arg("value")?, unwrap.arg("raisedAt")?);
    // `unwrap()`'s payload is a `&str`, `panic("..")`'s; `expect(msg)`'s a
    // `String`, std's `expect_failed` showing it (ADR 0660, amended).
    // Each raised where its `unwrap()` is, `at` (#2292).
    let (message, payload) = match unwrap.arg("message") {
        None => (
            Expr::str("called `Option::unwrap()` on a `None` value"),
            js::Payload::Str,
        ),
        Some(message) if matches!(message.kind, js::ExprKind::Str(_)) => (message.clone(), js::Payload::String),
        Some(_) => return None,
    };
    let js::ExprKind::RaisedAt(at) = &at.kind else {
        return None;
    };
    let test = Expr::bin(Op::LooseEq, option.clone(), Expr::null());
    Some((
        test,
        option,
        Expr::raised_at((**at).clone(), || Expr::panic(message, payload)),
    ))
}

/// The field of the box of a `Some` that looks like `None` (ADR 0051),
/// `{ $someNone: 0 }`, how deep a `None` it holds, as the runtime's `$some`
/// makes it, and `@rust-js/std`'s declaration of it says (#842).
pub(crate) const SOME_NONE: &str = "$someNone";

/// `Some` of a constant, as `$some` makes it (ADR 0051): itself, or a box
/// where it looks like `None`, `{ $someNone: 0 }`, one deeper for a box.
pub(crate) fn some_literal(inner: Expr) -> Expr {
    let depth = match &inner.kind {
        js::ExprKind::Undefined | js::ExprKind::Null => 0,
        js::ExprKind::Object(props, ..) => match props.as_slice() {
            [Prop::Field(name, depth)] if name == SOME_NONE => match depth.as_int() {
                Some(n) => n + 1,
                None => return inner,
            },
            _ => return inner,
        },
        _ => return inner,
    };
    Expr::object(vec![Prop::Field(SOME_NONE.into(), Expr::int(depth))])
}

/// Is `value` the box of a `Some` that looks like `None` (ADR 0051), not
/// what's in one: `value.$someNone !== undefined`.
pub(crate) fn is_some_box(value: Expr) -> Expr {
    Expr::bin(Op::Ne, Expr::member(value, SOME_NONE), Expr::js_undefined())
}

/// `m ? m : d`, of an option `e` in a `const m` read only there, is
/// `e ?? d`; `m ? m[1] : d`, of a part never `null` or `undefined`, is
/// `e?.[1] ?? d`, which end where `e` is `None` and give `d` (ADR 0309).
/// Its test is whether `m` is there, `m != null`.
pub(crate) fn nullish_or(
    m: &js::Name,
    option: &Expr,
    test: &Expr,
    yes: &Expr,
    no: &Expr,
    part_never_nullish: bool,
) -> Option<Expr> {
    let tested = match &test.kind {
        // A strict test of being set, `x !== undefined` or `x !== null`
        // (`Op::NoneNe`), folds as a loose one does: it's made only of a read
        // whose `None` is only that one, whose payload is unboxed only where
        // it can't look like `None` (`boxed_payload`), so `x` is never the
        // other, JS's `null` where it's `undefined`'s or `undefined` where
        // it's `null`'s, and `?.` and `??` hold of it alike (#2112 C S5).
        js::ExprKind::Binary(op, tested, null)
            if op.tests_set() == Some(true) && matches!(null.kind, js::ExprKind::Null) =>
        {
            tested
        }
        _ => return None,
    };
    if !matches!(&tested.kind, js::ExprKind::Var(v) if v == m) || no.mentions_name(m) {
        return None;
    }
    let value = match &yes.kind {
        js::ExprKind::Var(v) if v == m => option.clone(),
        _ if part_never_nullish => optional_part(yes, m, option)?,
        _ => return None,
    };
    Some(match no.kind {
        js::ExprKind::Undefined => value,
        _ => Expr::bin(Op::Coalesce, value, no.clone()),
    })
}

/// `part`, a member or index chain of `m`, `m.a[1]`, as one of `option` that
/// ends where it's `None`: `option?.a[1]`.
fn optional_part(part: &Expr, m: &js::Name, option: &Expr) -> Option<Expr> {
    let is_m = |of: &Expr| matches!(&of.kind, js::ExprKind::Var(v) if v == m);
    match &part.kind {
        js::ExprKind::Member(of, field) if is_m(of) => Some(Expr::optional_member(option.clone(), field.clone())),
        js::ExprKind::Index(of, index) if is_m(of) && !index.mentions_name(m) => {
            Some(Expr::optional_index(option.clone(), (**index).clone()))
        }
        js::ExprKind::Member(of, field) => Some(Expr::member(optional_part(of, m, option)?, field.clone())),
        js::ExprKind::Index(of, index) if !index.mentions_name(m) => {
            Some(Expr::index(optional_part(of, m, option)?, (**index).clone()))
        }
        _ => None,
    }
}

/// `body`, a chain of properties, keys and method calls of `param`,
/// `param.a.b`, `param[key]` or `param.item(0)`, as one of `option` that
/// ends where it's `None`, reading it once: `option?.a.b`, `option?.[key]`,
/// `option?.item(0)`. A call's arguments
/// don't read `param`, and run only where it's there, as the closure did.
/// Not of a test or an operator's value, `(t ? a : b)?.f()`, which reads
/// better held, `const s = t ? a : b; s?.f()`.
pub(crate) fn optional_chain(option: &Expr, body: &Expr, param: &js::Name) -> Option<Expr> {
    if option.is_conditional() || matches!(option.kind, js::ExprKind::Binary(..)) {
        return None;
    }
    match &body.kind {
        js::ExprKind::Member(of, field) => match &of.kind {
            js::ExprKind::Var(name) if name == param => Some(Expr::optional_member(option.clone(), field.clone())),
            _ => Some(Expr::member(optional_chain(option, of, param)?, field.clone())),
        },
        // `param[key]`, `option?.[key]`: its key read only where it's there,
        // as the closure did, `$peek(it)?.[0]` (#1908).
        js::ExprKind::Index(of, key) if !key.mentions_name(param) => match &of.kind {
            js::ExprKind::Var(name) if name == param => Some(Expr::optional_index(option.clone(), (**key).clone())),
            _ => Some(Expr::index(optional_chain(option, of, param)?, (**key).clone())),
        },
        js::ExprKind::Call(callee, args) if !args.iter().any(|arg| arg.mentions_name(param)) => {
            Some(Expr::call(optional_chain(option, callee, param)?, args.clone()))
        }
        _ => None,
    }
}

/// A `filter`'s `Option`, `x != null && keep ? x : undefined` of a
/// variable `x`: its test, which holds only where `x` isn't `None`, and
/// `x`. What takes the `Option` next takes them in place of a `const` of
/// it: `filter(..).unwrap_or(d)` is `x != null && keep ? x : d`. A
/// conditional of another `Option`, `c ? maybe() : undefined`, isn't one:
/// its `maybe()` may be `None`.
pub(crate) fn filtered(option: &Expr) -> Option<(Expr, Expr)> {
    // A `filter` by its truth's, `x || undefined` (ADR 0635): `x`, where
    // `!!x`, a `bool`, as what's skipped where it's `false` reads it.
    if let js::ExprKind::Binary(Op::Or, value, none) = &option.kind
        && let (js::ExprKind::Var(_), js::ExprKind::Undefined) = (&value.kind, &none.kind)
    {
        let truth = Expr::unary(js::UnaryOp::Not, Expr::unary(js::UnaryOp::Not, (**value).clone()));
        return Some((truth, (**value).clone()));
    }
    let js::ExprKind::Cond(test, value, none) = &option.kind else {
        return None;
    };
    let (js::ExprKind::Var(name), js::ExprKind::Undefined) = (&value.kind, &none.kind) else {
        return None;
    };
    let present = match &test.kind {
        js::ExprKind::Binary(Op::And, first, _) => first,
        _ => test,
    };
    // `x != null`, which holds only where it isn't. Text's filter by its
    // truth is `x || undefined`, above (ADR 0635).
    let tested = match &present.kind {
        // A strict test of being set, `x !== undefined` or `x !== null`
        // (`Op::NoneNe`), folds as a loose one does: it's made only of a read
        // whose `None` is only that one, whose payload is unboxed only where
        // it can't look like `None` (`boxed_payload`), so `x` is never the
        // other, JS's `null` where it's `undefined`'s or `undefined` where
        // it's `null`'s, and `?.` and `??` hold of it alike (#2112 C S5).
        js::ExprKind::Binary(op, tested, null)
            if op.tests_set() == Some(true) && matches!(null.kind, js::ExprKind::Null) =>
        {
            tested
        }
        _ => return None,
    };
    let tests_it = matches!(&tested.kind, js::ExprKind::Var(v) if v == name);
    tests_it.then(|| ((**test).clone(), (**value).clone()))
}

/// What `option`'s fallback gives, `unwrap_or`'s, `or`'s and the rest's,
/// where it's `None`: `option ?? fallback`; of a `filter`'s, its test and
/// value in place of a `const` of it, `x != null && keep ? x : d`
/// (`filtered`). A `Some` not boxed, or one of the same box.
/// And of a `map`'s, `x != null ? `\n  ${x}` : undefined`, of a value
/// that's never `null` nor `undefined`, a literal's, the test's: `x != null
/// ? `\n  ${x}` : ""`, React's constructClassInstance's (ADR 0647,
/// amended).
pub(crate) fn or_fallback(option: Expr, fallback: Expr) -> Expr {
    if let Some((test, value, _)) = option.some_where_parts()
        && matches!(
            value.kind,
            js::ExprKind::Template(..)
                | js::ExprKind::Str(_)
                | js::ExprKind::Num(_)
                | js::ExprKind::Bool(_)
                | js::ExprKind::Object(..)
                | js::ExprKind::Array(..)
        )
    {
        return Expr::cond(test.clone(), value.clone(), fallback);
    }
    match filtered(&option) {
        Some((kept, value)) => Expr::cond(kept, value, fallback),
        None => Expr::bin(Op::Coalesce, option, fallback),
    }
}

/// An `Option`'s methods that write its place (ADR 0326).
#[derive(Clone, Copy, PartialEq)]
pub enum OptionPlaceOp {
    /// `get_or_insert(v)`, `get_or_insert_with(f)` and
    /// `get_or_insert_default()`: what it holds, made where it holds none.
    GetOrInsert,
    GetOrInsertWith,
    GetOrInsertDefault,
    Insert,
    TakeIf,
}

impl<'a, 'tcx> FnCx<'a, 'tcx> {
    /// An `Option`'s method that writes its place, of the place, a variable
    /// or a field, its item's type and what's given, of types `given_tys`.
    #[allow(clippy::too_many_arguments)]
    pub fn option_place_values(
        &mut self,
        op: OptionPlaceOp,
        place: Expr,
        item: Ty<'tcx>,
        (given, given_tys): (Vec<Expr>, &[Ty<'tcx>]),
        span: Span,
        out: &mut Vec<Stmt>,
    ) -> R<Expr> {
        // `get_or_insert_with`'s function, left unrun where it holds one, is
        // dropped there, as std drops it (ADR 0469).
        if op == OptionPlaceOp::GetOrInsertWith
            && let [f_ty] = given_tys
            && self.drops_unrun(*f_ty)
        {
            let js_span = self.js_span(span);
            let f = given.into_iter().next().expect("its function");
            let f = match f.kind {
                js::ExprKind::Var(_) => f,
                _ => self.spill(Role::F, f, out),
            };
            let mut dropped = Vec::new();
            self.drop_value(f.clone(), *f_ty, span, &mut dropped)?;
            let made = self.inserted(apply(f, Vec::new()), item);
            let assign = StmtKind::Assign(place.clone(), made).at(js_span);
            let absent = Expr::bin(Op::LooseEq, place.clone(), Expr::null());
            out.push(StmtKind::If(absent, vec![assign], Some(dropped)).at(js_span));
            self.record_inserted(&place, item, span, out)?;
            return Ok(self.option_place_through(place, item));
        }
        let mut given = given.into_iter();
        let js_span = self.js_span(span);
        let through = self.option_place_through(place.clone(), item);
        let value = match op {
            OptionPlaceOp::GetOrInsert | OptionPlaceOp::Insert => given.next().expect("its value"),
            OptionPlaceOp::GetOrInsertWith => apply(given.next().expect("its function"), Vec::new()),
            OptionPlaceOp::GetOrInsertDefault => self.default_value(item, span)?,
            // What it holds, taken where `p` of a `&mut` to it holds.
            OptionPlaceOp::TakeIf => {
                let taken = self.fresh(Role::Taken);
                let holds = apply(given.next().expect("its predicate"), vec![through]);
                let present = Expr::bin(Op::LooseNe, place.clone(), Expr::null());
                let take = vec![
                    StmtKind::Assign(Expr::var(&taken), place.clone()).at(js_span),
                    StmtKind::Assign(place, Expr::js_undefined()).at(js_span),
                ];
                out.push(StmtKind::Let(taken.clone(), None).at(js_span));
                out.push(StmtKind::If(Expr::bin(Op::And, present, holds), take, None).at(js_span));
                return Ok(Expr::var(&taken));
            }
        };
        // Of a value with a destructor, the one it doesn't keep dropped,
        // `insert`'s old one, or `get_or_insert`'s given one where it holds
        // one (ADR 0098).
        let dropped = match op {
            OptionPlaceOp::Insert => {
                let old = match self.boxed_payload(item) {
                    true => self.some_value(place.clone()),
                    false => place.clone(),
                };
                self.std_drop_call(item, old, span)?
            }
            OptionPlaceOp::GetOrInsert => self.std_drop_call(item, value.clone(), span)?,
            _ => None,
        };
        let dropped = dropped.map(|call| vec![StmtKind::Expr(call).at(js_span)]);
        // `insert`'s value made first, as Rust evaluates the argument before
        // the call drops the old one, `const value = made(5);`: what makes
        // it may print, panic or read what the drop changes (#765).
        let value = match (op, &dropped) {
            (OptionPlaceOp::Insert, Some(_)) if !value.reads_same() => self.spill(Role::Value, value, out),
            _ => value,
        };
        let present = Expr::bin(Op::LooseNe, place.clone(), Expr::null());
        // Of what reads the same, or the value named above: `$some(value)`
        // never throws.
        let inserted = self.inserted(value, item);
        let inserted = match (op, &dropped) {
            (OptionPlaceOp::Insert, Some(_)) => inserted.never_throws(),
            _ => inserted,
        };
        // A `Some`'s held form is never `undefined`, which a handle's place,
        // learned later, stores as it is (#2112 S4b).
        let assign = Stmt::written(StmtKind::Assign(place.clone(), inserted), js_span, js::Undefined::Never);
        match (op, dropped) {
            // `*o = Some(value)`'s drop in place of the old one, which writes
            // `value` as that drop unwinds too, so `value` is what's dropped
            // with the place, not the old one again (#904).
            (OptionPlaceOp::Insert, Some(dropped)) if self.drop_may_panic(item) => {
                let old_dropped = vec![StmtKind::If(present, dropped, None).at(js_span)];
                out.extend(crate::drops::dropped_after(
                    old_dropped,
                    vec![assign],
                    js_span,
                    &mut self.catch_names(),
                ));
            }
            (OptionPlaceOp::Insert, Some(dropped)) => {
                out.push(StmtKind::If(present, dropped, None).at(js_span));
                out.push(assign);
            }
            (OptionPlaceOp::Insert, None) => out.push(assign),
            (_, otherwise) => {
                let absent = Expr::bin(Op::LooseEq, place.clone(), Expr::null());
                out.push(StmtKind::If(absent, vec![assign], otherwise).at(js_span));
            }
        }
        // Where what it lends is stored, the payload just written (#1114).
        self.record_inserted(&place, item, span, out)?;
        Ok(through)
    }

    /// `value`, an `item`, as the `Some` an `insert` or a `get_or_insert`
    /// writes to its place holds it (`held_in_option`): of what's never
    /// boxed, the value itself, never `undefined`, which its write says
    /// (`Stmt::written`), `thenableState ??= createThenableState()` (#541).
    fn inserted(&mut self, value: Expr, item: Ty<'tcx>) -> Expr {
        match self.boxed_payload(item) {
            true => self.some(value),
            false => value,
        }
    }

    /// `value`, an `item`, as an `Option` of it holds it: boxed where it may
    /// look like `None`, `$some(value)` (ADRs 0051, 0486).
    pub(crate) fn held_in_option(&mut self, value: Expr, item: Ty<'tcx>) -> Expr {
        match self.boxed_payload(item) {
            true => self.some(value),
            false => value,
        }
    }

    /// A `&mut` to what an `Option`'s place, `place`, holds, an `item`: a
    /// handle on a number's or text's place (ADR 0030), an object itself,
    /// and of what's boxed where it may look like `None`, a handle that
    /// reads and writes through its box, `$someMut` (ADRs 0051, 0486). What
    /// a `&mut` to is no cell, a generic iterator, the JS iterator it steps
    /// (ADR 0071), is that, read through its box, `$someValue`, as a
    /// pattern binds it (ADR 0921).
    fn option_place_through(&mut self, place: Expr, item: Ty<'tcx>) -> Expr {
        match (self.boxed_payload(item), self.mut_ref_form(item).is_cell()) {
            (true, true) => Expr::call_helper("$someMut", vec![self.handle_on(place)]),
            (true, false) => self.some_value(place),
            (false, true) => self.handle_on(place),
            (false, false) => place,
        }
    }
}
