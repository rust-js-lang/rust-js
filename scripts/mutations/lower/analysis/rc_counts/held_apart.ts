// Mutations of crates/rust-js-lower/src/analysis/rc_counts/held_apart.rs (#2717).
import type { Mutation } from "../../../../mutations";

const theCase = ["test/corpus.test.ts", "-t", "^address_of_what_a_box_of_a_number_holds.rs$"];

export const mutations: Mutation[] = [
  {
    name: "boxed-number-its-slot",
    breaks:
      "a `Box` of a number a raw pointer may point at is held as the number in its slot, `[8, 6]`, so `&*number.0 as *const u32` is the tuple's slot, `true` where native Rust gives `false` (#2717)",
    file: "crates/rust-js-lower/src/analysis/rc_counts/held_apart.rs",
    find: "        .filter(|&t| !t.has_non_region_param() && alone(t) && pointed.may_point_at(tcx, t))\n",
    replace: "        .filter(|&t| !t.has_non_region_param() && alone(t) && pointed.may_point_at(tcx, t) && false)\n",
    tests: theCase,
  },
  {
    name: "box-apart-generic-unseen",
    breaks:
      "generic code's `Box<T>` isn't held apart where an instance its callers give is, so `held_at::<u32>`'s `&**b` is `$ptrTo(b)` of the `{ value }` it's given, a pointer to a value JS holds as itself, refused as it runs (#2717)",
    file: "crates/rust-js-lower/src/analysis/rc_counts/held_apart.rs",
    find: "            .filter(|t| !types.contains(t) && follows(tcx, &types, instances, *t))\n",
    replace: "            .filter(|t| !types.contains(t) && false && follows(tcx, &types, instances, *t))\n",
    tests: theCase,
  },
];
