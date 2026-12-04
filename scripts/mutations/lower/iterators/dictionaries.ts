// Mutations of crates/rust-js-lower/src/iterators/dictionaries.rs (ADR 0093).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "index-reader-only-where-generic-code-knows",
    breaks:
      "generic code's `cloned()` or `copied()` of its source, which only its caller can say is `TrustedRandomAccess`, is given no reader by index, so std's compiled zip of it, by index where the caller's source is a slice's, reads `start` of the struct: each pair's first item `NaN` (#1982)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            && self.trait_fact_may_hold(ty, crate::recognition::TypeFact::RandomAccessNoCoerce)\n",
    replace: "            && self.trait_fact_may_hold(ty, crate::recognition::TypeFact::RandomAccessNoCoerce)\n            && !rustc_middle::ty::TypeVisitableExt::has_param(&ty)\n",
    tests: ["test/iterator-forms.test.ts", "-t", "^zip_of_a_generic_sources_copies_moved_through_generic_code"],
  },
  {
    name: "index-reader-array-first",
    breaks:
      "a compiled `copied()` of a slice is read by index as the array's `$iter` its recognizers make, not by std's compiled reader: `$getUnchecked` reads `start` of the struct, `NaN` (ADR 0975)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '        if crate::recognition::is_compiled_std_iterator(self.tcx, ty) {\n            return Ok(match self.compiled_step(ty, iterator, "__iterator_get_unchecked") {\n',
    replace:
      '        if !(self.range_kind(ty).is_some() || self.steps_an_array(ty))\n            && crate::recognition::is_compiled_std_iterator(self.tcx, ty)\n        {\n            return Ok(match self.compiled_step(ty, iterator, "__iterator_get_unchecked") {\n',
    tests: ["test/iterator-forms.test.ts", "-t", "^lazy_chains with"],
  },
  {
    name: "dictionary-try-rfold-ungiven",
    breaks:
      "std's struct's `DoubleEndedIterator` dictionary has no `try_rfold`, so std's `Skip::try_rfold` steps its `Take` by `next_back`: `nth_back(4)`, `nth_back(0)` where Rust asks `nth_back(3)` (ADR 0930)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '            let try_rfold = self.compiled_try_fold(ty, (trait_id, "try_rfold"), span)?;\n',
    replace:
      '            let try_rfold = self.compiled_try_fold(ty, (trait_id, "try_rfold"), span)?.filter(|_| false);\n',
    tests: [
      "test/iterator-forms.test.ts",
      "-t",
      "^held_back_folds_by_try_rfold with",
    ],
  },
  {
    name: "lent-rfold-passed",
    breaks:
      "a `&mut I`'s `DoubleEndedIterator` dictionary passes on `I`'s own `rfold`, which std's `&mut I` folds by `I`'s `try_rfold`: `(&mut it).rev().sum()` calls the crate's `rfold` where Rust doesn't (ADR 0928)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                Some(Passed::ByTry) => try_rfold.cloned().map(folded_by_try),\n",
    replace: "                Some(Passed::ByTry) => rfold,\n",
    tests: ["test/iterator-forms.test.ts", "-t", "^rev_own_back_methods with"],
  },
  {
    name: "iterator-dictionary-range-as-js",
    breaks:
      "a range's `Iterator` dictionary steps it as a JS iterator, `$next`",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '                Some(step) => step,\n                None => return Err(self.unsupported(span, &format!("the `Iterator` of a `{ty}`"))),\n',
    replace:
      '                Some(_) => Expr::helper("$next"),\n                None => return Err(self.unsupported(span, &format!("the `Iterator` of a `{ty}`"))),\n',
    tests: ["test/corpus.test.ts", "-t", "^iterator_adapters.rs$"],
  },
  {
    name: "iterator-dictionary-unboxed-items",
    breaks:
      "a JS iterator's `Iterator` dictionary of items that may look like `None` doesn't box them",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '                Some(item) if !self.boxed_payload(item) => Expr::helper("$next"),\n',
    replace: '                Some(_) => Expr::helper("$next"),\n',
    tests: ["test/corpus.test.ts", "-t", "^iterator_adapters.rs$"],
  },
  {
    name: "given-js-iterator-backless",
    breaks:
      "an `I` given as it is, made a JS iterator for `last<K: DoubleEndedIterator>`, has no back",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            if crate::recognition::is_double_ended(self.tcx, trait_id) {\n                return Some(Some(dictionary));\n            }\n",
    replace:
      "            if crate::recognition::is_double_ended(self.tcx, trait_id) {\n                return Some(None);\n            }\n",
    tests: ["test/corpus.test.ts", "-t", "^given_iterator_extensions.rs$"],
  },
  {
    name: "extension-range-len-refused",
    breaks: "a range's `ExactSizeIterator` dictionary is refused",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '            (false, Some(RangeKind::Exclusive)) => Some(Expr::helper("$rangeLen")),\n',
    replace: "            (false, Some(RangeKind::Exclusive)) => None,\n",
    tests: ["test/corpus.test.ts", "-t", "^given_iterator_extensions.rs$"],
  },
  {
    name: "extension-own-len-refused",
    breaks: "the crate's iterator's `ExactSizeIterator` dictionary is refused",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                Some(self.user_len(ty, &hint, span)?)\n",
    replace: "                Some(self.user_len(ty, &hint, span)?).filter(|_| false)\n",
    tests: ["test/corpus.test.ts", "-t", "^given_iterator_extensions.rs$"],
  },
  {
    name: "extension-js-len-refused",
    breaks: "a `$iter`'s `ExactSizeIterator` dictionary is refused",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            (false, None)\n                if self.steps_an_array(ty)\n                    || self.knows_its_length(ty)\n",
    replace: "            (false, None)\n                if false\n                    || self.knows_its_length(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^given_iterator_extensions.rs$"],
  },
  {
    name: "extension-js-back-refused",
    breaks: "a `$iter`'s `DoubleEndedIterator` dictionary is refused",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            (true, None)\n                if self.steps_an_array(ty)\n                    || self.knows_its_back(ty)\n",
    replace: "            (true, None)\n                if false\n                    || self.knows_its_back(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^given_iterator_extensions.rs$"],
  },
  {
    name: "given-iterator-unboxed",
    breaks:
      "an adapter's `I` of a generic item, made a JS iterator, keeps its `Some` boxed",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let boxed = self.iterator_item(ty).is_none_or(|item| self.boxed_payload(item));\n        // Each given,",
    replace: "        let boxed = false;\n        // Each given,",
    tests: ["test/corpus.test.ts", "-t", "^iterator_adapters.rs$"],
  },
  {
    name: "cycle-iterator-undropped",
    breaks:
      "`cycle()` of an iterator with a destructor drops neither the one it replaces nor those it holds",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let drop = self.drop_function(ty, span)?;\n        let mut args = vec![it, clone, next];\n",
    replace:
      "        let drop: Option<Expr> = None;\n        let mut args = vec![it, clone, next];\n",
    tests: ["test/corpus.test.ts", "-t", "^cycle_of_an_items_iterator_clones_its_item.rs$"],
    snapshots: true,
  },
  {
    name: "cycle-clone-wrapped",
    breaks:
      "`cycle()`'s clone of a type parameter given as it is is `(iterator) => IClone.clone(iterator)`",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let clone = passed_on(&clone, Taker::Made, &[]).unwrap_or(clone);\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^cloned_chains_and_cycles.rs$"],
    snapshots: true,
  },
  {
    name: "cycle-of-array-unstepped",
    breaks: "`cycled()` of an array's iterator a struct holds is refused",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            None if self.steps_an_array(ty)\n                || self.iterator_cloned_apart(ty)\n",
    replace: "            None if false\n                || self.iterator_cloned_apart(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^cycle_of_an_items_iterator_clones_its_item.rs$"],
    snapshots: true,
  },
  {
    name: "own-hint-not-in-dictionary",
    breaks:
      "the crate's iterator's `Iterator` dictionary lacks its own `size_hint`, so a compiled `Fuse` of it says `(0, None)`",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            props.push(js::Prop::Field(size_hint, hint));\n",
    replace: "            drop((size_hint, hint));\n",
    tests: ["test/corpus.test.ts", "-t", "^adapter_size_hints.rs$"],
  },
  {
    name: "extension-dictionary-swapped",
    breaks:
      "a `DoubleEndedIterator` dictionary is made `{ len }`, and an `ExactSizeIterator`'s `{ next_back }`",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let double_ended = crate::recognition::is_double_ended(self.tcx, trait_id);\n        let steps = self.helper_stepped(ty);\n",
    replace: "        let double_ended = !crate::recognition::is_double_ended(self.tcx, trait_id);\n        let steps = self.helper_stepped(ty);\n",
    tests: ["test/corpus.test.ts", "-t", "^given_iterator_extensions.rs$"],
    snapshots: true,
  },
  {
    name: "dictionary-own-fold-left-out",
    breaks:
      "the crate's iterator's dictionary leaves out its own `fold`, `nth` and `last`",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '        for (name, own) in [("fold", fold), ("nth", nth), ("last", last), ("count", count)] {\n',
    replace:
      '        for (name, own) in [("fold", fold), ("nth", nth), ("last", last), ("count", count)].into_iter().filter(|_| false) {\n',
    tests: ["test/corpus.test.ts", "-t", "^own_fold_through_adapters.rs$"],
  },
  {
    name: "cycle-of-cloned-apart-refused",
    breaks: "`cycle()` of a `map` or a `filter` is refused",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                || self.iterator_cloned_apart(ty)\n                || self.compiled_struct(ty, &it)\n",
    replace: "                || self.compiled_struct(ty, &it)\n",
    tests: ["test/corpus.test.ts", "-t", "^cloned_chains_and_cycles.rs$"],
  },
  {
    name: "adapter-dictionary-own-unpassed",
    breaks:
      "std's adapter over the crate's own iterator, given to std's compiled code, is a dictionary of `next` alone, so a `fuse` over a `skip` asks `nth(2)`, not std's `nth(3)` (#214)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let (fold, nth, last, count) = match self.is_user_iterator(ty) {\n",
    replace: "        let (fold, nth, last, count) = match true {\n",
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^adapters_own_nth_fold.rs$"],
  },
  {
    name: "back-dictionary-own-unlisted",
    breaks:
      "the crate's iterator's `DoubleEndedIterator` dictionary gives only `next_back`, not its own `rfold` and `nth_back`, which a compiled `fuse()` asks (#224)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                true => self.own_methods(ty, false, span)?.rfold,\n",
    replace: "                true => None,\n",
    tests: ["test/corpus.test.ts", "-t", "^own_back_through_adapters.rs$"],
  },
  {
    name: "given-back-entry-alone",
    breaks:
      "a type parameter's iterator is given its `DoubleEndedIterator` dictionary's `next_back` alone, not the dictionary (#224)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            if crate::recognition::is_double_ended(self.tcx, trait_id) {\n                return Some(Some(dictionary));\n            }\n",
    replace: "",
    tests: ["test/std-package.test.ts"],
  },
  {
    name: "range-back-dictionary-nth-back-unknown",
    breaks:
      "a range's `DoubleEndedIterator` dictionary has no `nth_back`, which a held `Rev`'s `nth` then steps number by number",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '                (false, Some(RangeKind::Exclusive)) if numbers => Some(Expr::helper("$rangeNthBack")),\n',
    replace: "",
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^held_fuse_back.rs$"],
  },
  {
    name: "mut-iterator-extension-unpeeled",
    breaks:
      "the `DoubleEndedIterator` dictionary of a `&mut` to a `&mut` of std's iterator, `back_of(&mut items.by_ref())`, isn't of what it lends: refused, where native steps it from its back (since #2073 a `&mut` to the crate's own is `user_len`'s, which looks through it itself)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let ty = ty.peel_refs();\n        let name = crate::recognition::extension_entry(self.tcx, trait_id);\n",
    replace: "        let name = crate::recognition::extension_entry(self.tcx, trait_id);\n",
    tests: ["test/corpus.test.ts", "-t", "^dyn_of_a_lent_iterator_steps_it\\.rs$"],
  },
  {
    name: "held-map-cycled-apart",
    breaks:
      "a held `Map` cycled, std's struct, is cloned as the JS iterator it isn't",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let cloned = match self.compiled_struct(ty, &it) {\n",
    replace: "        let cloned = match false {\n",
    tests: ["test/corpus.test.ts", "-t", "^(std_map).rs$"],
  },
  {
    name: "compiled-struct-back-as-js",
    breaks:
      "generic code given a held `Map`, std's struct, steps it from its back as a JS iterator, `$nextBack`, which it isn't",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            (_, None) if self.compiled_step(ty, trait_id, name) => Some(self.user_next(ty, trait_id, name, span)?.0),\n",
    replace: "",
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^(filters_held_double_ended|back_stepped_adapter_sources).rs$",
    ],
  },
  {
    name: "compiled-struct-rfold-as-js",
    breaks:
      "a held `Map`'s `rfold`, given to a compiled `fuse()`, is a JS iterator's `$foldBack`, which it isn't",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        } else if double_ended && crate::recognition::is_compiled_std_iterator(self.tcx, ty) {\n",
    replace: "        } else if false {\n",
    tests: ["test/corpus.test.ts", "-t", "^(own_back_through_adapters).rs$"],
  },
  {
    name: "std-struct-fold-undictionaried",
    breaks:
      "std's compiled struct over what writes no `fold` of its own, a held `peekable()`'s, has no `fold` in its dictionary, so std's compiled code given it steps it by `next`, not by its compiled `fold`, std's meaning (ADR 0912); of a type parameter's, `Reach::May` says it has one",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '                    || (crate::recognition::is_compiled_std_iterator(self.tcx, ty)\n                        && self.compiled_fold_of(ty, (iterator, "fold"))?.is_some());\n',
    replace: ";\n",
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^peekable_drops.rs$"],
  },
  {
    name: "mut-ref-dictionary-whole",
    breaks:
      "a `&mut I` is given all of `I`'s dictionary, so `by_ref().fuse().count()` runs the crate's own `fold`, which std's `&mut I` never calls (ADR 0912)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                .filter(|prop| matches!(prop, js::Prop::Field(name, _) if passed.contains(name)))\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^adapters_own_nth_fold.rs$"],
  },
  {
    name: "cycled-std-struct-refused",
    breaks:
      "`cycle()` of std's struct, a `rev()`'s, is refused where it steps it as the JS iterator it is (#308, ADR 0915)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                || self.compiled_struct(ty, &it)\n                || crate::recognition::is_repeat(self.tcx, ty) =>\n",
    replace: "                || crate::recognition::is_repeat(self.tcx, ty) =>\n",
    tests: ["test/corpus.test.ts", "-t", "^cycled_reversed_ranges.rs$"],
  },
  {
    name: "inclusive-range-len-refused",
    breaks:
      "`len()` of an `a..=b` given to generic code is refused, where rustc makes one an `ExactSizeIterator` (ADR 0918)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '            (false, Some(RangeKind::Inclusive)) => Some(Expr::helper("$rangeInclusiveLen")),\n',
    replace: "",
    tests: [
      "test/iterator-forms.test.ts",
      "-t",
      "^range_hints_given with std's iterator structs$",
    ],
  },
  {
    name: "default-len-refused",
    breaks:
      "std's `Skip`, whose `len` is std's default, has no `ExactSizeIterator` dictionary, so it can't be given to generic code that asks it (ADR 0918)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            (false, None) if let Some(len) = self.default_len(ty, trait_id) => Some(len),\n",
    replace: "",
    tests: [
      "test/iterator-forms.test.ts",
      "-t",
      "^range_hints_given with std's iterator structs$",
    ],
  },
  {
    name: "type-parameter-fold-unsaid",
    breaks:
      "a type parameter's dictionary says no `fold` of its own where its value's may be the crate's, `Reach::Sure`'s answer: generic code's `map().fuse().fold(..)` of the crate's iterator that writes its `fold` never calls it (#621, #623)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                let folds = recognition.reaches_its_own(ty, OwnStep::Fold, Reach::May)\n",
    replace: "                let folds = recognition.reaches_its_own(ty, OwnStep::Fold, Reach::Sure)\n",
    tests: ["test/corpus.test.ts", "-t", "^own_steps_a_type_parameter_may_reach.rs$"],
  },
  {
    name: "type-parameter-rfold-unsaid",
    breaks:
      "a type parameter's `DoubleEndedIterator` dictionary has no `rfold`, `$foldBack`, so a compiled `peekable()`'s `rfold` whose source's own `rfold` ran, the crate's, drops it again after (#649)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: '                    .then(|| Expr::helper("$foldBack")),\n',
    replace: '                    .then(|| Expr::helper("$foldBack"))\n                    .filter(|_| false),\n',
    tests: ["test/corpus.test.ts", "-t", "^own_steps_a_type_parameter_may_reach.rs$"],
  },
  {
    name: "slicing-undictionaried",
    breaks: "a `Vec`'s `Iterator` dictionary doesn't say its `advance_by` drops a slice, so generic code given it as it is, a struct's field, drops what its `nth_back` passes from the back, 7, 6, 5, where std's slice drops 5, 6, 7 (#704)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        if self.slice_seen(ty, true).is_some() {\n",
    replace: "        if false && self.slice_seen(ty, true).is_some() {\n",
    tests: ["test/corpus.test.ts", "-t", "^nth_passes_a_slice_or_each.rs$"],
  },
  {
    name: "repeat-cycle-refused",
    breaks: "`cycle()` of a `repeat` finds no `next` for it, and is refused (#1139)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                || crate::recognition::is_repeat(self.tcx, ty) =>\n",
    replace: "                || false =>\n",
    tests: ["test/corpus.test.ts", "test/iterator-forms.test.ts", "-t", "^repeats_stepped_from_their_backs.rs$|^repeats_stepped_from_their_backs with"],
  },
  {
    name: "box-dictionary-passes-folds",
    breaks: "a `Box<I>`'s dictionary of `I`'s passes on `I`'s own `count` and `fold`, which std's `Box<I>` never calls (#1611)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let passed: Vec<String> = (crate::recognition::Wrapper::BoxSized.own_methods())\n",
    replace: "        let passed: Vec<String> = ([\"next\", \"size_hint\", \"nth\", \"last\", \"count\", \"fold\"].into_iter())\n",
    tests: ["test/corpus.test.ts", "-t", "^boxed_iterator_steps_as_std_box_does.rs$"],
  },
  {
    name: "into-iter-bound-dictionary-foldless",
    breaks: "generic code's dictionary of `T::IntoIter`'s `DoubleEndedIterator`, of the crate's iterator made a JS iterator, has no `rfold`, so std's compiled `Rev` whose `fold` reaches the iterator's own `rfold`, which drops it, drops it again, `drop folded` twice (#1604)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        if double_ended {\n            let rfold = crate::bindings::trait_method_name(self.tcx, trait_id, \"rfold\");\n",
    replace: "        if false && double_ended {\n            let rfold = crate::bindings::trait_method_name(self.tcx, trait_id, \"rfold\");\n",
    tests: ["test/corpus.test.ts", "test/iterator-forms.test.ts", "-t", "^into_iter_bound_stepped_from_its_back.rs$|^into_iter_bound_stepped_from_its_back with"],
  },
  {
    name: "js-iterator-dictionary-inline",
    breaks: "generic code given a JS iterator's steps gets its own object of the runtime's steps, `{ next: $next, fold: $foldOf, nth: $nth, last: $last, count: $count }`, not the one named dictionary, `$jsIterator` (#1681)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        if props == named(\"$next\", \"$nth\", \"$last\") {\n",
    replace: "        if false && props == named(\"$next\", \"$nth\", \"$last\") {\n",
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^lazy_range_nth_given_to_generic_code.rs$"],
  },
  {
    name: "js-iterator-some-dictionary-inline",
    breaks: "generic code given a JS iterator of items that look like `None` gets its own object of the runtime's boxing steps, not `$jsIteratorSome` (#1681)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        if props == named(\"$nextSome\", \"$nthSome\", \"$lastSome\") {\n",
    replace: "        if false && props == named(\"$nextSome\", \"$nthSome\", \"$lastSome\") {\n",
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^blanket_default_beside_an_unmet_clause.rs$"],
  },
  {
    name: "box-compiled-dictionary-unboxed",
    breaks: "a `Box` of std's compiled iterator has no `DoubleEndedIterator` dictionary of its own in the build of std's iterator structs, so generic code given it, a `rev()`'s, is refused (#1995)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                if let Some(inner) = boxed\n                    && self.compiled_step(inner, trait_id, name) =>\n",
    replace: "                if let Some(inner) = boxed.filter(|_| false)\n                    && self.compiled_step(inner, trait_id, name) =>\n",
    tests: ["test/corpus.test.ts", "test/iterator-forms.test.ts", "-t", "^boxed_iterator_folded_as_std_passes_it_on.rs$|^boxed_iterator_folded_as_std_passes_it_on with"],
  },
  {
    name: "mut-ref-dictionary-rfold-by-back",
    breaks: "a sized `&mut I`'s `DoubleEndedIterator` dictionary has no `rfold`, so std's compiled `Rev` of it folds by `next_back`, a `take()`'s skipped items 4 then 5, where std's `&mut I` folds by `I`'s `try_rfold`, 5 then 4 (#2002)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                Some(Passed::ByTry) => try_rfold.cloned().map(folded_by_try),\n",
    replace: "                Some(Passed::ByTry) => None,\n",
    tests: ["test/iterator-forms.test.ts", "-t", "^lent_take_of_a_vec_folded_from_its_back with"],
  },
  {
    name: "dictionary-len-of-own-by-hint",
    breaks: "a dictionary of the crate's exact-sized iterator, given as it is, `{ len }`, isn't `user_len`'s where its impl writes its own `len`, but another arm's, as a `rev()` of it passes it on (#2073)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            (false, None) if self.is_user_iterator(ty) => {\n",
    replace: "            (false, None) if self.is_user_iterator(ty) && self.recognition().own_len(ty).is_none() => {\n",
    tests: ["test/corpus.test.ts", "-t", "^own_provided_methods_given_through_bounds\\.rs$"],
  },
  {
    name: "mut-ref-back-entries-unfiltered",
    breaks: "a `&mut I`'s `DoubleEndedIterator` dictionary passes on each of `back_steps` of `I`'s, its `rfold` too, where std's sized `&mut I` folds from its back by `I`'s `try_rfold` (`Wrapper::passes`, ADR 0928, #2000)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                    .filter(|&&method| wrapper.passes(method) == Passed::Own)\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^mut_of_an_iterator_passes_on_what_std_does\\.rs$"],
  },
  {
    name: "compiled-back-dictionary-advance-back-by-ungiven",
    breaks:
      "a compiled struct's `DoubleEndedIterator` dictionary carries no `advance_back_by`, so std's compiled `Rev::advance_by` of it steps it back one at a time, an `enumerate()`'s source's items dropped back to front where std drops them as one slice (#2125)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                    _ if self.compiled_step(ty, trait_id, method) => {\n",
    replace: '                    _ if method == "nth_back" && self.compiled_step(ty, trait_id, method) => {\n',
    tests: ["test/iterator-forms.test.ts", "-t", "^enumerate_advanced_from_its_back_by_its_source with std's iterator structs$"],
    env: { ITERATOR_FORMS: "corpus" },
  },
  {
    name: "box-dictionary-lent-unsaid",
    breaks: "a `Box` of std's adapter given through a trait, `impl Is<I>`, is given `I`'s plain dictionary, `{ next: $next }`, so generic code steps the adapter itself, asking its own `fold`, which reaches the crate's, where std's `Box<I>` folds by its `next` (#2185)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        props.extend(self.lent_entry(ty));\n        // Of a JS iterator",
    replace: "        // Of a JS iterator",
    tests: ["test/corpus.test.ts", "-t", "^wrapper_given_by_a_dictionary_steps_as_std_does.rs$"],
  },
  {
    name: "mut-ref-dictionary-lent-unsaid",
    breaks: "a `&mut` of std's adapter given through a trait is given the adapter's dictionary as it is, so generic code folds it by the adapter's own `fold`, reaching the crate's, where std's `&mut I` folds by `I`'s `try_fold` (#2187)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        if let js::ExprKind::Object(props, _) = &mut dictionary.kind {\n            props.extend(self.lent_entry(ty));\n",
    replace: "        if let js::ExprKind::Object(props, _) = &mut dictionary.kind {\n",
    tests: ["test/corpus.test.ts", "-t", "^wrapper_given_by_a_dictionary_steps_as_std_does.rs$"],
  },
  {
    name: "boxed-iterator-bound-as-a-js-iterator",
    breaks:
      "a `Box<I>` whose `I` another bound gives as it is, `impl Is<Box<I>>`'s, is given a JS iterator's `Iterator` dictionary, `{ next: $next }`, which steps the crate's own value as an array: its `skip(0).count()` is 1 where Rust's is 3, and it drops before it's stepped (#2223)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            Some(given) => Ok(given),\n",
    replace: "            Some(given) if ty.boxed_ty().is_none() => Ok(given),\n            Some(_) => self.iterator_dictionary(ty, span),\n",
    tests: ["test/corpus.test.ts", "-t", "^boxed_source_given_as_it_is_by_another_bound.rs$"],
  },
  {
    name: "given-marked-knowing-its-back-ungiven",
    breaks:
      "a type parameter's value made a JS iterator its maker gave no back, `$given(it, IIterator)`, is marked as knowing it, so an enumeration of a `Box<I>` generic code reads back, stepped from its back, is taken as it is: `enumerated.iter.back is not a function` (#2369)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        let knows_back = back.is_some();\n",
    replace: "        let knows_back = true;\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_box_enumerated_from_its_back.rs$"],
  },
  {
    name: "given-remade-as-given",
    breaks:
      "a `$given(src, IIterator)` made again knowing more is a `$given` of the JS iterator, whose dictionary steps the `$given` as though it were `src` (#1981, #2369)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            Some(src) => src.clone(),\n",
    replace: "            Some(_) => value,\n",
    tests: ["test/corpus.test.ts", "-t", "^from_iter_of_a_bound_reference.rs$"],
    snapshots: true,
  },
  {
    name: "boxed-extension-dictionary-refused",
    breaks:
      "a held `Enumerate<Box<I>>` of generic code's, std's compiled struct, asks the box's `ExactSizeIterator` and `DoubleEndedIterator`, which its caller's dictionaries of `I` give: refused, \"the `ExactSizeIterator` of a `std::boxed::Box<I>`\" (#2369)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "        if ty.peel_refs().boxed_ty().is_some()\n            && let Some(given) = self.iterator_evidence(ty, trait_id)\n",
    replace: "        if false\n            && let Some(given) = self.iterator_evidence(ty, trait_id)\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_box_enumerated_from_its_back.rs$"],
  },
  {
    name: "boxed-is-empty-passed",
    breaks:
      "a `Box<I>`'s `ExactSizeIterator` dictionary passes on `I`'s `isEmpty`, which no dictionary carries: `{ len, isEmpty: IExactSizeIterator.isEmpty }`, `undefined` (#2369)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            .filter(|&name| declares(name) && name != \"is_empty\")\n",
    replace: "            .filter(|&name| declares(name))\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_box_enumerated_from_its_back.rs$"],
    snapshots: true,
  },
  {
    name: "own-provided-undictionaried",
    breaks: "a crate's iterator's `Iterator` dictionary carries no `provided` object, so the JS iterator `$given` makes of it carries none of its own, and generic code given it by a dictionary runs std's `partition` (#2414, #2421)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            true => (self.own_provided(ty, span)?.into_iter())\n",
    replace: "            true => (self.own_provided(ty, span)?.into_iter().take(0))\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "dictionary-count-by-its-reach",
    breaks: "generic code's dictionary of std's adapter carries the form's own `count`, `$count`, only where it reaches the crate's own steps, never where std's `count` asks a hint that may run the crate's code, so generic code's count of it asks none (#2112, Change A step 3f)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "                        .owns_its_step(ty, OwnStep::Count)\n",
    replace: "                        .reaches_its_own(ty, OwnStep::Count, Reach::Sure)\n",
    tests: ["test/corpus.test.ts", "-t", "^skip_try_fold.rs$"],
    snapshots: true,
  },
  {
    name: "std-struct-dictionary-unprovided",
    breaks: "std's compiled struct's `Iterator` dictionary carries none of what its impl writes of `DoubleEndedIterator`, so generic code given a `W<Fuse<C>>`'s field runs std's `rfind`, `Some(2)` where native runs the own `Some(44)` (#2653)",
    file: "crates/rust-js-lower/src/iterators/dictionaries.rs",
    find: "            false if crate::recognition::is_compiled_std_iterator(self.tcx, ty) => {\n",
    replace: "            false if false => {\n",
    tests: ["test/corpus.test.ts", "-t", "^rfind_an_iterator_writes_forwarded_by_fuse\\.rs$"],
  },
];
