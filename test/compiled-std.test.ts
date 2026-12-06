// The catalogue of std's bodies `@rust-js/std` compiles, kept in
// std/compiled-std.json by `bun run std` and read by every compile whose
// std's crates are those it names (#2305), is what the walk of std's MIR
// says, the one owner: made again here, byte for byte.

import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { boxesDeclared, catalogueBuild, signaturesBuild } from "../scripts/std";
import { stdDir } from "./packages-of";
import { compiler } from "./support";

test("the catalogue kept is the walk's of each of its groups", () => {
  const dir = mkdtempSync(join(tmpdir(), "rust-js-catalogue-"));
  try {
    const out = join(dir, "compiled-std.json");
    const built = catalogueBuild(compiler, out);
    expect(built.stderr).toBe("");
    expect(built.code).toBe(0);
    expect(readFileSync(out, "utf8")).toBe(readFileSync(join(stdDir, "compiled-std.json"), "utf8"));
    // Of a std whose crates it names, the base and each group of its own.
    const kept = JSON.parse(readFileSync(out, "utf8"));
    expect(Object.keys(kept.crates)).toContain("core");
    expect(kept.base.length).toBeGreaterThan(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Built again where it's the same, it's left as it is, its time too, as
// emit's `publish` leaves every file whose bytes are those (#2317):
// build.rs tracks std/compiled-std.json by its time, and the push's std
// phase rewriting it relinked the compiler in the next `cargo build`, as
// the push's React port ran it.
test("the catalogue built again, the same, is left as it is", () => {
  const dir = mkdtempSync(join(tmpdir(), "rust-js-catalogue-"));
  try {
    const out = join(dir, "compiled-std.json");
    expect(catalogueBuild(compiler, out).code).toBe(0);
    const first = statSync(out, { bigint: true });
    Bun.sleepSync(20);
    const again = catalogueBuild(compiler, out);
    expect(again.stderr).toBe("");
    expect(again.code).toBe(0);
    const second = statSync(out, { bigint: true });
    expect([second.ino, second.mtimeNs]).toEqual([first.ino, first.mtimeNs]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// No body `@rust-js/std` compiles declares a `Box` (#2750, ADR 1219): a
// crate's `Box` held apart, `{ value }` where a raw pointer the crate has
// may point at what it holds, is refused only as it crosses to a library's
// JS. A body std compiled takes one through a type parameter alone, which
// it moves and gives to what the crate gives, the crate's form throughout,
// as generic code does. One whose declared signature named a `Box` would
// make or read it as std's, its value: std's half of the crossing,
// `check_std_box_crossing`, deleted as no body reached it, must come back
// before such a body is compiled. Of every group, the adapters each build
// compiles.
test("no body std compiles declares a Box, which no crossing of std's refuses", () => {
  const dir = mkdtempSync(join(tmpdir(), "rust-js-signatures-"));
  try {
    const out = join(dir, "signatures.txt");
    const built = signaturesBuild(compiler, out);
    expect(built.stderr).toBe("");
    expect(built.code).toBe(0);
    const signatures = readFileSync(out, "utf8");
    // Each group's: the base's `Peekable`, `Map`, which the build of std's
    // iterator structs runs (ADR 0908), and `io`'s readers, and an adapter
    // kept for its meaning alone, `Cloned`, its group's (#2252).
    for (const path of [
      "<core::iter::adapters::peekable::Peekable<I> as core::iter::traits::iterator::Iterator>::next\t",
      "<core::iter::adapters::map::Map<I, F> as core::iter::traits::iterator::Iterator>::next\t",
      "<core::iter::adapters::cloned::Cloned<I> as core::iter::traits::iterator::Iterator>::next\t",
      "<alloc::io::util::Lines<B> as core::iter::traits::iterator::Iterator>::next\t",
    ]) {
      expect(signatures).toContain(path);
    }
    // A `Box` as the compiler writes `Box::new`'s, found.
    const boxNew = "alloc::boxed::Box::<T>::new\tfn(T) -> alloc::boxed::Box<T>";
    expect(boxesDeclared(`${boxNew}\n`)).toEqual([boxNew]);
    expect(
      boxesDeclared(signatures),
      "a body @rust-js/std compiles declares a Box: a crate's Box held apart (ADR 1219) would cross to it unrefused, as std's half of the crossing, check_std_box_crossing, was deleted where no body reached it (#2750); bring that refusal back before std compiles such a body",
    ).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
