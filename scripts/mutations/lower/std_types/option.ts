// Mutations of crates/rust-js-lower/src/std_types/option.rs (ADR 0093).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "inserted-answer-unsaid",
    breaks: "an `insert`'s or `get_or_insert`'s `Some` through a handle is stored `?? null`, `thenableState ??= createThenableState() ?? null` (#2112 S4b)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        let assign = Stmt::written(StmtKind::Assign(place.clone(), inserted), js_span, js::Undefined::Never);\n",
    replace: "        let assign = Stmt::written(StmtKind::Assign(place.clone(), inserted), js_span, js::Undefined::ByForm);\n",
    tests: ["test/lowering-nullable.test.ts", "test/lowering-nullable-reads.test.ts", "test/lowering-nullable-borrows.test.ts", "test/lowering-module-variables.test.ts", "test/lowering-nullable-tests.test.ts"],
  },
  {
    name: "untagged-variant-boxed-not-itself",
    breaks: "a map by an untagged variant of a payload that never looks like `None`, into a boxed `Option`, isn't the option itself to MIR, so it's stored `root ?? null`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        itself && !self.boxed_payload(from) && (unboxed || !self.boxed_payload(to))\n",
    replace: "        let _ = unboxed;\n        itself && !self.boxed_payload(from) && !self.boxed_payload(to)\n",
    tests: ["test/lowering-nullable-combinators.test.ts", "-t", "a map by an untagged enum's variant"],
  },
  {
    name: "or-fallback-some-where-coalesced",
    breaks: "an `unwrap_or` of a `SomeWhere` is `(t ? v : undefined) ?? d`, not `t ? v : d`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "    if let Some((test, value, _)) = option.some_where_parts()\n",
    replace: "    if let Some((test, value, _)) = option.some_where_parts().filter(|(_, _, there)| !there)\n",
    tests: ["test/lowering-option-truth.test.ts", "-t", "its test's choice"],
  },
  {
    name: "some-value-some-where-boxed",
    breaks: "a `flatten` of a `SomeWhere` of a box is `$someValue(t ? $some(x) : undefined)`, not `t ? x : undefined`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        if let Some((test, then, _)) = option.some_where_parts()\n",
    replace: "        if let Some((test, then, _)) = option.some_where_parts().filter(|(_, _, there)| !there)\n",
    tests: ["test/corpus.test.ts", "-t", "^nullable_local_read_tested.rs$"],
    snapshots: true,
  },
  {
    name: "map-by-untagged-variant-unfollowed",
    breaks: "`opt.map(Reason::Root)` of an untagged enum's variant isn't the option itself, so a nullable field stores `root ?? null`, left for tidy to guess, React's `chunk.reason = arrayRoot` (#1933 step 4 (E))",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    || self.constructs_payload(function, args)\n",
    replace: "",
    tests: ["test/lowering-nullable-combinators.test.ts", "-t", "untagged enum's variant"],
  },
  {
    name: "getter-unwrap-checked",
    breaks:
      "a getter's function unwrapped where it's called keeps `$unwrap`, `$unwrap(console.createTask).bind(console, ..)`, where the user chose the read (rd519, ADR 1066)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if unwrap.is_some_and(|id| self.frame.facts.getter_unwraps.contains(&id))\n",
    replace: "                if unwrap.is_some_and(|id| self.frame.facts.getter_unwraps.contains(&id)) && false\n",
    tests: ["test/js-globals.test.ts", "-t", "a getter's function unwrapped where it's called"],
  },
  {
    name: "option-slot-iterator-a-handle",
    breaks:
      "`slot.get_or_insert_with(f).next()` of a generic iterator steps a handle, `$someMut(..)`, not the iterator: `None` where Rust gives `Some(4)`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            (true, false) => self.some_value(place),",
    replace:
      '            (true, false) => Expr::call_helper("$someMut", vec![self.handle_on(place)]),',
    tests: ["test/corpus.test.ts", "-t", "option_slot_iterators"],
  },
  {
    name: "option-slot-number-not-a-handle",
    breaks:
      "`*slot.get_or_insert_with(T::default) += by` of a generic `T` writes a copy, not the `Option`'s place",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: '            (true, true) => Expr::call_helper("$someMut", vec![self.handle_on(place)]),',
    replace: "            (true, true) => self.some_value(place),",
    tests: ["test/corpus.test.ts", "-t", "option_slot_iterators"],
  },
  {
    name: "flatten-unboxed",
    breaks: "`Some(None).flatten()` is the box `Some(None)` is, not `None`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            Std::OptionFlatten => self.some_value(arg()),",
    replace: "            Std::OptionFlatten => arg(),",
    tests: ["test/corpus.test.ts", "-t", "nested_options"],
  },
  {
    name: "some-literal-boxed",
    breaks:
      "`Some(Some(4))` is `$some(4)`: right, but not the JS a person writes",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        if (value.is_constant() && !nullish) || literal {",
    replace:
      "        if false && ((value.is_constant() && !nullish) || literal) {",
    tests: ["test/corpus.test.ts", "-t", "nested_options"],
    snapshots: true,
  },
  {
    name: "some-undefined-folded",
    breaks:
      "`Some(None)` is `undefined`, folded as a literal, and reads as `None`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        if (value.is_constant() && !nullish) || literal {",
    replace: "        if value.is_constant() || literal {",
    tests: ["test/corpus.test.ts", "-t", "nested_options"],
  },
  {
    name: "unwrap-untyped-debug",
    breaks:
      '`unwrap()` of an `Err` of an enum shows `{ TAG: "Missing", .. }`, not `Missing { .. }`',
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        let peeled = ty.peel_refs();\n        if peeled.is_integral()",
    replace:
      "        let peeled = ty.peel_refs();\n        if true || peeled.is_integral()",
    tests: ["test/corpus.test.ts", "-t", "unwrap_typed_debug"],
  },
  {
    name: "unwrap-debug-wrapped",
    breaks:
      "`unwrap()`'s debug is `(e) => stockErrorDebug_fmt(e)`, not the function itself",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if matches!(callee.kind, js::ExprKind::Var(_))",
    replace:
      "                if false && matches!(callee.kind, js::ExprKind::Var(_))",
    tests: ["test/corpus.test.ts", "-t", "unwrap_typed_debug"],
    snapshots: true,
  },
  {
    name: "filter-truth-map-unfused",
    breaks:
      "`a.filter(|s| js::truthy(Some(*s))).map(f)` keeps `a || undefined` in a `const option`, not `a ? f(a) : undefined`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        return Some((truth, (**value).clone()));\n",
    replace: "        return None;\n",
    tests: [
      "test/lowering-option-fallbacks.test.ts",
      "-t",
      "filter by truth then a fallback",
    ],
  },
  {
    name: "filter-truth-map-chained",
    breaks:
      '`a.filter(|s| js::truthy(Some(*s))).map(|s| s.to_uppercase())` is `a?.toUpperCase()`, its test read as `a`\'s presence, `a != null`, which gives `""` of an empty string',
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    Some((kept, value)) => (value, kept),\n",
    replace:
      "                    Some((kept, value)) => (value.clone(), js::Expr::presence(value, true, None)),\n",
    tests: [
      "test/lowering-option-fallbacks.test.ts",
      "-t",
      "filter by truth then a fallback",
    ],
  },
  {
    name: "filter-map-unfused",
    breaks:
      "`excerpt.filter(..).map(..)` keeps the filter's `Option` in a `const`, which pulls what JSX reads before it out of the JSX",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    false => filtered(&option),\n",
    replace: "                    false => None,\n",
    tests: ["test/jsx-children.test.ts", "-t", "filtered child, in place"],
  },
  {
    name: "filter-unwrap-or-unfused",
    breaks:
      "`n.filter(|n| *n > 0).unwrap_or(1)` is `(n != null && n > 0 ? n : undefined) ?? 1`, not `n != null && n > 0 ? n : 1`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "    match filtered(&option) {\n        Some((kept, value)) => Expr::cond(kept, value, fallback),\n",
    replace:
      "    match None::<(Expr, Expr)> {\n        Some((kept, value)) => Expr::cond(kept, value, fallback),\n",
    tests: ["test/jsx-children.test.ts", "-t", "filtered child, in place"],
  },
  {
    name: "own-name-map-called",
    breaks:
      "an option mapped by a function giving each variant its own name, `section.map(Section::as_str)`, is a conditional of a call, not `section`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    || self.gives_its_argument(self.callee(function, args).0)\n",
    replace: "                    || false && self.gives_its_argument(self.callee(function, args).0)\n",
    tests: ["test/lowering-structs-enums.test.ts", "-t", "enum's own names"],
  },
  {
    name: "getter-option-chain-spilled",
    breaks:
      "`first_element_child(p).map(|c| id(c))` is `const child = ..; child?.id`, not `p.firstElementChild?.id`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                            && let Some(chain) = optional_chain(&option, b, p)\n",
    replace:
      "                            && let Some(chain) = optional_chain(&option, b, p).filter(|_| false)\n",
    tests: [
      "test/lowering-optional-chains.test.ts",
      "-t",
      "mapped to a property is an optional chain",
    ],
  },
  {
    name: "unwrap-unchecked-unboxed",
    breaks:
      "`unwrap_unchecked()` of an `Option<Option<T>>` is the box, so `Some(None)` unwrapped is `{ ... }`, not `undefined`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                let value = arg();\n                if self.boxed_payload(generic_args.type_at(0)) {\n                    self.some_value(value)",
    replace:
      "                let value = arg();\n                if false {\n                    self.some_value(value)",
    tests: [
      "test/lowering-options.test.ts",
      "-t",
      "unwrap_unchecked is the value",
    ],
  },
  {
    name: "nullish-part-kept",
    breaks:
      "a part of an option or a default is `m ? m[1] : d` of a `const m`, not `e?.[1] ?? d`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        _ if part_never_nullish => optional_part(yes, m, option)?,\n",
    replace: "",
    tests: ["test/lowering-branches.test.ts", "-t", "only gives a value"],
  },
  {
    name: "get-or-insert-overwrites",
    breaks: "`get_or_insert` replaces what's there",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                out.push(StmtKind::If(absent, vec![assign], otherwise).at(js_span));\n",
    replace:
      "                let _ = (absent, otherwise);\n                out.push(assign);\n",
    tests: ["test/corpus.test.ts", "-t", "option_result_methods"],
  },
  {
    name: "take-if-unasked",
    breaks: "`take_if` takes without asking its predicate",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                out.push(StmtKind::If(Expr::bin(Op::And, present, holds), take, None).at(js_span));\n",
    replace:
      "                out.push(StmtKind::If(present, take, None).at(js_span));\n",
    tests: ["test/corpus.test.ts", "-t", "option_result_methods"],
  },
  {
    name: "option-place-no-handle",
    breaks: "`*o.get_or_insert(0) += 1` writes a number's field",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            (false, true) => self.handle_on(place),",
    replace: "            (false, true) => place,",
    tests: ["test/corpus.test.ts", "-t", "option_result_methods"],
  },
  {
    name: "ok-of-err-undropped",
    breaks: "`ok()` of an `Err` with a destructor leaves it undropped",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            Std::ResultOk | Std::ResultOr if self.drops(generic_args.type_at(1)) != Drops::Nothing => {",
    replace: "            Std::ResultOk | Std::ResultOr if false => {",
    tests: ["test/corpus.test.ts", "-t", "combinators_owned_drops"],
  },
  {
    name: "option-items-mut-copied",
    breaks:
      "`iter_mut()` of an `Option` of a number gives the number, not a handle on it",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            Expr::array(vec![cell]),\n",
    replace: '            Expr::array(vec![Expr::member(cell, "value")]),\n',
    tests: ["test/corpus.test.ts", "-t", "option_result_mut"],
  },
  {
    name: "option-items-mut-object-cell",
    breaks: "`iter_mut()` of an `Option` of an object gives its cell",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            let (option, _) = self.through_refs(option, option_ref);\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "option_result_mut"],
  },
  {
    name: "option-identity-map",
    breaks:
      "`env.map(String::as_str)` is `env != null ? env : undefined`, not `env`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if f.is_identity() {\n                    return Ok(Some(option));\n                }\n",
    replace: "",
    tests: [
      "test/lowering-iterators.test.ts",
      "-t",
      "gives the value itself is none",
    ],
  },
  {
    name: "option-insert-drops-none",
    breaks:
      "`insert` into an `Option` of a value with a destructor drops none of the old one",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                self.std_drop_call(item, old, span)?\n",
    replace: "                let _ = old;\n                None\n",
    tests: ["test/corpus.test.ts", "-t", "^option_destructors.rs$"],
  },
  {
    name: "option-get-or-insert-keeps-given",
    breaks:
      "`get_or_insert` of an `Option` that holds one drops none of the one it's given",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            OptionPlaceOp::GetOrInsert => self.std_drop_call(item, value.clone(), span)?,\n",
    replace: "            OptionPlaceOp::GetOrInsert => None,\n",
    tests: ["test/corpus.test.ts", "-t", "^option_destructors.rs$"],
  },
  {
    name: "option-from-unboxed",
    breaks: "`Option::from(None)`, a `Some(None)`, reads as `None`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            Std::OptionFrom if boxed => self.some(arg()),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^std_conversions.rs$"],
  },
  {
    name: "made-ok-unwrap-or-tested",
    breaks:
      "`unwrap_or(d)` of an `Ok` just made tests it, where `unwrap()` of one is its value",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if let Some(d) = &fallback\n",
    replace:
      "                if let Some(d) = &fallback\n                    && false\n",
    tests: ["test/corpus.test.ts", "-t", "^poison_error.rs$"],
    snapshots: true,
  },
  {
    name: "option-items-name-spilled",
    breaks:
      "a `&mut Option`'s items, of a name, name it again, `const option = cell`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            js::ExprKind::Var(_) => (Expr::held(option.clone()), option),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^into_iter_of_ref_param.rs$"],
    snapshots: true,
  },
  {
    name: "get-or-insert-with-unrun-kept",
    breaks:
      "`get_or_insert_with` of a `Some` leaves its function, and what it holds, undropped",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            out.push(StmtKind::If(absent, vec![assign], Some(dropped)).at(js_span));\n",
    replace:
      "            out.push(StmtKind::If(absent, vec![assign], None).at(js_span));\n",
    tests: ["test/corpus.test.ts", "-t", "^unrun_function_drops.rs$"],
  },
  {
    name: "option-place-unboxed",
    breaks:
      "`get_or_insert(None)` of an `Option<Option<T>>` leaves it `None`, its value held unboxed",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "    fn inserted(&mut self, value: Expr, item: Ty<'tcx>) -> Expr {\n        match self.boxed_payload(item) {\n            true => self.some(value),\n",
    replace: "    fn inserted(&mut self, value: Expr, item: Ty<'tcx>) -> Expr {\n        match self.boxed_payload(item) {\n            true => value,\n",
    tests: ["test/corpus.test.ts", "-t", "^boxed_option_places.rs$"],
  },
  {
    name: "option-place-through-box",
    breaks:
      "`*o.get_or_insert(..) = None` of an `Option<Option<T>>` writes the outer `Option` `None`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: '            (true, true) => Expr::call_helper("$someMut", vec![self.handle_on(place)]),',
    replace: "            (true, true) => Expr::handle(place),",
    tests: ["test/corpus.test.ts", "-t", "^boxed_option_places.rs$"],
  },
  {
    name: "result-unwrap-or-err-undropped",
    breaks: "`Err(e).unwrap_or(d)` of a `Result` leaves `e` undropped",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            Std::ResultOk | Std::ResultOr if self.drops(generic_args.type_at(1)) != Drops::Nothing => {",
    replace:
      "            Std::ResultOk if self.drops(generic_args.type_at(1)) != Drops::Nothing => {",
    tests: ["test/corpus.test.ts", "-t", "^unused_value_drops.rs$"],
  },
  {
    name: "unwrap-of-throwing-call-caught",
    breaks:
      "`json::parse(text).unwrap()` is `$unwrapOk($try(() => JSON.parse(text)))`, not the call, whose throw goes on as JS threw it",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    && let Some(call) = result.uncaught()\n",
    replace:
      "                    && let Some(call) = result.uncaught().filter(|_| false)\n",
    tests: ["test/throwing-calls.test.ts", "-t", "unwrap of a throwing JS call"],
  },
  {
    name: "expect-of-throwing-call-unsaid",
    breaks:
      '`.expect("valid JSON")` of a throwing call is the call, its message dropped',
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if let [result] = list.as_slice()\n",
    replace: "                if let [result, ..] = list.as_slice()\n",
    tests: ["test/throwing-calls.test.ts", "-t", "unwrap of a throwing JS call"],
  },
  {
    name: "flatten-of-then-boxed",
    breaks:
      "`c.then(|| o).flatten()` is `$someValue(c ? $some(o) : undefined)`, not `c ? o : undefined`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            && let Some(x) = made(then)\n",
    replace: "            && let Some(x) = made(then).filter(|_| false)\n",
    tests: ["test/lowering-option-fallbacks.test.ts", "-t", "React's typeName"],
  },
  {
    name: "map-some-undefined",
    breaks:
      "a `map`'s `Some` isn't known never `undefined`, so a nullable field given it is `(c ? c(..) : undefined) ?? null`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        match Expr::some_where(present.clone(), value) {\n",
    replace: "        match Expr::cond(present.clone(), value, Expr::js_undefined()) {\n",
    tests: [
      "test/lowering-nullable.test.ts",
      "-t",
      "what's never undefined as it is",
    ],
  },
  {
    name: "unwrap-tested-message-late",
    breaks:
      "an `expect` whose message is a variable's is its test too, the message read after the drops, which changed it: `changed` where Rust's is `no impl`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        Some(message) if matches!(message.kind, js::ExprKind::Str(_)) => (message.clone(), js::Payload::String),\n",
    replace: "        Some(message) => (message.clone(), js::Payload::String),\n",
    tests: ["test/corpus.test.ts", "-t", "^unwrap_dropping.rs$"],
  },
  {
    name: "map-get-flatten-boxed",
    breaks:
      "React's `cache.data.get(resourceType)` flattened is `$someValue($someGet(data, key))` (ADR 0950)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        if let Some(get) = option.helper_call_of(\"$someGet\")\n",
    replace: "        if let Some(get) = option.helper_call_of(\"$someGet\").filter(|_| false)\n",
    tests: ["test/lowering-collections.test.ts", "-t", "get flattened"],
  },
  {
    name: "map-fallback-coalesced",
    breaks:
      'React\'s `foundWillMountName != null ? `\\n  ${..}` : ""` is `(.. ? .. : undefined) ?? ""`, a map\'s literal and its fallback two steps (ADR 0348, amended)',
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        return Expr::cond(test.clone(), value.clone(), fallback);\n",
    replace: "        return Expr::bin(Op::Coalesce, option, fallback);\n",
    tests: ["test/lowering-option-truth.test.ts", "-t", "map of a literal"],
  },
  {
    name: "this-binding-map-not-itself",
    breaks:
      "a map by a binding that's its argument, `map(js::unknown)`, isn't the option to what a nullable place stores, which is `?? null` (rd94)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                (super::super::bindings::is_binding(self.tcx, function)\n",
    replace: "                (false && super::super::bindings::is_binding(self.tcx, function)\n",
    tests: ["test/js-constructors.test.ts", "-t", "identity map"],
  },
  {
    name: "set-read-checked",
    breaks: "a cell's `get().unwrap()` right after it's set to a `Some` keeps `$unwrap`, ReactART's `createContainer($unwrap(this._surface), ..)` (rd331e)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if (unwrap.is_some_and(|id| self.frame.facts.set_then_unwrapped.contains(&id))\n",
    replace: "                if (false && unwrap.is_some_and(|id| self.frame.facts.set_then_unwrapped.contains(&id))\n",
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^cell_set_then_read_back.rs$"],
  },
  {
    name: "set-read-message-dropped",
    breaks: "an `expect` of a cell read back after its set drops its message's code, `noted(..)` never run",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    || call.receiver == crate::analysis::mir_reads::presence::Presence::Present)\n                    && !list[1..].iter().any(Expr::has_effects)\n",
    replace: "                    || call.receiver == crate::analysis::mir_reads::presence::Presence::Present)\n",
    tests: ["test/corpus.test.ts", "-t", "^cell_set_then_read_back.rs$"],
  },
  {
    name: "closure-map-unrecognized",
    breaks: "a closure that gives its argument as it is, `|parent| &**parent`, isn't taken as mapping the option to itself, so `getEventTarget`'s `parentNode` isn't `null` or a value and `dispatch` tests `!= null` (rd632)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            None => (self.closure_gives_its_argument(f), false),\n",
    replace: "            None => (false, false),\n",
    tests: ["test/lowering-nullable-reads.test.ts", "-t", "maps an option to itself"],
  },
  {
    name: "closure-map-effects-dropped",
    breaks: "a closure that does more than give its argument back, counts a call, is taken as mapping the option to itself, so its count is never made (rd632)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        steps == writes.len() && dropped.iter()",
    replace: "        true && dropped.iter()",
    tests: ["test/lowering-nullable-reads.test.ts", "-t", "maps an option to itself"],
  },
  {
    name: "option-items-held-apart",
    breaks:
      "an `Option`'s `iter().count()` in a tuple holds the `Option` in a `const`, and the tuple's earlier elements too, `const isSome = ..; const option = someOf(..);`, not each in place (#588)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            self.held_in_place(Role::Option, option, out)\n",
    replace: "            self.spill(Role::Option, option, out)\n",
    tests: ["test/corpus.test.ts", "-t", "^option_iter_count_in_a_tuple.rs$"],
    snapshots: true,
  },
  {
    name: "option-insert-value-after-drop",
    breaks: "`Option::insert` reads its value in place after it drops the old one, so `slot.insert(made(5))` prints `drop 1` before `made 5` where nothing else flushes it (#765)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            (OptionPlaceOp::Insert, Some(_)) if !value.reads_same() => self.spill(Role::Value, value, out),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^option_insert_makes_its_value_first.rs$"],
  },
  {
    name: "identity-closure-drop-refused",
    breaks:
      "a closure that gives its `String` back, `|name| name`, is the value as it is though its MIR drops the argument it moved out, so `map_or_else(|| c, |name| name)` after a `filter` by truth is `o || c` (#787)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                TerminatorKind::Drop { place, .. } if place.projection.is_empty() => dropped.push(place.local),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^option_chains_fused.rs$"],
    snapshots: true,
  },
  {
    name: "identity-closure-drops-unmoved",
    breaks:
      "a closure that drops a local no step moved out, `|n| *n` of an `Rc`, reads through it and drops it, so it isn't the value as it is: `upgrade().map(|n| *n)` would lose its `$rcDrop`, and the counts after differ from Rust's (#787, a wrong answer)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        steps == writes.len() && dropped.iter().all(|&local| moved_whole(local))\n",
    replace: "        steps == writes.len() && !dropped.is_empty() || steps == writes.len()\n",
    tests: ["test/corpus.test.ts", "-t", "^rc_counts.rs$"],
  },
  {
    name: "option-insert-unguarded",
    breaks: "`o.insert(v)` whose drop of the old value panics keeps the old value, dropped again with `o`, and leaks `v` (#904)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            (OptionPlaceOp::Insert, Some(dropped)) if self.drop_may_panic(item) => {\n",
    replace: "            (OptionPlaceOp::Insert, Some(dropped)) if false => {\n",
    tests: ["test/corpus.test.ts", "-t", "^option_insert_unwinds_written.rs$"],
  },
  {
    name: "option-insert-always-guarded",
    breaks: "`o.insert(v)` of a value whose drop never panics is written `try { .. } finally { o = v; }` for nothing (#904)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            (OptionPlaceOp::Insert, Some(dropped)) if self.drop_may_panic(item) => {\n",
    replace: "            (OptionPlaceOp::Insert, Some(dropped)) if true => {\n",
    tests: ["test/lowering-std-unwinds.test.ts", "-t", "insert"],
  },
  {
    name: "option-inserted-unrecorded",
    breaks: "a payload `get_or_insert` or `insert` writes before it lends it is recorded nowhere, its own allocation, `4096` where wasm32 gives `4` (#1114)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        // Where what it lends is stored, the payload just written (#1114).\n        self.record_inserted(&place, item, span, out)?;\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^address_of_an_option_payload.rs$"],
  },
  {
    name: "closure-deref-of-mut-ref-gives-itself",
    breaks: "`map(|x| *x)` of an `Option<&mut i32>` is taken for a closure giving its argument, the option itself, the handle (#1311)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                        && !self.mut_ref_form(pointee).read_is_itself()\n                    {\n                        return false;",
    replace: "                        && false\n                    {\n                        return false;",
    tests: ["test/corpus.test.ts", "-t", "^option_of_a_mut_ref_read_by_value.rs$"],
  },
  {
    name: "option-copied-of-mut-ref-gives-handle",
    breaks: "`copied()` and `cloned()` of an `Option<&mut i32>` give the handle on as it is, not its `value` (#1311)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            Std::OptionCloned\n                if self\n",
    replace: "            Std::OptionCloned\n                if false && self\n",
    tests: ["test/corpus.test.ts", "-t", "^option_of_a_mut_ref_read_by_value.rs$"],
  },
  {
    name: "lock-unwrap-unfolded",
    breaks: "`lock().unwrap()` is `$unwrapOk($locked(m, true))`, not the guard `$lock(m)` gives (#1438)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if let Some(value) = super::cell::unwrapped_lock(&list[0], list.get(1)) {\n",
    replace: "                if let Some(value) = super::cell::unwrapped_lock(&list[0], list.get(1)).filter(|_| false) {\n",
    tests: ["test/corpus.test.ts","-t","^locks\\.rs$"],
    snapshots: true,
  },
  {
    name: "panicked-over-undropped",
    breaks: "a `Result`'s `unwrap` that panics drops nothing of the `Err` it panics over, where std's `unwrap` frame drops it as the panic unwinds (#1505)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        list.push(drop);\n        Ok(())\n",
    replace: "        let _ = drop;\n        Ok(())\n",
    tests: ["test/corpus.test.ts", "-t", "^unwrap_panic_drops_what_it_panics_over.rs$"],
  },
  {
    name: "optional-call-flattened-boxed",
    breaks: "`flatten()` of an optional call's `$someDefined(..)` boxes and unboxes it again, `$someValue($someDefined(hop.closest?.(selector)))`, where upstream's `hop.closest?.(selector)` is the same value (ADR 0950, amended, #1859)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            .helper_call_of(\"$someDefined\")\n",
    replace: "            .helper_call_of(\"$someDefined\").filter(|_| false)\n",
    tests: ["test/js-optional-call.test.ts", "-t", "upstream's"],
  },
  {
    name: "optional-chain-of-no-key",
    breaks:
      "`it.peek().map(|d| d.0)` of a tuple is `const option = $peek(it); option?.[0]`, not `$peek(it)?.[0]`, an `Option`'s key held in a `const` (#1908)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        js::ExprKind::Index(of, key) if !key.mentions_name(param) => match &of.kind {\n",
    replace: "        js::ExprKind::Index(of, key) if false && !key.mentions_name(param) => match &of.kind {\n",
    tests: ["test/corpus.test.ts", "-t", "^enumerate_of_a_reversible_source.rs$"],
    snapshots: true,
  },
  {
    name: "unwrap-of-a-proved-option-checked",
    breaks: "an `Option` MIR proves is there is unwrapped by `$unwrap(..)` anyway, `describeLinkForResourceErrorDEV($unwrap(currentProps))` under `js::truthy(current_props) && ..` (#1933)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    || call.receiver == crate::analysis::mir_reads::presence::Presence::Present)\n",
    replace: "                    || false)\n",
    tests: ["test/lowering-nullable-tests.test.ts"],
  },
  {
    name: "unwrap-or-of-a-proved-option-coalesced",
    breaks: "`unwrap_or(d)` of an `Option` a test proved there is `x ?? d`, tidy's to drop (#1933)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                if call.receiver == crate::analysis::mir_reads::presence::Presence::Present\n                    && !default.has_effects()\n",
    replace: "                if false\n                    && !default.has_effects()\n",
    tests: ["test/lowering-nullable-tests.test.ts", "-t", "a &mut lend that never takes a Some away"],
  },
  {
    name: "text-to-string-not-itself",
    breaks: "`to_string` of text isn't the text itself to `maps_to_itself`, so `locale.map_or_else(runtime, str::to_string)` is `locale != null ? locale : runtime()`, not `locale ?? runtime()`, and `map(str::to_string)` a conditional, where the vercel-ui SDK writes `??` (G4)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "            Some(Std::ToString) => args.types().next().is_some_and(|text| {\n",
    replace: "            Some(Std::ToString) => args.types().next().is_some_and(|text| false && {\n",
    tests: ["test/corpus.test.ts", "-t", "^option_text_given_on_as_it_is\\.rs$"],
    snapshots: true,
  },
  {
    name: "path-to-itself-unasked",
    breaks: "a function given as a path, `str::to_owned`, `String::from`, isn't asked whether its call is its argument, as a closure's steps are, so `map_or_else(g, String::from)` is a conditional, not `??` (G4)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    || self.call_gives_its_argument(function, args),\n",
    replace: "                    || false,\n",
    tests: ["test/corpus.test.ts", "-t", "^option_text_given_on_as_it_is\\.rs$"],
    snapshots: true,
  },
  {
    name: "expect-a-str",
    breaks: "`expect`'s payload, a `String`, downcasts as a `&str`",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "        Some(message) if matches!(message.kind, js::ExprKind::Str(_)) => (message.clone(), js::Payload::String),\n",
    replace: "        Some(message) if matches!(message.kind, js::ExprKind::Str(_)) => (message.clone(), js::Payload::Str),\n",
    tests: ["test/corpus.test.ts", "-t", "^panic_payload_kinds\\.rs$"],
  },
  {
    name: "option-cloned-row-unread",
    breaks: "an `Option<&RefCell<_>>`'s `cloned()` of one mutably borrowed names the caller's line, not `map(T::clone)`'s `FnOnce::call_once` shim's (#2509)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                    false => self.clone_value_given(value, (ty, item), span, out)?,\n",
    replace: "                    false => self.clone_value(value, ty, span, out)?,\n",
    tests: ["test/corpus.test.ts", "-t", "^option_cloned_of_a_borrowed_refcell_names_std_line\\.rs$"],
  },
  {
    name: "maps-to-itself-across-a-box-apart",
    breaks:
      "`Option::map` by `Result::as_deref` of a box held apart is taken for the option itself, its `Ok` the box, `Ok([object Object])`, not what it holds (#2750)",
    file: "crates/rust-js-lower/src/std_types/option.rs",
    find: "                (sig.inputs().first()).is_none_or(|&given| self.held_alike(given, sig.output()))\n",
    replace: "                true\n",
    tests: ["test/corpus.test.ts", "-t", "^option_as_deref_mut_given_as_a_function_beside_a_raw_pointer.rs$"],
  },
];
