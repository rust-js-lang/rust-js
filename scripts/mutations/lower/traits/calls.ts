// Mutations of crates/rust-js-lower/src/traits/calls.rs (ADR 0093).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "placed-dictionary-unadapted",
    breaks:
      "the dictionaries of a fieldless enum's iterator generic code holds in a place are its own, so its `size_hint(&self)` is given the place, printing `[object Object]`, and its `clone()` gives the place itself (#2255)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                            let made = match self.placed_dictionary(id, (declared, bound), span)? {\n",
    replace: "                            let made = match None::<Expr> {\n",
    tests: ["test/corpus.test.ts", "-t", "^non_object_iterator_given_to_generic_code\\.rs$"],
  },
  {
    name: "default-dictionaries-kept",
    breaks:
      "a compiled std function's call writes each default dictionary it takes where it's given none, `{ next: $next }`, at its end (ADR 0995)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                && is_plain_dictionary(last, *default)\n",
    replace:
      "                && is_plain_dictionary(last, *default)\n                && false\n",
    tests: ["test/corpus.test.ts", "-t", "^std_map.rs$"],
    snapshots: true,
  },
  {
    name: "identity-eq-impl-called",
    breaks:
      "`a == b` of two values of a type equal only to itself calls its `eq`, `fiberPartialEq_eq(a, b)`, not `a === b` as of references to them (ADR 0864, amended)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            && self.eq_by_address(tr.self_ty());\n",
    replace: "            && false;\n",
    tests: [
      "test/lowering-collections.test.ts",
      "-t",
      "a type equal only to itself",
    ],
  },
  {
    name: "dyn-mut-self-given-value",
    breaks:
      "`d.bump()` of a `&mut dyn Counter` gives the `&mut self` method the pair's `value`, a number with no box to write",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                (if by_mut { pair } else { Expr::held(pair) }, dictionary)\n",
    replace: "                (Expr::held(pair), dictionary)\n",
    tests: ["test/corpus.test.ts", "-t", "dyn_mut"],
  },
  {
    name: "own-evidence-unpassed",
    breaks:
      "`SShape.describe(s, label)` in generic code isn't given `T`'s `Display`, and the entry reads `undefined`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let location = self.caller_location(span);\n        values.extend(self.own_evidence(id, generic_args, Some(location), None, span)?);\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "generic_trait_methods"],
  },
  {
    name: "entry-evidence-in-trait-order",
    breaks:
      "a generic method's entry passes the trait's evidence in the trait's order, where `Square`'s `tagged` declares `A: Debug + Clone`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    .position(|&d| self.tcx.erase_and_anonymize_regions(d) == here)\n",
    replace: "                    .position(|_| true)\n",
    tests: ["test/corpus.test.ts", "-t", "generic_trait_methods"],
  },
  {
    name: "const-args-unpassed",
    breaks:
      "`sum([1, 2, 3])` isn't given its `N`, and the loop runs to `undefined`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                Slot::Const(index) => values.push(self.const_arg(args.const_at(index as usize), span)?),\n                Slot::Bound(declared) => {\n",
    replace:
      "                Slot::Const(_) => {}\n                Slot::Bound(declared) => {\n",
    tests: ["test/corpus.test.ts", "-t", "const_generics"],
  },
  {
    name: "operator-entry-named-output",
    breaks:
      "a number's `Add` dictionary's entry is named for its `Output`, not `add`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            .in_definition_order()\n            .find(|item| item.is_fn())\n",
    replace: "            .in_definition_order()\n            .next()\n",
    tests: ["test/corpus.test.ts", "-t", "generic_operators"],
  },
  {
    name: "known-into-through-dictionary",
    breaks:
      '`i % 2` and `"paren".into()`, of known types, are a dictionary\'s call, `{ rem: .. }.rem(i, 2)`, not `i % 2`',
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            && (!tr.args.has_non_region_param() || (conversion && self.evidence_for(tr).is_none()))\n",
    replace: "            && false\n",
    tests: [
      "test/lowering-iterators.test.ts",
      "-t",
      "a range made where it's stepped from MIR is its numbers",
    ],
  },
  {
    name: "dyn-error-other-methods",
    breaks:
      "a method std provides, called through a `dyn Error`, is its dictionary's, which hasn't it, and JS throws",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            if !self.krate.foreign.compiled_by_rust_js(trait_id)\n                && self.tcx.defaultness(id).has_value()\n                && !in_std_dictionary(self.tcx, id)\n            {",
    replace: "            if false\n            {",
    tests: [
      "test/diagnostics.test.ts",
      "-t",
      "a provided method of a dyn io::Write",
    ],
  },
  {
    name: "own-const-not-given",
    breaks: "a call through a dictionary of `repeat::<3>` gives no `3`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                Slot::Const(index) => values.push(self.const_arg(generic_args.const_at(index as usize), span)?),\n",
    replace: "                Slot::Const(_) => {}\n",
    tests: ["test/corpus.test.ts", "-t", "const_generic_traits"],
  },
  {
    name: "method-evidence-consts-missing",
    breaks:
      "a generic method's entry with a const parameter and a bound gives no const value",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                Slot::Const(index) => values.push(self.const_arg(args.const_at(index as usize), span)?),\n                Slot::Bound(bound) => {\n                    let here = ty::EarlyBinder::bind(self.tcx, bound)\n",
    replace:
      "                Slot::Const(_) => {}\n                Slot::Bound(bound) => {\n                    let here = ty::EarlyBinder::bind(self.tcx, bound)\n",
    tests: ["test/corpus.test.ts", "-t", "const_generic_traits"],
  },
  {
    name: "type-facts-not-given",
    breaks:
      "a call of a generic function that asks `size_of::<T>()` gives it no size",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    }\n                    values.push(self.type_fact_value(of, fact, span)?);\n                }\n",
    replace:
      "                    }\n                    let _ = (of, fact);\n                }\n",
    tests: ["test/corpus.test.ts", "-t", "type_facts"],
  },
  {
    name: "to-string-through-dictionary",
    breaks:
      "`x.to_string()` of a known type, or a `dyn ToString`, goes through a dictionary it's made for it",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if Some(trait_id) == self.to_string_trait() {\n            return Ok(None);\n        }",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^(fmt_error_to_string|whole_counters).rs$"],
    snapshots: true,
  },
  {
    name: "dictionary-call-own-drops-missing",
    breaks:
      "a generic method called through a dictionary is given no drop for its own type parameters",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                            self.held_drop_function(ty, iterated, span)?\n",
    replace: "                            None\n",
    tests: ["test/corpus.test.ts", "-t", "generic_method_drops"],
  },
  {
    name: "dyn-receiver-evaluated-twice",
    breaks:
      "a `dyn` method call's receiver with effects, as `make(&c).add(..)`, runs once for its value and again for its impl",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            let pair = if !receiver.reads_same() {",
    replace: "            let pair = if false {",
    tests: ["test/corpus.test.ts", "-t", "std_errors_boxed"],
    snapshots: true,
  },
  {
    name: "drops-by-need-unmarked",
    breaks:
      "a call gives every drop its callee took before, where it now takes only those it uses",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                true => Some(self.drop_argument(id, index, (ty, iterated), span)?),\n",
    replace:
      "                true => self.held_drop_function(ty, iterated, span)?,\n",
    tests: ["test/crates-pairs-3.test.ts", "-t", "drops_by_need"],
  },
  {
    name: "own-borrow-mut-guarded",
    breaks:
      "the crate's own `borrow_mut()`, whose trait needs its `Borrow`, is refused as a std call taking what it borrows as",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        Ok(match self.is_rust_fn(def_id) || crates {",
    replace: "        Ok(match self.is_rust_fn(def_id) {",
    tests: ["test/corpus.test.ts", "-t", "user_as_mut"],
  },
  {
    name: "cow-eq-borrowed-left-whole",
    breaks: '`cow == "a"` reads `"a"._0`, as if both were `Cow`s',
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    false => self.cow_side(a, lhs),\n",
    replace: "                    false => (a, lhs),\n",
    tests: ["test/corpus.test.ts", "-t", "^cow_compare.rs$"],
  },
  {
    name: "cow-eq-borrowed-right-whole",
    breaks: '`"a" == cow` compares the text with the `Cow` object',
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    false => self.cow_side(b, rhs),\n",
    replace: "                    false => (b, rhs),\n",
    tests: ["test/corpus.test.ts", "-t", "^cow_compare.rs$"],
  },
  {
    name: "os-str-beside-path-as-text",
    breaks: "an `OsStr` beside a path compares as text, `a//b` not `a/b`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    true => self.eq_value(a, b, rhs, same_none, span, out)?,\n",
    replace:
      "                    true => self.eq_value(a, b, lhs, same_none, span, out)?,\n",
    tests: ["test/corpus.test.ts", "-t", "^path_compare.rs$"],
  },
  {
    name: "dyn-pair-parts-spilled",
    breaks:
      "a call through a struct's `dyn` field spills its pair, `receiver.impl.to_val(receiver.value)`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let parts = match &receiver.kind {\n",
    replace: "        let parts = match &Expr::js_undefined().kind {\n",
    tests: ["test/corpus.test.ts", "-t", "^dyn_struct_tails.rs$"],
    snapshots: true,
  },
  {
    name: "library-facts-ungiven",
    breaks:
      "a library's function that asks its type parameter's size isn't given it by its consumer",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            false => super::foreign_facts(self.tcx, self.krate.foreign, id),\n",
    replace: "            false => Vec::new(),\n",
    tests: ["test/crates.test.ts", "-t", "size of its consumer's type"],
  },
  {
    name: "impl-method-iterator-arg-unwrapped",
    breaks:
      "a trait impl's method given the crate's iterator where a generic iterator goes gets its struct, which JS can't step",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            self.crossing_into(\n                (instance.def_id(), instance.args),\n                &mut values,\n                Arguments::Formed,\n                span,\n                out,\n            )?;\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^std_projection_drops.rs$"],
  },
  {
    name: "dyn-fact-given",
    breaks:
      "a type's fact of a `dyn` given to generic code is its own, where rustc calls the `dyn`'s value's",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            if matches!(of.kind(), ty::Dynamic(..)) {\n",
    replace: "            if false {\n",
    tests: ["test/diagnostics.test.ts", "-t", "a type's fact of a dyn"],
  },
  {
    name: "dyn-untracked-declaration-given-caller",
    breaks:
      "a `dyn`'s call of a method only an impl tracks gives the call's location, where rustc's shim gives the impl's definition's",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let location = tracks_caller(self.tcx, id).then(|| self.caller_location(span));\n",
    replace: "        let location = Some(self.caller_location(span));\n",
    tests: ["test/corpus.test.ts", "-t", "^track_caller_traits.rs$"],
  },
  {
    name: "dictionary-call-location-unpassed",
    breaks:
      "a call through a dictionary of a method whose entries take its caller's location gives none",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                ));\n            }\n            match slot {\n                Slot::Location => values.extend(location.take()),\n",
    replace:
      "                ));\n            }\n            match slot {\n                Slot::Location => values.extend(location.take().filter(|_| false)),\n",
    tests: ["test/corpus.test.ts", "-t", "^track_caller_traits.rs$"],
  },
  {
    name: "generic-method-entry-location-lost",
    breaks:
      "an impl's generic method that reads its caller's location, through a dictionary, is given none",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        for slot in self.evidence_slots(method, Scope::Whole) {\n            match slot {\n                Slot::Location => values.extend(location.take()),\n",
    replace:
      "        for slot in self.evidence_slots(method, Scope::Whole) {\n            match slot {\n                Slot::Location => values.extend(location.take().filter(|_| false)),\n",
    tests: ["test/corpus.test.ts", "-t", "^track_caller_traits.rs$"],
  },
  {
    name: "dictionary-iterator-unconverted",
    breaks:
      "a range given a trait's method through its dictionary, `c.extend(0..n)` of a `C: Extend`, or a `&mut Self` given as it is, isn't a JS iterator",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        self.crossing_into((id, generic_args), &mut values, Arguments::Formed, span, out)?;\n        if let Some(receiver) = receiver {",
    replace: "        if let Some(receiver) = receiver {",
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^(generic_extend|self_given_on_as_into_iter).rs$",
    ],
  },
  {
    name: "own-evidence-facts-ungiven",
    breaks:
      "a call through a dictionary gives none of what the method asks of its own type parameters",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    let of = self.drop_slot_of(id, index, generic_args);\n                    values.push(self.type_fact_value(of, fact, span)?);\n",
    replace:
      "                    let of = self.drop_slot_of(id, index, generic_args);\n                    let _ = (of, fact);\n",
    tests: ["test/corpus.test.ts", "-t", "^own_type_facts.rs$"],
  },
  {
    name: "method-evidence-facts-ungiven",
    breaks:
      "an entry calls an impl's method with none of what it asks of its type parameters",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    values.push(value);\n",
    replace: "                    let _ = value;\n",
    tests: ["test/corpus.test.ts", "-t", "^own_type_facts.rs$"],
  },
  {
    name: "std-conversion-through-dictionary",
    breaks:
      "a conversion no bound gives, of a generic type, `NonNull::from(&mut Impl<E>)` or `BTreeMap::from([(V, u32); 1])`, is asked of a dictionary, and refused",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            && (!tr.args.has_non_region_param() || (conversion && self.evidence_for(tr).is_none()))\n",
    replace: "            && !tr.args.has_non_region_param()\n",
    tests: ["test/corpus.test.ts", "-t", "^(generic_from|generic_map_made_by_entry|pointer_relayout).rs$"],
  },
  {
    name: "dyn-mut-self-always-pair",
    breaks:
      "a `&mut dyn` of a trait that extends `Iterator` is given its pair, which its dictionary steps as the value",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let by_mut = self.param_is_box(id, 0);\n",
    replace: "        let by_mut = true;\n",
    tests: ["test/corpus.test.ts", "-t", "^extension_trait_params.rs$"],
  },
  {
    name: "into-iter-held-written-in-place",
    breaks:
      "`into_iter()` of one whose `IntoIter` is held as it is is std's written in place, refused",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "known_here) && !self.holds_into_iter(tr.self_ty()) {",
    replace: "known_here) {",
    tests: ["test/corpus.test.ts", "-t", "^into_iter_held_as_it_is.rs$"],
  },
  {
    name: "fused-impl-not-picked",
    breaks:
      "a std-private trait's call whose impl `I` being a `FusedIterator` picks takes the impl rustc selects for `I: Iterator` alone, so a `FusedIterator`'s `Fuse` drops it as it ends",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: '                called = Expr::cond(tested.expect("a fact picks it"), special, called);\n',
    replace:
      '                called = Expr::cond(tested.expect("a fact picks it"), called.clone(), called);\n',
    tests: ["test/std-package.test.ts"],
  },
  {
    name: "operator-right-side-unchecked",
    breaks:
      "`f64: Mul<V2>` is a number's `*`, where it's the crate's impl, and gives `NaN`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        tr.args\n            .types()\n            .all(|t| crate::representation::Num::of(t.peel_refs()).is_some() || t.peel_refs().is_bool())",
    replace:
      "        [tr.self_ty()]\n            .into_iter()\n            .all(|t| crate::representation::Num::of(t.peel_refs()).is_some() || t.peel_refs().is_bool())",
    tests: ["test/corpus.test.ts", "-t", "generic_operators"],
  },
  {
    name: "dictionary-big-shift-amount",
    breaks:
      "a dictionary's `Shl<u64>` of a `u32` shifts a JS number by a BigInt, which JS throws at",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "let b = crate::std_types::number::shift_amount_of(op, b.expect(\"two operands\"), ty, tr.args.type_at(1));",
    replace: "let b = b.expect(\"two operands\");",
    tests: ["test/corpus.test.ts", "-t", "generic_bitwise_operators"],
  },
  {
    name: "mut-mut-object-to-generic-given",
    breaks:
      "a `&mut &mut` of an object given to generic code is a box short, read as the object's field of `undefined`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if crate_call\n            && let Some(ty) = generic_args.types().find(|&ty| {\n",
    replace:
      "        if false\n            && let Some(ty) = generic_args.types().find(|&ty| {\n",
    tests: ["test/corpus.test.ts", "-t", "^mut_mut_object_to_generic.rs$"],
  },
  {
    name: "rest-value-read-as-dyn",
    breaks:
      "a closure's rest arguments read, `args.iter()`, through the js crate's `Deref` of a `dyn Rest`, is taken for the `dyn`'s dictionary's, refused",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if bindings::reads_rest_value(self.tcx, trait_id, tr.self_ty()) {\n",
    replace: "        if false {\n",
    tests: ["test/rest-parameters.test.ts", "-t", "React's cache"],
  },
  {
    name: "given-evidence-ignored",
    breaks:
      "std's compiled `try_fold` a JS iterator's `tryFold` calls is given a `ControlFlow`'s `Try`, not `$tryOf(broke)`, so what breaks it isn't asked (ADR 0913)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                        Some((_, dictionary)) => values.push(dictionary.clone()),\n",
    replace:
      "                        Some(_) => values.push(self.dictionary(bound, span)?),\n",
    tests: [
      "test/std-package.test.ts",
      "-t",
      "the committed @rust-js/std is std's bodies",
    ],
  },
  {
    name: "identity-eq-trait-call-resolved",
    breaks:
      "a trait call of `==` of a type whose `PartialEq` is `ptr::eq` without a `Hash` resolves to the impl's `eq`",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            && self.eq_by_address(tr.self_ty());\n",
    replace: "            && self.equal_only_to_itself(tr.self_ty());\n",
    tests: ["test/lowering-dictionaries.test.ts", "-t", "identity PartialEq"],
  },
  {
    name: "instance-facts-library",
    breaks:
      "what a function a consumer compiles asks of its type parameters is read of its library's manifest, which has none of it, so `footprint` is given no size (ADRs 0145, 0914)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            || self.krate.foreign.is_instance(id)\n            || crate::recognition::compiled_std_body",
    replace: "            || crate::recognition::compiled_std_body",
    tests: ["test/crates-compiled-here.test.ts", "-t", "program's, alone or a dependency"],
  },
  {
    name: "given-drop-ignored",
    breaks:
      "a drop given for a type parameter by index, a compiled fold's `B`'s, is the type's own, `undefined` of `()` (#424)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                Slot::Drop(index) if let Some((_, drop)) = dropped.iter().find(|(at, _)| *at == index) => {",
    replace:
      "                Slot::Drop(index) if false && let Some((_, drop)) = dropped.iter().find(|(at, _)| *at == index) => {",
    tests: [
      "test/std-package.test.ts",
      "-t",
      "the committed @rust-js/std is std",
    ],
  },
  {
    name: "class-trait-call-through-dictionary",
    breaks:
      "a method of a trait of classes is called through a dictionary no class has, `reactDOMRootRootType.render(a, 1)`, not `a.render(1)` (rd283)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if crate::classes::is_class_trait(self.tcx, trait_id) {\n",
    replace: "        if false {\n",
    tests: ["test/classes-traits.test.ts"],
  },
  {
    name: "subclass-method-called-on-its-impl",
    breaks: "a Rust call of a class component's method, `label.render()`, is `Label.render(label)`, which its class has no static of",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if crate::classes::base_class(self.tcx, trait_id).is_some() && !bindings::is_binding(self.tcx, id) {\n",
    replace: "        if false && !bindings::is_binding(self.tcx, id) {\n",
    tests: [
      "test/class-components.test.ts",
      "-t",
      "an ES class React renders"
    ]
  },
  {
    name: "operator-through-dictionary-refused",
    breaks:
      "`a * b` of a library's type whose `mul` its JS reaches only through the dictionary it exports, rust_decimal's `Decimal`'s, is refused, `calling std::ops::Mul::mul`, where it's `digitsMul.mul(a, b)` (#468, ADR 0914, amended)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if !identity && let Some((instance, entry)) = self.dictionary_entry(id, generic_args, values.len(), span)? {\n",
    replace:
      "        if false\n            && let Some((instance, entry)) = self.dictionary_entry(id, generic_args, values.len(), span)?\n        {\n",
    tests: ["test/crates-pairs-1.test.ts", "-t", "two crates: operator_through_dictionary"],
  },
  {
    name: "own-method-through-dictionary-skipped",
    breaks:
      "a call of a library's impl's own method its JS reaches only through the dictionary it exports, `Picky`'s own `max`, an `A: PartialEq<B>`'s own `ne`, is taken for std's of what it's recognized as, written in place (#1023)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if !identity && let Some((instance, entry)) = self.dictionary_entry(id, generic_args, values.len(), span)? {\n",
    replace:
      "        if !identity\n            && !matches!(self.recognition().trait_call(id, trait_id), Some(TraitCall::Equality { .. } | TraitCall::Ordering))\n            && let Some((instance, entry)) = self.dictionary_entry(id, generic_args, values.len(), span)?\n        {\n",
    tests: ["test/crates-pairs-1.test.ts", "-t", "two crates: library_own_methods_through_its_dictionary"],
  },
  {
    name: "subclass-getter-read-called",
    breaks: "a Rust call of a getter of the binding's class a class extends is a call, `d.type()`, of the string its getter gives (rd679)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            if crate::classes::extended_getter(self.tcx, id) {\n",
    replace: "            if false {\n",
    tests: ["test/binding-subclasses.test.ts", "-t", "is its class's getter"],
  },
  {
    name: "subclass-getter-read-moved",
    breaks: "a read of a getter of the binding's class a class extends is taken for a field's, moved past a call after it, its body's `println!` after that call's (rd679)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                return Ok(Some(method.answered_by_a_getter()));\n",
    replace: "                return Ok(Some(method));\n",
    tests: ["test/binding-subclasses.test.ts", "-t", "is its class's getter"],
  },
  {
    name: "generic-ne-by-eq",
    breaks: "generic `a != b` is `!(a == b)`, where Rust calls `ne`, an impl's own (#962)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            if negate && !identity && self.own_ne_between(lhs, rhs) {\n",
    replace: "            if negate && !identity && false && self.own_ne_between(lhs, rhs) {\n",
    tests: ["test/corpus.test.ts", "-t", "^own_ne_max_min_clamp.rs$"],
  },
  {
    name: "ne-between-types-by-eq",
    breaks:
      "`a != b` of two types, a generic `T: PartialEq<U>`'s or `&a != &b` of an `A: PartialEq<B>` that writes its own `ne`, is `!(a == b)`, where Rust calls its `ne` (#962, #1023)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            if negate && !identity && self.own_ne_between(lhs, rhs) {\n",
    replace: "            if negate && !identity && lhs.peel_refs() == rhs.peel_refs() && self.own_ne(lhs) {\n",
    tests: ["test/corpus.test.ts", "-t", "^(own_ne_max_min_clamp|ne_between_references_of_two_types).rs$"],
  },

  {
    name: "library-entry-own-evidence-ungiven",
    breaks: "a consumer's call of a library impl's own generic method through its exported dictionary gives its arguments alone, none of the method's own bounds' evidence, `Self::Item: IntoIterator`'s dictionary: `TypeError` reading `intoIter` (#1080)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            let values = self.through_dictionary(id, generic_args, values, span, out)?;\n            let called = Expr::call(entry, values);\n",
    replace: "            let called = Expr::call(entry, values);\n",
    tests: ["test/crates-pairs-1.test.ts", "-t", "two crates: library_impl_method_where_clause"],
  },
  {
    name: "hashed-key-borrowed-unrefused",
    breaks: "a hashed set's lookup by what its key's `Borrow` gives, `HashSet<Rc<u32>>::contains(&1)`, is lowered, hashing the `u32` as an `Rc` (ADR 1120)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            .find(|&(key, by)| self.found_by_hash(key) && !self.borrowed_is_the_key(key, by))\n",
    replace: "            .find(|_| false)\n",
    tests: ["test/diagnostics.test.ts", "-t", "Borrow gives"],
  },
  {
    name: "dyn-provided-refused",
    breaks: "a std trait's compiled provided method of a `dyn`, `read_line` of a `dyn BufRead`, is refused",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let compiled_provided = crate::recognition::compiled_instance(self.tcx, id, generic_args);\n",
    replace: "        let compiled_provided = crate::recognition::compiled_instance(self.tcx, id, generic_args) && !matches!(tr.self_ty().kind(), ty::Dynamic(..));\n",
    tests: ["test/corpus.test.ts", "-t", "^io_buf_read.rs$"],
  },
  {
    name: "own-evidence-closed-drop-unseen",
    breaks: "a trait's generic method given a value closed, `$closing`'s, is given its type's drop for it, not the closing's `return()` (#1286)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    drops.push(match closed == Some(ty) {\n",
    replace: "                    drops.push(match closed == Some(ty) && false {\n",
    tests: ["test/corpus.test.ts", "-t", "^own_iterator_collected_by_generic_code_into_own_from_iterator.rs$"],
  },
  {
    name: "dictionary-write-never-fails",
    breaks:
      "a type parameter's write whose result is tested, in a crate whose writes may fail, is taken to succeed: `out.write_all(b\"x\").is_ok()` is `true` of a writer that refuses it, and `match` of it throws (#1398)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            return Ok(Some(self.fmt_result_value(id, generic_args, called)));\n        }\n        Ok(None)\n",
    replace: "            return Ok(Some(called));\n        }\n        Ok(None)\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_write_tested_where_writes_fail.rs$"],
  },
  {
    name: "index-of-a-known-type-not-in-place",
    breaks:
      "`v[i]` of a type known here goes through a dictionary of std's `Index`, so `&words[..]`, an array's `Index<RangeFull>`, is refused where it's std's slice, in place (#1420)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: " && !crate::recognition::indexes_by_dictionary(self.tcx, tr)\n",
    replace: " && false\n",
    tests: ["test/corpus.test.ts", "-t", "^index_through_a_generic_bound.rs$"],
  },
  {
    name: "known-try-conversion-through-dictionary",
    breaks: "a try conversion whose types are known, `char::try_from(65u8)`, goes through a dictionary none gives, refused (#1284)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let conversion = [StdItem::Into, StdItem::From, StdItem::TryInto, StdItem::TryFrom]",
    replace: "        let conversion = [StdItem::Into, StdItem::From]",
    tests: ["test/corpus.test.ts", "-t", "^conversions_through_generic_code.rs$"],
    snapshots: true,
  },
  {
    name: "borrowed-key-always-refused",
    breaks: "every lookup of a hashed table by what its key's `Borrow` gives is refused, of an `Rc` nothing counts too (#1288)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            .find(|&(key, by)| self.found_by_hash(key) && !self.borrowed_is_the_key(key, by))\n",
    replace: "            .find(|&(key, by)| self.found_by_hash(key) && key.peel_refs() != by.peel_refs())\n",
    tests: ["test/corpus.test.ts", "-t", "^hashed_keys_looked_up_by_their_borrow.rs$"],
  },
  {
    name: "dictionary-call-drop-of-what-iterated-made",
    breaks: "a trait's generic method called through a dictionary, given the JS iterator its caller made of the crate's own, is given the iterator type's drop of that JS iterator, `drop Up undefined` (#1511)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                            let iterated = self.iterated_slot(id, index, generic_args, ty);\n",
    replace: "                            let iterated = false;\n",
    tests: ["test/corpus.test.ts", "-t", "^extend_through_a_dictionary_drops_its_iterator\\.rs$"],
  },
  {
    name: "entry-given-facts-unread",
    breaks: "a dictionary's entry gives its default a fact of a slot its method's own where clause bounds, `<Self::Item as IntoIterator>::IntoIter`'s `OneShot`, as no type here, `undefined`, not the one it's given: a `flat_map` of `Option`s hints `(0, None)` (#1613)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    let value = match self.given_fact_of(of, fact) {\n",
    replace: "                    let value = match None::<Expr> {\n",
    tests: ["test/crates-pairs-2.test.ts", "-t", "library_blanket_impl_its_consumer_compiles_gives_its_facts"],
  },
  {
    name: "into-iter-bound-dictionary-the-impls",
    breaks: "generic code's dictionary of `T::IntoIter`'s `DoubleEndedIterator`, the crate's iterator given made a JS iterator, is its impl's, which steps the JS iterator as the struct it isn't (#1604)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                        None if let Some(made) = made => {\n",
    replace: "                        None if let Some(made) = made.filter(|_| false) => {\n",
    tests: ["test/corpus.test.ts", "test/iterator-forms.test.ts", "-t", "^into_iter_bound_stepped_from_its_back.rs$|^into_iter_bound_stepped_from_its_back with"],
  },
  {
    name: "unsayable-slot-given",
    breaks: "a call of a library's generic function that asks of a type nested past what its contract can say is given evidence anyway, and rust-js crashes, a slot past the associated types is a built one (#1713)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                && !self.slot_said(id, index)\n",
    replace: "                && false\n",
    tests: ["test/crates.test.ts", "-t", "nested past its contract is refused"],
  },
  {
    name: "trait-call-drops-unchecked",
    breaks: "a call through a trait's method gives its own type parameters a destructor unchecked, where the default it runs takes none, so the iterator's drop is lost (#2276)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        self.check_drops_given(id, generic_args, span)?;\n        let (mut values, mut drops) = (Vec::new(), Vec::new());\n",
    replace: "        let (mut values, mut drops) = (Vec::new(), Vec::new());\n",
    tests: ["test/diagnostics.test.ts", "-t", "a trait's method that takes no destructor"],
  },
  {
    name: "untaken-fact-unnamed",
    breaks: "a consumer's impl of a library's trait asking a fact of its method's own type parameter the contract doesn't give is refused as any type parameter's fact is, naming neither the fact's method nor the contract (#2285)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        if self.krate.foreign.trait_method_facts(declared).is_none() {\n",
    replace: "        if true {\n",
    tests: ["test/crates-refused.test.ts", "-t", "asking a fact its contract"],
  },
  {
    name: "impl-facts-of-old-contract",
    breaks: "`@rust-js/std`'s build reads what a std impl's methods ask of its parameters from the contract its previous build wrote, so `Zip`'s `Debug` dictionary takes no fact of its sides (#2252)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            || (matches!(self.tcx.def_kind(id), rustc_hir::def::DefKind::Impl { .. })\n",
    replace: "            || (false && matches!(self.tcx.def_kind(id), rustc_hir::def::DefKind::Impl { .. })\n",
    tests: ["test/std-package.test.ts", "-t", "the committed @rust-js/std is std's bodies as the compiler compiles them"],
  },
  {
    name: "own-mut-ref-into-iter-unboxed",
    breaks:
      "a function's own `&mut C: IntoIterator` dictionary, of a `C: Iterator` it holds as it is, is passed on unchanged where its callee holds the `&mut` in its box, so its `into_iter` gives the box (#2336)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                            values.push(self.mut_ref_through_box(bound, own))\n",
    replace: "                            values.push(own)\n",
    tests: ["test/corpus.test.ts", "-t", "^mut_ref_iterator_through_a_reference_bound.rs$"],
  },
  {
    name: "std-operator-entry-takes-no-location",
    breaks: "std's operator entry takes no location, so the one generic code gives is lost and its panic is `<unknown>` (#2324)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                params.push(location.clone().into());\n",
    replace: "",
    tests: ["test/binaries.test.ts", "-t", "through a dictionary, names generic"],
  },
  {
    name: "compiled-consumer-given-raw-self",
    breaks:
      "a compiled std consumer, `partition`'s, is given the crate's iterator as the value it is, not a JS iterator, which it steps by `Iterator.from`, a `TypeError` (#2387)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                && !self.given_self_iterator(instance.def_id())\n",
    replace: "                && false\n",
    tests: ["test/corpus.test.ts", "-t", "^partition_into_own_extend_unwinds.rs$"],
  },
  {
    name: "provided-overridden-shortcut",
    breaks: "a provided method an impl in reach writes is called as std's default over `Self` on a type parameter, so the crate's own `rewind` never runs (#2414)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let overridden = compiled_provided\n            && crate::recognition::overridden_in_reach(self.tcx, id)\n",
    replace: "        let overridden = false\n            && crate::recognition::overridden_in_reach(self.tcx, id)\n",
    tests: ["test/corpus.test.ts", "-t", "^rewind_a_type_writes_is_its_own.rs$"],
  },
  {
    name: "provided-key-not-its-entry-name",
    breaks: "`$provided` looks the method up by its Rust name, `read_line`, where its dictionary's entry is named `readLine` by the naming owner, so the crate's own is never found (#2414)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            let key = bindings::fn_name(self.tcx, id);\n",
    replace: "            let key = self.tcx.item_name(id).to_string();\n",
    tests: ["test/corpus.test.ts", "-t", "^provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "provided-dyn-receiver-its-box",
    breaks: "a `dyn`'s `$provided` entry is given the box the default takes, so its dictionary is read off the box, `undefined`, and the call throws (#2414)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                        given[0] = Expr::held(given[0].clone());\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "provided-dictionary-taken-for-the-value",
    breaks: "a type parameter given a dictionary is asked for its own provided method as the value itself, a struct, which carries none, never the JS iterator its dictionary steps, so std's `partition` runs (#2421)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let Some(dictionary) = self.iterator_evidence(self_ty, iterator) else {\n",
    replace: "        let Some(dictionary) = None::<Expr> else {\n",
    tests: ["test/corpus.test.ts", "-t", "^iterator_provided_methods_a_type_writes_are_its_own.rs$"],
  },
  {
    name: "entry-receiver-crossed",
    breaks: "a dictionary entry's receiver is crossed into the form a compiled body steps `self` in, `$given(w[0], LIterator)`, so a generic impl's own `partition` given its value's dictionary-held inner steps a JS iterator as the impl's value, and throws (#2423, #2421)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            values[0] = receiver;\n",
    replace: "            let _ = receiver;\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_iterator_writing_partition_given_to_generic_code.rs$"],
  },
  {
    name: "given-bound-matched-as-spelled",
    breaks: "a bound the caller gives, `B: Extend<u32>`, isn't matched to the impl's of the same bound spelled `B: Extend<Self::Item>`, either's, so its own provided method's entry is refused where the iterator is made (#2421)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                        self.tcx.erase_and_anonymize_regions(*of) == erased || normalized(*of) == wanted\n",
    replace: "                        self.tcx.erase_and_anonymize_regions(*of) == erased || (false && normalized(*of) == wanted)\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_iterator_writing_partition_given_to_generic_code.rs$"],
  },
  {
    name: "random-access-of-steps-told-the-types",
    breaks: "a type parameter's value std's compiled body steps as a JS iterator, which reads nothing by index, is told its type's random access, a slice iterator's `TrustedRandomAccess`, so std's zip takes its index path and reads `NaN` (#2434)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                        && self.stepped_as_a_js_iterator((id, args, index), of)\n",
    replace: "                        && false\n",
    tests: ["test/iterator-forms.test.ts", "-t", "^zip_of_a_generic_slice_iterator_is_stepped_by_its_steps"],
    env: { ITERATOR_FORMS: "corpus" },
  },
  {
    name: "dictionary-call-unlocated",
    breaks: "a call through a dictionary of a method whose model raises at its caller gives no location, so generic code's `a / b` raises `<unknown>` (#2324, #2457)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            values.extend(self.model_location((id, generic_args), span));\n",
    replace: "",
    tests: ["test/binaries.test.ts", "-t", "through a dictionary, names generic"],
  },
  {
    name: "operator-entry-unlocated",
    breaks: "an integer's `Div` entry takes no location, so generic code's `a / b` raises `<unknown>` (#2324, #2457)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        match self.entry_takes_location(method.def_id, tr.args) {\n",
    replace: "        match false {\n",
    tests: ["test/binaries.test.ts", "-t", "through a dictionary, names generic"],
  },
  {
    name: "own-bound-unplaced",
    breaks: "a method's own bound, a trait default's `Self::Item: IntoIterator`, gives generic code that holds what it makes in a place its plain dictionary, so it holds a unit struct's iterator bare, `$held(undefined)` (#2466)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    let made = match self.placed_dictionary(id, (bound, instantiated), span)? {\n",
    replace: "                    let made = match None::<Expr> {\n",
    tests: ["test/crates-pairs-1.test.ts", "-t", "two crates: library_trait_default_into_iters_items_held_as_no_object"],
  },
  {
    name: "compiled-impl-method-given-a-js-iterator",
    breaks: "a compiled std impl's own `Iterator` method in generic code, `Bytes::next`, is given `Iterator.from(..)` of the struct it reads, and throws a `TypeError` (#2567)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                && self.tcx.trait_of_assoc(instance.def_id()).is_some()\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^generic_bytes_stepped_by_next.rs$"],
  },
  {
    name: "valued-entry-of-the-declared-bound-unasked",
    breaks:
      "an impl whose method gives a write's result given where generic code's bound names the trait's type parameter as its own, `W: Is<T>`, which holds it as a value: the method's error escapes, `$FmtError` (#2559)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                        self.refuse_valued_entry(impl_id, declared, span)?;\n",
    replace: "                        self.refuse_valued_entry(impl_id, bound, span)?;\n",
    tests: ["test/corpus.test.ts", "-t", "^valued_made_by_an_entry_of_a_trait_parameter\\.rs$"],
  },
  {
    name: "forwarded-dispatch-the-crates-alone",
    breaks: "a call of std's `Rev::find` that reaches a library's iterator's own `rfind` isn't seen, as the crate's impls alone are counted, so `dep::C(0).rev().find(p)` runs std's default, `Some(2)` where native runs the library's own `Some(44)` (#2653)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "        let forwarded = match found(Writers::NotStd) {\n",
    replace: "        let forwarded = match found(Writers::TheCrate) {\n",
    tests: ["test/crates-pairs-3.test.ts", "-t", "two crates: library_iterator_find_forwarded_by_std_adapters$"],
  },
  {
    name: "trait-call-resolved-asks-its-definition",
    breaks:
      "a trait call that resolves to std's compiled impl method runs it whatever type it's of: generic code's `clone()` of its `Copied<I>`, the runtime's `$copiedGiven`, is std's `copiedClone_clone`, which reads std's `it`, where a `Copied<Iter<i32>>` is shown elsewhere (#2673)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            && let Some(instance) = self.resolve_self_instance(id, generic_args)?\n            && self.runs_rust_instance(instance)\n",
    replace: "            && let Some(instance) = self.resolve_self_instance(id, generic_args)?\n            && self.is_rust_fn(instance.def_id())\n",
    tests: ["test/corpus.test.ts", "-t", "^copied_and_cloned_of_types_debug_doesnt_show.rs$"],
  },
  {
    name: "forwarded-entries-taken-plain",
    breaks: "a chain of an iterator whose own `find` asks a fact of what it's given is taken to carry it, so its entry is given `p` where it asks the fact first, and reads the closure as that fact (#2653)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "            |of, provided| crate::iterators::in_place_forms::forms_carry(self.tcx, of, provided) && entries_plain();\n",
    replace: "            |of, provided| crate::iterators::in_place_forms::forms_carry(self.tcx, of, provided);\n",
    tests: ["test/diagnostics.test.ts", "-t", "a chain of an iterator whose own find asks a fact of what it's given"],
  },
  {
    name: "call-bound-given-back-unread",
    breaks: "a call's `G: Lend<F>` dictionary, given a `&mut` to a `&mut Box<dyn FnMut>`, gives back the cell its entry makes, which generic code calls as `F`: `f is not a function` (#2706)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                            values.push(self.dictionary_given_back(id, args, declared, made, span)?);\n",
    replace: "                            values.push(made);\n",
    tests: ["test/corpus.test.ts", "-t", "^fn_box_lent_back_through_a_trait_entry\\.rs$"],
  },
  {
    name: "method-bound-given-back-unread",
    breaks: "a trait's generic method's own `G: Lend<F>` dictionary, called through a dictionary and given a `&mut` to a `&mut Box<dyn FnMut>`, gives back the cell its entry makes: `f is not a function` (#2706)",
    file: "crates/rust-js-lower/src/traits/calls.rs",
    find: "                    values.push(self.dictionary_given_back(id, generic_args, bound, made, span)?);\n",
    replace: "                    values.push(made);\n",
    tests: ["test/corpus.test.ts", "-t", "^fn_box_lent_back_through_a_trait_entry\\.rs$"],
  },
];
