//! `@rust-js/std`: std's own bodies, each lowered from the MIR of a `core`
//! built to unwind (#424), into the module of this crate named as std's
//! is (the std-bodies decision). The crate has nothing of its own: `bun
//! run std` compiles it with `--std-bodies`, which gives it std's bodies,
//! and writes each module's JS beside this file, with the manifest the
//! compiler reads.
#![no_std]

extern crate alloc;

/// `core::iter`'s: the adapters and `Iterator`'s provided methods.
pub mod iter {}

/// `core::ops`'s: what a compiled body of `iter`'s calls of it, `try_fold`'s
/// `NeverShortCircuit` (ADR 0913).
pub mod ops {}

/// `alloc::io`'s and `core::io`'s: `io::Read`'s, `BufRead`'s and `Seek`'s
/// provided methods (#1156).
pub mod io {}

/// `core::net`'s: its addresses, plain data (#1420).
pub mod net {}


/// `core::char`'s: `decode_utf16`'s `DecodeUtf16`, a plain struct over the
/// iterator it's given (#2598).
pub mod char {}
