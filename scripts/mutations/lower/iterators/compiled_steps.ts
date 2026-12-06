// Mutations of crates/rust-js-lower/src/iterators/compiled_steps.rs (ADR 0093).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "own-steps-unplaced",
    breaks:
      "the crate's own `nth` of a fieldless enum's iterator, and a `Box<dyn Iterator>` of one, step the bare string, \"Cannot create property 'value' on string\" (#2255)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        !ty.is_ref() && self.is_user_iterator(ty) && self.mut_ref_form(ty).is_cell()\n",
    replace: "        false\n",
    tests: ["test/corpus.test.ts", "-t", "^non_object_iterator_given_to_generic_code\\.rs$"],
  },
  {
    name: "iterator-evidence-of-any-param",
    breaks:
      "a parameter bound by a trait `Iterator` is a supertrait of is stepped through that trait's dictionary, which has no `Iterator`",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        if !self.iterator_given_as_it_is(ty) {\n",
    replace: "        if false {\n",
    tests: ["test/corpus.test.ts", "-t", "^impl_iterator_within_a_trait_methods_result\\.rs$"],
    snapshots: true,
  },
  {
    name: "std-iterator-hint-missing",
    breaks:
      "a compiled std iterator's struct is made with no `size_hint` of its own, a `Fuse`'s, so `$sizeHint` of it is a lazy iterator's",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '            true => Some(self.user_next(ty, iterator, "size_hint", span)?.0),\n',
    replace: "            true => None,\n",
    tests: ["test/std-package.test.ts"],
  },
  {
    name: "own-size-hint-dropped",
    breaks:
      "the crate's iterator made a JS iterator isn't given its own `size_hint`, so generic code asks `(0, None)`",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        let (next, boxed) = self.user_next(ty, trait_id, method, span)?;\n        let hint = self.own_size_hint(ty, span)?;\n",
    replace:
      "        let (next, boxed) = self.user_next(ty, trait_id, method, span)?;\n        let hint = None;\n",
    tests: ["test/corpus.test.ts", "-t", "^adapter_size_hints.rs$"],
  },
  {
    name: "peekable-hint-undictionaried",
    breaks:
      "a compiled `Peekable`'s hint isn't given its source's dictionary, so it says `(0, None)` of the crate's iterator",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "                Some(match self.iterator_evidence(source, iterator) {\n",
    replace: "                Some(match None::<Expr> {\n",
    tests: ["test/std-package.test.ts", "-t", "the committed @rust-js/std"],
  },
  {
    name: "user-iterator-backless",
    breaks:
      "the crate's double-ended iterator, asked its back, is made without its `next_back`",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '            Some(double_ended) if back => Some(self.user_next(ty, double_ended, "next_back", span)?.0),\n',
    replace: "            Some(_) if back => None,\n",
    tests: ["test/corpus.test.ts", "-t", "^user_iterator_ends.rs$"],
  },
  {
    name: "compiled-last-unhooked",
    breaks:
      "a fuse's or a peekable's compiled `last` isn't given to its JS iterator",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '        if self.compiled_step(ty, iterator, "last") {\n',
    replace: "        if false {\n",
    tests: ["test/std-package.test.ts"],
  },
  {
    name: "user-iterator-reversed-forward-own",
    breaks:
      "`rev()` of the crate's iterator is given its forward `nth` and `fold` (#217)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '        let own = self.own_methods(ty, method == "next_back", span)?;\n',
    replace: "        let own = self.own_methods(ty, false, span)?;\n",
    tests: ["test/corpus.test.ts", "-t", "^rev_own_back_methods.rs$"],
  },
  {
    name: "user-iterator-knowing-closed-rewrapped",
    breaks:
      "the crate's iterator closed to drop it, made knowing its back, is wrapped as if it were the crate's value, whose methods it's then given: a wrong value (#223)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        if let Some((it, drop)) = crate::iterators::closed_parts(&value) {\n",
    replace:
      "        if let Some((it, drop)) = crate::iterators::closed_parts(&value).filter(|_| false) {\n",
    tests: ["test/corpus.test.ts", "-t", "^own_iterator_dropped_from_back.rs$"],
  },
  {
    name: "user-iterator-knowing-lent-rewrapped",
    breaks:
      "a `&mut` of the crate's iterator, lent, made knowing its back, is wrapped as if it were the crate's value: a wrong value (#225)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        if is_lent(&value) {\n",
    replace: "        if false {\n",
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^own_iterator_dropped_through_adapters.rs$",
    ],
  },
  {
    name: "user-iterator-knowing-lent-folds",
    breaks:
      "a `&mut` of the crate's iterator, lent, is given its own folds, which take it and drop it (#225)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            return self.user_iterator_knowing(it, borrowed, (back, len), span);\n",
    replace:
      "            return self.user_iterator_knowing(it, ty, (back, len), span);\n",
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^own_iterator_dropped_through_adapters.rs$",
    ],
  },
  {
    name: "compiled-rev-closes-nothing",
    breaks: "a held `Rev` closed, or dropped, drops nothing it holds",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            if !body.is_empty() {\n                props.push(rust_js_program::js::Prop::Field(\n",
    replace:
      "            if false {\n                props.push(rust_js_program::js::Prop::Field(\n",
    tests: ["test/std-package.test.ts", "-t", "the committed @rust-js/std"],
  },
  {
    name: "compiled-rfold-unasked",
    breaks:
      "a held `Map` given to a compiled `fuse()` is folded from its back by each `next_back`, not its own `rfold`, which the crate's own passes on",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        Ok(compiled.then_some(found))\n",
    replace:
      '        Ok(compiled.then_some(found).filter(|_| method != "rfold"))\n',
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^(own_back_through_adapters).rs$"],
  },

  {
    name: "reversed-held-made-again",
    breaks:
      "a variable's `rev()` of the crate's iterator, whose form isn't there, is made again as if it were the iterator itself: a wrong answer, not refused",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        let Some(value) = crate::iterators::steps(&value).cloned() else {\n",
    replace:
      "        let Some(value) = crate::iterators::steps(&value).cloned().or(Some(value)) else {\n",
    tests: ["test/diagnostics.test.ts", "-t", "held rev of the crate"],
  },
  {
    name: "reversed-own-folds-unswapped",
    breaks:
      "an in-place `rev()` of the crate's iterator made knowing its back folds from its back by the iterator's own `fold`, not its `rfold`",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            fold: forward.rfold,\n",
    replace: "            fold: None,\n",
    tests: ["test/corpus.test.ts", "-t", "^own_provided_methods_given_through_bounds.rs$"],
    snapshots: true,
  },
  {
    name: "compiled-fold-untaken",
    breaks:
      "std's compiled `fold` of a `fuse()` isn't said to take it, so `$closing` drops what it held again after (ADR 0912)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '            takes.push("fold");\n',
    replace: "",
    tests: [
      "test/std-package.test.ts",
      "-t",
      "the committed @rust-js/std is std's bodies",
    ],
  },
  {
    name: "compiled-count-unlisted",
    breaks:
      "a held `enumerate()`'s `count` isn't std's compiled one, its source's own, so it steps each item (ADR 0912)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '        if self.compiled_step(ty, iterator, "count") {\n            let (count, _) = self.user_next(ty, iterator, "count", span)?;\n',
    replace:
      '        if false {\n            let (count, _) = self.user_next(ty, iterator, "count", span)?;\n',
    tests: [
      "test/std-package.test.ts",
      "-t",
      "the committed @rust-js/std is std's bodies",
    ],
  },
  {
    name: "compiled-try-fold-unlisted",
    breaks:
      "std's struct has no compiled `try_fold`, so std's default `nth` through it asks a `skip`'s source `nth(n)` where Rust's asks `nth(n - 1)` (ADR 0913)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '        if let Some(try_fold) = self.compiled_try_fold(ty, (iterator, "try_fold"), span)? {\n',
    replace: "        if let Some(try_fold) = None::<Expr> {\n",
    tests: [
      "test/std-package.test.ts",
      "-t",
      "the committed @rust-js/std is std's bodies",
    ],
  },
  {
    name: "compiled-fold-given-no-unwind",
    breaks:
      "a compiled std fold, a `Fuse`'s, is given no drop of its accumulator, so a stage's panic inside it leaves it undropped (#424)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        let dropped = vec![(acc, Expr::var(unwind)), (acc + 1, Expr::var(ends))];\n",
    replace:
      "        let dropped = vec![(acc + 1, Expr::var(ends))];\n",
    tests: [
      "test/std-package.test.ts",
      "-t",
      "the committed @rust-js/std is std",
    ],
  },
  {
    name: "compiled-try-fold-given-no-unwind",
    breaks:
      "std's compiled `try_fold` of its struct, `TakeWhile`'s, which its `fold` is, is given no drop of its accumulator: a stage's panic leaves it undropped (#423)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '                drops: &[(acc, Expr::var(unwind)), (acc + 1, Expr::var(ends))],\n',
    replace: '                drops: &[(acc + 1, Expr::var(ends))],\n',
    tests: [
      "test/std-package.test.ts",
      "test/iterator-forms.test.ts",
      "-t",
      "the committed @rust-js/std is std|^generic_folds_unwind with",
    ],
  },
  {
    name: "compiled-last-not-taken",
    breaks: "std's compiled `last` doesn't take its struct whole, so closing it after drops its source again (#522)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            takes.push(\"last\");\n",
    replace: "",
    tests: ["test/std-package.test.ts"],
  },
  {
    name: "peekable-default-len-unhinted",
    breaks: "a `Peekable`'s `len`, std's default of its `size_hint`, isn't given its struct, whose hint is `$peekableHint`, so a `skip()` of it stepped from its back reads a length it doesn't have and throws (#706)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        (exact && self.hinted_by_its_struct(ty)).then(|| {\n",
    replace: "        (exact && self.compiled_step(ty, std_item(self.tcx, StdItem::Iterator), \"size_hint\")).then(|| {\n",
    tests: ["test/corpus.test.ts", "-t", "^enumerate_of_a_reversible_source\\.rs$"],
  },
  {
    name: "compiled-fold-f-undropped",
    breaks: "std's compiled fold isn't given its `F`'s drop, what drops with `f`, so it never drops it before what it has left (#710)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        let dropped = vec![(acc, Expr::var(unwind)), (acc + 1, Expr::var(ends))];\n",
    replace: "        let dropped = vec![(acc, Expr::var(unwind))];\n",
    tests: ["test/std-package.test.ts"],
  },
  {
    name: "compiled-try-fold-given-no-ends",
    breaks: "std's compiled `try_fold` of its struct, `SkipWhile`'s, is given no drop of its `F`, so a panic in its first step drops the accumulator first (#768)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: '                drops: &[(acc, Expr::var(unwind)), (acc + 1, Expr::var(ends))],\n',
    replace: '                drops: &[(acc, Expr::var(unwind))],\n',
    tests: [
      "test/std-package.test.ts",
      "test/iterator-forms.test.ts",
      "-t",
      "the committed @rust-js/std is std|^skip_while_first_step_unwinds with",
    ],
  },


  {
    name: "source-iter-steps-unwritten",
    breaks:
      "std's compiled structs are made with no `inner`, their `SourceIter::as_inner`'s step, so a collect in place guards a `map`'s whole close, its function's drop too (#852)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        props.extend(self.source_iter_steps(ty, span)?);\n",
    replace: "",
    tests: ["test/std-package.test.ts", "-t", "committed @rust-js/std is std's bodies"],
  },
  {
    name: "box-param-evidence-unmade",
    breaks: "generic code's `Box<I>` of an `I` held as it is has no dictionary, so it's stepped as a JS iterator its caller's value isn't (#1611)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        if let Some(inner) = ty.boxed_ty() {\n",
    replace: "        if let Some(inner) = ty.boxed_ty().filter(|_| false) {\n",
    tests: ["test/corpus.test.ts", "-t", "^boxed_iterator_steps_as_std_box_does.rs$"],
  },
  {
    name: "own-len-unasked",
    breaks: "the crate's iterator that writes its own `ExactSizeIterator::len`, given to generic code, is given std's default over its `size_hint` in its dictionary, which panics where its hint isn't exact (#2073)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        match self.recognition().own_len(ty) {\n",
    replace: "        match self.recognition().own_len(ty).filter(|_| false) {\n",
    tests: ["test/corpus.test.ts", "-t", "^own_provided_methods_given_through_bounds\\.rs$"],
  },
  {
    name: "mut-ref-evidence-peeled",
    breaks: "a `&mut R`'s extension dictionary of a type parameter given as it is is `R`'s own, its own `rfold` too, where std's `&mut I` folds from its back by `I`'s `try_rfold` (#2104)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            && crate::recognition::is_iterator_extension(self.tcx, trait_id)\n        {\n",
    replace: "            && crate::recognition::is_iterator_extension(self.tcx, trait_id)\n            && false\n        {\n",
    tests: ["test/corpus.test.ts", "-t", "^mut_of_an_iterator_passes_on_what_std_does\\.rs$"],
  },
  {
    name: "step-entry-location-unparametered",
    breaks: "a compiled step table's entry of an impl that takes its caller's location, std's `Repeat`'s `last`, gives the place the table is made, `repeat.rs:65:5`, where native Rust names where `last` was called (#2324)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            .is_some_and(|instance| self.takes_caller_location(instance.def_id()))\n            .then(",
    replace: "            .is_some_and(|_| false)\n            .then(",
    tests: ["test/std-package.test.ts", "-t", "the committed @rust-js/std is std's bodies as the compiler compiles them"],
  },
  {
    name: "step-entry-location-not-given",
    breaks: "a compiled step table's entry takes the location, but its call is given the place the table is made (#2324)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "                self.with_given_location(Expr::var(location), |cx| cx.impl_call(next, args, given, span))\n",
    replace: "                self.impl_call(next, args, given, span)\n",
    tests: ["test/std-package.test.ts", "-t", "the committed @rust-js/std is std's bodies as the compiler compiles them"],
  },
  {
    name: "std-struct-carries-no-provided",
    breaks: "std's compiled `Fuse` and `Rev` carry none of their own `find` and `rfind`, which forward to what they hold, so `F(0).fuse().find(p)` of an iterator that writes `find` runs std's default, `Some(2)` where native runs the own `Some(77)` (#2653)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        if !provided.is_empty() {\n",
    replace: "        if false && !provided.is_empty() {\n",
    tests: ["test/std-package.test.ts", "-t", "the committed @rust-js/std is std"],
  },
  {
    name: "rev-knowing-carries-nothing",
    breaks: "a `rev()` of the crate's iterator made knowing its back passes none of its own on, so `C(0).rev().rfind(p)` runs std's default, `Some(2)` where native runs the own `find`, `Some(88)` (#2653)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            provided: self.own_methods(ty, true, span)?.provided,\n",
    replace: "            provided: Vec::new(),\n",
    tests: ["test/corpus.test.ts", "-t", "^rev_of_an_iterator_writing_its_own_find_stepped_from_its_back\\.rs$"],
  },
  {
    name: "std-own-provided-unreached",
    breaks: "std's compiled struct carries its own `rfind` though what it holds can't reach an impl's own, a `Fuse<Range<u32>>`'s, its value given an entry that runs as the default does (#2653)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "                || !crate::recognition::may_forward_an_override(\n                    tcx,\n                    self.typing_env,\n                    (instance.def_id(), instance.args),\n                )\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^find_an_iterator_writes_through_adapters_that_dont_forward_it\\.rs$"],
    snapshots: true,
  },
  {
    name: "own-steps-place-placed-again",
    breaks: "a fieldless enum's iterator a consumer's call placed already, `{ value: x }`, is placed again where its steps take it, `{ value: { value: x } }`, so its steps step the outer place and its drop after reads a place (#2741)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        if !self.steps_in_own_place(ty) || value.facts.has(js::Known::IterPlaced) {\n",
    replace: "        if !self.steps_in_own_place(ty) {\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_stepped_in_its_own_place_drops_what_its_steps_left\\.rs$"],
  },
  {
    name: "own-steps-place-unmarked",
    breaks: "the place a fieldless enum's iterator is stepped in is unmarked, so where its steps take it, it's placed again and its drop reads what it was made of (#2741)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "        place.facts = place.facts.with(js::Known::IterPlaced);\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^iterator_stepped_in_its_own_place_drops_what_its_steps_left\\.rs$"],
  },
  {
    name: "own-place-value-the-place",
    breaks: "what drops a fieldless enum's iterator stepped in a place of its own drops the place, `drop [object Object]`, not what its steps left there, `drop Done` (#2741)",
    file: "crates/rust-js-lower/src/iterators/compiled_steps.rs",
    find: "            true => Expr::member(place, js::HELD),\n",
    replace: "            true => place,\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_stepped_in_its_own_place_drops_what_its_steps_left\\.rs$"],
  },
];
