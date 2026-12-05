// Mutations of crates/rust-js-lower/src/std_types/any.rs (ADRs 0331, 0692, 0710).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "any-pair-of-a-conditional-kept",
    breaks:
      "a `map` of an `Option` to a `&dyn Any` given to a binding is the pair it made, `o != null ? { value: o, impl } : null`, so JS gets `{value, impl}` (rd170)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                    Some(Expr::cond((**test).clone(), then, otherwise))\n",
    replace: "                    None\n",
    tests: ["test/corpus.test.ts", "-t", "^(any_given_to_a_nullable_parameter|any_mapped_to_a_nullable_parameter).rs$"],
    snapshots: true,
  },
  {
    name: "js-error-downcast-of-panic-unseen",
    breaks:
      "a downcast to `&JsError` of a `dyn Any` an unwind's payload was widened to finds none",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        if thrown && op != AnyOp::DowncastMut {\n",
    replace: "        if false && thrown && op != AnyOp::DowncastMut {\n",
    tests: ["test/lowering-unwind-downcasts.test.ts", "-t", "every unwind"],
  },
  {
    name: "js-error-is-of-panic-unseen",
    breaks:
      "`is::<&JsError>()` of a `dyn Any` an unwind's payload was widened to is `false`, where its downcast finds it",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                AnyOp::Is => Expr::bin(Op::Or, is, panicked),\n",
    replace: "                AnyOp::Is => is,\n",
    tests: ["test/lowering-unwind-downcasts.test.ts", "-t", "every unwind"],
  },
  {
    name: "js-error-box-downcast-of-panic-unseen",
    breaks:
      "`Box::downcast::<&JsError>()` of a `dyn Any` an unwind's payload was widened to is its `Err`, where its `downcast_ref` finds it",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                    Expr::cond(panicked, result::ok(error), result::err(pair)),\n",
    replace: "                    result::err(pair),\n",
    tests: ["test/lowering-unwind-downcasts.test.ts", "-t", "every unwind"],
  },
  {
    name: "downcast-ref-unboxed",
    breaks:
      "`downcast_ref::<Option<u16>>()` of a `None`-looking value isn't boxed",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                let some = if self.boxed_payload(of) {",
    replace: "                let some = if false {",
    tests: ["test/corpus.test.ts", "-t", "dyn_any_generic"],
  },
  {
    name: "downcast-mut-copy",
    breaks: "`downcast_mut::<u8>()` gives the number, so `*n += 1` is lost",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                let found = if self.mut_ref_form(of).is_cell() { pair } else { inside };\n",
    replace: "                let found = if false { pair } else { inside };\n",
    tests: ["test/corpus.test.ts", "-t", "^dyn_any.rs"],
  },
  {
    name: "downcast-err-value",
    breaks: "a failed `downcast` gives the value, not the `Box<dyn Any>`",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                Expr::cond(is, result::ok(found), result::err(pair))\n",
    replace:
      "                Expr::cond(is, result::ok(found), result::err(Expr::held(pair)))\n",
    tests: ["test/corpus.test.ts", "-t", "^dyn_any.rs"],
  },
  {
    name: "binding-given-pair",
    breaks: "a binding taking a `&dyn Any`, any JS value, is given the pair",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        marker || self.recognition().is_dyn_any(ty)\n",
    replace: "        marker\n",
    tests: ["test/snapshots.test.ts", "-t", "async: the generated"],
    snapshots: true,
  },
  {
    name: "type-id-of-supertrait-dyn",
    breaks: "`type_id()` of a `dyn` of a trait under `Any` is an error",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "            id if id.is_some() && id == any_id => dictionary,",
    replace: "            id if id.is_some() => dictionary,",
    tests: ["test/corpus.test.ts", "-t", "^dyn_any.rs"],
  },
  {
    name: "higher-ranked-by-name",
    breaks:
      "`dyn for<'a> T<'a, 'a>` and `.. T<'a, 'static>` share a `TypeId`, their name and their items' ids, not their lifetimes too",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        if parts.bound {\n",
    replace: "        if false {\n",
    tests: ["test/corpus.test.ts", "-t", "dyn_any_generic"],
  },
  {
    name: "type-id-lifetimes-unread",
    breaks:
      "a function pointer's or a `dyn`'s `TypeId` is of its items' ids alone, so `for<'a, 'b> fn(&'a X, &'b Y) -> &'a X` and `.. -> &'b X`, which print alike, are one type (#2616)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        self.lifetimes.push(format!(\"{r:?}\"));\n",
    replace: "",
    tests: ["test/crates-type-ids.test.ts", "-t", "two crates of one name each is from"],
  },
  {
    name: "type-id-fn-pointer-parts-unvisited",
    breaks:
      "a function pointer's `TypeId` is of no part of it, so `fn(v1::X)` and `fn(v2::X)`, of two crates of one name, are one type, as rustc's own hash of it told apart (#2616)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                self.bound = true;\n                Vec::new()\n",
    replace: "                self.bound = true;\n                return ControlFlow::Continue(());\n",
    tests: ["test/crates-type-ids.test.ts", "-t", "two crates of one name each is from"],
  },
  {
    name: "type-id-dyn-traits-unkeyed",
    breaks:
      "a `dyn`'s `TypeId` carries no id of its traits, so `Box<dyn v1::T>` and `Box<dyn v2::T>`, of two crates of one name, are one type (#2616)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                        ty::ExistentialPredicate::AutoTrait(id) => id,\n                    })\n                    .collect()\n",
    replace: "                        ty::ExistentialPredicate::AutoTrait(id) => id,\n                    })\n                    .take(0)\n                    .collect()\n",
    tests: ["test/crates-type-ids.test.ts", "-t", "two crates of one name each is from"],
  },
  {
    name: "type-id-item-key-of-stable-crate-id",
    breaks:
      "an item's id in a `TypeId`'s key is of its crate's `StableCrateId`, of Cargo's `-C metadata`, which hashes where a path dependency is, so the same files built in two directories key their types two ways (#2616)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "    let krate = crate::recognition::crate_identity(tcx, item.krate);\n",
    replace: "    let krate = format!(\"{:016x}\", tcx.stable_crate_id(item.krate).as_u64());\n",
    tests: ["test/cargo-workspace.test.ts", "-t", "a brand's key is the same of every build"],
  },
  {
    name: "type-id-key-crate-once",
    breaks:
      "a `TypeId`'s key lists each crate once, not each item once an occurrence, so `(v1::X, v2::X, v1::X)` and `(v1::X, v2::X, v2::X)`, of two crates of one name, are one type (#2646)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        (self.items).extend(items.into_iter().filter(|&id| keyed_crate(self.tcx, id).is_some()));\n",
    replace: "        for item in items.into_iter().filter(|&id| keyed_crate(self.tcx, id).is_some()) {\n            if !self.items.iter().any(|seen| seen.krate == item.krate) {\n                self.items.push(item);\n            }\n        }\n",
    tests: ["test/crates-type-ids.test.ts", "-t", "two crates of one name each is from"],
  },
  {
    name: "type-id-key-crate-truncated",
    breaks:
      "a `TypeId`'s key carries its items' ids' first 32 bits, not the whole, so two items whose ids share them key two types alike (#2646)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "    format!(\"{:016x}\", rust_js_program::stable_hash::parts_hash(parts))\n",
    replace: "    format!(\"{:08x}\", rust_js_program::stable_hash::parts_hash(parts) >> 32)\n",
    tests: ["test/corpus.test.ts", "-t", "^dyn_any.rs$"],
    snapshots: true,
  },
  {
    name: "type-id-item-key-crate-only",
    breaks:
      "an item's id in a `TypeId`'s key is its crate's alone, so a struct in each of two blocks of a function, or in each of two `const _`, is one type (#2648)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "    let path: Vec<String> = (tcx.def_path(item).data.iter())\n",
    replace: "    let path: Vec<String> = (tcx.def_path(item).data.iter().take(0))\n",
    tests: ["test/corpus.test.ts", "-t", "^type_ids_of_items_printed_alike.rs$"],
  },
  {
    name: "type-id-item-key-without-kinds",
    breaks:
      "an item's id in a `TypeId`'s key is of its path's names and disambiguators, not which kind each part is, so `mod f`'s `S` and `fn f`'s are one type (#2648)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        .map(|part| format!(\"{part:?}\"))\n",
    replace: "        .map(|part| part.as_sym(true).to_string())\n",
    tests: ["test/corpus.test.ts", "-t", "^type_ids_of_items_printed_alike.rs$"],
  },
  {
    name: "type-id-item-key-by-where",
    breaks:
      "an item's id in a `TypeId`'s key is of where its source is too, so one crate built from two directories keys its types two ways (#2648)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "    let parts = std::iter::once(krate.as_str()).chain(path.iter().map(String::as_str));\n",
    replace: "    let at = format!(\"{:?}\", tcx.sess.source_map().span_to_filename(tcx.def_span(item)));\n    let parts = [krate.as_str(), at.as_str()].into_iter().chain(path.iter().map(String::as_str));\n",
    tests: ["test/crates-type-ids.test.ts", "-t", "built from two directories"],
  },
  {
    name: "any-vec-pair",
    breaks: "a binding is given a `Vec` of `dyn Any` pairs, not their values",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "            ty::Adt(_, args) if self.is_vec_like(pointee) => args.types().next(),\n",
    replace: "",
    tests: ["test/lowering-bindings.test.ts", "-t", "dyn Any"],
  },
  {
    name: "marker-dyn-given-as-pair",
    breaks:
      "a union's `&dyn IntoX` given to JS is its pair, `{ value: q, impl }`, not its value",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        marker || self.recognition().is_dyn_any(ty)\n",
    replace: "        self.recognition().is_dyn_any(ty)\n",
    tests: ["test/bindings.test.ts", "-t", "trailing None is no argument"],
  },
  {
    name: "optional-marker-dyn-given-as-pair",
    breaks:
      "an `Option<&dyn IntoX>` passed on to JS is its pair, not its value",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                    false => Expr::optional_member(value, js::HELD),\n",
    replace: "                    false => value,\n",
    tests: ["test/bindings.test.ts", "-t", "trailing None is no argument"],
  },
  {
    name: "counted-rc-downcast-value",
    breaks: "a counted `Rc`'s downcast is what it points at, not the `Rc`",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                    Some(_) => pair.clone(),\n",
    replace: "                    Some(_) => inside,\n",
    tests: ["test/corpus.test.ts", "-t", "^dyn_any_counted_rc.rs$"],
  },
  {
    name: "thrown-of-any-send-unseen",
    breaks:
      "a downcast of an unwind's payload to `&JsError` tests its type, so its `catch` isn't of what was thrown",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "        if op != AnyOp::DowncastMut && self.finds_thrown(self.pointee_of(any), of) {\n",
    replace:
      "        if false && op != AnyOp::DowncastMut && self.finds_thrown(self.pointee_of(any), of) {\n",
    tests: ["test/lowering-unwind-downcasts.test.ts", "-t", "every unwind"],
  },
  {
    name: "thrown-is-false",
    breaks:
      "`is::<&JsError>()` of an unwind's payload is `false`, where its downcast finds what was thrown",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                AnyOp::Is => Expr::bool(true),\n",
    replace: "                AnyOp::Is => Expr::bool(false),\n",
    tests: ["test/lowering-unwind-downcasts.test.ts", "-t", "every unwind"],
  },
  {
    name: "thrown-box-downcast-err",
    breaks: "`Box::downcast::<&JsError>()` of an unwind's payload is its `Err`",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                _ => result::ok(error),\n",
    replace: "                _ => result::err(error),\n",
    tests: ["test/lowering-unwind-downcasts.test.ts", "-t", "every unwind"],
  },
  {
    name: "thrown-of-any-dyn",
    breaks:
      "a `dyn Any`'s `&JsError` is what was thrown, so one of the program's own isn't found",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "            && self.recognition().is_dyn_any_send(any)\n",
    replace: "            && self.recognition().is_dyn_any(any)\n",
    tests: ["test/lowering-unwind-downcasts.test.ts", "-t", "every unwind"],
  },
  {
    name: "dyn-error-downcast-to-generic-allowed",
    breaks: "a downcast of a `dyn Error` to a type of a generic `Error` impl, whose dictionary has no `typeId`, compiles and finds `None` where Rust finds it",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "            && !crate::generic_facts::error_impl_has_type_id(self.tcx, imp.impl_def_id)\n",
    replace: "            && false\n",
    tests: ["test/diagnostics.test.ts", "-t", "downcast to a generic impl"],
  },
  {
    name: "dyn-error-type-id-called",
    breaks: "a `dyn Error`'s `typeId` is called, not asked optionally, so a downcast of a generic impl's value throws, where Rust finds `None`",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "            return Ok(Expr::optional_call(Expr::member(dictionary, type_id), Vec::new()));\n",
    replace: "            return Ok(Expr::call(Expr::member(dictionary, type_id), Vec::new()));\n",
    tests: ["test/corpus.test.ts", "-t", "^dyn_error_downcast.rs$"],
  },
  {
    name: "any-none-null-unasked",
    breaks: "an `Option<&dyn Any>` given to a nullable parameter is unwrapped by `?.value`, which makes its `None` `undefined` where the parameter takes `null` (#1581)",
    file: "crates/rust-js-lower/src/std_types/any.rs",
    find: "                _ => made(&value).unwrap_or_else(|| match none_null {\n",
    replace: "                _ => made(&value).unwrap_or_else(|| match false {\n",
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^any_mapped_to_a_nullable_parameter.rs$"
    ]
  },
];
