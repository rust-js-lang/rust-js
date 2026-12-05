// Mutations of crates/rust-js-lower/src/traits/dictionaries/operators.rs (ADR 0093).
import type { Mutation } from "../../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "wrapping-dictionary-unknown",
    breaks: "a `T: Mul` given a `Wrapping<u8>` has no dictionary",
    file: "crates/rust-js-lower/src/traits/dictionaries/operators.rs",
    find: "            && let Some(newtype) = self.recognition().int_newtype(ty.peel_refs())\n",
    replace:
      "            && let Some(newtype) = self.recognition().int_newtype(ty.peel_refs()).filter(|_| false)\n",
    tests: ["test/corpus.test.ts", "-t", "wrapping_type"],
  },
  {
    name: "number-assign-dictionary-missing",
    breaks:
      "std's `AddAssign` of numbers, given to generic code, has no dictionary",
    file: "crates/rust-js-lower/src/traits/dictionaries/operators.rs",
    find: "            && (self.primitive_operands(tr) || (op == BinOp::Add && tr.args.types().all(text)))\n",
    replace: "            && (op == BinOp::Add && tr.args.types().all(text))\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_compound_assign.rs$"],
  },
  {
    name: "text-assign-dictionary-missing",
    breaks:
      "std's `AddAssign<&str>` of a `String`, given to generic code, has no dictionary",
    file: "crates/rust-js-lower/src/traits/dictionaries/operators.rs",
    find: "            && (self.primitive_operands(tr) || (op == BinOp::Add && tr.args.types().all(text)))\n",
    replace: "            && self.primitive_operands(tr)\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_compound_assign.rs$"],
  },
  {
    name: "wrapping-dictionary-rhs-unread",
    breaks: "generic code's operator given a `Wrapping` takes its right side's `Wrapping` as a number, `[x]` where `x` goes (#1439)",
    file: "crates/rust-js-lower/src/traits/dictionaries/operators.rs",
    find: "                    Some((Expr::var(&made_b), tr.args.type_at(1))),\n",
    replace: "                    Some((Expr::var(&made_b), self.tcx.types.u8)),\n",
    tests: ["test/corpus.test.ts", "-t", "^wrapping_ops_by_its_number_and_past_its_range.rs$"],
  },
];
