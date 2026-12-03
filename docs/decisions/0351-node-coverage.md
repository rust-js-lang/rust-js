# 0351. The node crate is measured against @types/node, and only grows

Status: Accepted. Extends [0346](0346-next-coverage.md)'s and
[0347](0347-react-coverage.md)'s ratchet to [0272](0272-node.md)'s crate. Extended by
[0648](0648-v8s-stack-trace-api-is-the-node-crates.md): `Error`'s members
`globals.d.ts` adds are counted too, as `process`'s are.

Case: N ([0262](0262-when-rust-and-js-disagree.md)).

## Context

The node crate is typed as `@types/node` types Node.js (ADR 0272), one
binding at a time as a program needs it: `fs`'s `readFileSync`,
`process.cwd`, `http`'s request and response. Nothing said how much of
Node.js that is, and `@types/node` wasn't installed to say.

## Decision

**Each export of each module `@types/node` declares is listed, `+` where
the crate binds it and `-` where it doesn't, and the count only grows.**

- **`@types/node` 24.19.2** is a pinned dev dependency, the latest of
  Node.js 24, the LTS rust-js runs on.
- **The measure**: `node/coverage.ts` reads each `declare module "fs"`,
  `node:fs` as `fs`, and lists its exports, as TypeScript has them: each of
  its declarations, unless it says `export {}`, then those it marks; what
  it re-exports; and of one that's `export =` a value, `path`, `events`,
  that value's members, its interface's, its class's statics, its
  namespace's. `process` and `console`, `export =` the globals, are their
  interfaces' members.
- **What's bound**: a value by its `link_name`, `fs#readFileSync`,
  `process.cwd`; a type or a class by an item of its name.
- **The ratchet**: `node/coverage.txt` is that list, which
  `test/node-coverage.test.ts` holds, as the react and next crates' are.

## Why

- **The same promise as React's and Next.js's**: what's `-` is what's
  left, from `@types/node`'s own list.

## Consequences

- Today: 5 of 1538, `fs` 1 of 171, `http` 3 of 30, `process` 1 of 77.
- A global outside a module, `Buffer`'s, `setTimeout`'s, is counted where
  a module exports it, `buffer`'s, `timers`'.

## Amendment: an item is its file's module's

A type or class item counted by its name alone made `http::Server` count
`https#Server`, `net#Server` and `tls#Server` too. An item now counts for
the module of its file, http.rs's for `http`; lib.rs's, the crate's own
types such as `BufferEncoding`, for each module.

## Amendment: a re-export binds

A type the crate re-exports, `pub use webapi::{URL, ..}` in url.rs, binds
that module's export: Node's `url.URL` is the global webapi binds.

## Amendment: what isn't bound by design

As react's (ADR 0347), what isn't bound by design is `x`, counted apart,
each list with why: so far, TypeScript's own types of types, buffer's
`WithImplicitCoercion` and its kin.

## Amendment (2026-12-03, Tu's ask): rust-js runs on Node 26

Node 26 is the Node rust-js runs on, the LTS since October 2026: each
workflow's `actions/setup-node` gives `node-version: '26'`, where every
one gave `'24'`, and a Mac is set up with it (DEVELOPMENT.md). Two of
Node 24's things are gone from it:

- **`SlowBuffer`**, removed in Node 25. A program that imported it
  wouldn't load (`buffer` gives no `SlowBuffer` export), so the crate's
  `slow_buffer` binding is taken out: a use of it no longer compiles,
  rather than failing as JS loads (ADR 0262, the case where Rust's
  behavior can't be kept). Its export is `x`, "gone from Node 25", and the
  header lists each reason of the `x`s. `Buffer::alloc_unsafe_slow`,
  `Buffer.allocUnsafeSlow`, is still Node 26's. Every other value the
  crate binds was checked present on Node 26.14.0 (those undefined but in
  a process with IPC, permissions or a flag set are so on Node 24 too).
- **corepack**, no longer shipped beside npm from Node 25. The libraries
  test installs the packed library with pnpm by `npx --yes pnpm@10.0.0
  install`, still a real pnpm install, linked from its store; nothing
  installs corepack.

Node 26's npm, 11.21 at 26.14, is past the 11.5 trusted publishing needs
(publish-npm-crates.yml).

`@types/node` stays 24.19.2 for now. Moved to 26.6.11, the measure lost
110 of the crate's bound exports (`url#URL`, `stream#Readable`,
`util#promisify`, ...): 26's declarations are laid out so the measure
doesn't read them. Moving it, and binding what 26 adds, is a change of
the measure's own.
