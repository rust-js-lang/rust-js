// What concurrent runs share of the machine, and the locks of what they
// write together: checkouts' checks and mutation runs, at once on one
// machine, in two worktrees or in one.
//
// A run that sizes itself by the machine holds a lease while it runs
// (`holdLease`), in the machine's store, which every worktree shares. Each
// takes its share, the machine's cores and memory divided by the live
// leases (`fairShare`), asked again as its jobs start: two checks started
// together took each every core, the load 67 on 14 cores, each 60% slower
// than alone. A share counts runs, not the load, so two settle at half each
// and neither swings with the other's load. What a run starts inherits its
// lease (`RUST_JS_LEASED`) and holds none of its own, being in its share.
//
// One heavy run at a time (Tu's rule, 2026-11-24, where agents share a
// machine): a lease is taken only with the machine's turn (`turnLock`),
// waited for while another run holds it, so a check, a push, a mutation run
// or a sweep runs alone, and what agents beside it do meanwhile is light,
// reading and single tests. A lane's run (`RUST_JS_LANE`), the background
// work, starts only where no run holds a lease and takes no turn, so a run
// started after it goes on at once beside it, the lane at its lower
// priority, its share not counted against the run's (`sharers`).
//
// The turn goes by priority, not to whichever waiter polls first after it's
// let go (#2516): each waiter says what it is and since when in the
// waiters' store (`waiterStore`), and takes the turn only where it's next
// (`nextWaiter`): a push first, as a red `main`'s fix is one, then the
// longest waiting. A long run, a mutation run's batches, a retirement's
// names, lets the turn go between them where a push waits (`yieldToPush`),
// and waits for it again, where it was in the queue: a push of a red
// `main`'s fix waited 34 minutes behind one retirement, then behind the next.
// A run that lends its turn to what it runs (`relays`), a check or a
// retirement, starts nothing more while a push waits (`turnFree`), and lets
// the turn go once each of its child processes has paused for it or ended,
// and resumes them once it has it again (`relayTick`); one that is itself
// such a run in its parent's lease, a retirement's check, or a mutation
// run's pool between its batches, pauses instead (`pausedStore`). Only the
// holder takes or lets go of the turn (#2585, #2651).
//
// A heavy run's limit is of its run, not of its waits for the turn (#2517):
// an outer `timeout` counted both, so one that fit a one-mutant run killed
// it at 900 s still waiting, and one that fit the wait guarded nothing.
// `--limit=<s>` among its arguments (`runLimit`) is armed once the turn is
// taken (`watchLimit`), a wait after it, a yield's to a push, not counted;
// and its line says its waits apart, `turn <s>` (`turnPhase`).
//
// A lock (`withLock`) serializes what two runs read, change and write
// again, the machine's job times, or keeps one at a time where only one
// can work, a checkout's mutants' build. Its owner is a process: one whose
// process is gone, killed or crashed, holds nothing, and the next takes it,
// one taker removing it; and only its owner lets it go, once (#2613).
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkout, machineStore } from "../test/bounded";

/** Where the machine's leases are, one file each, by its process. */
export const leaseStore = join(machineStore, "leases");

/** A run's lease: its process, its checkout, what it is; and, of a check's,
 * that it lends its turn to its jobs: they pause for a push waiting, and it
 * lets the turn go between their batches (`relays`, `relayTick`). */
export type Lease = { pid: number; checkout: string; kind: string; lane?: true; relays?: true };

/** The machine's turn of `store`'s leases: one run's at a time. */
export const turnLock = (store = leaseStore) => `${store}.turn`;

/** Where the machine's waiters for its turn are, one file each, by its
 * process: what it is and since when it waits. */
export const waiterStore = (store = leaseStore) => `${store}.waiting`;

/** Where the jobs paused for their holder's turn are, one file each, by
 * its process: the holder it waits for (#2585). */
export const pausedStore = (store = leaseStore) => `${store}.paused`;

/** A job paused for its holder: its process, and its holder's. */
type Paused = { pid: number; holder: number };

/** A run waiting for the machine's turn: its process, what it is, when it
 * began to wait, and its checkout, whose stores it still uses as it waits,
 * a run yielded to a push among them (`inUse`, #2651). */
export type Waiter = { pid: number; kind: string; since: number; checkout: string };

/** Of `waiters`, whose the turn is next: a push's first, then the longest
 * waiting, the lower process on a tie (#2516). */
