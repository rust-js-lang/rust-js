// Mutations of crates/rust-js-lower/src/analysis/intervals/widening.rs, a loop
// head's widening in the MIR intervals (ADR 1137).
import type { Mutation } from "../../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "intervals-widen-past-thresholds",
    breaks: "a widened bound goes to its type's, past the constants the body compares it with, so a counter a `continue` brings back to its loop's head as it was, `count > 10`'s, keeps its wrap",
    file: "crates/rust-js-lower/src/analysis/intervals/widening.rs",
    find: "                now.hi = (thresholds.iter().copied())\n                    .find(|&t| now.hi <= t && t <= range.hi)\n                    .unwrap_or(range.hi);\n",
    replace: "                now.hi = range.hi;\n",
    tests: ["test/lowering-integer-ranges.test.ts", "-t", "a counter a loop breaks out of at a bound"],
  },
  {
    name: "intervals-widen-past-lengths",
    breaks: "a widened index goes to its type's, past the most its collections' lengths are, so an outer loop's `r` of `rows.get(r)` across an inner loop keeps its wrap, left to the bridge (#1742)",
    file: "crates/rust-js-lower/src/analysis/intervals/widening.rs",
    find: "                .flat_map(|most| [most.hi - 1, most.hi]),\n",
    replace: "                .flat_map(|_: Interval| Vec::<i128>::new()),\n",
    tests: ["test/lowering-integer-ranges.test.ts", "-t", "an outer loop's index stays below"],
  },
];
