// Mutations of crates/rust-js-lower/src/recognition/wrappers.rs (ADR 0093).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "pin-pointer-unseen",
    breaks: "a `Pin` isn't seen through, so a nullable `Option<Option<Pin<Box<()>>>>` field's `Some(Some(..))`, `undefined`, isn't boxed and reads as `Some(None)` (#832, #842)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        ty::Adt(adt, args) if tcx.is_lang_item(adt.did(), LangItem::Pin) => args.types().next(),\n",
    replace: "        ty::Adt(adt, args) if false && tcx.is_lang_item(adt.did(), LangItem::Pin) => args.types().next(),\n",
    tests: ["test/declarations-boxed-options.test.ts", "-t", "a nullable Option of an Option of a Pin of a \\(\\) keeps its three states"],
  },
  {
    name: "borrow-mut-of-a-value-as-itself-unrecognised",
    breaks: "`m.borrow_mut()` of std's `BorrowMut<T> for T`, a `Vec`'s `&mut` to itself, is no recogniser's: refused, where it read generic code's box of it, `m.value`, and threw (#1487)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "                && (self.views_as_itself(ty, args.type_at(1))\n                    || tcx.erase_and_anonymize_regions(ty) == tcx.erase_and_anonymize_regions(args.type_at(1))))\n",
    replace: "                && self.views_as_itself(ty, args.type_at(1)))\n",
    tests: ["test/corpus.test.ts", "-t", "^borrow_mut_of_a_value_as_itself.rs$"],
  },
  {
    name: "owned-cell-seen-shallow",
    breaks:
      "a closure that took a `Box<Cell<_>>` is its own clone, which shares the cell a clone of the box copies: `1 2` where native prints `1 1` (#989)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        } else if !t.is_freeze(tcx, typing_env) {\n            return true;\n",
    replace: "        } else if !t.is_freeze(tcx, typing_env) {\n            return t == ty;\n",
    tests: ["test/corpus.test.ts", "-t", "^closure_clone_owned_cell.rs$"],
  },
  {
    name: "rc-cell-copied-apart",
    breaks: "a closure that took an `Rc<Cell<_>>` is cloned apart, as if the cell weren't shared (#989)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            [StdItem::Rc, StdItem::Arc]\n                .into_iter()\n                .any(|item| is_std_def(tcx, adt.did(), item))\n                || weak_pointee(tcx, t).is_some()\n",
    replace: "            false\n",
    tests: ["test/corpus.test.ts", "-t", "^closure_clone_owned_cell.rs$"],
    snapshots: true,
  },
  {
    name: "as-deref-unrecognized",
    breaks:
      "an `Option`'s `as_deref()` of a guard given to a binding isn't its read, so `prepare(response.nonce.borrow().as_deref())` counts the cell (rd427)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "    tcx.item_name(id).as_str() == \"as_deref\"\n",
    replace: "    tcx.item_name(id).as_str() == \"as_deref!\"\n",
    tests: ["test/lowering-guard-extents.test.ts", "-t", "read only for a binding"],
  },
  {
    name: "ptr-eq-of-library-struct-counts",
    breaks:
      "`Rc::ptr_eq` of a library's struct counts it, so a crate an uncounting library hands it is refused (ADR 0844)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            && (adt.did().is_local() || !super::std_crates::is_std_crate(tcx, adt.did()) && holds_data(tcx, adt))\n",
    replace: "            && adt.did().is_local()\n",
    tests: ["test/crates.test.ts", "-t", "reads no count"],
  },
  {
    name: "ptr-eq-of-transparent-uncounted",
    breaks:
      "`Rc::ptr_eq` of a transparent struct, its number, is `1 === 1`, `true`, of two `Rc`s (ADR 0582, amended)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            && transparent_field(tcx, adt).is_none())\n",
    replace: "            )\n",
    tests: ["test/lowering-cells.test.ts", "-t", "ptr_eq of an Rc of a struct"],
  },
  {
    name: "downgrade-counts",
    breaks:
      "`Rc::downgrade` counts its `Rc`, so React's context is `{ value, strong, weak }` where nothing asks a count (ADR 0843)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '                    | "unwrap_or_clone"\n                    | "new_cyclic"\n',
    replace:
      '                    | "unwrap_or_clone"\n                    | "downgrade"\n                    | "new_cyclic"\n',
    tests: ["test/corpus.test.ts", "-t", "^weak_cycle_set_after.rs$"],
    snapshots: true,
  },
  {
    name: "weak-upgrade-uncounted",
    breaks:
      "a `Weak`'s `upgrade` doesn't count its `Rc`, which can't answer it (ADR 0843)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '    weak_pointee(tcx, owner).is_some() && tcx.item_name(id).as_str() != "new"\n',
    replace:
      '    weak_pointee(tcx, owner).is_some() && !matches!(tcx.item_name(id).as_str(), "new" | "upgrade")\n',
    tests: ["test/corpus.test.ts", "-t", "^weak_debug.rs$"],
  },
  {
    name: "arc-not-rc",
    breaks: "an `Arc` is an error where an `Rc` is shared",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        self.is_std_type(ty, StdItem::Rc) || self.is_std_type(ty, StdItem::Arc)",
    replace: "        self.is_std_type(ty, StdItem::Rc)",
    tests: ["test/corpus.test.ts", "-t", "^locks"],
  },
  {
    name: "mutex-guard-unguarded",
    breaks:
      "a `MutexGuard` held in a variable is an error, where it's the object it guards",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            StdItem::RefCellRefMut,\n            StdItem::MutexGuard,\n",
    replace: "            StdItem::RefCellRefMut,\n",
    tests: ["test/corpus.test.ts", "-t", "^locks"],
  },
  {
    name: "std-borrow-of-itself-unknown",
    breaks:
      "std's `Borrow` of a value as itself, `T: Borrow<T>`, has no dictionary",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        from == to\n            || (self.is_string_like(from) && to.is_str())",
    replace: "        (self.is_string_like(from) && to.is_str())",
    tests: ["test/corpus.test.ts", "-t", "generic_borrow"],
  },
  {
    name: "borrowed-lookup-unchecked",
    breaks:
      "a map's `get(q)` of keys whose `Borrow` is the crate's compiles, and finds nothing",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        let users = |tr: ty::TraitRef<'tcx>| (tr.def_id == borrow && self.is_user_impl(tr)).then(|| tr.self_ty());",
    replace:
      "        let users = |tr: ty::TraitRef<'tcx>| (tr.def_id == borrow && self.is_user_impl(tr) && false).then(|| tr.self_ty());",
    tests: ["test/diagnostics.test.ts", "-t", "Borrow"],
  },
  {
    name: "borrowed-join-unchecked",
    breaks:
      "`[S]::join` of items whose `Borrow<str>` is the crate's compiles, joining the items themselves",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "                        bounds(imp.impl_def_id, imp.args).into_iter().find_map(users)",
    replace:
      "                        bounds(imp.impl_def_id, imp.args).into_iter().find_map(users).filter(|_| false)",
    tests: ["test/diagnostics.test.ts", "-t", "joined through"],
  },
  {
    name: "borrowed-through-crate-impl",
    breaks:
      "std's `sort` of a type whose own `Ord` takes a `K: Borrow<str>` is an error, as if std's JS took the key as what it borrows as",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "                        if !self.trait_impls.contains(&imp.impl_def_id) && !self.foreign.has_impl(imp.impl_def_id) =>",
    replace: "                        if true =>",
    tests: ["test/corpus.test.ts", "-t", "generic_borrow"],
  },
  {
    name: "local-borrow-plain",
    breaks: "a thread-local's `with_borrow` is taken as only reading it",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '    local_key_access(tcx, id) == Some(false) && tcx.item_name(id).as_str() != "get"',
    replace: "    false",
    tests: ["test/corpus.test.ts", "-t", "thread_local_borrow_inside"],
  },
  {
    name: "non-zero-fields-read",
    breaks:
      "a `NonZero` matched against a constant is read by its fields, which its number hasn't",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || is_non_zero(adt.did())\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "nonzero"],
  },
  {
    name: "text-not-borrowed-as-path",
    breaks: "text isn't the same JS value as the `Path` it borrows as",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || ((self.is_string_like(from) || self.is_path_like(from)) && self.is_path_like(to))\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^as_ref_path.rs$"],
  },
  {
    name: "crate-future-lowered",
    breaks:
      "a future whose `Future` is the crate's own, nowhere lowered, is a JS promise: `S(1).await` is `await [1]`",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        self.own_impl_of(LangItem::FuturePoll, self.future_pointee(ty))\n",
    replace: "        false\n",
    tests: ["test/diagnostics.test.ts", "-t", "crate's future"],
  },
  {
    name: "pinned-crate-future-unseen",
    breaks:
      "a `Pin` of a future of the crate's is a JS promise: `Pin::new(&mut s).await` is `await s`",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        while let Some(inner) = self.pinned(ty).or_else(|| ty.builtin_deref(true)) {\n",
    replace: "        while let Some(inner) = ty.builtin_deref(true) {\n",
    tests: ["test/diagnostics.test.ts", "-t", "pinned crate's future"],
  },
  {
    name: "into-future-of-crate-future-unasked",
    breaks:
      "`.await` of a future of the crate's, `into_future`'s `IntoFuture`, is JS's `await` of it",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '                        || self\n                            .tcx\n                            .is_diagnostic_item(Symbol::intern("IntoFuture"), bound.def_id()) =>\n',
    replace: " =>\n",
    tests: ["test/diagnostics.test.ts", "-t", "an await of a crate's future"],
  },
  {
    name: "future-bound-of-crate-future-unasked",
    breaks:
      "a future of the crate's given to an `F: Future` is awaited as a JS promise",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "                    if self.tcx.is_lang_item(bound.def_id(), LangItem::Future)\n",
    replace: "                    if false\n",
    tests: ["test/diagnostics.test.ts", "-t", "given as an F: Future"],
  },
  {
    name: "rc-from-uncounted",
    breaks: "an `Rc::from(x)` whose counts are read isn't counted",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            return rc_made_of(tcx, from, to).map(|pointee| (true, pointee));\n",
    replace: "            return None;\n",
    tests: ["test/corpus.test.ts", "-t", "^rc_counted_uses.rs$"],
  },
  {
    name: "rc-from-text-unknown",
    breaks: '`Rc<str>::from("hi")` is refused',
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        ty::Str => text(from) && !matches!(from.kind(), ty::Ref(_, _, Mutability::Mut)),\n",
    replace: "        ty::Str => false,\n",
    tests: ["test/corpus.test.ts", "-t", "^std_conversions.rs$"],
  },
  {
    name: "rc-from-items-unknown",
    breaks: "`Arc<[T]>` of a `Vec<T>` is refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        ty::Slice(item) => items(*item),\n",
    replace: "        ty::Slice(_) => false,\n",
    tests: ["test/corpus.test.ts", "-t", "^std_conversions.rs$"],
  },
  {
    name: "views-as-itself-no-slices",
    breaks:
      "std's `AsRef<[T]>` and `AsMut<[T]>` of a `Vec` aren't the same JS value, and refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        (self.is_string_like(from) && to.is_str())\n            || (sequence && to.is_slice())\n",
    replace: "        (self.is_string_like(from) && to.is_str())\n",
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^(generic_as_ref|as_mut_generic).rs$",
    ],
  },
  {
    name: "formatter-not-text",
    breaks:
      "a `&mut Formatter` kept in a struct is the text, `formatterSink.f += s`, not a handle on it",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || self.is_formatter_type(ty)\n            || self.is_rc(ty)\n",
    replace: "            || self.is_rc(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^formatter_sink.rs$"],
  },
  {
    name: "rc-borrow-the-rc",
    breaks:
      "`rc.borrow()` of a counted `Rc` is the `Rc`, `[object Object]` where it's shown",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            && (is_std_def(tcx, trait_, StdItem::Borrow) || is_std_def(tcx, trait_, StdItem::AsRef))\n",
    replace: "            && false\n",
    tests: ["test/corpus.test.ts", "-t", "^counted_rc_borrow.rs$"],
  },
  {
    name: "as-mut-known-by-dictionary",
    breaks:
      "a concrete `as_mut()` of an array goes to the dictionary, which takes a cell",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || (is_std_def(tcx, trait_, StdItem::AsMut)\n                && !known_by_bounds(ty.peel_refs())\n",
    replace:
      "            || (is_std_def(tcx, trait_, StdItem::AsMut)\n                && false\n",
    tests: ["test/corpus.test.ts", "-t", "^impl_associated_as_mut.rs$"],
  },
  {
    name: "pin-macro-helper-a-struct",
    breaks: "what `pin!` pins is a struct of std's, `{ value }`, not the value",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || self.tcx.is_diagnostic_item(rustc_span::sym::PinMacroHelper, adt.did())\n",
    replace: "",
    tests: ["test/snapshots.test.ts", "-t", "async"],
  },
  {
    name: "own-into-future-awaited-refused",
    breaks:
      "`.await` of an `IntoFuture` of the crate's is refused as generic code given one",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        if self.tcx.is_lang_item(def_id, LangItem::IntoFutureIntoFuture) {\n            return None;\n        }\n",
    replace: "",
    tests: ["test/snapshots.test.ts", "-t", "async"],
  },
  {
    name: "ptr-eq-object-counted",
    breaks:
      "`ptr_eq` of an `Rc` of a struct counts it, `{ value, strong, weak }`",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '    if object && matches!(tcx.item_name(id).as_str(), "ptr_eq" | "as_ptr") {\n',
    replace:
      '    if false && object && matches!(tcx.item_name(id).as_str(), "ptr_eq" | "as_ptr") {\n',
    tests: ["test/lowering-cells.test.ts", "-t", "ptr_eq of an Rc of a struct"],
  },
  {
    name: "ptr-eq-number-uncounted",
    breaks:
      "`ptr_eq` of an `Rc` of a number isn't counted, so two `Rc::new(1)` are one",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '    if object && matches!(tcx.item_name(id).as_str(), "ptr_eq" | "as_ptr") {\n',
    replace:
      '    if matches!(tcx.item_name(id).as_str(), "ptr_eq" | "as_ptr") {\n',
    tests: ["test/lowering-cells.test.ts", "-t", "ptr_eq of an Rc of a struct"],
  },
  {
    name: "transparent-struct-an-array",
    breaks:
      "a `#[repr(transparent)]` struct is `[field]`, React's scheduler's `Callback` called `callback[0](didTimeout)`",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        if let Some(at) = transparent_field(self.tcx, adt) {\n",
    replace:
      "        if let Some(at) = transparent_field(self.tcx, adt).filter(|_| false) {\n",
    tests: ["test/corpus.test.ts", "-t", "^transparent_transmute.rs$"],
  },
  {
    name: "transparent-marker-its-field",
    breaks:
      "a `#[repr(transparent)]` struct whose `PhantomData` comes first is the marker",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "    !ty.is_unit() && !matches!(ty.kind(), ty::Adt(held, _) if tcx.is_lang_item(held.did(), LangItem::PhantomData))\n",
    replace: "    !ty.is_unit()\n",
    tests: ["test/corpus.test.ts", "-t", "^transparent_transmute.rs$"],
  },
  {
    name: "transparent-std-struct-its-field",
    breaks:
      "std's `#[repr(transparent)]` `Cell` is its value, not the `{ value }` set in place",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "    if !adt.is_struct() || !adt.repr().transparent() || super::std_crates::is_std_crate(tcx, adt.did()) {\n",
    replace: "    if !adt.is_struct() || !adt.repr().transparent() {\n",
    tests: ["test/corpus.test.ts", "-t", "^cell_(const|drops).rs$"],
  },

  {
    name: "assert-unwind-safe-a-struct",
    breaks:
      "an `AssertUnwindSafe` is an array of its closure, which `catch_unwind` calls as a function",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || is_assert_unwind_safe(self.tcx, adt.did())\n",
    replace: "",
    tests: [
      "test/lowering-unwinds.test.ts",
      "-t",
      "resume_unwind throws what unwound",
    ],
  },
  {
    name: "as-ref-path-not-itself",
    breaks: "std's AsRef of a path as a Path is the value, in a dictionary too",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        self.views_as_itself(from, to) || held && self.borrows_as_itself(from, to)",
    replace: "        self.views_as_itself(from, to)",
    tests: ["test/corpus.test.ts", "-t", "^references_given_to_generics.rs$"],
  },
  {
    name: "as-ref-path-dispatched",
    breaks:
      "`as_ref()` of text as a `Path` asks for std's impl's dictionary, which there's none of, and is refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        let held = from.is_box() || rc_pointee(self.tcx, from.peel_refs()).is_some() || self.is_path_like(to);",
    replace:
      "        let held = from.is_box() || rc_pointee(self.tcx, from.peel_refs()).is_some();",
    tests: ["test/corpus.test.ts", "-t", "^as_ref_path.rs$"],
  },
  {
    name: "rc-as-ref-refused",
    breaks: "`rc.as_ref()` of an `Rc` is refused, its `AsRef` evidence unmade",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        let held = from.is_box() || rc_pointee(self.tcx, from.peel_refs()).is_some() || self.is_path_like(to);",
    replace: "        let held = from.is_box() || self.is_path_like(to);",
    tests: ["test/corpus.test.ts", "-t", "^counted_rc_borrow.rs$"],
  },
  {
    name: "box-as-mut-unknown",
    breaks:
      "a `Box`'s `as_mut()` is refused, a call and generic code's dictionary alike",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        self.views_as_itself(from, to) || (boxed.is_box() && boxed.boxed_ty() == Some(to))\n",
    replace: "        self.views_as_itself(from, to)\n",
    tests: ["test/corpus.test.ts", "-t", "^box_as_mut_and_ref.rs$"],
  },
  {
    name: "ptr-eq-of-refcell-counts",
    breaks:
      "`Rc::ptr_eq` of an `Rc<RefCell<_>>` counts it, `$rcClone`, though what it points at is an object of its own (ADR 0863)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            if super::is_std_def(tcx, adt.did(), StdItem::RefCell));\n",
    replace:
      "            if false && super::is_std_def(tcx, adt.did(), StdItem::RefCell));\n",
    tests: ["test/crates.test.ts", "-t", "a library's RefCells are the values"],
  },
  {
    name: "never-short-circuit-a-tuple",
    breaks:
      "std's `NeverShortCircuit` is a one-item array where its `Try` is its value, so a held `take`'s `fold` folds into arrays (ADR 0913)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || try_kind(self.tcx, ty) == Some(TryKind::NeverShortCircuit)\n",
    replace: "",
    tests: [
      "test/std-package.test.ts",
      "-t",
      "the committed @rust-js/std is std's bodies",
    ],
  },
  {
    name: "thread-local-refcell-take-refused",
    breaks:
      "a thread-local `RefCell`'s own `take` and `replace` aren't its cell's, so React's `QUEUE.take()` is refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "                    if is_std_def(tcx, cell.did(), StdItem::Cell) || is_std_def(tcx, cell.did(), StdItem::RefCell)) =>\n",
    replace:
      "                    if is_std_def(tcx, cell.did(), StdItem::Cell)) =>\n",
    tests: ["test/corpus.test.ts", "-t", "^thread_local_refcell_take.rs$"],
  },
  {
    name: "thread-local-take-boxes-it",
    breaks:
      "a thread-local's `take` and `replace` aren't its reads and writes, so one taken is its `{ value }`, every borrow of it counted, `$withBorrowMut(queue, ..)`",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '        "set" | "take" | "replace" => Some(true),\n',
    replace: '        "set" => Some(true),\n',
    tests: ["test/corpus.test.ts", "-t", "^thread_local_refcell_take.rs$"],
    snapshots: true,
  },
  {
    name: "rc-as-ptr-of-number-uncounted",
    breaks:
      "`Rc::as_ptr` of an `Rc<u32>` doesn't count it, so the `Rc` is its number, which no pointer can point at, and it's refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '                    | "ptr_eq"\n                    | "as_ptr"\n',
    replace: '                    | "ptr_eq"\n',
    tests: ["test/corpus.test.ts", "-t", "^rc_as_ptr.rs$"],
  },
  {
    name: "rc-as-ptr-of-object-counted",
    breaks:
      "`Rc::as_ptr` of an `Rc` of a struct counts it, `{ value, strong, weak }`, where the object is its identity",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '    if object && matches!(tcx.item_name(id).as_str(), "ptr_eq" | "as_ptr") {\n',
    replace:
      '    if object && matches!(tcx.item_name(id).as_str(), "ptr_eq") {\n',
    tests: ["test/corpus.test.ts", "-t", "^rc_as_ptr.rs$"],
    snapshots: true,
  },
  {
    name: "fn-identity-read-as-count",
    breaks:
      "`Rc::ptr_eq` of an `Rc<dyn Fn>` counts it, so React's commit hooks, each made of its closure, are `{ value, strong, weak }`, and what holds one `$dropping` (ADR 0959)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "    if compares_fn_identity(tcx, id, pointee) {\n        return false;\n    }\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^rc_fn_ptr_eq.rs$"],
    snapshots: true,
  },
  {
    name: "rc-new-of-closure-unseen",
    breaks:
      "`Rc::new` isn't recognized, so no `Rc<dyn Fn>` is seen made of its closure, and each compared by identity is counted (ADR 0959)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: '    tcx.item_name(id).as_str() == "new" && is_rc_method(tcx, id)\n',
    replace:
      '    tcx.item_name(id).as_str() == "new_rc" && is_rc_method(tcx, id)\n',
    tests: ["test/corpus.test.ts", "-t", "^rc_fn_ptr_eq.rs$"],
    snapshots: true,
  },
  {
    name: "rc-from-box-unsupported",
    breaks:
      "`Rc::from` of a `Box` of a sized value, `Rc::from(Box::new(5u32))`, is refused, where it's the value (ADR 0907, amended)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        _ if from.boxed_ty().is_some_and(|inner| erased(inner) == erased(pointee)) => true,\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^rc_from_box.rs$"],
  },
  {
    name: "unwrap-or-else-unrecognized",
    breaks:
      "an `Option`'s `unwrap_or_else` isn't known to give its payload, so a request made of a callback's `Some` doesn't own it, and its callbacks' handle is counted where nothing counts it",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        \"as_ref\" | \"and_then\" | \"unwrap\" | \"unwrap_or\" | \"unwrap_or_else\" | \"unwrap_or_default\" | \"expect\"\n",
    replace: "        \"as_ref\" | \"and_then\" | \"unwrap\" | \"unwrap_or\" | \"unwrap_or_default\" | \"expect\"\n",
    tests: ["test/corpus.test.ts", "-t", "^owner_handle.rs$"],
    snapshots: true,
  },
  {
    name: "once-get-unrecognized",
    breaks:
      "a `OnceCell`'s `get` isn't known as its read, so a callback's read of its owner's cell isn't found, and its handle is counted where nothing counts it",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        Some(OnceOp::Get) if tcx.item_name(id).as_str() == \"get\" => return Some(HandleStep::OnceGet),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^owner_handle.rs$"],
    snapshots: true,
  },
  {
    name: "local-key-take-unrecognized",
    breaks:
      "a thread-local's `take()` isn't one of its key's `Cell` methods, so a counter it takes, which it leaves `0.0`, is put out, `$displayF64(taken)` (rd707)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        \"take\" => Some(LocalKeyCellMethod::Take),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^whole_thread_locals.rs$"],
    snapshots: true,
  },
  {
    name: "borrow-mut-of-a-sequence-boxed",
    breaks:
      "`v.borrow_mut()` of a `Vec` as a slice, its type known, reads generic code's box of it, `v.value`, and throws (#807)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "                && tcx.item_name(method).as_str() == \"borrow_mut\"\n",
    replace: "                && tcx.item_name(method).as_str() == \"borrow_mut\"\n                && false\n",
    tests: ["test/corpus.test.ts", "-t", "^(borrow_mut_of_a_vec_as_a_slice|borrow_mut_supertrait).rs$"],
  },
  {
    name: "c-str-not-its-bytes",
    breaks: "a `CStr` isn't its bytes to the compiler, so a value of one is refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || is_c_str(self.tcx, ty)\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^c_strings.rs$"],
  },
  {
    name: "c-string-clone-unwrapped",
    breaks: "a `CString`'s clone is refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || is_c_string_like(self.tcx, ty))",
    replace: ")",
    tests: ["test/corpus.test.ts", "-t", "^c_strings.rs$"],
  },
  {
    name: "c-string-as-ref-unviewed",
    breaks: "`s.as_ref()` of a `CString` as a `&CStr` is refused",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || (is_c_string_like(self.tcx, from) && is_c_str(self.tcx, to))\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^c_strings.rs$"],
  },
  {
    name: "wrapping-signed-div-plain",
    breaks: "a signed `Wrapping`'s `/` is its number's, which panics at `MIN / -1`, where std's `wrapping_div` gives `MIN` (#1440)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            (IntNewtype::Wrapping, Ok(BinOp::Div)) if signed => Some(NumOp::WrappingDiv),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^wrapping_ops_by_its_number_and_past_its_range.rs$"],
  },
  {
    name: "wrapping-signed-rem-plain",
    breaks: "a signed `Wrapping`'s `%` is its number's, which panics at `MIN % -1`, where std's `wrapping_rem` gives `0` (#1440)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            (IntNewtype::Wrapping, Ok(BinOp::Rem)) if signed => Some(NumOp::WrappingRem),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^wrapping_ops_by_its_number_and_past_its_range.rs$"],
  },
  {
    name: "wrapping-unsigned-div-a-helper",
    breaks: "an unsigned `Wrapping`'s `/` is `$wrappingDiv(a, b, 0)`, where its number's `/` is what `wrapping_div` is",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            (IntNewtype::Wrapping, Ok(BinOp::Div)) if signed => Some(NumOp::WrappingDiv),\n",
    replace: "            (IntNewtype::Wrapping, Ok(BinOp::Div)) => Some(NumOp::WrappingDiv),\n",
    tests: ["test/corpus.test.ts", "-t", "^wrapping_ops_by_its_number_and_past_its_range.rs$"],
    snapshots: true,
  },
  {
    name: "saturating-unrecognized",
    breaks: "a `Saturating` is no integer newtype, its operators refused (#1434)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            _ if self.is_std_type(ty, StdItem::Saturating) => IntNewtype::Saturating,\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^saturating_ops_at_every_width.rs$"],
  },
  {
    name: "saturating-arithmetic-plain",
    breaks: "a `Saturating`'s `+`, `-` and `*` are its number's, which panic past its range, not `saturating_add` (#1434)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            (IntNewtype::Saturating, Ok(op @ (BinOp::Add | BinOp::Sub | BinOp::Mul))) => Some(NumOp::Saturating(op)),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^saturating_ops_at_every_width.rs$"],
  },
  {
    name: "saturating-signed-div-plain",
    breaks: "a signed `Saturating`'s `/` is its number's, which panics at `MIN / -1`, not `saturating_div`'s `MAX` (#1434)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            (IntNewtype::Saturating, Ok(BinOp::Div)) if signed => Some(NumOp::SaturatingDiv),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^saturating_ops_at_every_width.rs$"],
  },
  {
    name: "saturating-neg-plain",
    breaks: "a `Saturating`'s `-` is its number's, which panics at `MIN`, not `saturating_neg` (#1434)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            (IntNewtype::Saturating, Err(UnOp::Neg)) => Some(NumOp::SaturatingNeg { abs: false }),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^saturating_ops_at_every_width.rs$"],
  },
  {
    name: "saturating-pow-plain",
    breaks: "a `Saturating`'s `pow` is its number's, which panics past its range, not `saturating_pow` (#1434)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            \"pow\" => Some(NumOp::SaturatingPow),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^saturating_ops_at_every_width.rs$"],
  },
  {
    name: "saturating-abs-plain",
    breaks: "a `Saturating`'s `abs` is its number's, which panics at `MIN`, not `saturating_abs` (#1434)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            \"abs\" => Some(NumOp::SaturatingNeg { abs: true }),\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^saturating_ops_at_every_width.rs$"],
  },
  {
    name: "saturating-methods-unrecognized",
    breaks: "a `Saturating`'s own `count_ones` and the rest are refused (#1434)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            | \"is_negative\" | \"is_power_of_two\" => super::methods::number(name, num),\n",
    replace: "            | \"is_negative\" | \"is_power_of_two\" => None,\n",
    tests: ["test/corpus.test.ts", "-t", "^saturating_ops_at_every_width.rs$"],
  },
  {
    name: "reading-guard-poisons",
    breaks: "an `RwLock`'s reading guard dropped as a panic unwinds poisons it, where std's never does (#1438)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        self.is_std_type(ty, StdItem::MutexGuard) || self.is_std_type(ty, StdItem::RwLockWriteGuard)\n",
    replace: "        self.is_std_type(ty, StdItem::MutexGuard) || self.is_std_type(ty, StdItem::RwLockWriteGuard) || self.is_std_type(ty, StdItem::RwLockReadGuard)\n",
    tests: ["test/corpus.test.ts","-t","^lock_poisoning.rs$"],
  },
  {
    name: "pin-of-own-pointer-compared-as-it",
    breaks: "a `Pin` of the crate's own pointer is compared, ordered and hashed by the pointer's own `==`, `cmp` and `Hash`, where std's read its target (#1446)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        if pointer.is_ref() || std {\n",
    replace: "        if true {\n",
    tests: ["test/corpus.test.ts", "-t", "^pins_compare_and_hash_their_targets.rs$"],
  },
  {
    name: "pin-of-std-smart-pointer-dereffed",
    breaks: "a `Pin<String>` or `Pin<Vec<T>>` is read through std's `Deref`, refused, where it compares and hashes as its target already (#1435)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        let std = matches!(pointer.kind(), ty::Adt(adt, _) if is_std_crate(self.tcx, adt.did()));\n",
    replace: "        let std = pointer.is_box() || self.is_rc(pointer);\n",
    tests: ["test/corpus.test.ts", "-t", "^pins_compare_and_hash_their_targets.rs$"],
  },
  {
    name: "rc-pin-not-made",
    breaks: "`Rc::pin(x)` isn't `Rc::new(x)`, a counted one's `{ value, strong }` never made (#1448)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "        let made = matches!(tcx.item_name(def_id).as_str(), \"new\" | \"pin\");\n",
    replace: "        let made = matches!(tcx.item_name(def_id).as_str(), \"new\");\n",
    tests: ["test/corpus.test.ts", "-t", "^pins_read_through_their_pointer.rs$"],
  },
  {
    name: "decode-utf16-error-held-whole",
    breaks:
      "std's compiled `DecodeUtf16` makes its error `{ code }`, where every reader of a `DecodeUtf16Error` reads its code: `DecodeUtf16Error { code: [object Object] }` in std's build (#2598)",
    file: "crates/rust-js-lower/src/recognition/wrappers.rs",
    find: "            || is_decode_utf16_error(self.tcx, ty)\n",
    replace: "",
    tests: ["test/std-package.test.ts", "-t", "the committed @rust-js/std is std's bodies as the compiler compiles them"],
  },
];
