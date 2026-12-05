// A `TypeId`'s key across crates (ADR 0331, amended): each crate's JS keys
// a type as every other crate's does, and two types apart where Rust
// does. Split from crates.test.ts by concept (#1334).

import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { printed } from "./crates";
import { buildCompiler, compiler, fixture, programFlags, run } from "./support";

beforeAll(buildCompiler, 600_000);

// A `TypeId`'s key carries the crate of each of its type's parts, one an
// occurrence, in order, each crate's whole identity (#2646, #2616), a
// function pointer's and a `dyn`'s parts and lifetimes too: two crates
// named `sealed`, a program's two versions of one, each of whose `X`s
// prints `sealed::X`. Its key listed each crate once, so `(v1::X, v2::X,
// v1::X)` and `(v1::X, v2::X, v2::X)` were one type in JS, and natively
// two.
test("two types whose parts differ only in which of two crates of one name each is from have two TypeIds", () => {
  const dir = fixture("crates-type-ids-by-occurrence");
  writeFileSync(join(dir, "sealed.rs"), "pub struct X;\n\npub struct Y;\n\npub trait T {}\n");
  writeFileSync(join(dir, "app.rs"), `use std::any::TypeId;

fn same<A: 'static, B: 'static>() -> bool {
    TypeId::of::<A>() == TypeId::of::<B>()
}

pub fn main() {
    println!("{}", same::<v1::X, v2::X>());
    println!("{}", same::<(v1::X, v2::X, v1::X), (v1::X, v2::X, v2::X)>());
    println!("{}", same::<(v1::X, v2::Y, v1::Y), (v1::X, v2::Y, v2::Y)>());
    println!("{}", same::<Vec<(v1::X, v2::X, v1::X)>, Vec<(v1::X, v2::X, v2::X)>>());
    println!("{}", same::<(v1::X, v2::X, v1::X), (v1::X, v2::X, v1::X)>());
    println!("{}", same::<fn(v1::X), fn(v2::X)>());
    println!("{}", same::<Box<dyn v1::T>, Box<dyn v2::T>>());
    println!("{}", same::<for<'a, 'b> fn(&'a v1::X, &'b v1::Y) -> &'a v1::X, for<'a, 'b> fn(&'a v1::X, &'b v1::Y) -> &'b v1::X>());
}
`);
  const versions = ["one", "two"];
  const externs = (built: (version: string) => string) => versions.flatMap((version, i) => ["--extern", `v${i + 1}=${built(version)}`]);
  // Natively, each version an rlib of its own `-C metadata`.
  const rlib = (version: string) => join(dir, "native", version, "libsealed.rlib");
  for (const version of versions) {
    mkdirSync(join(dir, "native", version), { recursive: true });
    run(["rustc", ...programFlags("2024"), "--crate-type=rlib", "--crate-name=sealed", `-Cmetadata=${version}`, join(dir, "sealed.rs"), "-o", rlib(version)]);
  }
  const main = join(dir, "native", "main.rs");
  writeFileSync(main, "fn main() {\n    app::main();\n}\n");
  run(["rustc", ...programFlags("2024"), "--crate-type=rlib", "--crate-name=app", join(dir, "app.rs"), "-o", join(dir, "native", "libapp.rlib"), ...externs(rlib)]);
  run(["rustc", ...programFlags("2024"), main, "-o", join(dir, "native", "program"), "--extern", `app=${join(dir, "native", "libapp.rlib")}`,
    ...versions.flatMap((version) => ["-L", `dependency=${join(dir, "native", version)}`])]);
  const native = run([join(dir, "native", "program")]);
  expect(native).toBe("false\nfalse\nfalse\nfalse\ntrue\nfalse\nfalse\nfalse\n");
  // In JS, each version a library of its own.
  const lib = (version: string) => join(dir, "js", version);
  for (const version of versions) {
    run([compiler, join(dir, "sealed.rs"), "-o", join(lib(version), "lib.js"), "--library", "--manifest", join(lib(version), "lib.manifest.json"),
      "--", "--edition=2024", "--crate-type=lib", "--crate-name=sealed", `-Cmetadata=${version}`, `--emit=metadata=${join(lib(version), "libsealed.rmeta")}`]);
  }
  const app = join(dir, "js", "app", "lib.js");
  run([compiler, join(dir, "app.rs"), "-o", app, ...versions.flatMap((version) => ["--dependency", join(lib(version), "lib.manifest.json")]),
    "--", "--edition=2024", "--crate-name=app", ...externs((version) => join(lib(version), "libsealed.rmeta")),
    ...versions.flatMap((version) => ["-L", `dependency=${lib(version)}`])]);
  expect(printed(app)).toBe(native);
}, 300_000);

// An item's id in a `TypeId`'s key is the same wherever its crate is
// built (#2648): its crate's id and its path within the crate, never where
// its files are. One crate, built from two directories, keys its types
// alike, a struct in a block of a function among them.
test("a crate built from two directories keys its TypeIds alike", () => {
  const dir = fixture("crates-type-ids-two-directories");
  const source = `use std::any::TypeId;

pub struct X;

pub fn ids() -> [TypeId; 3] {
    let first = {
        struct S;
        TypeId::of::<S>()
    };
    let second = {
        struct S;
        TypeId::of::<S>()
    };
    [first, second, TypeId::of::<(X, Vec<X>)>()]
}
`;
  const keys = ["one", "two"].map((checkout) => {
    mkdirSync(join(dir, checkout, "src"), { recursive: true });
    writeFileSync(join(dir, checkout, "src", "lib.rs"), source);
    const js = join(dir, checkout, "lib.js");
    run([compiler, join(dir, checkout, "src", "lib.rs"), "-o", js, "--library", "--manifest", join(dir, checkout, "lib.manifest.json"),
      "--", "--edition=2024", "--crate-type=lib", "--crate-name=sealed", "-Cmetadata=one"]);
    return readFileSync(js, "utf8").match(/"[^"]*sealed::[^"]*#[0-9a-f-]+"/g);
  });
  expect(keys[0]).toHaveLength(3);
  expect(new Set(keys[0]).size).toBe(3);
  expect(keys[1]).toEqual(keys[0]);
}, 300_000);
