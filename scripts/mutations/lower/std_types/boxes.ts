// Mutations of crates/rust-js-lower/src/std_types/boxes.rs (#2717, #2747, #2750).
import type { Mutation } from "../../../mutations";

const theCase = ["test/corpus.test.ts", "-t", "^address_of_what_a_box_of_a_number_holds.rs$"];
const givenApart = ["test/corpus.test.ts", "-t", "^option_as_deref_mut_given_as_a_function_beside_a_raw_pointer.rs$"];
const givenToStd = ["test/corpus.test.ts", "-t", "^box_held_apart_given_to_a_body_std_compiled.rs$"];
const madeADyn = ["test/corpus.test.ts", "-t", "^box_held_apart_made_a_dyn.rs$"];

export const mutations: Mutation[] = [
  {
    name: "box-made-as-its-value",
    breaks:
      "`Box::new(8)` of a box that holds its value apart is the number, not `{ value: 8 }`, so what reads its `value` reads `undefined` (#2717)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "            Some(Apart::Boxed) => self.box_apart(value),\n",
    replace: "            Some(Apart::Boxed) => value,\n",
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
  {
    name: "box-apart-made-a-dyn-wrapped",
    breaks:
      "a box held apart in a variable made a `dyn` is a pair around it, `{ value: named, impl }`, so the `dyn`'s method reads the box, `[object Object]`, and a pointer to what it held is to another place (#2747)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: '            kind => Expr::call_helper("$dynCell", vec![Expr { kind, ..boxed }, dictionary]),\n',
    replace:
      "            kind => Expr::object(vec![js::Prop::Field(js::HELD.into(), Expr { kind, ..boxed }), js::Prop::Field(js::DICTIONARY.into(), dictionary)]),\n",
    tests: madeADyn,
  },
  {
    name: "box-of-dyn-its-value",
    breaks:
      "`Box<dyn Any>::downcast::<u8>()` of a box held apart gives what the pair holds, the number, where the box, `{ value }`, is read, `undefined` (#2747)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "            true => pair,\n",
    replace: "            true => Expr::held(pair),\n",
    tests: madeADyn,
  },
  {
    name: "as-deref-of-a-box-apart-the-box",
    breaks:
      "`as_deref()` of an `Option` of a box held apart gives the box, `Some([object Object])`, not what it holds (#2747)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "            Some(Apart::InSome) => Expr::optional_member(value, js::HELD),\n",
    replace: "            Some(Apart::InSome) => value,\n",
    tests: madeADyn,
  },
  {
    name: "result-as-deref-of-a-box-apart-the-box",
    breaks:
      "`as_deref()` of a `Result` of a box held apart gives the box in its `Ok`, `Ok([object Object])`, not what it holds (#2747)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "            return (self.apart_step(from.type_at(0), to.type_at(0)) == Some(false)).then_some(Apart::InOk);\n",
    replace: "            return None;\n",
    tests: madeADyn,
  },
  {
    name: "box-of-a-reference-made-as-its-referent",
    breaks:
      "`Box::new(r)` of a reference a box holds apart, `Box<&mut [u32]>`, is compared through the reference, so it's the array, not `{ value: [..] }`, which what reads it reads `value` of (#2747)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "            .is_some_and(|held| erased(held) == erased(given))\n",
    replace: "            .is_some_and(|held| erased(held) == erased(given.peel_refs()))\n",
    tests: madeADyn,
  },
  {
    name: "std-box-crossing-as-a-librarys",
    breaks:
      "every call of an item `@rust-js/std` lists is taken for a crossing before its dispatch, so `iter_mut().map(Option::as_deref_mut)` of boxes held apart, a JS iterator's own `map`, is refused as a library's export (#2750)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "                    && self.krate.foreign.is_library(def_id.krate)\n",
    replace: "",
    tests: givenApart,
  },
  {
    name: "std-box-crossing-through-a-type-parameter",
    breaks:
      "a `Box` held apart reached only through a type parameter of a body `@rust-js/std` compiled, `v.iter().peekable()` of `Option<Box<u8>>`s, is taken for one its declared signature names, so it's refused where the body only moves it (#2751)",
    file: "crates/rust-js-lower/src/std_types/boxes.rs",
    find: "self.refuse_box_crossing(crosses, (def_id, args), Named::Declared, span)",
    replace: "self.refuse_box_crossing(crosses, (def_id, args), Named::Anywhere, span)",
    tests: givenToStd,
  },
];
