// Mutations of crates/rust-js-lower/src/std_types/boxes.rs (#2717).
import type { Mutation } from "../../../mutations";

const theCase = ["test/corpus.test.ts", "-t", "^address_of_what_a_box_of_a_number_holds.rs$"];

export const mutations: Mutation[] = [
  {
    name: "box-made-as-its-value",
    breaks:
      "`Box::new(8)` of a box that holds its value apart is the number, not `{ value: 8 }`, so what reads its `value` reads `undefined` (#2717)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "            (None, Some(held)) if erased(held) == erased(given) => self.box_apart(value),\n",
    replace: "            (None, Some(held)) if erased(held) == erased(given) => value,\n",
    tests: theCase,
  },
  {
    name: "box-apart-deref-its-local",
    breaks:
      "a deref of a box that holds its value apart is taken for its local's own value, as a box that's its value is, so `*b` written or read in place is the `{ value }` itself (#2717)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "        crate::body_queries::through_box(elem, ty).filter(|_| self.boxed_apart(ty).is_none())\n",
    replace: "        crate::body_queries::through_box(elem, ty)\n",
    tests: theCase,
  },
  {
    name: "box-crossing-unrefused",
    breaks:
      "a `Box` held apart in a library's export's signature, or in a call of a library's export, crosses unrefused, so one crate gives `{ value: 4 }` where the other reads the number (#2717)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "        if !crosses\n",
    replace: "        if true || !crosses\n",
    tests: ["test/libraries.test.ts", "-t", "a Box held apart crossing to a library's JS or from it is refused"],
  },
];
