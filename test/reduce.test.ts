// The reducer (#1088, `scripts/reduce.ts`): a failing program reduced to a
// small one that fails the same way, by the rewriter's reductions
// (`metamorph reduce`), each kept only where rustc still accepts it and it
// still fails as the oracle says.
import { beforeAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildRewriter, rewriter } from "./metamorphic";
import { buildCompiler, fixture } from "./support";
import { underLoad } from "../scripts/timing";
import { checked, failure, reduce, size } from "../scripts/reduce";
import { installMiri, miriInstalled, undefinedBehaviour } from "./miri";
import { reducedRepros, toReduce } from "./reduced";
import { partSetting } from "./part-settings";
import { nativeTarget } from "./corpus-cases";

beforeAll(() => {
  buildCompiler();
  buildRewriter();
}, 900_000);

/** A program rust-js refuses, `set_hook`'s, among what has nothing to do
 * with it. */
const refused = `struct Unused(u8);

fn helper(x: u32) -> u32 {
    x + 1
}

fn main() {
    let a = helper(2);
    println!("{a} {}", Unused(3).0);
    std::panic::set_hook(Box::new(|_| {}));
    let v = vec![1, 2, 3];
    if v.len() > 2 {
        println!("{}", v[0]);
    } else {
        println!("short");
    }
}
`;

test("a program rust-js refuses is reduced to what it refuses, the rest gone", async () => {
  const dir = fixture("reduce-refused");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "refused.rs");
  writeFileSync(file, refused);
  const reduced = await reduce(file, { oracle: "error:set_hook", jobs: 4, budget: 240 });
  if (typeof reduced === "string") throw new Error(reduced);
  expect(reduced.failure.kind).toBe("rejected");
  expect(reduced.program).toContain("set_hook");
  for (const gone of ["helper", "Unused", "vec!", "short"]) expect(reduced.program).not.toContain(gone);
  expect(reduced.to).toBeLessThan(reduced.from / 3);
}, 300_000);

// A net's test's failures are reduced together once it has found them all,
// each a share of its cores, and each within what's left of the test's own
// timeout: a memory-net seed failing in both builds, reduced one after the
// other at 300 s each, ran past its 600 s (#1365). Of one with too little
// time left, the command that reduces it, not a reduction cut short.
test("a test's failures are reduced at once, within what's left of its timeout", async () => {
  const dir = fixture("reduce-together");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "refused.rs");
  writeFileSync(file, refused);
  const both = await reducedRepros([toReduce(file, "plain", "2024", "host"), toReduce(file, "std", "2024", "host")], Date.now() + 280_000);
  for (const repro of both) {
    expect(repro).toContain("set_hook");
    expect(repro).not.toContain("short");
  }
  const [late] = await reducedRepros([toReduce(file, "plain", "2024", "host")], Date.now() + 30_000);
  expect(late).toStartWith("\nnot reduced (no time left in the test's timeout): bun scripts/reduce.ts ");
}, 300_000);

// A wasm32 case (`//@ native: wasm32`) is judged against native Rust on
// wasm32, whose `usize` is rust-js's, and so is its reduction (#2678): run
// on the host, the 12-03 nightly's `observe-borrows` variant of
// address_of_what_a_quiet_cell_field_lends.rs, failing at `in an array 16
// 18` where the JS printed 68, was reduced to its first line a 64-bit
// `usize` prints otherwise, `in a local 8 1` where the JS printed 4. This
// program's own failure is wasm32's alone, its environment empty
// (test/wasi-run.ts) where the JS's has `PATH`, after a line the host
// prints otherwise; its reduction keeps that failure, and says its target.
const wasm32Only = `//@ native: wasm32
fn main() {
    let width = usize::MAX;
    println!("{width}");
    let lines = 3;
    println!("{lines}");
    let set = std::env::var_os("PATH").is_some();
    println!("{set}");
}
`;

test("a wasm32 case's failure is reduced on wasm32, to the line it fails on there", async () => {
  const dir = fixture("reduce-wasm32");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "wasm32_only.rs");
  writeFileSync(file, wasm32Only);
  const there = { kind: "prints", native: "false", js: "true" } as const;
  expect(failure(file, "plain", "2024", join(dir, "whole"))).toEqual(there);
  const reduced = await reduce(file, { jobs: 4, budget: 120 });
  if (typeof reduced === "string") throw new Error(reduced);
  expect(reduced.failure).toEqual(there);
  expect(nativeTarget(reduced.program)).toBe("wasm32");
  expect(reduced.program).toContain('var_os("PATH")');
  for (const gone of ["usize::MAX", "lines"]) expect(reduced.program).not.toContain(gone);
}, underLoad(300_000));