export function nextWaiter<W extends Pick<Waiter, "pid" | "kind" | "since">>(waiters: W[]): W | undefined {
  const rank = (waiter: W) => (waiter.kind === "push" ? 0 : 1);
  return [...waiters].sort((a, b) => rank(a) - rank(b) || a.since - b.since || a.pid - b.pid)[0];
}

/** The live waiters of `store`'s turn, each whose process is gone taken
 * away. */
export function liveWaiters(store = leaseStore): Waiter[] {
  const dir = waiterStore(store);
  if (!existsSync(dir)) return [];
  const waiters: Waiter[] = [];
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    let waiter: Waiter | undefined;
    try {
      waiter = JSON.parse(readFileSync(join(dir, name), "utf8"));
    } catch {
      continue;
    }
    if (waiter && alive(waiter.pid)) waiters.push(waiter);
    else rmSync(join(dir, name), { force: true });
  }
  return waiters;
}

/** Whether `pid` is a live process: not one that's ended, nor a zombie,
 * ended and not yet reaped. A run's caller that reads its output through a
 * pipe, Python's `communicate()`, reaps it only once that pipe ends, which
 * its limit's watcher, sharing its stderr, held open as long as it took the
 * zombie for a run: a 17 s build held its caller to its 900 s limit (#2667). */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (error) {
    // Another user's, which this one may not signal, lives.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
  const state = Bun.spawnSync(["ps", "-o", "stat=", "-p", String(pid)], { stdout: "pipe", stderr: "ignore" });
  return !state.stdout.toString().trim().startsWith("Z");
}

/** The live leases of `store`, each whose process is gone taken away. */
export function liveLeases(store = leaseStore): Lease[] {
  if (!existsSync(store)) return [];
  const leases: Lease[] = [];
  for (const name of readdirSync(store)) {
    const at = join(store, name);
    let lease: Lease | undefined;
    try {
      lease = JSON.parse(readFileSync(at, "utf8"));
    } catch {
      // Being written, or not a lease: neither counts.
      continue;
    }
    if (lease && alive(lease.pid)) leases.push(lease);
    else rmSync(at, { force: true });
  }
  return leases;
}

/** A heavy run's limit of its own run time, in seconds, `--limit=<s>`
 * among `args`, its arguments; none where none is given. The one way to
 * bound a heavy run (#2517): armed once it has the machine's turn
 * (`holdLease`), so its wait for the turn, which an outer `timeout` counted,
 * isn't. Refused unless given once, a number of seconds above 0. */
export function runLimit(args: string[] = process.argv.slice(2)): number | undefined {
  const given = args.filter((arg) => arg === "--limit" || arg.startsWith("--limit="));
  if (given.length === 0) return undefined;
  const seconds = given.length === 1 && given[0].startsWith("--limit=") ? Number(given[0].slice("--limit=".length)) : Number.NaN;
  if (!(seconds > 0)) throw new Error(`${given.join(" ")}: --limit=<seconds>, once, the run's own time once it has the machine's turn (#2517)`);
  return seconds;
}

/** This run's waits for the machine's turn, in ms, its first and each after
 * it let the turn go to a push (`yieldToPush`); none where it took none
 * itself, a run in its holder's lease (`RUST_JS_LEASED`). */
let waits: number | undefined;

/** Of the run's line in the machine's log, its waits for the machine's
 * turn, said apart from its run, the line's first phase, `turn <s>`
 * (scripts/devTimes.ts): none where this process took no turn itself, a
 * push run again in its first's lease saying its first's `turn` again as
 * `turn 0s` (#2516, #2517). */
export function turnPhase(): [string, number][] {
  return waits === undefined ? [] : [["turn", waits / 1000]];
}

/** This process's lease of `kind` held until it exits, in `store`: none
 * where what started it holds one (`RUST_JS_LEASED`, the holder's process),
 * being in its share, and `undefined` returned, the holder kept, whose turn
 * it pauses on where the holder `relays` (`pushWaits`). Taken with the machine's
 * turn, waited for while another run holds it; a lane's, where no run holds
 * a lease, no turn taken. What this process starts inherits it:
 * `RUST_JS_LEASED` set. Its wait for them, in ms, said once it's over, and
 * on the run's line (`turnPhase`). Its `limit`, `runLimit`'s, read before
 * the wait, so a wrong one is refused at once, and armed after it
 * (`watchLimit`): a run's limit is of its run, not its wait (#2517). One
 * that `relays` lends its turn to what it runs (`relay`). */
