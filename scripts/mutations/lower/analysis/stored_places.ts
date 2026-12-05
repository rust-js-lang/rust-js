// Mutations of crates/rust-js-lower/src/analysis/stored_places.rs (ADR 0562, #1113).
import type { Mutation } from "../../../mutations";

const cases = ["test/corpus.test.ts", "-t", "^address_of_(a_field_where_its_object_is_stored|an_item_std_lends).rs$"];

export const mutations: Mutation[] = [
  {
    name: "stored-places-unasked",
    breaks: "a crate that asks an address is taken for one that asks none, so no object says where it's stored, and a field's address through a reference is its object's own allocation's (#1113)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "    if !bodies.iter().any(|body| asks_addresses(tcx, body)) {\n",
    replace: "    if true {\n",
    tests: cases,
  },
  {
    name: "stored-places-cast-unseen",
    breaks: "a pointer made an integer, `p as usize`, isn't an address asked, so a crate that asks only so records nothing (#1113)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "        ExprKind::Cast { source } => thir[source].ty.is_raw_ptr() && expr.ty.is_integral(),\n",
    replace: "        ExprKind::Cast { source } => thir[source].ty.is_raw_ptr() && expr.ty.is_integral() && false,\n",
    tests: cases,
  },
  {
    name: "stored-places-unclosed",
    breaks: "a struct no pointer passes through, holding one a pointer does, `Deep`'s `Two`, isn't recorded where it's stored, so its field's address is its own allocation's, not `24` past `Deep`'s (#1113)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "        if added.is_empty() {\n",
    replace: "        if true {\n",
    tests: ["test/corpus.test.ts", "-t", "^address_of_a_field_where_its_object_is_stored.rs$"],
  },
  {
    name: "slice-addresses-never-taken",
    breaks: "no crate is taken to take a slice's address, so its in-bounds parts are JS's own and say nothing of where they are",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "    let slices = bodies.iter().any(|body| takes_slice_addresses(tcx, body));\n",
    replace: "    let slices = false;\n",
    tests: ["test/lowering-collections.test.ts", "-t", "a part of a slice is"],
  },
  {
    name: "slice-addresses-of-a-vec-pointer",
    breaks: "a raw pointer to a `Vec`, the one a `thread_local!`'s initializer is read through, is taken for a slice's address, so its crate's in-bounds parts are `$part(..)`, not JS's own `slice` (React's port's `list.slice(0, list.length - 1)`)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: ".is_some_and(|(pointee, _)| items(pointee)) => true,\n",
    replace: ".is_some_and(|(pointee, _)| of_items(pointee)) => true,\n",
    tests: ["test/lowering-collections.test.ts", "-t", "a part of a slice is"],
  },
  {
    name: "slice-addresses-pointer-unseen",
    breaks: "a raw pointer to a slice, `ptr::eq` of two parts, isn't a slice's address taken, so the parts it compares are JS's own `slice`s, two arrays, and `ptr::eq` of two `&v[1..3]` is `false` (#1185)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: ".is_some_and(|(pointee, _)| items(pointee)) => true,\n",
    replace: ".is_some_and(|(pointee, _)| items(pointee) && false) => true,\n",
    tests: ["test/lowering-collections.test.ts", "-t", "a part of a slice is"],
  },
  {
    name: "within-of-a-pointer-unasked",
    breaks: "generic code that makes a pointer of a reference to a value of a type parameter it can't see each instance of, `r as *const T`, asks its callers nothing of where its object is, so it's refused (#2697)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "                        if param(pointee) {\n",
    replace: "                        if param(pointee) && false {\n",
    tests: ["test/corpus.test.ts", "-t", "^address_of_what_a_cell_lends_after_generic_code_walks_it.rs$"],
  },
  {
    name: "within-asked-of-an-options-payload",
    breaks: "an `Option`'s payload, which is the `Option`'s own JS or its box's and never recorded, is taken for a field recorded where it's borrowed, so an impl of `Option<T>` whose `if let Some(x) = self` borrows it is given a `TWithin` it never reads (#2697)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "                        || recognition.option_of(from).is_some()\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^option_payload_address_after_a_generic_walk.rs$"],
    snapshots: true,
  },
  {
    name: "within-of-items-unasked",
    breaks: "generic code that borrows a `Vec`'s or an array's items whole, `$storedItems(v)`, asks its callers nothing of where their objects are, so an impl of `Vec<T>` given `Rc`s is refused (#2697)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "                if let Some(item) = item.filter(|&item| param(item) && self.records(item)) {\n",
    replace: "                if let Some(item) = item.filter(|&item| param(item) && self.records(item) && false) {\n",
    tests: ["test/corpus.test.ts", "-t", "^address_of_what_a_cell_lends_after_generic_code_walks_it.rs$"],
  },
  {
    name: "within-asked-of-seen-instances",
    breaks: "a type parameter whose every instance the crate sees, which generic code answers of them (`known_within`), is given a `TWithin` too, never read (#2697)",
    file: "crates/rust-js-lower/src/analysis/stored_places.rs",
    find: "        asked.retain(|ty| matches!(self.instances(tcx, *ty, owner), crate::instances::Seen::Unseen));\n",
    replace: "        asked.retain(|ty| matches!(self.instances(tcx, *ty, owner), crate::instances::Seen::Unseen | crate::instances::Seen::These(_)));\n",
    tests: ["test/corpus.test.ts", "-t", "^address_of_an_item_generic_code_borrows_again.rs$"],
    snapshots: true,
  },
];
