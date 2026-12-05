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
    name: "newtype-op-assign-dictionary-missing",
    breaks: "generic code's `*a += b` of a `T: AddAssign` given a `Wrapping` or a `Saturating` has no dictionary, refused (#2710)",
    file: "crates/rust-js-lower/src/traits/dictionaries/operators.rs",
    find: "            && let Some(newtype) = self.recognition().int_newtype(ty)\n",
    replace: "            && let Some(newtype) = self.recognition().int_newtype(ty).filter(|_| false)\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_op_assign_given_a_wrapping.rs$"],
  },
  {
    name: "newtype-op-assign-dictionary-result-unassigned",
    breaks: "a `Wrapping`'s `op=` dictionary leaves the box generic code's `&mut` is as it was, its result lost (#2710)",
    file: "crates/rust-js-lower/src/traits/dictionaries/operators.rs",
    find: "            body.push(StmtKind::Assign(place, Expr::array(vec![value])).at(js::Span::NONE));\n",
    replace: "            body.push(StmtKind::Assign(Expr::var(&made_b), Expr::array(vec![value])).at(js::Span::NONE));\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_op_assign_given_a_wrapping.rs$"],
  },
  {
    name: "newtype-op-assign-dictionary-rhs-its-own",
    breaks: "a `Wrapping`'s `op=` dictionary takes a right side of its number, `AddAssign<u8>`, as a `Wrapping`, `b[0]` of a number (#2710)",
    file: "crates/rust-js-lower/src/traits/dictionaries/operators.rs",
    find: "            let rhs = (Expr::var(&made_b), tr.args.type_at(1));\n",
    replace: "            let rhs = (Expr::var(&made_b), ty);\n",
    tests: ["test/corpus.test.ts", "-t", "^generic_op_assign_given_a_wrapping.rs$"],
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