export function holdLease(
  kind: string,
  {
    store = leaseStore,
    env = process.env,
    say = (line: string) => console.log(line),
    every = 60_000,
    limit = runLimit(),
    relays = false,
  }: { store?: string; env?: NodeJS.ProcessEnv; say?: (line: string) => void; every?: number; limit?: number; relays?: boolean } = {},
): number | undefined {
  if (env.RUST_JS_LEASED) {
    lent = { kind, holder: Number(env.RUST_JS_LEASED), store, say };
    if (relays) relay();
    return undefined;
  }
  const asked = Date.now();
  mkdirSync(store, { recursive: true });
  const lane = Boolean(env.RUST_JS_LANE);
  let releaseTurn: (() => void) | undefined;
  if (lane) {
    const began = Date.now();
    let said: number | undefined;
    while (liveLeases(store).some((lease) => lease.pid !== process.pid) || lockState(turnLock(store)) === "held") {
      if (said === undefined || Date.now() - said >= every) {
        say(`${kind}: a lane's run, waiting until no other run holds the machine${said === undefined ? "" : `: ${Math.round((Date.now() - began) / 60_000)} min so far`}`);
        said = Date.now();
      }
      Bun.sleepSync(1000);
    }
  }
  const since = Date.now();
  if (!lane) releaseTurn = takeTurn(kind, since, { store, say, every });
  const at = join(store, `${process.pid}.json`);
  const lease: Lease = { pid: process.pid, checkout, kind, ...(lane ? { lane: true as const } : {}), ...(relays && !lane ? { relays: true as const } : {}) };
  writeLease(at, lease);
  env.RUST_JS_LEASED = String(process.pid);
  if (!lane) held = { kind, since, store, at, lease, releaseTurn: releaseTurn!, say, every };
  if (relays && !lane) relay();
  const release = () => {
    rmSync(at, { force: true });
    if (held) held.releaseTurn();
    else releaseTurn?.();
  };
  process.on("exit", release);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => {
      release();
      process.exit(128 + (signal === "SIGINT" ? 2 : signal === "SIGTERM" ? 15 : 1));
    });
  }
  waits = Date.now() - asked;
  if (waits >= 1000) say(`${kind}: the machine's turn taken after ${Math.round(waits / 1000)} s waiting, apart from its run and its limit (#2517)`);
  if (limit !== undefined) armLimit(kind, limit, store, waits);
  return waits;
}

/** The run's `limit` armed, in seconds of its run (`watchLimit`), in a
 * process of its own: a run's own timer can't fire while it waits on a
 * child, as a push's `spawnSync` of its check does. */
function armLimit(kind: string, limit: number, store: string, waited: number) {
  const watcher = Bun.spawn([process.execPath, import.meta.path, "limit", String(process.pid), String(limit), store, kind, String(waited)], {
    stdio: ["ignore", "ignore", "inherit"],
  });
  watcher.unref();
  limitWatcher = watcher.pid;
}

/** The process that watches this run's limit (`armLimit`): a child of its
 * own, which runs as long as the run, never one that pauses or ends. */
let limitWatcher: number | undefined;

/** Of the run `pid`, a heavy run of `kind` in `store`'s leases, given
 * `limit` seconds of its run: its run counted each `poll` ms but while it
 * waits for the machine's turn again (its waiter in `waiterStore`, a
 * yield's to a push), and past `limit` it and all it started, as `tree`
 * says, told to end (SIGTERM), then killed `grace` ms on where any hasn't,
 * saying it was its run, not its wait, by `say`, the run's own stderr.
 * Ends as the run does. Whether it stopped it (#2517). */
