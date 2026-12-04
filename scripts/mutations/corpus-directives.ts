// The corpus's directives (test/corpus-cases.ts): `//@ nondeterministic`;
// and `//@ native: wasm32`, read by `nativeTarget` alone, which a net's
// program kept to reduce is given as its case said it (#2678).
import type { Mutation } from "../mutations";
export const mutations: Mutation[] = [
  {
    name: "nondeterministic-directive-unread",
    breaks: "`//@ nondeterministic` is read as nothing, so a case whose run reads the world has its run kept",
    file: "test/corpus-cases.ts",
    find: '    else if (name === "nondeterministic" && value) why = value;\n',
    replace: '    else if (name === "nondeterministic" && value) {}\n',
    tests: ["test/native-outcomes.test.ts", "-t", "says it's nondeterministic"],
  },
  {
    name: "native-directive-unread",
    breaks: "`//@ native: wasm32` is read as nothing, so a case, a reduction and `run-case.ts` run native Rust on the host, its `usize` 64 bits",
    file: "test/corpus-cases.ts",
    find: '  return /^\\/\\/@ native: wasm32$/m.test(source) ? "wasm32" : "host";\n',
    replace: '  return /^\\/\\/@ native: wasm64$/m.test(source) ? "wasm32" : "host";\n',
    tests: ["test/reduce.test.ts", "-t", "reduced on wasm32|kept to reduce saying"],
  },
  {
    name: "kept-wasm32-as-host-unrefused",
    breaks: "a program that says `//@ native: wasm32` is kept as one judged on the host, and reduced on wasm32",
    file: "test/corpus-cases.ts",
    find: '  if (said === "wasm32") throw new Error("a program that says `//@ native: wasm32` given as one run on the host");\n',
    replace: '  if (said === "wasm32") return source;\n',
    tests: ["test/reduce.test.ts", "-t", "kept to reduce saying the native target"],
  },
];
