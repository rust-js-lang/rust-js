// Mutations of crates/rust-js-lower/src/iterators/clones.rs (ADR 0093).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "in-place-part-cloned-held",
    breaks:
      "a `Map` made in place, part of a `filter` cloned apart, is cloned by std's compiled `Clone` of a struct it isn't",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: '        match self.iterator_cloned_apart(ty) {\n            true => Ok(Expr::call_helper("$clone", vec![place])),\n',
    replace:
      '        match false {\n            true => Ok(Expr::call_helper("$clone", vec![place])),\n',
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^(std_map|lazy_iterator_clone|cloned_chains_and_cycles).rs$",
    ],
  },
  {
    name: "copied-own-clone-spread",
    breaks:
      "a clone of a `copied()` of the crate's own iterator clones the JS iterator made of it as the iterator's struct, `{ ...copied }`, whose items `Array.from(again)` reads none of, an empty array (#384)",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: '        let of = self.clone_value(Expr::member(place.clone(), "of"), source, span, out)?;\n',
    replace:
      '        return self.clone_value(place, source, span, out);\n        let of = self.clone_value(Expr::member(place.clone(), "of"), source, span, out)?;\n',
    tests: ["test/corpus.test.ts", "-t", "^copied_clone_of_its_own.rs$"],
  },
  {
    name: "copied-given-clone-by-dictionary",
    breaks:
      "a clone of generic code's `copied()` of what it's given is its `Clone` dictionary's of the JS iterator `$given` made, `(5, 0)` where Rust gives `(5, 3)` (#384)",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: '            return Ok(Expr::call_helper("$givenClone", vec![place, clone]));\n',
    replace: "            return Ok(Expr::call(clone, vec![place]));\n",
    tests: ["test/corpus.test.ts", "-t", "^copied_clone_of_its_own.rs$"],
  },
  {
    name: "copied-dropped-clone-allowed",
    breaks:
      "a clone of a `copied()` of the crate's iterator with a destructor is made of the `$closing` JS iterator, which throws (#384)",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: "        if dropped {\n",
    replace: "        if dropped && false {\n",
    tests: [
      "test/limitations.test.ts",
      "-t",
      "A clone of a .copied... of an iterator dropped",
    ],
  },
  {
    name: "cloned-param-matches-every-adapter",
    breaks:
      "a type parameter generic code clones stands for every `map` and `filter`, each made cloned apart, which refuses what it can't clone",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: "            adapter(cloned_ty)\n                && crate::copies::instance_within_bounds(",
    replace: "            true && crate::copies::instance_within_bounds(",
    tests: ["test/corpus.test.ts", "-t", "^generic_clones_of_unseen_callers.rs$"],
  },
  {
    name: "cloned-closures-not-generic",
    breaks:
      "a `map` generic code makes isn't seen as the one its caller clones, whose closure is the caller's instance",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: "                    ty::Closure(id, _) => tcx.type_of(id).instantiate_identity().skip_normalization(),\n",
    replace: "                    ty::Closure(..) => t,\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_clones_of_unseen_callers.rs$"],
  },
  {
    name: "cloned-apart-uninstanced",
    breaks:
      "generic code's adapter of its own type parameters is asked as any type they may be, not as each instance its callers give it: `last`'s `Chain<I, I>` stepped from its back is taken for `cycled`'s, which rustc names alike, and refused as cloned where `I` isn't `Clone` (#1119, #1243)",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: "    adapter(ty) && may_clone(ty) && cloned.as_any_instance(tcx, ty, owner, cloned_as)\n",
    replace: "    adapter(ty) && may_clone(ty) && cloned_as(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_chains_cloned_by_their_instances.rs$"],
    snapshots: true,
  },
  {
    name: "copied-source-cloned-apart",
    breaks: "a `copied()` whose copy is its source, of numbers a generic or the crate's own source gives, is taken as cloned apart, made as its source, and its clone `$clone` of what carries none throws (#1181)",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: "        self.iterator_cloned(ty) && !self.is_its_source(ty) && !self.copied_given(ty)\n",
    replace: "        self.iterator_cloned(ty) && !self.copied_given(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^(copied_clone_of_its_own|lazy_iterator_clone|generic_copied_cloned).rs$"],
  },
  {
    name: "cloned-apart-of-what-isnt-clone",
    breaks:
      "a map of a `vec::IntoIter` of items that aren't `Clone` is taken for one generic code's `Map<I, F>` clones, its `I` any type, so it's made cloned apart, never closed: a fallible collect that stops at a `None` never drops the items left (nightly #2757)",
    file: "crates/rust-js-lower/src/iterators/clones.rs",
    find: "    adapter(ty) && may_clone(ty) && cloned.as_any_instance(tcx, ty, owner, cloned_as)\n",
    replace: "    adapter(ty) && cloned.as_any_instance(tcx, ty, owner, cloned_as)\n",
    tests: ["test/corpus.test.ts", "-t", "^adapter_of_items_not_clone_beside_generic_code_cloning_one.rs$"],
  },
];