export async function watchLimit(
  pid: number,
  limit: number,
  {
    store = leaseStore,
    kind = "run",
    waited = 0,
    poll = 500,
    grace = 5_000,
    say = (line: string) => console.error(line),
    tree = async (of: number) => (await import("../test/child")).processTree(of).map((each) => each.pid),
  }: { store?: string; kind?: string; waited?: number; poll?: number; grace?: number; say?: (line: string) => void; tree?: (pid: number) => Promise<number[]> } = {},
): Promise<boolean> {
  const waiting = join(waiterStore(store), `${pid}.json`);
  let ran = 0;
  let last = performance.now();
  while (alive(pid)) {
    await Bun.sleep(poll);
    const now = performance.now();
    if (existsSync(waiting)) waited += now - last;
    else ran += now - last;
    last = now;
    if (ran <= limit * 1000) continue;
    const stopping = (await tree(pid)).filter((each) => each !== process.pid);
    say(`${kind}: past its limit, ${Math.round(ran / 1000)} s of its run against --limit=${limit}, its ${Math.round(waited / 1000)} s waiting for the machine's turn not counted: stopped, with what it started (#2517)`);
    const signal = (each: number, name: NodeJS.Signals) => {
      try {
        process.kill(each, name);
      } catch {}
    };
    for (const each of stopping) signal(each, "SIGTERM");
    const until = performance.now() + grace;
    while (performance.now() < until && stopping.some(alive)) await Bun.sleep(50);
    for (const each of stopping) if (alive(each)) signal(each, "SIGKILL");
    return true;
  }
  return false;
}

/** `lease` written whole at `at`. */
function writeLease(at: string, lease: Lease) {
  writeFileSync(`${at}.writing`, JSON.stringify(lease));
  rmSync(at, { force: true });
  renameSync(`${at}.writing`, at);
}

/** The machine's turn of `store` taken by this process, a run of `kind`
 * waiting since `since`: its waiter written, the turn taken once it's free
 * and this the next waiter (`nextWaiter`), the waiter then removed. What
 * lets the turn go. */
function takeTurn(kind: string, since: number, { store, say, every }: { store: string; say: (line: string) => void; every: number }): () => void {
  const dir = waiterStore(store);
  mkdirSync(dir, { recursive: true });
  const mine = join(dir, `${process.pid}.json`);
  writeFileSync(`${mine}.writing`, JSON.stringify({ pid: process.pid, kind, since, checkout } satisfies Waiter));
  renameSync(`${mine}.writing`, mine);
  const holder = () => {
    try {
      return readFileSync(join(turnLock(store), "owner"), "utf8").trim();
    } catch {
      return "";
    }
  };
  try {
    return acquire(turnLock(store), {
      wait: Number.POSITIVE_INFINITY,
      waiting: `${kind}: waiting for the machine's other heavy run, process ${holder()}, one at a time (ADR 1146)`,
      every,
      say,
      ahead: () => nextWaiter(liveWaiters(store))?.pid !== process.pid,
    })!;
  } finally {
    rmSync(mine, { force: true });
  }
}

/** This process's turn and lease, where it holds them (`holdLease`). */
let held: { kind: string; since: number; store: string; at: string; lease: Lease; releaseTurn: () => void; say: (line: string) => void; every: number } | undefined;

/** This process's holder, where it runs in another's lease (`holdLease`). */
let lent: { kind: string; holder: number; store: string; say: (line: string) => void } | undefined;

/** Whether a push waits for the machine's turn this process holds; or, of
 * a job in its holder's lease, for the turn its holder holds and lends it,
 * a check's or a retirement's (`relays`): a push's own check holds none,
 * and a job that paused on the push's turn would wait for a resume none
 * gives. Only of a job its holder started itself, its parent: each job's
 * `RUST_JS_LEASED` names the run that holds the turn, so a job of a
 * retirement's check, or a mutation run a check's test starts, would pause
 * for a holder that waits for its own child to pause, never for it
 * (#2651). */
export function pushWaits(): boolean {
  const holder = held !== undefined ? process.pid : lent !== undefined && process.ppid === lent.holder && lends(lent) ? lent.holder : undefined;
  if (holder === undefined) return false;
  return liveWaiters((held ?? lent)!.store).some((waiter) => waiter.kind === "push" && waiter.pid !== holder);
}

/** Whether `holder`'s lease lends its turn to its jobs: written only while
 * it holds the turn, so none while it has let it go to a push. */
function lends({ holder, store }: { holder: number; store: string }): boolean {
  try {
    return (JSON.parse(readFileSync(join(store, `${holder}.json`), "utf8")) as Lease).relays === true;
  } catch {
    return false;
  }
}

/** Of a long run, between its batches, with nothing of its own running:
 * where a push waits for the turn this process holds (`pushWaits`), the
 * turn and the lease let go, so the push runs, and both taken again, this
 * run waiting as it first did, since then, so it's next after the push and
 * before any run that began to wait after it, and then the jobs paused for
 * it resumed (`resume`), so none runs beside the push. Never mid-batch, so
 * no work is lost (#2516). Of a job on its holder's turn, it pauses
 * instead (`pause`), the holder letting the turn go (#2585). Whether it
 * yielded. */
