// Mutations of crates/rust-js-lower/src/representation/objects.rs (ADR 0093):
// whether a value is a JS object, the one answer the lowering and the
// analysis of what's changed in place ask (#2685).
import type { Mutation } from "../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "every-box-apart",
    breaks:
      "every `Box` holds its value apart, `{ value }`, in a crate no raw pointer of which may point at what it holds, so a crate that boxes numbers and asks no address changes its JS, `Box::new(5)` made `{ value: 5 }` (#2717)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "        ty.boxed_ty().filter(|&pointee| self.holds_apart(pointee))\n",
    replace: "        ty.boxed_ty().filter(|&pointee| pointee == pointee || self.holds_apart(pointee))\n",
    tests: ["test/corpus.test.ts", "-t", "^box_as_mut_and_ref.rs$"],
  },
  {
    name: "unit-struct-placed-written",
    breaks:
      "a unit struct's iterator, `undefined` in JS, which generic code holds in a place of its own, is taken for one a write changes in place, so what holds one is copied with its field again, `{ ...a, tag: a.tag }` (#2251, #2685)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || (placed_by_generic_code(tcx, ty) && !super::one_valued(tcx, ty))\n",
    replace: "            || placed_by_generic_code(tcx, ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^unit_struct_written_by_generic_code_clones_itself.rs$"],
    snapshots: true,
  },
  {
    name: "rc-written-through-mut-changed-in-place",
    breaks:
      "a counted `Rc`, an object its owners share, written through a `&mut` is taken for one changed in place, so what holds one is copied apart where it's read (#2685, ADR 0147 amended)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "        (self.may_be_object(ty) && !self.shared_by_owners(ty))\n",
    replace: "        self.may_be_object(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^(rc_assigned_through_mut|guard_held_in_an_undo_stack)\\.rs$"],
  },
  {
    name: "type-id-shaped-as-std-lays-it-out",
    breaks:
      "a `TypeId`, its type's key, a string, has std's fields in JS, so where a generic array is lent mutably its copy is `{ ...id, data: id.data.slice() }`, which throws, and a `&mut` to one is `$assign`ed as an object (#2676)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || recognition.is_type_id(ty)\n            || Num::of(ty).is_some()\n            || recognition.getrandom_error(ty).is_some()\n",
    replace: "            || Num::of(ty).is_some()\n            || recognition.getrandom_error(ty).is_some()\n",
    tests: ["test/corpus.test.ts", "-t", "^type_id_copied_where_a_generic_array_is_lent_mutably.rs$"],
  },
  {
    name: "untagged-written-in-place",
    breaks:
      "`*cell = Matrix::Cell(v)` through a `&mut` to an untagged enum is `$assign(cell, v)`, which changes no number: the matrix keeps its old cell (#347)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "                && (!bindings::is_untagged(tcx, adt.did())\n                    || super::super::untagged::arrays_in_place(tcx, *adt, args))\n                && adt.variants().iter().all(|v| !v.fields.is_empty()))\n",
    replace:
      "                && adt.variants().iter().all(|v| !v.fields.is_empty()))\n",
    tests: ["test/corpus.test.ts", "-t", "^untagged_written_through_mut.rs$"],
  },
  {
    name: "dyn-not-object",
    breaks:
      "a `&mut dyn Counter` is taken for a cell, and its pair read as `pair.value`",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || matches!(ty.kind(), ty::Dynamic(predicates, ..) if recognition.is_pair_dyn(predicates))\n",
    replace:
      "            || false && matches!(ty.kind(), ty::Dynamic(predicates, ..) if recognition.is_pair_dyn(predicates))\n",
    tests: ["test/corpus.test.ts", "-t", "dyn_mut"],
  },
  {
    name: "mixed-enum-object",
    breaks:
      "an enum with a fieldless variant, the crate's or std's `Bound`, is an object for a `&mut`, so `*self = Light::Off` is refused, and `*r = Bound::Unbounded` a `TypeError`",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "                && adt.variants().iter().all(|v| !v.fields.is_empty()))",
    replace:
      "                && adt.variants().iter().any(|v| !v.fields.is_empty()))",
    tests: [
      "test/corpus.test.ts",
      "-t",
      "^(replace_through_mut|std_mixed_enum_mut).rs$",
    ],
  },
  {
    name: "guard-not-object",
    breaks: "a `&mut` to a guard's number is a box of the guard",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || recognition.is_guard(ty)\n            || recognition.is_vec_like(ty)\n",
    replace: "            || recognition.is_vec_like(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^locks"],
  },
  {
    name: "path-shape-object",
    breaks:
      "a `PathBuf` is taken for an object of its fields, so `buf.push(..)` can't change its place",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || recognition.is_path_like(ty)\n            || recognition.is_type_id(ty)\n",
    replace: "            || recognition.is_type_id(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^path_methods.rs$"],
  },
  {
    name: "union-not-object",
    breaks: "a `&mut` to a union is a box of it, not the object it is",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || self.is_union(ty)\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^unions.rs$"],
    snapshots: true,
  },
  {
    name: "number-shape-fields",
    breaks:
      "a `&mut Duration` is an object whose fields are written, so what's assigned through it is lost",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || recognition.is_type_id(ty)\n            || Num::of(ty).is_some()\n",
    replace: "            || recognition.is_type_id(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "^duration_by_mut.rs$"],
  },
  {
    name: "never-falsy-duration",
    breaks:
      "a `Duration` is taken for an object, so `None` of one is tested `!o`, which `ZERO` passes",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || recognition.is_type_id(ty)\n            || Num::of(ty).is_some()\n",
    replace: "            || recognition.is_type_id(ty)\n",
    snapshots: true,
    tests: ["test/corpus.test.ts", "-t", "^(clock|duration_by_mut)\\.rs$"],
  },
  {
    name: "uninit-always-holds",
    breaks: "a `&mut` to a `MaybeUninit` is what it holds, not a cell to write",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "        (self.recognition.transparent(ty)).filter(|_| self.recognition.uninit_of(ty).is_none())\n",
    replace: "        self.recognition.transparent(ty)\n",
    tests: ["test/corpus.test.ts", "-t", "box_uninit"],
  },
  {
    name: "transparent-mut-a-cell",
    breaks:
      "a `&mut` to a `#[repr(transparent)]` struct of an array is a handle, which an index writes nothing through",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "        if let Some(held) = self.always_holds(ty) {\n            return self.is_object(held);\n        }\n",
    replace: "",
    tests: ["test/corpus.test.ts", "-t", "^transparent_transmute.rs$"],
  },
  {
    name: "untagged-arrays-a-place",
    breaks:
      "a `&mut` to an untagged enum of arrays is a place, so `*node = ..` through a `RefCell` its holders share gives one holder another array (rd490)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "                    || super::super::untagged::arrays_in_place(tcx, *adt, args))\n",
    replace: "                    || false)\n",
    tests: ["test/corpus.test.ts", "-t", "untagged_told_by_length"],
  },
  {
    name: "written-in-place-any-struct",
    breaks:
      "the analysis takes any struct for an object a write changes in place, as its own rule did, so `a.d += d` of a `Copy` struct's `Duration`, a number, leaves out the struct's copy and `b`, copied before, changes with it (#2685)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "        (self.may_be_object(ty) && !self.shared_by_owners(ty))\n",
    replace: "        ((self.may_be_object(ty) || matches!(ty.kind(), ty::Adt(..))) && !self.shared_by_owners(ty))\n",
    tests: ["test/corpus.test.ts", "-t", "^value_written_in_its_place_changes_what_holds_it\\.rs$"],
  },
  {
    name: "placed-iterator-written-unseen",
    breaks:
      "a fieldless enum's iterator, a string, held in a place of its own by a generic field, isn't one a write changes in place, so a copy of what holds it shares the place and stepping one steps both (#2255, #2685)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            || (placed_by_generic_code(tcx, ty) && !super::one_valued(tcx, ty))\n",
    replace: "            || false\n",
    tests: ["test/corpus.test.ts", "-t", "^(non_object_iterator_given_to_generic_code|iterator_field_in_its_place_copied_cloned_compared)\\.rs$"],
  },
  {
    name: "box-of-a-dyn-fn-held-as-itself",
    breaks:
      "a `Box<dyn Fn>`, the function it holds, is taken for a value JS holds as itself, so a raw pointer to one, a `thread_local!`'s, holds a box of it apart, `{ value: f }`, which made a `dyn Fn` is called as the function: \"own is not a function\"",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            ty::Ref(_, inner, _) => self.is_function_value(inner),\n            _ => (ty.boxed_ty().or_else(|| crate::recognition::rc_pointee(tcx, ty)))\n                .is_some_and(|inner| !self.is_object(ty) && self.is_function_value(inner)),\n",
    replace: "            ty::Ref(_, inner, _) => self.is_function_value(inner),\n            _ => false,\n",
    tests: ["test/corpus.test.ts", "-t", "^box_of_a_dyn_fn_beside_a_raw_pointer_to_one.rs$"],
  },
  {
    name: "ref-to-a-dyn-fn-held-as-itself",
    breaks:
      "a `&dyn Fn`, the function it borrows, is taken for a value JS holds as itself, so a raw pointer to one holds a box of it apart, `{ value: f }`, which made a `dyn Fn` is called as the function",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "            ty::Ref(_, inner, _) => self.is_function_value(inner),\n",
    replace: "            ty::Ref(..) => false,\n",
    tests: ["test/corpus.test.ts", "-t", "^box_of_a_dyn_fn_beside_a_raw_pointer_to_one.rs$"],
  },
  {
    name: "box-of-a-function-held-apart-where-all-are",
    breaks:
      "beside generic code's `Box<T>` that holds every box apart, a box of a closure, `Box<dyn FnMut>`, is held apart too, `{ value: f }`, and called as the function: \"through(...) is not a function\" (nightly #2757)",
    file: "crates/rust-js-lower/src/representation/objects.rs",
    find: "        !self.is_function_value(pointee) && self.counted.held_apart(self.recognition.tcx, pointee)\n",
    replace: "        self.counted.held_apart(self.recognition.tcx, pointee)\n",
    tests: ["test/corpus.test.ts", "-t", "^boxed_function_beside_generic_code_holding_every_box_apart.rs$"],
  },
];
