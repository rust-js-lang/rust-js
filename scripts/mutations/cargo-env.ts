// Mutations of tooling/cargo.js: Cargo's environment of a build through
// rust-js (`cargoEnv`).
import type { Mutation } from "../mutations";

export const mutations: Mutation[] = [
  {
    name: "compat-name-not-given-to-cargo",
    breaks: "Cargo's environment has no `RUST_JS_COMPAT`, so the compiler, its wrapper, refuses every compile (#2438)",
    file: "tooling/cargo.js",
    find: "    RUST_JS_COMPAT: compatNamed(),\n",
    replace: "",
    tests: ["test/cargo.test.ts", "-t", "rust-js's own crates' panics name their files the same on every machine"],
  },
  {
    name: "exit-awaited-alone",
    breaks: "a child's end waits for its `exit` alone, which Bun's `node:child_process` now and then never emits, its exit code set, so the builder's run of `rust-js --version-json` waits a push's check out (#2639)",
    file: "tooling/cargo.js",
    find: "    const asked = setInterval(ended, every);\n",
    replace: "    const asked = undefined;\n    void ended;\n",
    tests: ["test/cargo.test.ts", "-t", "a child's end is known by its exit code"],
  },
  {
    name: "command-notice-any-line-of-rust-js",
    breaks: "a test that holds a build's stderr to its slow-command notices reads any line of rust-js's as one, so a build that said what went wrong passes (#2739)",
    file: "tooling/cargo.js",
    find: "export const commandNotice = /^rust-js: `.*` \\(pid",
    replace: "export const commandNotice = /^rust-js: |^rust-js: `.*` \\(pid",
    tests: ["test/cargo.test.ts", "-t", "a command past its notice says which it is, and whether it exited"],
  },
  {
    name: "command-notice-more-on-its-line",
    breaks: "a slow-command notice with more on its line is read as a notice alone, so what a build said after it passes unseen (#2739)",
    file: "tooling/cargo.js",
    find: " and its `close` hasn't come)$/;\n",
    replace: " and its `close` hasn't come)/;\n",
    tests: ["test/cargo.test.ts", "-t", "a command past its notice says which it is, and whether it exited"],
  },
];