export function yieldToPush(): boolean {
  if (held === undefined) return lent !== undefined && pushWaits() && pause(lent);
  if (!pushWaits()) return false;
  const turn = held;
  turn.say(`${turn.kind}: a push waits for the machine's turn: letting it go between batches, and waiting for it again (#2516)`);
  const from = Date.now();
  rmSync(turn.at, { force: true });
  turn.releaseTurn();
  const asked = Date.now();
  turn.releaseTurn = takeTurn(turn.kind, turn.since, turn);
  waits = (waits ?? 0) + Date.now() - asked;
  writeLease(turn.at, turn.lease);
  yielded += Date.now() - from;
  resume(turn.store);
  return true;
}

/** This job paused for `holder`, which lends it its turn, a push waiting:
 * its mark written, and waited on until its holder removes it, once it has
 * the turn again (`yieldToPush`'s `resume`), or once no push waits
 * (`relayTick`). It takes and lets go of no turn: its holder alone
 * does, so the two never both hold it (#2613). A holder that ends ends its
 * job with it (test/child.ts' `guarded`). Whether it paused. */
function pause({ kind, holder, store, say }: { kind: string; holder: number; store: string; say: (line: string) => void }): boolean {
  const dir = pausedStore(store);
  mkdirSync(dir, { recursive: true });
  const mine = join(dir, `${process.pid}.json`);
  writeFileSync(`${mine}.writing`, JSON.stringify({ pid: process.pid, holder } satisfies Paused));
  renameSync(`${mine}.writing`, mine);
  say(`${kind}: a push waits for the machine's turn its holder holds: paused while the holder lets it go, and going on once it has it again (#2585)`);
  while (existsSync(mine)) Bun.sleepSync(20);
  return true;
}

/** The marks of the jobs paused for this process in `store`, by their
 * process. */
function pausedFor(store: string): Map<number, string> {
  const dir = pausedStore(store);
  const paused = new Map<number, string>();
  if (!existsSync(dir)) return paused;
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const mark = JSON.parse(readFileSync(join(dir, name), "utf8")) as Paused;
      if (mark.holder === process.pid) paused.set(mark.pid, join(dir, name));
    } catch {
      // Removed as it was read: resumed.
    }
  }
  return paused;
}

/** The jobs paused for this process resumed: their marks removed. */
function resume(store: string) {
  for (const mark of pausedFor(store).values()) rmSync(mark, { force: true });
}

/** How often, in ms, a run that lends its turn asks whether a push waits
 * for it, and whether what it runs has paused (#2585). */
export const relayPoll = 250;

/** Whether this process lends its turn to what it runs (`relay`). */
let relaying = false;

/** The ms this process has spent yielded to a push, its turn let go and
 * taken again (`yieldToPush`): what it runs across them, paused, keeps its
 * time apart (`ownClock`). A paused run runs nothing across its pause. */
let yielded = 0;

/** A clock of this process's own time from now, `now`'s, less what it has
 * spent yielded to a push since: a run's, a job's, a child's deadline and a
 * step's time, none stopped or said slow for a push's time (#2585, #2651). */
export function ownClock(now: () => number = () => performance.now()): () => number {
  const began = now();
  const before = yielded;
  return () => now() - began - (yielded - before);
}

/** Of a run that lends its turn, while a push waits for it, what to wait
 * for, each `poll` ms, before it starts anything more: none waiting, so its
 * children pause or end and the turn goes to the push (`relayTick`).
 * `undefined`, nothing to wait for, where none waits, and of any other run,
 * which never pauses what it starts: so a start isn't put off a turn of the
 * event loop for nothing (#2651). */
export function turnFree(poll = relayPoll): Promise<void> | undefined {
  if (!relaying || !pushWaits()) return undefined;
  return (async () => {
    while (pushWaits()) await Bun.sleep(poll);
  })();
}

/** This process's child processes, by `ps`, but the `ps` itself. */
export function childrenOf(pid = process.pid): number[] {
  const ps = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid="]);
  const children: number[] = [];
  for (const row of ps.stdout.toString().split("\n")) {
    const fields = /^\s*(\d+)\s+(\d+)\s*$/.exec(row);
    if (fields !== null && Number(fields[2]) === pid && Number(fields[1]) !== ps.pid) children.push(Number(fields[1]));
  }
  return children;
}