// On wasm32 a panic aborts, with no outcome to judge the JS's by, as the
// corpus's `//@ native: wasm32` is only of a case that runs to its end and
// the metamorphic net judges no such variant: a step of a wasm32 case
// that panics is no failure to keep (#2678).
test("a wasm32 program that panics is no failure to keep", () => {
  const dir = fixture("reduce-wasm32-panics");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "panics.rs");
  writeFileSync(file, `//@ native: wasm32\nfn main() {\n    let v: Vec<u8> = Vec::new();\n    println!("{}", v[v.len()]);\n}\n`);
  expect(failure(file, "plain", "2024", join(dir, "run"))).toBe("rejected");
}, underLoad(120_000));

// Each net keeps its failure's program saying the native target it judged
// it on, as its case said it, the rewriter printing no comment: the
// metamorphic net's variant of a wasm32 case, the memory net's program,
// each run natively on wasm32 (#2678).
test("a net's failure is kept to reduce saying the native target it was judged on", () => {
  const dir = fixture("reduce-kept-target");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "variant.rs");
  writeFileSync(file, "fn main() {}\n");
  const kept = (native: "host" | "wasm32") => readFileSync(toReduce(file, "plain", "2024", native).kept, "utf8");
  expect(kept("wasm32")).toBe("//@ native: wasm32\nfn main() {}\n");
  expect(kept("host")).toBe("fn main() {}\n");
  // Said once, of one that says it already; and one saying wasm32 is no
  // program judged on the host.
  writeFileSync(file, "//@ native: wasm32\nfn main() {}\n");
  expect(kept("wasm32")).toBe("//@ native: wasm32\nfn main() {}\n");
  expect(() => kept("host")).toThrow("given as one run on the host");
});

test("a program that runs as native Rust does isn't reduced", async () => {
  const dir = fixture("reduce-passes");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "passes.rs");
  writeFileSync(file, `fn main() {\n    println!("{}", 1 + 2);\n}\n`);
  expect(await reduce(file, { jobs: 2, budget: 60 })).toContain("runs as native Rust does");
}, underLoad(120_000));

// A variant's check holds at most its share of the memory, it and what it
// starts together, or it's stopped and kept as no failure (#1306): a
// variant whose loop no longer ends allocates without end, which on macOS
// no `ulimit` stops. This one holds 400 MB natively for 3 s, by what
// rust-js refuses, `sleep`: within 2 GB, its refusal; within 200 MB,
// stopped.
// It prints `held`'s last byte, not a count of its 400M: unoptimized, the
// count took 2.4 s of an idle M3 Max, and on a loaded runner the native run
// went past `runNative`'s 10 s for a binary already built, so the 2 GB check
// came back `"rejected"`, stopped (run 43516900462). The `vec!` of a byte
// not zero writes each page, so it holds the 400 MB as it is; its sleep is
// the one wait, which the 200 MB cap's watch of each second needs.
test("a variant's check past its memory is stopped, and is no failure to keep", async () => {
  const dir = fixture("reduce-memory");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "variant.rs");
  writeFileSync(
    file,
    `fn main() {
    let held = vec![1u8; 400 << 20];
    std::thread::sleep(std::time::Duration::from_secs(3));
    println!("{}", held[held.len() - 1]);
}
`,
  );
  const within = await checked(file, "plain", "2024", 2 * 2 ** 30);
  expect(typeof within === "string" ? within : within.kind).toBe("rejected");
  expect(JSON.stringify(within)).toContain("std::thread::sleep");
  expect(await checked(file, "plain", "2024", 200 * 2 ** 20)).toBe("rejected");
}, underLoad(120_000));

test("each of the rewriter's reductions is smaller, and past the last there's none", () => {
  const dir = fixture("reduce-reductions");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "refused.rs");
  writeFileSync(file, refused);
  const count = Number(spawnSync(rewriter, ["reduce", file], { encoding: "utf8" }).stdout.trim());
  expect(count).toBeGreaterThan(10);
  // Each smaller, but an inlining, which writes a `let` of each argument.
  let smaller = 0;
  for (let n = 0; n < count; n++) {
    const made = spawnSync(rewriter, ["reduce", file, String(n)], { encoding: "utf8" });
    expect([n, made.status]).toEqual([n, 0]);
    if (size(made.stdout) < size(refused)) smaller++;
  }
  expect(smaller).toBeGreaterThanOrEqual(count - 1);
  expect(spawnSync(rewriter, ["reduce", file, String(count)], { encoding: "utf8" }).status).toBe(2);
});

