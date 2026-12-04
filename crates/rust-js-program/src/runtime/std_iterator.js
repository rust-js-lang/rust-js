// A std struct whose `Iterator` impl is compiled into `@rust-js/std`, a
// `Peekable`'s `{ iter, peeked }` or a `Fuse`'s `{ iter }` (ADR 0561), as
// the JS iterator it is: itself, with `Iterator.prototype`'s helpers, its
// `next` the compiled one, `steps.next`, which gives `Some` of an item boxed
// (ADR 0051), or `None` at its end, as `$iterator` steps the crate's own;
// its size hint `steps.hint`, the compiled `size_hint` or a rewrite of one
// whose body reaches memory, `$peekableHint`. It keeps `steps` as `$steps`,
// a name no field has, for its clone to step as it does. Its back and its
// length a use site gives, of its compiled `next_back` and `len` with that
// use's dictionaries, `$knowing`'s, which it keeps as `$knows`: a clone of
// it, std's compiled `Clone` made as it is, and a move of it apart, given
// them, know what it knows (#1976). It's a `$Steps` (ADR 0669), whose fold,
// a peekable's or a fuse's, is std's, `steps.fold`, its source's (#162);
// closing it closes nothing, but of a kind dropped by closing, a `Rev`'s,
// whose `steps.close` drops what it holds.
// gives: an iterator
function $stdIterator(struct, steps, knows) {
  const it = Object.assign(Object.create($Steps.prototype), struct);
  const step = (item) => (item === undefined ? { done: true, value: undefined } : { done: false, value: $someValue(item) });
  it.$steps = steps;
  it.next = () => step(steps.next(it));
  // Closed, of a kind dropped by closing, `Rev`'s: what it holds dropped,
  // once, `steps.close`'s (ADR 0871); another's closes nothing.
  it.return = () => {
    if (steps.close !== undefined) $close(it, () => steps.close(it));
    return { done: true, value: undefined };
  };
  // What std's own compiled methods take whole, `fold`, `count` and `last`, as
  // Rust's move it, dropping what it held there: closing it after drops
  // nothing again (ADR 0912): `$takenBy`'s, taken once the call ends, though
  // it throws: one that panics drops what it took as it unwinds, so a close
  // after it, a generic caller's, drops nothing twice (rd764, #870).
  const taking = (method, run) => (steps.takes?.includes(method) ? $takenBy(it, run, true) : run());
  if (steps.hint !== undefined) {
    it.sizeHint = () => steps.hint(it);
  }
  // Each its compiled body's, which passes it on as std's does: its `fold`,
  // given `unwind`, the compiled fold's accumulator's drop, where a stage's
  // panic strands it (#424); its `try_fold`, where it passes it on to its
  // source's (#214); its `count`, its source's own (#293); its `advance_by`,
  // its source's, which drops what it passes as its source does, a `Vec`'s
  // as one slice (#286), or std's compiled one, its `Result` how many there
  // weren't, as `advanceBy` gives it (ADR 0913); its `nth` and its `last`,
  // which pass it on to its source's (#182). Each std's body, which drops
  // what it passes itself, as `$iterator`'s own do: `ownNth`, `ownLast`.
  const advance =
    steps.advance &&
    ((m) => {
      const advanced = steps.advance(it, m);
      return advanced.TAG === "Ok" ? 0 : advanced._0;
    });
  $forward(it, steps, {
    // What drops with `f`, `ends`, its body's drop of its `F` (#710).
    fold: steps.fold && ((init, f, unwind, ends) => taking("fold", () => steps.fold(it, init, f, unwind, ends))),
    // And its `try_fold`'s, given (#768).
    tryFold: steps.tryFold && ((init, f, broke, unwind, ends) => steps.tryFold(it, init, f, broke, unwind, ends)),
    // Its `count` and `last`, given where the `count` or `last` that
    // reached them was called, which one that may reach a `Repeat`'s holds
    // (count.js's `$infinitelyAt`), and std's `Repeat`'s takes (#2324).
    count: steps.count && (() => taking("count", () => steps.count(it, globalThis[$infiniteAtKey]))),
    advanceBy: steps.advanceBy === undefined ? advance : (m, drop) => steps.advanceBy(it, m, drop),
    nth: steps.nth && ((k) => step(steps.nth(it, k))),
    last: steps.last && (() => step(taking("last", () => steps.last(it, globalThis[$infiniteAtKey])))),
  });
  if (steps.nth !== undefined) $owns(it, "nth");
  if (steps.last !== undefined) $owns(it, "last");
  // Its `count`, std's body, a flatten's of each inner iterator's own, which
  // what holds it passes on, a `skip`'s, as std's `Skip::count` asks its
  // source's: `ownCount` (#1048).
  if (steps.count !== undefined) $owns(it, "count");
  // Each of `provided`, the provided methods its impl writes itself, std's
  // compiled bodies, `Fuse::find`, called of it, as `$iterator`'s own are,
  // for generic code's `$provided`: they forward them to what it holds
  // (#2653). Which it carries, `ownProvided`, what holds it as the same
  // value passes on (`$closing`).
  const carrying = (provided) => {
    for (const key of Object.keys(provided)) it[key] = (...args) => provided[key](it, ...args);
    const carried = it.ownProvided ?? [];
    it.ownProvided = carried.concat(Object.keys(provided).filter((key) => !carried.includes(key)));
  };
  if (steps.provided !== undefined) carrying(steps.provided);
  it.knowing = (back, len, rfold, nthBack, tryRfold, advanceBackBy, provided) => {
    // Each given kept, what an earlier use gave where this one gives none.
    const known = it.$knows ?? [];
    it.$knows = [back, len, rfold, nthBack, tryRfold, advanceBackBy, provided].map((given, at) => given ?? known[at]);
    // Its back's, `DoubleEndedIterator`'s, `Fuse`'s `rfind`, a use site's,
    // as its back is.
    if (provided !== undefined) carrying(provided);
    if (back !== undefined) it.back = () => step(back(it));
    if (len !== undefined) it.len = () => len(it);
    // Its compiled `rfold` and `nth_back`, and `try_rfold`, which `rfind`
    // asks (ADR 0930). Its `rfold` takes it whole, as its `fold` does, once
    // the call ends, though it throws: a close after one that panicked
    // drops nothing twice (#649).
    $forward(it, steps, {
      rfold:
        rfold &&
        ((init, f, unwind, ends) => $takenBy(it, () => rfold(it, init, f, unwind, ends), true)),
      nthBack: nthBack && ((k) => step(nthBack(it, k))),
      tryRfold: tryRfold && ((init, f, broke, unwind, ends) => tryRfold(it, init, f, broke, unwind, ends)),
      // Its compiled `advance_back_by`, its `Result` how many there
      // weren't, as `advanceBackBy` gives it (#2125).
      advanceBackBy:
        advanceBackBy &&
        ((m) => {
          const advanced = advanceBackBy(it, m);
          return advanced.TAG === "Ok" ? 0 : advanced._0;
        }),
    });
    // Its compiled `nth_back`, std's body, which drops what it passes
    // itself, as its `nth` does: `ownNthBack`, which a `step_by` over it
    // asks from its back (#834).
    if (nthBack !== undefined) $owns(it, "nthBack");
  };
  if (knows !== undefined) {
    const [back, len, rfold, nthBack, tryRfold, advanceBackBy, provided] = knows;
    it.knowing(back, len, rfold, nthBack, tryRfold, advanceBackBy, provided);
  }
  // Its fields, the struct's, are what a move copies and what a write of
  // the whole replaces; its methods step `it` itself (#537). Moved out
  // apart, `$apart`'s: another of a copy of its fields, stepped as it is.
  // Written whole, `$assign`'s: its fields `value`'s, in place, and closed
  // where `value` is, as Rust's `*it = value` drops what it held, closing
  // it, and moves in `value`, which drops its own later. Its back and its
  // length are each use site's, `$knowing`'s, as they were.
  const fields = Object.keys(struct);
  const of = (value) => Object.fromEntries(fields.map((field) => [field, value[field]]));
  it.$copy = () => $stateFrom($stdIterator(of(it), steps, it.$knows), it);
  it.$become = (value) => $stateFrom(Object.assign(it, of(value)), value);
  return it;
}