/** What a run that lends its turn does where a push waits, of its child
 * processes `children` and those of them `paused` for it: of one that
 * `holds` the turn, it lets it go once each has paused or none runs,
 * `yield`, a child still running its to wait for, `wait`; of one in its
 * holder's lease, a retirement's check, it pauses once none runs, `pause`,
 * so nothing of it runs beside the push (#2651). */
export function relayed(children: readonly number[], paused: ReadonlySet<number>, holds: boolean): "yield" | "pause" | "wait" {
  if (holds) return children.every((pid) => paused.has(pid)) ? "yield" : "wait";
  return children.length === 0 ? "pause" : "wait";
}

/** This process lending its turn to what it runs: each `relayPoll` ms,
 * while it lives, `relayTick`. Of `holdLease`'s `relays`, so a run asks
 * it once, a check and a retirement alike. */
function relay() {
  relaying = true;
  setInterval(relayTick, relayPoll).unref();
}

/** One look of a run that lends its turn: where a push waits, by what its
 * children are (`relayed`, its limit's watcher not counted), the turn let
 * go to the push and taken again, its children then resumed
 * (`yieldToPush`), or, in its holder's lease, it paused (`pause`); where
 * none waits, those paused for it resumed, a push gone that one paused for
 * (#2585, #2651). */
function relayTick() {
  if (!pushWaits()) {
    if (held !== undefined) resume(held.store);
    return;
  }
  const children = childrenOf().filter((pid) => pid !== limitWatcher);
  const step = relayed(children, new Set(held === undefined ? [] : pausedFor(held.store).keys()), held !== undefined);
  if (step === "yield") yieldToPush();
  else if (step === "pause" && lent !== undefined) pause(lent);
}

/** `queue`'s batches run by `workers` at once, `one` each, a worker with
 * nothing to take waiting while another's may yet add to it, a build that
 * splits in two: a mutation run's pool. Where a push waits for the turn this
 * run holds, no worker takes another batch: once those running end, and
 * `beside`, what runs beside them, the turn goes to the push and is waited
 * for again, and the run goes on, no work lost (#2516). */
export async function runYielding<T>(
  queue: T[],
  workers: number,
  one: (item: T, slot: number) => Promise<void>,
  { beside = async () => {}, poll = 1000 }: { beside?: () => Promise<unknown>; poll?: number } = {},
): Promise<void> {
  let busy = 0;
  let yielding: Promise<void> | undefined;
  const pause = () => new Promise((resume) => setTimeout(resume, poll));
  const between = async () => {
    while (busy > 0) await pause();
    await beside();
    yieldToPush();
  };
  await Promise.all(
    Array.from({ length: Math.min(workers, queue.length) }, async (_, slot) => {
      for (;;) {
        if (yielding === undefined && queue.length > 0 && pushWaits()) yielding = between().finally(() => (yielding = undefined));
        if (yielding !== undefined) {
          await yielding;
          continue;
        }
        const next = queue.shift();
        if (next === undefined) {
          if (busy === 0) return;
          await pause();
          continue;
        }
        busy++;
        try {
          await one(next, slot);
        } finally {
          busy--;
        }
      }
    }),
  );
}

/** How many runs share the machine with this one, itself among them: the
 * live leases but its own and its holder's (`RUST_JS_LEASED`), and, of a
 * run not a lane's, but the lanes', whose lower priority yields to it. */
export function sharers(env = process.env, store = leaseStore): number {
  const own = new Set([process.pid, Number(env.RUST_JS_LEASED)]);
  const lane = Boolean(env.RUST_JS_LANE);
  return liveLeases(store).filter((lease) => !own.has(lease.pid) && (lane || !lease.lane)).length + 1;
}

/** A run's share of `whole`, the machine's cores or memory: divided by the
 * live leases, this one's among them, at least one. */
export function fairShare(whole: number, leases = liveLeases().length): number {
  return whole / Math.max(1, leases);
}

/** The part of the machine a run started by itself sizes by, its cores
 * and its memory alike: its `fairShare` of one; or all of it, of one a
 * pool started (`RUST_JS_LEASED`), the pool's share holding it already. A
 * run that took its cores' share and the whole memory budget, as mutation
 * runs did, sized its builds and tests for memory its neighbours held too
 * (#1767). */
export function ownPart(env = process.env, leases?: number): number {
  return env.RUST_JS_LEASED ? 1 : fairShare(1, leases ?? sharers(env));
}

