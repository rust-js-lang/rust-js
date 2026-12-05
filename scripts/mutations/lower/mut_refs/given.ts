// Mutations of crates/rust-js-lower/src/mut_refs/given.rs, what a type parameter is given
// for a `&mut` to a function or an iterator (#992, #1909, #2698), and what a
// trait's entry gives back of one (#2706).
import type { Mutation } from "../../../mutations";

const file = "crates/rust-js-lower/src/mut_refs/given.rs";
const through = ["test/corpus.test.ts", "-t", "^fn_given_through_a_mut_box.rs$"];
const refused = ["test/corpus.test.ts", "-t", "^fn_box_called_and_given_back_refused.rs$"];
const lentToStd = ["test/corpus.test.ts", "-t", "^fn_box_lent_by_a_mut_to_std.rs$"];
const lentToMutRef = ["test/corpus.test.ts", "-t", "^fn_box_lent_to_a_generic_mut_ref.rs$"];
const mutRefGivenBack = ["test/corpus.test.ts", "-t", "^fn_box_lent_to_a_generic_mut_ref_given_back_refused.rs$"];
const givenBack = ["test/corpus.test.ts", "-t", "^fn_box_lent_back_through_a_trait_entry.rs$"];
const refusedCase = (name: string) => ["test/corpus.test.ts", "-t", `^${name}_refused.rs$`];

