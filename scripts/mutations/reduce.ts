// The reducer (scripts/reduce.ts, ADR 1107): native Rust run on the target
// the program says, `//@ native: wasm32`'s on wasm32 (`nativeTarget`), each
// step saying it too, as the rewriter prints no comment (#2678).
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "reduce-native-on-the-host",
    breaks: "a wasm32 case's failure is checked against native Rust on the host, whose 64-bit `usize` prints otherwise first, and reduced to that line, not to its failure",
    file: "scripts/reduce.ts",
    find: "  const native = runNative(file, dir, edition, on, [], { fresh: true });\n",
    replace: '  const native = runNative(file, dir, edition, "host", [], { fresh: true });\n',
    tests: ["test/reduce.test.ts", "-t", "reduced on wasm32"],
  },
  {
    name: "reduce-step-target-unsaid",
    breaks: "a reducer's step of a wasm32 case, the rewriter's, which prints no comment, is checked on the host, so no step fails as the case did and nothing is reduced",
    file: "scripts/reduce.ts",
    find: "        const made = step === undefined ? undefined : withNativeTarget(step, on);\n",
    replace: "        const made = step;\n",
    tests: ["test/reduce.test.ts", "-t", "reduced on wasm32"],
  },
];