/** A run's own whole cores of `whole`, at least one (`ownPart`). */
export function ownShare(whole: number, env = process.env, leases?: number): number {
  return Math.max(1, Math.floor(whole * ownPart(env, leases)));
}

/** A run's own GB of `budget`, the machine's memory budget (`ownPart`). */
export function ownMemory(budget: number, env = process.env, leases?: number): number {
  return budget * ownPart(env, leases);
}

/** The live runs of `dir`'s checkout, its stores in use: each that holds a
 * lease, and each that waits for the machine's turn, `waiting`, a run that
 * let it go to a push and waits for it again among them, its lease gone
 * meanwhile, whose stores another checkout's pruner bounded then (#2651).
 * None of this process's or its holder's (`RUST_JS_LEASED`): a push's own
 * check is its push's. */
export function inUse(dir: string, store = leaseStore, env = process.env): { pid: number; kind: string; waiting: boolean }[] {
  const real = (path: string) => {
    try {
      return realpathSync(path);
    } catch {
      return path;
    }
  };
  const own = new Set([process.pid, Number(env.RUST_JS_LEASED)]);
  const runs = new Map<number, { pid: number; kind: string; waiting: boolean }>();
  const of = [...liveLeases(store).map((run) => ({ ...run, waiting: false })), ...liveWaiters(store).map((run) => ({ ...run, waiting: true }))];
  for (const { pid, kind, checkout: at, waiting } of of) {
    if (own.has(pid) || runs.has(pid) || typeof at !== "string" || real(at) !== real(dir)) continue;
    runs.set(pid, { pid, kind, waiting });
  }
  return [...runs.values()];
}

/** What a wait reads its time of and sleeps by: the machine's, or a
 * test's, whose time moves as its sleeps say (#2603). */
export type Clock = { now: () => number; sleep: (ms: number) => void };
const machineClock: Clock = { now: () => Date.now(), sleep: (ms) => Bun.sleepSync(ms) };

/** `lock` taken, a directory made at once or not at all, and what lets it
 * go, once, and only while the lock names this process (`releaseOwn`): one
 * whose owner's process is gone is taken, as is one whose maker named no
 * owner 5 s past making it, gone between, removed by one taker alone
 * (`removeStale`). Waited for up to `wait`
 * ms, `waiting` said as it starts to and again each `every` ms, with how
 * long and whose process holds it, by `say`: its wait sleeps the process,
 * so no timer of the run's says anything meanwhile, and a mutation run
 * that waited 50 minutes said it once (#2418). Past that, `undefined`.
 * Its time is `clock`'s, the machine's but where a test gives its own: a
 * wait asserted by the wall clock, a 200 ms one of ticks each 40 ms, said
 * none where one `sleep` of a loaded machine overslept the window (#2603). */
export function acquire(
  lock: string,
  {
    wait = 30_000,
    waiting,
    every = 60_000,
    say = (line: string) => console.log(line),
    ahead,
    clock = machineClock,
  }: { wait?: number; waiting?: string; every?: number; say?: (line: string) => void; ahead?: () => boolean; clock?: Clock } = {},
  stateOf: (lock: string) => LockState = lockState,
): (() => void) | undefined {
  const owner = join(lock, "owner");
  const began = clock.now();
  const until = began + wait;
  let said: number | undefined;
  for (;;) {
    try {
      // Another's turn first, where one waits ahead of this (`nextWaiter`):
      // waited for as a lock held is.
      if (ahead?.()) throw Object.assign(new Error("ahead"), { code: "AHEAD" });
      mkdirSync(lock, { recursive: false });
      // Named only where none is: one that found it stale as it was made may
      // have marked it abandoned first (`removeStale`), and it's not taken.
      writeFileSync(owner, String(process.pid), { flag: "wx" });
      // Spent once called: a holder's release ran twice, as its signal's
      // handler and again as it exited, and the second removed the lock
      // the next holder had just taken (#2613).
      let spent = false;
      return () => {
        if (spent) return;
        spent = true;
        releaseOwn(lock);
      };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST" && code !== "AHEAD") {
        mkdirSync(join(lock, ".."), { recursive: true });
        continue;
      }
      // Gone since `mkdir` refused it, its holder done: made again. Only
      // a stale one is removed: an absent one taken for stale removed what
      // another run made in that instant, and both held it, two job-time
      // writers each keeping what it read (#2283).
      const state = stateOf(lock);
      if (code === "EEXIST" && state === "absent") continue;
      // Waited on as a held one where its removal made no change: one that
      // can't be marked or removed spun the process at a full core.
      if (state === "stale" && removeStale(lock)) continue;
      if (clock.now() > until) return undefined;
      if (waiting && said === undefined) {
        say(waiting);
        said = clock.now();
      } else if (waiting && said !== undefined && clock.now() - said >= every) {
        let holder = "";
        try {
          holder = `, held by process ${readFileSync(owner, "utf8").trim()}`;
        } catch {}
        say(`${waiting}: ${Math.round((clock.now() - began) / 60_000)} min so far${holder}`);
        said = clock.now();
      }
      clock.sleep(25);
    }
  }
}

