// std's bodies in `@rust-js/std` (ADR 0561, #1095), the one package the JS
// rust-js writes imports, released with the compiler. Its JS and its
// manifest are made by the compiler from std's bodies, of a `core` built
// to unwind (#424),
// `bun run std`, and committed in `std/`: the compiler builds the manifest
// in, so what it imports can't drift from what the package has.

import { beforeAll, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildCompiler, compiler, fixture, root, run, stdDir } from "./support";
import { underLoad } from "../scripts/timing";
import { stdBuild } from "../scripts/std";
import { runSync } from "./child";
import { typeChecked } from "./type-checked";
import { withoutBoundary } from "./without-boundary";

beforeAll(buildCompiler, 600_000);

// The committed package is what the compiler writes of std's bodies now:
// each module's JS, and the manifest, whose paths are relative to it.
test("the committed @rust-js/std is std's bodies as the compiler compiles them", () => {
  const dir = fixture("std-package");
  mkdirSync(join(dir, "std"), { recursive: true });
  cpSync(join(stdDir, "lib.rs"), join(dir, "std", "lib.rs"));
  const build = stdBuild(compiler, dir);
  // Without `RUSTC_BOOTSTRAP`, which the next test's build is given.
  const made = runSync(build.cmd, build.cwd, underLoad(600_000), { RUSTC_BOOTSTRAP: undefined });
  if (made.code !== 0) throw new Error(`std's build failed:\n${made.stderr}`);
  const manifest = JSON.parse(readFileSync(join(dir, "std", "manifest.json"), "utf8"));
  const committed = JSON.parse(readFileSync(join(stdDir, "manifest.json"), "utf8"));
  // The library contract, what the compiler builds in, and each module's
  // file, relative: the same wherever the checkout is, the crate's hash
  // too, of its inputs alone (#1094).
  const contract = ({ inputs, ...rest }: Record<string, unknown>) => rest;
  expect(contract(manifest.library)).toEqual(contract(committed.library));
  // Of no one build of the compiler, each of which builds it in (ADR 1003).
  expect([manifest.compiler.build, committed.compiler.build]).toEqual([undefined, undefined]);
  expect(manifest.modules.map((m: { module: string[]; file: string }) => [m.module, m.file])).toEqual(
    committed.modules.map((m: { module: string[]; file: string }) => [m.module, m.file]),
  );
  // Each module's JS, but for its first line, which names the input as
  // the command did, `std/lib.rs` of `bun run std`.
  const body = (file: string) => readFileSync(file, "utf8").split("\n").slice(1).join("\n");
  for (const { file } of manifest.modules) {
    expect(body(join(dir, "std", file)), file).toBe(body(join(stdDir, file)));
  }
  // Each item is std's: keyed as rustc keys it, in a module of the package,
  // `iter`'s, `io`'s, `net`'s, `ops`'s, a range's `Clone` (ADR 1206), or
  // `char`'s, `DecodeUtf16` (#2598), `core`'s or `alloc`'s (#1156, #1420).
  expect(committed.library.items.length).toBeGreaterThan(4);
  const stds = ["core::iter", "core::io", "alloc::io", "core::net", "core::ops", "core::char"];
  expect(committed.library.items.filter((item: { rust_path: string }) => !stds.some((std) => item.rust_path.includes(std)))).toEqual([]);
  const pkg = JSON.parse(readFileSync(join(stdDir, "package.json"), "utf8"));
  // Each module the package's entry re-exports is a file it ships, and its
  // map: a browser is served those alone (browser/rust-tests.spec.ts).
  const shipped = manifest.modules.flatMap((m: { file: string }) => [m.file, `${m.file}.map`]);
  expect(shipped.filter((file: string) => !pkg.files.includes(file))).toEqual([]);
  const version = readFileSync(join(root, "Cargo.toml"), "utf8").match(/^version = "([^"]+)"/m)![1];
  expect([pkg.name, pkg.version]).toEqual(["@rust-js/std", version]);
  // A compile of std's bodies, 6.2 s alone since std's iterator adapters
  // compile (ADRs 0908, 0917): past 30 s beside check:fast's other jobs.
}, underLoad(120_000));

// std's crate hash is of its inputs alone (#1094): built in another place,
// deeper, with `RUSTC_BOOTSTRAP` given as a test run or Cargo gives it, it's
// the committed one, as the build of the test before, without it, is. It was
// rustc's, of where the checkout was, of whether that was given, and of a
// `core` built from where the toolchain is, so each checkout and machine
// committed another. One build of std's bodies, not two: each is some 6
// CPU-seconds of every `check:fast --all` (#882).
//
// The same build asks std's paths before any body is lowered,
// `--std-paths-first`, where the test before's asks them where a body first
// does: rustc reads std's spans earlier, and the JS is the same bytes, the
// committed. A foreign body's arms were put in the order rustc read its
// callees' files in, so which body asked first turned `Skip::next`'s (ADR
// 0879, amended).
test("std's crate hash and JS are the same built anywhere, with or without RUSTC_BOOTSTRAP, std's paths asked first", () => {
  const committed = JSON.parse(readFileSync(join(stdDir, "manifest.json"), "utf8")).library.crate_hash;
  const given = process.env.RUSTC_BOOTSTRAP;
  const dir = join(fixture("std-hash-elsewhere"), "deeper");
  mkdirSync(join(dir, "std"), { recursive: true });
  cpSync(join(stdDir, "lib.rs"), join(dir, "std", "lib.rs"));
  const built = stdBuild(compiler, dir);
  const at = built.cmd.indexOf("--");
  const build = { ...built, cmd: [...built.cmd.slice(0, at), "--std-paths-first", ...built.cmd.slice(at)] };
  process.env.RUSTC_BOOTSTRAP = "1";
  try {
    const made = runSync(build.cmd, build.cwd, underLoad(600_000));
    if (made.code !== 0) throw new Error(`std's build failed:\n${made.stderr}`);
  } finally {
    if (given === undefined) delete process.env.RUSTC_BOOTSTRAP;
    else process.env.RUSTC_BOOTSTRAP = given;
  }
  const manifest = JSON.parse(readFileSync(join(dir, "std", "manifest.json"), "utf8"));
  expect(manifest.library.crate_hash).toBe(committed);
  const body = (file: string) => readFileSync(file, "utf8").split("\n").slice(1).join("\n");
  for (const { file } of manifest.modules) {
    expect(body(join(dir, "std", file)), file).toBe(body(join(stdDir, file)));
  }
}, underLoad(120_000));

