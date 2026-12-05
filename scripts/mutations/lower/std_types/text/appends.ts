// Mutations of crates/rust-js-lower/src/std_types/text/appends.rs (ADR 0093): two appends
// of a `String` one `+=` (ADR 0652), split from text.rs (#1334).
import type { Mutation } from "../../../../mutations";

export const mutations: Mutation[] = [
  {
    name: "appends-kept-apart",
    breaks:
      '`stack += "\\n    at "; stack += callSite.toString();` stays two, not one `+=`',
    file: "crates/rust-js-lower/src/std_types/text/appends.rs",
    find: "        if let Some((s, a)) = append_of(&stmts[i], text)\n",
    replace:
      "        if false\n            && let Some((s, a)) = append_of(&stmts[i], text)\n",
    tests: ["test/lowering-strings.test.ts", "-t", "consecutive appends"],
  },
  {
    name: "appends-reading-it-joined",
    breaks:
      "an append that reads the string, `s += s`, is joined to the one before, and reads it without that one",
    file: "crates/rust-js-lower/src/std_types/text/appends.rs",
    find: "            && !b.mentions_name(s)\n",
    replace: "",
    tests: ["test/lowering-strings.test.ts", "-t", "consecutive appends"],
  },
  {
    name: "appends-of-two-strings-joined",
    breaks:
      "an append to one string, then one to another, are one, to the first",
    file: "crates/rust-js-lower/src/std_types/text/appends.rs",
    find: "            && s == t\n",
    replace: "",
    tests: ["test/lowering-strings.test.ts", "-t", "consecutive appends"],
  },
  {
    name: "appends-of-two-values-joined",
    breaks:
      'appends of two values and their text, a line each, are one statement of both, `out += a + "\\n" + b + "\\n"`',
    file: "crates/rust-js-lower/src/std_types/text/appends.rs",
    find: "            && values(a) + values(b) <= 1\n",
    replace: "",
    tests: ["test/lowering-strings.test.ts", "-t", "consecutive appends"],
  },
  {
    name: "appends-of-text-swapped",
    breaks:
      'two pieces of text written out are joined the other way round, `"?!"`',
    file: "crates/rust-js-lower/src/std_types/text/appends.rs",
    find: '                (ExprKind::Str(a), ExprKind::Str(b)) => Expr::str(format!("{a}{b}")),\n',
    replace:
      '                (ExprKind::Str(a), ExprKind::Str(b)) => Expr::str(format!("{b}{a}")),\n',
    tests: ["test/lowering-strings.test.ts", "-t", "consecutive appends"],
  },
];
