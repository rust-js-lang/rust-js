// The program each net keeps for the reducer (test/reduced.ts, ADR 1107):
// saying the native target it was judged on, as its case said it, so the
// reducer runs native Rust there (#2678).
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "kept-target-unsaid",
    breaks: "a net's failure judged on wasm32 is kept to reduce without its `//@ native: wasm32`, as its rewriter printed it, and reduced on the host",
    file: "test/reduced.ts",
    find: '  const text = withNativeTarget(readFileSync(file, "utf8"), native);\n',
    replace: '  const text = readFileSync(file, "utf8");\n',
    tests: ["test/reduce.test.ts", "-t", "kept to reduce saying the native target"],
  },
];
