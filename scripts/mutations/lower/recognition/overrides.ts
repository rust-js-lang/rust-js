// Mutations of crates/rust-js-lower/src/recognition/overrides.rs (ADR 0093).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "override-reach-never-found",
    breaks: "no library function's body is seen to reach an impl's own provided method, so its export, which runs std's default, is called: a library's `it.partition(..)` given a consumer's iterator that writes `partition` gives std's `([2], [1, 3])` (#2414)",
    file: "crates/rust-js-lower/src/recognition/overrides.rs",
    find: "                if runs_own {\n",
    replace: "                if runs_own && false {\n",
    tests: ["test/crates-pairs-2.test.ts", "-t", "two crates: library_generic_code_given_an_iterator_writing_its_own$"],
  },
  {
    name: "override-reach-stops-at-the-callee",
    breaks: "what a library function calls isn't walked, so one that reaches the consumer's own `position` through a private function, or a public one, runs std's default (#2414)",
    file: "crates/rust-js-lower/src/recognition/overrides.rs",
    find: "                Some((ty::InstanceKind::Item(def), def_args)) => todo.push((def, def_args)),\n",
    replace: "                Some((ty::InstanceKind::Item(_), _)) => {}\n",
    tests: ["test/crates-pairs-2.test.ts", "-t", "two crates: library_generic_code_given_an_iterator_writing_its_own$"],
  },
  {
    name: "override-reach-generic-never-given",
    breaks: "a call the consumer's generic code leaves generic, its own `I` passed on, is taken to reach no override, so `dep::at_two(it)` of a `Counter` given through it runs std's default (#2414)",
    file: "crates/rust-js-lower/src/recognition/overrides.rs",
    find: "                    None => written_not_by_std(tcx, called),\n",
    replace: "                    None => false,\n",
    tests: ["test/crates-pairs-2.test.ts", "-t", "two crates: library_generic_code_given_an_iterator_writing_its_own$"],
  },
  {
    name: "provided-overridden-nowhere",
    breaks: "no impl is seen to write its own of a trait's provided method, so generic code's `read_line` of a reader of the crate's that writes it runs std's default, which reads the buffer (#2414)",
    file: "crates/rust-js-lower/src/recognition/overrides.rs",
    find: "                .any(|imp| tcx.impl_item_implementor_ids(imp).contains_key(&provided))\n",
    replace: "                .any(|_| false)\n",
    tests: ["test/corpus.test.ts", "-t", "^provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "dispatched-override-of-its-own-steps",
    breaks: "a provided method a JS iterator carries of its own already, `fold`, is dispatched too, `$provided(it, \"ownFold\", ..)`, which nothing carries: needless output (#2421)",
    file: "crates/rust-js-lower/src/recognition/overrides.rs",
    find: "        && super::OwnStep::of_method(name.as_str()).is_none()\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^std_method_of_a_mut_to_a_held_mut.rs$"],
    snapshots: true,
  },
  {
    name: "provided-on-a-lent-value",
    breaks: "a `&mut I` of the crate's iterator is asked for its own `position`, where std's `&mut I` passes none on, so generic code given a lend runs the crate's own (#2421)",
    file: "crates/rust-js-lower/src/recognition/overrides.rs",
    find: "    crate::generic_facts::is_type_parameter(self_ty) && dispatched_override(tcx, id)\n",
    replace: "    crate::generic_facts::is_type_parameter(self_ty.peel_refs()) && dispatched_override(tcx, id)\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_overrides_std_lowers_itself.rs$"],
  },
  {
    name: "given-by-dispatch-none",
    breaks: "no fact an override asks is of the method's own type parameters, so an own `collect`'s `size_of::<B>()` is in no calling convention and its entry can't be given it (#2449)",
    file: "crates/rust-js-lower/src/recognition/overrides.rs",
    find: "    !params.is_empty() && params.iter().all(|param| own.contains(param))\n",
    replace: "    false && !params.is_empty() && params.iter().all(|param| own.contains(param))\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_own_collect_asking_its_outputs_size.rs$"],
  },
];