// Miri, where it's installed, and where `RUST_JS_REQUIRE_MIRI=1` says it
// is, the nightly's Miri job's (#1104).
const miri = partSetting("RUST_JS_REQUIRE_MIRI") === "1" || miriInstalled();

/** Bytes of an allocation of `alloc`'s, each written before it's read:
 * semver's identifiers' (#1099), which rust-js's JS of fails as it was
 * found. */
const allocated = `use std::alloc::{Layout, alloc, dealloc};

fn main() {
    let layout = Layout::from_size_align(2, 1).unwrap();
    unsafe {
        let p = alloc(layout);
        p.write(7);
        p.add(1).write(9);
        println!("{} {}", *p, *p.add(1));
        dealloc(p, layout);
    }
}
`;

// A step that leaves memory read that's never written makes the program
// undefined behaviour, whose native run prints what it happens to: no
// program to compare its JS with. Reducing #1099 kept one, a read of a byte
// it no longer wrote, and the repro was no program. Miri says so of each
// step of a program with `unsafe` code, and the step isn't kept.
test.skipIf(!miri)("a step that makes the program undefined behaviour isn't kept, as Miri finds it is", () => {
  if (!miriInstalled()) throw new Error(`RUST_JS_REQUIRE_MIRI=1, and Miri isn't installed: ${installMiri}`);
  const dir = fixture("reduce-undefined");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "allocated.rs");
  writeFileSync(file, allocated);
  expect(failure(file, "plain", "2024", join(dir, "whole"))).not.toBe("undefined");
  // The rewriter's step that drops the second byte's write is one.
  const count = Number(spawnSync(rewriter, ["reduce", file], { encoding: "utf8" }).stdout.trim());
  const steps = Array.from({ length: count }, (_, n) => spawnSync(rewriter, ["reduce", file, String(n)], { encoding: "utf8" }).stdout);
  // As the rewriter prints it, its tokens spaced.
  const has = (step: string, code: string) => step.replace(/\s+/g, "").includes(code);
  const unwritten = steps.find((step) => has(step, "p.write(7)") && !has(step, ".write(9)") && has(step, "*p.add(1)"));
  if (unwritten === undefined) throw new Error(`no step of the rewriter's drops the second write:\n${steps.join("\n---\n")}`);
  const variant = join(dir, "unwritten.rs");
  writeFileSync(variant, unwritten);
  expect(failure(variant, "plain", "2024", join(dir, "step"))).toBe("undefined");
}, underLoad(300_000));

test.skipIf(!miri)("a program that's undefined behaviour isn't reduced", async () => {
  if (!miriInstalled()) throw new Error(`RUST_JS_REQUIRE_MIRI=1, and Miri isn't installed: ${installMiri}`);
  const dir = fixture("reduce-undefined-whole");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "unwritten.rs");
  writeFileSync(file, allocated.replace("        p.add(1).write(9);\n", ""));
  expect(await reduce(file, { jobs: 2, budget: 60 })).toContain("is undefined behaviour, Miri finds");
}, underLoad(300_000));

// Miri runs the program native Rust runs, its arithmetic wrapping: at its
// default, `v.len() - 1` panics first, and the write through a pointer a
// `push` popped after it was never reached, so the program was taken as
// defined and its native run's answer as one to compare (#1970).
test.skipIf(!miri)("a program whose arithmetic wraps before its undefined behaviour is undefined behaviour", () => {
  if (!miriInstalled()) throw new Error(`RUST_JS_REQUIRE_MIRI=1, and Miri isn't installed: ${installMiri}`);
  const dir = fixture("miri-wraps-first");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "wraps_first.rs");
  writeFileSync(
    file,
    `static mut STASH: *mut Vec<u32> = std::ptr::null_mut();
fn stash(v: &mut Vec<u32>) {
    unsafe { STASH = v as *mut Vec<u32> };
}
fn clear_it() {
    unsafe { (*STASH).clear() };
}
fn main() {
    let v: Vec<u32> = vec![];
    println!("{}", (v.len() - 1) as u32);
    let mut g: Vec<u32> = vec![1, 2, 3];
    stash(&mut g);
    g.push(4);
    clear_it();
}
`,
  );
  expect(undefinedBehaviour(file)).toContain("Undefined Behavior");
}, underLoad(300_000));
