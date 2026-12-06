// Mutations of crates/rust-js-program/src/js/known.rs (ADR 1127).
import type { Mutation } from "../../mutations";

export const mutations: Mutation[] = [
  {
    name: "nothing-forgotten",
    breaks: "`--without-known` forgets nothing: each of the net's variants is the JS a build makes (ADR 1127)",
    file: "crates/rust-js-program/src/js/known.rs",
    find: "    FORGOTTEN.store(knowns.iter().fold(0, |bits, known| bits | known.bit()));\n",
    replace: "    FORGOTTEN.store(knowns.iter().fold(0, |bits, _| bits));\n",
    tests: ["test/tidy-stages.test.ts", "-t", "a case's JS without a fact a reader found"],
  },
  {
    name: "iterator-fact-only-permits",
    breaks:
      "`Known::Iterator` is taken to only permit, so the net forgets it: a held `take_while` a `step_by` of a call steps, not known to be a JS iterator, is made one again, `Iterator.from(..)`, which drops what's left before the line that prints it (ADR 1127)",
    file: "crates/rust-js-program/src/js/known.rs",
    find: "            Known::InPlace\n            | Known::Iterator\n",
    replace: "            Known::Iterator => Role::Permits,\n            Known::InPlace\n",
    tests: ["test/tidy-stages.test.ts", "-t", "^step_by_of_a_call_holds_its_items after each"],
  },
];