export const mutations: Mutation[] = [
  {
    name: "fn-only-called-given-its-box",
    breaks: "a `&mut` to a boxed `dyn Fn` given for an `F: FnOnce()` is its box, `{ get value() .. }`, which `run()` throws of, where Rust calls it (#1909)",
    file,
    find: "            || self.called_through(pointee) && self.only_called(def_id, declared)\n",
    replace: "            || false && self.called_through(pointee) && self.only_called(def_id, declared)\n",
    tests: through,
  },
  {
    name: "fn-given-back-taken-as-only-called",
    breaks: "an `F` its function gives back is taken as only called, so a `&mut` to a boxed function is given as the function, and the caller's write through what comes back is lost",
    file,
    find: "            && !mentions(sig.output())\n",
    replace: "",
    tests: refused,
  },
  {
    name: "fn-held-mut-not-read-through",
    breaks: "a `&mut` to a boxed function held in a `&mut` that's boxed itself is given as that box, `invoke(lent)`, not `invoke(lent.value)`, and its call throws",
    file,
    find: "                self.called_value(Expr::member(value, js::HELD), *inner)\n",
    replace: "                self.called_value(value, *inner)\n",
    tests: through,
  },
  {
    name: "parameter-read-as-a-function-boxed",
    breaks: "a `&mut` to a closure or an iterator given for `impl Is<F>` of `F: FnMut()` or `I: Iterator` is generic code's box, which `f()` calls and `next()` steps: `f is not a function`, `[]` (#992)",
    file,
    find: "            && self.read_as_stepped(self.tcx.param_env(def_id), declared)\n",
    replace: "            && false\n",
    tests: ["test/corpus.test.ts", "-t", "^mut_given_for_a_parameter_read_as_another.rs$"],
  },
  {
    name: "collection-for-an-into-iterator-unboxed",
    breaks: "a `&mut Vec` given for `impl Is<I>` of `I: IntoIterator` is the array, where its dictionary's `into_iter` takes its cell, `cell.value` undefined (#992)",
    file,
    find: "            && (self.is_callable(pointee) || self.implements_iterator(pointee))\n",
    replace: "            && (true)\n",
    tests: ["test/corpus.test.ts", "-t", "^mut_given_for_a_parameter_read_as_another.rs$"],
  },
  {
    name: "std-given-a-functions-place",
    breaks: "std's own JS given `&mut p` of a `Box<dyn Fn(&u32) -> bool>`, `find(&mut p)`, is given the place that holds the box, `{ get value() .. }`, which it calls and throws of, where Rust calls the box (#2670)",
    file,
    find: "        instantiated.is_ref()\n            && self.called_through(instantiated)\n            && crate::generic_facts::called_through(",
    replace: "        false && instantiated.is_ref()\n            && self.called_through(instantiated)\n            && crate::generic_facts::called_through(",
    tests: lentToStd,
  },
  {
    name: "std-keeps-a-function-given-unbound",
    breaks: "a `&mut` to a boxed function std keeps rather than calls, `held.push(&mut p)` of a `Vec<&mut Box<dyn FnMut(u32) -> bool>>`, is given as the function, so a write through what's kept, `*held[0] = ..`, never replaces `p`'s box (#2670)",
    file,
    find: "            && crate::generic_facts::called_through(self.tcx, def_id, at).is_some()\n",
    replace: "            && (true || crate::generic_facts::called_through(self.tcx, def_id, at).is_some())\n",
    tests: lentToStd,
  },
  {
    name: "fn-mut-ref-of-f-given-its-box",
    breaks: "a `&mut` to a boxed function given for generic code's `f: &mut F` of an `F: FnMut(..)` is the place that holds the box, `{ get value() .. }`, which `f(1)` throws of, where Rust calls the box (#2698)",
    file,
    find: "            ty::Ref(_, param, Mutability::Mut) => param,\n",
    replace: "            ty::Ref(..) => declared,\n",
    tests: lentToMutRef,
  },
  {
    name: "fn-mut-ref-given-back-unrefused",
    breaks: "a `&mut` to a boxed function given for a `&mut F` that generic code gives back, `fn keep<F: FnMut(u32) -> u32>(f: &mut F) -> &mut F`, isn't refused, and is given as the place, which `f(0)` throws of (#2698)",
    file,
    find: "        self.called_param(def_id, declared).is_some()\n",
    replace: "        crate::generic_facts::is_type_parameter(declared) && self.called_param(def_id, declared).is_some()\n",
    tests: mutRefGivenBack,
  },
  {
    name: "fn-called-param-unbound",
    breaks: "a `&mut` to a boxed function given for a `&mut T` of a `T` no function trait bounds is given as the function, so a write through it, a trait's `*self = Box::new(..)`, never replaces the box (#2698)",
    file,
    find: "            && (self.declared_bounds(param, param_env).into_iter())\n                .any(|id| self.tcx.fn_trait_kind_from_def_id(id).is_some()))\n",
    replace: "            && (self.declared_bounds(param, param_env).into_iter())\n                .any(|id| self.tcx.fn_trait_kind_from_def_id(id).is_some() || true))\n",
    tests: lentToMutRef,
  },
  {
    name: "fn-only-called-another-bound-allowed",
    breaks: "a `&mut` to a `&mut Box<dyn FnMut>` given for `f: &mut F` of an `F: FnMut(..) + Rearm` is given the function, so `Rearm`'s impl for the `&mut Box`, given `$cellOf(f)`, loses its write of a new box (#2720)",
    file,
    find: "        tcx.param_env(def_id).caller_bounds().all(bound_as_called)\n",
    replace: "        true\n",
    tests: refusedCase("fn_box_lent_for_an_f_with_another_bound"),
  },
  {
    name: "fn-given-back-through-a-bound-as-its-place",
    breaks: "a `G: Lend<F>` bound's dictionary, given a `&mut` to a `&mut Box<dyn FnMut>`, gives back the cell its entry makes, which generic code calls as `F`: `f is not a function` (#2706)",
    file,
    find: "            false => self.given_back_called(dictionary, &entries),\n",
    replace: "            false => dictionary,\n",
    tests: givenBack,
  },
  {
    name: "fn-given-back-unread",
    breaks: "an entry that gives back a `&mut F` of a `&mut Box<dyn FnMut>` gives back the box of the cell, not of the function, which generic code calls: `f is not a function` (#2706)",
    file,
    find: "            let called = self.called_value(Expr::member(Expr::var(given.clone()), js::HELD), instantiated);\n",
    replace: "            let called = Expr::member(Expr::var(given.clone()), js::HELD);\n",
    tests: givenBack,
  },
  {
    name: "fn-given-back-for-an-f-with-another-bound",
    breaks: "a `&mut dyn Lend<F>` of an `F: FnMut(..) + Rearm` given a `&mut` to a `&mut Box<dyn FnMut>` gives back the function, so `Rearm`'s impl loses its write (#2706, #2720)",
    file,
    find: "            if !self.only_called_param(def_id, param) {\n",
    replace: "            if false {\n",
    tests: refusedCase("fn_box_lent_back_for_an_f_with_another_bound"),
  },
  {
    name: "fn-given-back-inside-an-argument",
    breaks: "a `&mut dyn Lend<Option<F>>` given a `&mut` to a boxed function inside its `Option` is read through as if it were `F`, `.value` of the `Option` (#2706)",
    file,
    find: "            let Some(at) = at.filter(|_| given == param) else {\n",
    replace: "            let Some(at) = at else {\n",
    tests: refusedCase("fn_box_lent_back_inside_a_trait_argument"),
  },
  {
    name: "fn-given-back-of-a-boxed-dyn",
    breaks: "a `Box<dyn Lend<F>>` given a `&mut` to a boxed function isn't refused, and gives back the cell generic code calls: `f is not a function` (#2706)",
    file,
    find: "                .filter(|part| matches!(part.kind(), ty::Dynamic(..)))\n",
    replace: "                .filter(|_| false)\n",
    tests: refusedCase("fn_box_lent_back_through_a_boxed_dyn"),
  },
  {
    name: "fn-given-back-entry-taking-it",
    breaks: "a trait whose entry takes an `F`, `put(&mut self, t: T)`, has its other entry's `&mut F` read through, where a write of a whole `F` through it would be lost (#2706)",
    file,
    find: "            if sig.inputs().iter().any(|&input| names(input)) || !gives_it_back && names(output) {\n",
    replace: "            if !gives_it_back && names(output) {\n",
    tests: refusedCase("fn_box_lent_back_through_an_entry_that_takes_it"),
  },
  {
    name: "fn-given-back-trait-bound-unasked",
    breaks: "a trait whose supertrait names `F`, `Lend<T>: Peek<T>`, has its own entries read through and its supertrait's not, whose `&mut F` generic code calls: `f is not a function` (#2706)",
    file,
    find: "        if bounds.clone().any(bound_names) || associated {\n",
    replace: "        if associated {\n",
    tests: refusedCase("fn_box_lent_back_through_a_supertrait"),
  },
];
