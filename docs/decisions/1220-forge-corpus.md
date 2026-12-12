# 1220. Forge assigns corpus cases once across hosts, then balances within each host

Status: Accepted, 2026-12-12

## Context

A MacBook, Macs with unequal core counts and GitHub Actions runners all use
the same corpus. A runner knows local case durations. If each runner chose
its own global partition from those durations, two hosts could claim the same
case and both omit another. A successful Bun exit alone cannot detect that.

## Decision

Rust.js owns the portable part of Forge in scripts/forge.ts. The sorted
round-robin deal in scripts/shard.ts determines host membership. The existing
dealtByGroup function schedules those names on the host using previous JUnit
durations. A machine with no history starts with a round-robin deal.
An empty or invalid timing cache is expendable. No case result is inferred
from a duration.

The existing RUST_JS_CASES=i/n and i/n:file contracts are unchanged.
The internal i/n=file spelling means every listed name is already assigned.
The ordinal still determines whether the suite-wide controls run. The harness
rejects unknown names. Each invocation writes its own JUnit reports. A
successful run must account for each assigned name once, excluding skips.
The suite copies reports for CI attribution even when an assertion fails.
Blessing is a separate operation and cannot produce verification receipts.

A Forge worker holds the existing machine turn. It normally builds once with
Cargo. A matrix that transports the binary can pin its SHA-256 digest before
use. The worker checks the digest again after testing. Only the coordinator
can check that all expected workers reported for the requested revision.

The local compile cache excludes the lease PID, startup marker and allocated
core count, CODEX_TOOL_CALL_ID and RUST_JS_COMMAND_NOTICE_MS. These are harness bookkeeping. The existing dep-info check
declines reuse if the program itself reads any excluded variable. Version 4
discards earlier entries, including ones made when a variable was absent.

Version 4 also verifies the stored output checksum before reuse. Damage
causes a miss. The host limits concurrent processes to its memory allowance.
Successful worker receipts carry separate lease, Cargo and test durations,
Cargo artifact counts, pool limits, part spans and compile cache counters.
These measurements describe execution and never authorize a pass.

## Why

The host index is stable even when one machine has half the cores or no
timings at all. Reusing the harness preserves native comparisons, snapshots
and the cases with special directives.

## Alternatives

Assigning the entire corpus by local durations can omit work across hosts.
A separate CI service would require credentials for public pull requests
and duplicate the local harness. Keep the portable scheduling code here.

## Consequences

A slow host may still determine the end of a sweep. Local balancing cannot
move cases across the host boundary. Shared timings would need to be pinned
in a common plan before doing that. Local passes on uncommitted work are
development feedback. Distributed evidence requires dedicated clean checkouts
and trusted workers. Neither a corpus sweep nor a focused run replaces the
remaining push checks.

## Observability

The suite and fast check write local JSON runs under target/forge/runs.
A Forge invocation owns its own record, so the child returns a profile
instead. Keep counts from complete Bun summaries or JUnit separate from
verified case names. Missing counts remain unknown. Diagnostic write
failures do not turn a failing run green or invalidate a passing check.

## Amendment 2026-12-12. A check's fixture directory

A fast check builds its app fixtures under a path containing its PID.
A second check of unchanged compiler sources missed all 9,420 eligible
corpus compiles. Changing just RUST_JS_APPS_SEED in a focused regression
also forced an extra compile. Version 5 leaves that variable and the
CARGO_BUILD_JOBS, RUST_TEST_THREADS and RUST_JS_TIMED_OTHERS counters
out of direct compile keys. A program reading any of them still bypasses
reuse. The layout bump prevents old entries for absent variables from
aliasing new requests. Cargo and app fixture builds keep their own inputs.