/** What `lock` is (`acquire`'s): `absent`, not made; `held`, made and its
 * owner's process alive, or made under 5 s ago naming no owner yet; else
 * `stale`, its owner gone or marked abandoned, which `acquire` alone removes
 * (#2283). What `acquire` waits on, and what a store a run works in is kept
 * from the pruner by while it runs, `target/mutants` by its run's
 * `mutants.lock` (#2272). */
export type LockState = "absent" | "held" | "stale";
export function lockState(lock: string): LockState {
  let made: number;
  try {
    made = statSync(lock).mtimeMs;
  } catch {
    return "absent";
  }
  const named = ownerOf(join(lock, "owner"));
  const live = named !== undefined ? named > 0 && alive(named) : Date.now() - made <= 5_000;
  return live ? "held" : "stale";
}

/** The process a lock's owner file, `at`, names: `undefined` where it names
 * none yet, absent or empty, its maker between making the lock and writing
 * it; 0 where it names no process, a lock marked abandoned
 * (`removeStale`). */
function ownerOf(at: string): number | undefined {
  let text: string;
  try {
    text = readFileSync(at, "utf8").trim();
  } catch {
    return undefined;
  }
  if (text === "") return undefined;
  const pid = Number(text);
  return Number.isInteger(pid) && pid > 0 ? pid : 0;
}

/** `lock` let go by its holder, this process: removed only where it still
 * names this process. A release that removed it whoever held it, run again
 * once the next holder had taken it, let two runs hold the machine's turn
 * at once (#2613). None but its owner removes a lock its live owner names
 * (`removeStale`), so it's still this process's as it's removed. */
function releaseOwn(lock: string) {
  if (ownerOf(join(lock, "owner")) === process.pid) rmSync(lock, { recursive: true, force: true });
}

/** `lock`, found stale, removed where it's still that stale one, by one of
 * those that found it alone: two waiters that found it stale at once each
 * removed it, the second what the next holder had made of it meanwhile,
 * and two held the machine's turn in one second (#2613). Its owner file is
 * taken aside first, a rename that only one wins, and the lock removed only
 * where what it names is gone, else put back: a live owner's, of a lock
 * made anew since it was found stale. One that names none is marked
 * abandoned instead, by an owner file of no process made only where none
 * is, so a maker that names itself after is refused, and the next to find
 * it removes it as above. Whether it removed or marked it. */
function removeStale(lock: string): boolean {
  const owner = join(lock, "owner");
  const aside = `${owner}.${process.pid}.stale`;
  try {
    renameSync(owner, aside);
  } catch {
    try {
      writeFileSync(owner, "0", { flag: "wx" });
      return true;
    } catch {
      return false;
    }
  }
  const named = ownerOf(aside);
  if (named === 0 || (named !== undefined && !alive(named))) {
    rmSync(lock, { recursive: true, force: true });
    return true;
  }
  try {
    renameSync(aside, owner);
  } catch {
    // Its lock gone meanwhile, a release of an older leases.ts': nothing to put back.
  }
  return false;
}

/** `run` with `lock` held (`acquire`), let go as it ends; past `wait`,
 * `undefined`, and `run` not run. */
export function withLock<T>(lock: string, run: () => T, { wait = 30_000 }: { wait?: number } = {}): T | undefined {
  const release = acquire(lock, { wait });
  if (!release) return undefined;
  try {
    return run();
  } finally {
    release();
  }
}

// The watcher a run's limit arms (`armLimit`): `limit <pid> <seconds>
// <store> <kind> <ms waited>`.
if (import.meta.main && process.argv[2] === "limit") {
  const [pid, limit, store, kind, waited] = process.argv.slice(3);
  void watchLimit(Number(pid), Number(limit), { store, kind, waited: Number(waited) });
}
