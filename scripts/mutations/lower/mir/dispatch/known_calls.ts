// Mutations of crates/rust-js-mir/src/dispatch/known_calls.rs (ADR 0093).
import type { Mutation } from "../../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "as-mut-through-a-handle-refused",
    breaks:
      "`as_mut()` of an `Option` a call gave a `&mut` to, a handle, is refused, its `value` not taken for the place (#323)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            [handle] if self.is_cell(given) => {\n",
    replace: "            [handle] if self.is_cell(given) && false => {\n",
    tests: ["test/corpus.test.ts", "-t", "^as_mut_through_a_handle.rs$"],
  },
  {
    name: "mir-item-handles-skipped",
    breaks:
      "`iter_mut()` of strings gives the strings, not handles on them, so a write to one is lost",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            if let Some(handles) = self.item_handles_of(known, exprs, receiver, span, out)? {\n",
    replace:
      "            if let Some(handles) = self.item_handles_of(known, exprs, receiver, span, out)?.filter(|_| false) {\n",
    tests: ["test/corpus.test.ts", "-t", "mut_ref_std_items"],
  },
  {
    name: "mir-boxed-option-unrefused",
    breaks:
      "a std call's `Option` of what looks like `None` is taken as `None`",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        if self.refuses_boxed_option(known, output) {\n",
    replace: "        if false && self.refuses_boxed_option(known, output) {\n",
    tests: ["test/corpus.test.ts", "-t", "as_deref_none_like"],
  },
  {
    name: "mir-takes-drops-unchecked",
    breaks: "`successors` of values with a destructor is lowered, unchecked",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        self.check_takes_drops(known, def_id, arg_tys, span)?;\n",
    replace: "",
    tests: ["test/limitations.test.ts", "-t", "RefCell::into_inner` of a value with a destructor"],
  },
  {
    name: "mir-print-failing-unwrapped",
    breaks:
      "`println!` of a `Display` that fails throws, writing nothing of what it wrote",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            Std::Format | Std::Print { .. } => matches!(values.first(), Some(Value::Fmt(Std::FmtNew, ..))),\n",
    replace:
      "            Std::Format => matches!(values.first(), Some(Value::Fmt(Std::FmtNew, ..))),\n",
    tests: ["test/corpus.test.ts", "-t", "fmt_error_println"],
  },
  {
    name: "mir-to-string-failing-unwrapped",
    breaks:
      "`to_string()` of a `Display` that fails throws a `fmt::Error`, not std's panic",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            Std::ToString => {\n                (generic_args.types().next()).is_some_and(|ty| self.fmt_may_fail(self.display_trait(), ty))\n            }\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "fmt_error_to_string"],
  },
  {
    name: "mir-item-handles-a-js-iterator",
    breaks:
      "`iter_mut()`'s handles from MIR are `Iterator.from($mutItems(v))`, its count a `reduce`, not `$mutItems(v).filter(f).length`",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "                    true => self.std_iterator(handles, output),\n",
    replace: "                    true => self.js_iterator(handles),\n",
    tests: [
      "test/lowering-iterators.test.ts",
      "-t",
      "iter_mut chains from MIR",
    ],
  },
  {
    name: "mir-box-items-of-handle",
    breaks:
      "MIR's `for n in &mut boxed` steps a handle on the box, not its array",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "                    Value::Ref(place) if known == Std::Pointee => Ok(place),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "boxed_array_iter"],
  },
  {
    name: "mir-option-as-mut-refused",
    breaks:
      "MIR's `o.as_mut()` of an `Option<Box<T>>` or of a number is refused",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        let Some(item) = self.option_of(receiver) else {\n            return Ok(None);\n        };\n",
    replace:
      "        let Some(item) = self.option_of(receiver).filter(|_| false) else {\n            return Ok(None);\n        };\n",
    tests: ["test/corpus.test.ts", "-t", "generic_mut_ref_kept"],
  },
  {
    name: "capacity-not-kept",
    breaks: "a `Vec` shortened, `clear()`, has the capacity of its length",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            out.push(StmtKind::Expr(kept).at(self.js_span(span)));\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^vec_capacity.rs$"],
  },
  {
    name: "option-as-mut-generic-unboxed",
    breaks:
      "`o.as_mut()` of an `Option` of a generic `T` is a handle on the `Option`, not on what its `Some` holds, so a `T` that looks like `None` is read boxed",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        let held = self.boxed_payload(item).then(|| self.some_value(place.clone()));\n",
    replace:
      "        let held = (false && self.boxed_payload(item)).then(|| self.some_value(place.clone()));\n",
    tests: ["test/corpus.test.ts", "-t", "^option_as_mut_generic.rs$"],
  },
  {
    name: "std-kind-lowering-dropped",
    breaks:
      "the std call's kind that takes it isn't what lowers it: its call goes on to the values' fallback",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            return lowering(self, state, &mut values, out);\n",
    replace: "            let _ = lowering;\n",
    tests: ["test/corpus.test.ts", "-t", "^(vec_destructors|drop_scopes).rs$"],
  },
  {
    name: "ranged-form-untaken",
    breaks: "`v[a..b].reverse()` makes a view, a `Proxy`, to reverse, where it's `$reverseRange(v, a, b)` (ADR 1073)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            && let Some(helper) = rust_js_lower::std_types::slice::ranged(known)\n",
    replace: "            && let Some(helper) = rust_js_lower::std_types::slice::ranged(known).filter(|_| false)\n",
    tests: ["test/corpus.test.ts", "-t", "^slice_range_reverse.rs$"],
    snapshots: true,
  },
  {
    name: "result-unread-of-what-is-read",
    breaks:
      "what a call gives that's read, `metadata.action.replace(..)`'s old value returned, is taken for unread, and the old value is lost, `undefined` (rd418)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "                if destination.projection.is_empty() && self.unread(state, destination.local))\n",
    replace: "                if destination.projection.is_empty())\n",
    tests: ["test/corpus.test.ts", "-t", "^cell_replace_dropped.rs$"],
  },
  {
    name: "option-as-mut-the-cell-itself",
    breaks: "`Option::as_mut` of a cell local lends the cell, at its start, not a handle at the `Some` payload's offset (#1502)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        if own\n            && self.krate.stored_places.asks()\n",
    replace: "        if false\n            && self.krate.stored_places.asks()\n",
    tests: ["test/corpus.test.ts","-t","^address_of_what_option_as_mut_lends.rs$"],
  },
  {
    name: "option-as-mut-handle-of-a-handle",
    breaks: "`as_mut` of an `Option` read through a handle a call gave makes a place's handle on that handle, made again at each call, so two pointers to one place differ (#1502)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        let own = matches!(values, [Value::Ref(place)] if fixed_place(place));\n",
    replace: "        let own = true;\n",
    tests: ["test/diagnostics.test.ts", "-t", "a raw pointer to what Option::as_mut lends through another's"],
  },
  {
    name: "writer-write-failing-value-unasked",
    breaks: "a `write!` into a `Vec<u8>` or a standard stream of a value whose `Display` fails is its text made first, so what was written before it is lost, and std's panic too (#2657)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            _ if writes_into_a_writer(known) => matches!(values.get(1), Some(Value::Fmt(Std::FmtNew, ..))),\n",
    replace: "            _ if writes_into_a_writer(known) => false,\n",
    tests: ["test/corpus.test.ts", "-t", "^write_into_a_vec_or_stdout_where_a_value_fails_or_prints.rs$"],
  },

  {
    name: "std-call-given-a-functions-place",
    breaks: "std's call rust-js lowers by its kind given `&mut keep` of a `Box<dyn FnMut(&u32) -> bool>`, `v.retain(&mut keep)` or `Some(3).map(&mut f)`, calls the place that holds the box and throws (#2670)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        self.functions_given_to_std(def_id, (&mut values, arg_tys), span)?;\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^fn_box_lent_by_a_mut_to_std.rs$"],
  },
  {
    name: "as-deref-mut-of-a-box-apart-a-handle",
    breaks:
      "`as_deref_mut()` of an `Option` of a box held apart is a handle on the `Option`'s place, whose `value` is the box, so `*n += 4` writes `[object Object]4`, not the box's number (#2747)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "        if self.boxed_apart(item).is_some() {\n",
    replace: "        if false && self.boxed_apart(item).is_some() {\n",
    tests: ["test/corpus.test.ts", "-t", "^box_held_apart_made_a_dyn.rs$"],
  },
  {
    name: "option-as-mut-of-a-handle-a-handle-on-its-value",
    breaks:
      "`as_mut()` of an `Option` a handle gives, unboxed, is a getter and setter of the handle's `value`, not the handle itself, as the method call of a local's place is (#2750)",
    file: "crates/rust-js-mir/src/dispatch/known_calls.rs",
    find: "            (None, Some(handle)) => handle,\n",
    replace: "            (None, Some(_)) => self.value_expr(Value::Ref(place), span)?,\n",
    tests: ["test/corpus.test.ts", "-t", "^(as_mut_through_a_handle|option_as_deref_mut_given_as_a_function).rs$"],
    snapshots: true,
  },
];
