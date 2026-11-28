# 1211. A guarded command's watcher waits on its runner's pipe

Date: 2026-11-29.

Status: accepted (#2637). It changes how test/child.ts' `guarded`
watches its runner (#1444, which had no decision of its own). It keeps
[1146](1146-concurrent-checkouts-share-the-machine.md)'s #2651 rule:
the watcher is no child of the command.

Case ([0262](0262-when-rust-and-js-disagree.md)): none. This is about
the tests' processes, not about what the JS means.

## Context

`guarded` runs each command the tests, check:fast's pool and the kept
rustc worker spawn as the leader of a group of its own, with a watcher in
that group. Once the runner (the process that spawned it) is gone, killed
included, the watcher kills the group (#1444). Until now it asked each
second: `while kill -0 "$0"; do sleep 1; done`. That costs a fork and an
exec of `/bin/sleep` each second for each watcher.

There were two causes:

- **The poll.** Each live command had two more processes, its watcher and
  the watcher's `sleep`, and one more fork and exec each second.
- **Watchers outlived their jobs.** test/child.ts' `run` and `runSync`
  stop a command's group once it ends. check:fast's pool did not: it
  stopped a group only on a timeout or a failure, so each ended job's
  watcher went on polling until the whole check ended. The count grew
  with the jobs that had ended, not with the ones running. A push check
  of #2403 had 121 watchers at once, 33% of its CPU time in the system and
  its jobs about 1.5 times their usual length. A pool of 11 jobs with 10
  of them ended had 11 watchers alive.

## Decision

- **The watcher waits on a pipe.** Each process makes one unnamed pipe
  (`pipe(2)` through `bun:ffi`, `guardEnd`). It keeps the write end and
  never writes to it. Every guarded command gets the read end as its fd
  3. The watcher, still forked twice so that it is no child of the
  command, runs `read -r _ <&3; kill -9 -$$`. The read waits until the
  runner has ended, however it ended, since the kernel then closes the
  write end, and the read returns at once for every watcher. The command
  closes fd 3 before it is `exec`'d, so it holds none of its guard's
  files.
- **Both ends are close-on-exec, on every platform.** `ioctl` with
  `FIOCLEX` sets the flag, and `fcntl` with `F_GETFD` reads it back. A
  pipe where either read shows the flag unset is refused with an error.
  One table, `libcs`, gives each platform's C library and its `FIOCLEX`:
  darwin `libSystem.B.dylib` `0x20006601`, linux `libc.so.6` `0x5451`.
  Any other platform is refused, never guessed at.
- **One way to spawn a guarded command.** `guarded(cmd, stdin?)` returns
  the spawn's options whole, `{ cmd, stdio: [stdin, "pipe", "pipe", fd],
  detached: true }`. Each caller spreads them:
  `Bun.spawn({ ...guarded(cmd), cwd, env })`. test/architecture.test.ts
  holds every caller to that form, and holds test/child.ts as the only
  file that writes the watcher.
- **check:fast's pool stops a job's group once the job ends**, as `run`
  does. What the job left running goes with it, and so does its watcher.
  A job the pool is stopping (`stopJob`) is left to that stop, its group
  sent TERM and then KILL after its grace.

## Measurements

These were measured on the 12-core Mac mini, worker-03, quiet (load
0.85–1.15), with Bun 1.4.5.

| | Before | After |
|---|---|---|
| New processes per second, 120 guarded commands alive for 10 s | 116.8–120.2 | 0.2–0.4 (0.1 with none guarded) |
| CPU (`top`) for the same run | 1.29–1.39% user, 3.31–3.53% sys, about 0.55 of a core | 0.18–0.41% user, 0.14–0.28% sys, as with none guarded |
| Processes per live command | 3: the command, its watcher, the `sleep` | 2: the command and its watcher, waiting in `read` |
| All 120 commands gone after their runner is SIGKILLed | 0.25–1.39 s | 0.02 s |
| A pool of 11 jobs, 10 ended | 11 watchers alive | 1 |
| A guarded `spawnSync` of `true` | 2.89 ms | 2.89 ms, as the double fork is the same |
| Watchers alive at once in a check | 121, #2403's push check | about 40, each waiting in `read`, in a `check:fast --all` |

The whole `check:fast --all --profile` after (426 s, cores 97% busy, load
1.21 before and 15.59 after) is the guard against a regression, not the
gain. Its corpus parts took 2 min 50 s to 3 min 2 s with every compile
cold, after main's compiler change, against 179.9–182.3 s for the last
cold run and 133–143 s warm.

## Alternatives

- **A named pipe, `mkfifo`.** Measured: on macOS, when a FIFO's writer
  closes, only about 5 of its blocked readers wake. 45 of 50 readers
  stayed blocked in each of 3 runs, and 109 of 120 commands outlived
  their SIGKILLed runner. An unnamed pipe woke 120 of 120.
- **Bun's own extra stdio entry, `"pipe"` at fd 3, one per command.**
  Bun never closes the parent's end of an async spawn's extra pipe: 300 of
  300 were still open after their commands ended, and 50 of 50 after
  `Bun.gc(true)`. `"socket-fd"` is refused by `spawnSync`. Either way
  means two forms, plus a close at each call site.
- **One shared watcher per runner.** A command it isn't yet told of, in
  the moment between the spawn and the telling, would outlive the runner.
  A stale entry would kill a reused pid's group.
- **`PR_SET_PDEATHSIG`, `caffeinate -w`.** The first is Linux-only and
  covers a direct child alone. The second is macOS-only and holds a power
  assertion.
- **`fcntl` with `F_SETFD` to set close-on-exec.** Measured on macOS
  arm64: with `FD_CLOEXEC`, it returned 0 and `F_GETFD` still read 0, in
  5 runs of 5. `fcntl` is variadic, and its flag comes after the `...`.
  Darwin's arm64 calling convention passes variadic arguments on the
  stack. `bun:ffi` has no variadic calls, so it passes the flag in a
  register, where `fcntl` never reads it. `ioctl`'s `FIOCLEX` takes no
  argument after its `...`, and `F_GETFD` takes none at all.

## Consequences

- **What the macOS tests can't see.** On macOS, Bun gives a spawned
  command no file it isn't told to pass, close-on-exec or not. Measured
  for `Bun.spawn`, `Bun.spawnSync` and `node:child_process`. So there, a
  pipe end without the flag can't be seen from a command.
  `guard-end-inheritable`, which drops the `ioctl`, is caught on macOS by
  the guard's own `F_GETFD` check, through T4 ("a guarded command holds
  none of its guard's files"). On Linux, T3 and T4 would also see a
  leaked write end. The check itself has no mutation: removing it changes
  nothing observable while the `ioctl` works.
- A command spawned without the fd is killed as it starts, since its
  watcher's `<&3` fails. A wrong spawn is loud, and
  test/architecture.test.ts refuses it first, naming the form to write.
- check:fast's job, once it ends, takes what it left running with it,
  where before that ran on until the check ended.

## Tests and mutations

The tests:

- **test/child.test.ts:**
  - "a guarded command's watcher starts nothing as it waits, and is no
    child of the command": it failed first, with 3 processes in the
    group.
  - "each of a run's commands at once is stopped when the process that
    ran them is killed": 16 commands at once.
  - "a guarded command holds none of its guard's files".
- **test/timing.test.ts:** "check:fast stops a job's group as the job
  ends, while the check runs on": it failed first, with 10 watchers left.
- **test/architecture.test.ts:** "a guarded command is spawned as
  `Bun.spawn({ ...guarded(cmd), cwd, env })`, its watcher test/child.ts'
  alone".

The mutations:

- **New:**
  - `guard-polls-its-runner`
  - `guard-end-kept-by-the-command`
  - `guard-gives-its-write-end`
  - `guard-end-inheritable`
  - `guard-spawned-without-its-end`: it mutates `run`'s spawn, in
    test/child.ts, and test/architecture.test.ts catches it.
  - `check-job-group-left-at-its-end`
- **Retargeted:**
  - `check-jobs-unguarded`
  - `guard-a-child-of-its-command`, now judged by the watcher test too.
  - `pool-job-in-the-checks-group`, moved to test/child.ts' catalog, since
    `guarded` now gives `detached`.