// What the compiler writes imports the package by its name alone, its one
// entry, `@rust-js/std`, std's bodies as its helpers are (#1095). A
// `Peekable` is made by std's own `peekable`, and stepped as the JS iterator
// its struct is, `$next`, its `next` the compiled one (ADR 0561).
test("a Peekable is made by std's own peekable, imported from @rust-js/std, and stepped as a JS iterator", () => {
  const dir = fixture("std-package-import");
  const file = join(dir, "lib.rs");
  Bun.write(file, "pub fn first(v: &[u32]) -> Option<u32> { let mut p = v.iter().copied().peekable(); p.next() }\n");
  run([compiler, file, "-o", join(dir, "lib.js")]);
  const js = withoutBoundary(readFileSync(join(dir, "lib.js"), "utf8"));
  expect(js).toContain('import { $iter, $next, iterator_peekable } from "@rust-js/std";');
  expect(js).toContain("$next(p)");
  expect(js).not.toContain("peekableIterator_next");
  const std = withoutBoundary(readFileSync(join(stdDir, "iter.js"), "utf8"));
  expect(std).toContain("return $stdIterator(\n    { iter: self },\n    {\n      next(iterator) {");
  // Its hint asks what it steps by the dictionary it's given (ADR 0561).
  expect(std).toContain("hint(peekable) {\n        return $peekableHint(peekable, SelfIterator);\n      },");
});

// A compiled step table's `count` and `last` take the iterator alone, and
// the caller's location where std's impl takes it, `Repeat`'s, which the
// runtime gives them (std_iterator.js, #2324); none reads a drop, which
// the runtime's `count` was given and none read.
test("a compiled step table's `count` and `last` take the iterator, and where std's impl takes it, the caller's location", () => {
  const entries = new Set<string>();
  for (const module of ["iter.js", "runtime.js"]) {
    const std = readFileSync(join(stdDir, module), "utf8");
    for (const [, name, params] of std.matchAll(/^ {6}(count|last)\(([^)]*)\) \{$/gm)) entries.add(`${name}(${params})`);
  }
  expect([...entries].sort()).toEqual(["count(iterator)", "count(iterator, location)", "last(iterator)", "last(iterator, location)"]);
  const std = withoutBoundary(readFileSync(join(stdDir, "iter.js"), "utf8"));
  expect(std).toContain("last(iterator, location) {\n        return repeatIterator_last(iterator, location, TClone, dropT);");
});

// ADR 0564: a std body's JS is tidied as the app's is, though its optimized
// MIR leaves what the app's MIR doesn't: `next_back`'s test of `option` after
// its early return of it, which can't hold, is gone, as is a `bool`
// temporary tested once, and a tail written into two branches.
test("a std body's JS has no test its early return decided, no once-read bool, no tail written twice", () => {
  const std = withoutBoundary(readFileSync(join(stdDir, "iter.js"), "utf8"));
  const nextBack = std.slice(std.indexOf("export function peekableDoubleEndedIterator_nextBack("), std.indexOf("export function peekableDoubleEndedIterator_rfold("));
  // Its `or_else`, which a `core` built to unwind keeps a call of, its
  // closure's unwinding too costly to inline (#424): `??` of it, the
  // `Some` tested once; and `peeked`, whichever arm is first, once too.
  expect(nextBack.match(/v\.value [!=]= null/g)).toHaveLength(1);
  expect(nextBack.match(/peekable\.peeked [!=]= null/g)).toHaveLength(1);
  expect(nextBack).toContain("return IDoubleEndedIterator.next_back(peekable.iter) ?? fallback();\n");
  expect(std).not.toMatch(/tmp\$?\d* = !tmp/);
  // No statement line written twice in a row at the two ends of an `if`/`else`.
  // The `return` is indented one level past the `}` and the `else {` that
  // the formatter writes on one line.
  expect(std).not.toMatch(/\n(\s*)\s{2}(return [^\n]*;)\n\1} else \{[^]*?\n\1\s{2}\2\n/);
});

// Its types are the catalog's, what a crate's declarations name of std
// (ADR 1149): the committed `index.d.ts` is what `--std-declarations` writes,
// the package's `types`, and TypeScript, strict, checks it.
test("the committed @rust-js/std's types are the catalog's, and TypeScript checks them", () => {
  const written = runSync([compiler, "--std-declarations"], root, 60_000);
  expect(written.code).toBe(0);
  expect(readFileSync(join(stdDir, "index.d.ts"), "utf8")).toBe(written.stdout);
  const pkg = JSON.parse(readFileSync(join(stdDir, "package.json"), "utf8"));
  expect([pkg.exports["."].types, pkg.files.includes("index.d.ts")]).toEqual(["./index.d.ts", true]);
  // From a directory of its own, so no config is written into std/.
  const checked = typeChecked(fixture("std-types"), join(stdDir, "index.d.ts"), {});
  expect(checked.out).toBe("");
});
