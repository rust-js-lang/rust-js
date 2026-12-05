// Mutations of crates/rust-js-mir/src/dispatch/provided.rs (ADR 0093).
import type { Mutation } from "../../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "provided-never-dispatched",
    breaks: "generic code's call of `Iterator`'s provided method a crate's iterator writes, `position`, `max`, runs std's, never the impl's own the steps carry (#2421)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: ".is_some_and(|self_ty| forwarded || self.provided_dispatches(def_id, self_ty)))\n",
    replace: ".is_some_and(|self_ty| forwarded || false && self.provided_dispatches(def_id, self_ty)))\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_overrides_std_lowers_itself.rs$"],
  },
  {
    name: "provided-default-made-before",
    breaks: "what std's lowering of a dispatched call makes before its value, and drops after it, runs before `$provided` asks the impl's own, so std's default runs whether or not the impl's own does, and what it consumed is dropped again (#2421)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: "        let called = self.provided_on_steps((def_id, generic_args), steps, given, (made, value), span)?;\n",
    replace: "        out.extend(made);\n        let called = self.provided_on_steps((def_id, generic_args), steps, given, (Vec::new(), value), span)?;\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "provided-default-drops-nothing",
    breaks: "a dispatched call's default is std's call alone, without what std's lowering drops after it, so generic code's `find` of a range given a `move` closure that owns a `Loud` never drops it; the drop was the caller's, after both, and dropped it twice where the impl's own ran (#2669)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: "        let value = self.mir_call_values_undispatched(state, (def_id, generic_args), call, output, span, &mut made)?;\n",
    replace: "        let value = self.mir_call_values_of(state, (def_id, generic_args), call, output, span, &mut made)?;\n",
    tests: ["test/corpus.test.ts", "-t", "^provided_method_dispatched_drops_a_moved_closure_once\\.rs$"],
  },
  {
    name: "provided-lend-asked-as-it-is",
    breaks: "a `&mut I` given as a value, a `by_ref()`'s, is asked for the crate's own as it is, the lend, which carries none, so std's `position` runs where Rust's `I::position` is the crate's (#2421)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: "            value if lent => Expr::call_helper(\"$referent\", vec![self.value_expr(value.clone(), span)?]),\n",
    replace: "            value if false && lent => Expr::call_helper(\"$referent\", vec![self.value_expr(value.clone(), span)?]),\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_overrides_std_lowers_itself.rs$"],
  },
{
    name: "forwarded-override-unasked",
    breaks: "a call MIR lowers never asks whether it runs std's body where it reaches an impl's own, so `C(0).rev().find(p)` runs std's default, `Some(2)` where native runs `C`'s own `rfind`, `Some(44)` (#2653)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: "            && self.dispatches_forwarded((def_id, generic_args), output, span)?;\n",
    replace: "            && false;\n",
    tests: ["test/corpus.test.ts", "-t", "^find_an_iterator_writes_forwarded_by_rev_and_fuse\\.rs$"],
  },
  {
    name: "default-call-of-own-of-another-method",
    breaks: "the call std's default makes is read of `is_sorted_by_key`, not `is_sorted`, so `is_sorted()` of an iterator that writes `is_sorted_by` is refused, and generic code's runs std's default (#2653)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: "        if self.tcx.trait_of_assoc(id) != Some(iterator) || id != trait_method(self.tcx, iterator, \"is_sorted\") {\n",
    replace: "        if self.tcx.trait_of_assoc(id) != Some(iterator) || id != trait_method(self.tcx, iterator, \"is_sorted_by_key\") {\n",
    tests: ["test/corpus.test.ts", "-t", "^is_sorted_runs_the_is_sorted_by_an_iterator_writes\\.rs$"],
  },
  {
    name: "sorted-by-own-all-of-another-method",
    breaks: "std's `all` past the first item is read of `is_sorted_by_key`, not `is_sorted_by`, so `is_sorted_by(f)` of an iterator that writes `all` is refused, and generic code's runs std's default (#2738)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: "        if self.tcx.trait_of_assoc(id) != Some(iterator) || id != trait_method(self.tcx, iterator, \"is_sorted_by\") {\n",
    replace: "        if self.tcx.trait_of_assoc(id) != Some(iterator) || id != trait_method(self.tcx, iterator, \"is_sorted_by_key\") {\n",
    tests: ["test/corpus.test.ts", "-t", "^is_sorted_by_runs_the_all_an_iterator_writes\\.rs$"],
  },
  {
    name: "sorted-by-own-all-forwarded",
    breaks: "std's `is_sorted_by` of an iterator whose own `all` it calls is asked whether it reaches an own it doesn't run, so `C(0).is_sorted_by(f)` is refused though it's lowered as std's body is (#2738)",
    file: "crates/rust-js-mir/src/dispatch/provided.rs",
    find: "        let forwarded = self.sorted_by_own_all((def_id, generic_args)).is_none()\n",
    replace: "        let forwarded = true\n",
    tests: ["test/corpus.test.ts", "-t", "^is_sorted_by_runs_the_all_an_iterator_writes\\.rs$"],
  },
];
