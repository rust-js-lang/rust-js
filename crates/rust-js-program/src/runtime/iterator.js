
// A Rust iterator of the crate's own as a JS one: its `next` returns the
// item, or `None` at the end. JS's iterator helpers are lazy, like Rust's
// adapters, so an endless one is fine until something wants all of it. A
// generic `next` may box its `Some` (ADR 0051): `boxed` unboxes it. `of`
// is what it's of, which its drop drops (ADR 0421). Given its `nextBack`,
// it knows its back, which `$nextBack` steps; given its `len`, its length,
// an `ExactSizeIterator`'s (ADR 0456). Given its own `fold` and `nth`, the
// crate's impl's, std's consumers call them (#162); and its own `rfold` and
// `nth_back`, which std's consumers and adapters stepped from the back call
// (#220), and `try_rfold`, std's compiled struct's, a `Take`'s, which what
// folds it from its back asks (ADR 0930), and `advance_back_by`, std's
// compiled struct's, its `Result` how many there weren't, which drops what
// it passes as its source does, a `Vec`'s as one slice (#2125). An exported function's `impl
// Iterator` is given back to JS as one, which knows its back and its length
// where its bounds say: its `back()` and `len()`, beside `next()`, are public
// API, `@rust-js/std`'s `DoubleEndedIterator` and `ExactSizeIterator`
// (ADR 1169, #1999).
// gives: an iterator
function $iterator(
  iterator,
  next,
  boxed = false,
  nextBack,
  len,
  hint,
  fold,
  nth,
  last,
  rfold,
  nthBack,
  tryRfold,
  count,
  advanceBackBy,
  provided,
) {
  // A range's, stepped by its own step, has std's `Range::nth` (#231), and
  // from its back std's `Range::nth_back`, which a `rev()` of it is asked
  // `nth` by, a `skip`'s, so neither steps each number (#950); and its
  // `size_hint`, exact, of its bounds (ADR 0918).
  nth ??= $rangeNthOf(next);
  nthBack ??= nextBack && $rangeNthOf(nextBack);
  hint ??= $rangeHintOf(next);
  // And its `advance_by` and `advance_back_by`, std's, of its bounds, which
  // a chain's `advance_by` of it asks, and a `rev()`'s of it (#1240).
  const advance = $rangeAdvanceOf(next);
  const advanceBack =
    advanceBackBy === undefined
      ? nextBack && $rangeAdvanceOf(nextBack)
      : (of, m) => {
          const advanced = advanceBackBy(of, m);
          return advanced.TAG === "Ok" ? 0 : advanced._0;
        };
  const step = (item) => (item == null ? { done: true, value: undefined } : { done: false, value: boxed ? $someValue(item) : item });
  const it = new $Steps(() => step(next(iterator)));
  // An inclusive range's own `try_fold`, std's, which what folds it asks,
  // and so its `fold`: they end it as std's do, exhausted at its last (#414).
  // And from its back, by its `next_back`: its `try_rfold`, and so its
  // `rfold`, std's, which end it exhausted at its first, as a held `Rev`'s
  // fold of it does, not past it as `next_back` does (#414).
  const rangeFold = $rangeFoldOf(next);
  const rangeRfold = nextBack === undefined ? undefined : $rangeFoldOf(nextBack);
  // The crate's own `fold` and `nth`, where its impl writes them, which
  // what std routes through them calls (#162), before a range's.
  // That `fold` takes what it steps and drops it, which `ownFold` says.
  // Given `unwind`, the drop of an accumulator a stage's panic may strand,
  // `$foldDropping`'s: each dictionary's `fold` and `rfold` takes it after
  // its function, as its `B`'s drop, the crate's own's first drop and std's
  // compiled struct's (#423). Its own `last`, which std's `last`, and a
  // `skip`'s, a chain's, a fuse's and a peekable's, call (#182); its own
  // `rfold`, which takes what it steps and drops it, as its `fold` does; and
  // its own `count`, which takes it and drops it itself, as std's adapters
  // whose `count` is their source's, and generic code's, call it (#505).
  $forward(it, iterator, {
    tryFold: rangeFold && ((init, f, broke) => rangeFold(iterator, init, f, broke)),
    fold:
      fold === undefined
        ? rangeFold && ((init, f) => rangeFold(iterator, init, f, () => false))
        : (init, f, unwind, ends) => fold(iterator, init, f, unwind, ends),
    tryRfold:
      tryRfold === undefined
        ? rangeRfold && ((init, f, broke) => rangeRfold(iterator, init, f, broke))
        : (init, f, broke, unwind, ends) => tryRfold(iterator, init, f, broke, unwind, ends),
    rfold:
      rfold === undefined
        ? rangeRfold && ((init, f) => rangeRfold(iterator, init, f, () => false))
        : (init, f, unwind, ends) => rfold(iterator, init, f, unwind, ends),
    nth: nth && ((k) => step(nth(iterator, k))),
    last: last && (() => step(last(iterator))),
    nthBack: nthBack && ((k) => step(nthBack(iterator, k))),
    count: count && (() => count(iterator)),
    advanceBy: advance && ((m) => advance(iterator, m)),
    advanceBackBy: advanceBack && ((m) => advanceBack(iterator, m)),
  });
  // `ownNth`, `ownNthBack` and the like say each is the crate's own, which
  // drops what it passes itself, or takes it, where std's defaults of a
  // `$Steps` don't: so a `rev()` of it says its `nth` is its own, its
  // `nth_back`, as a `skip` or a `step_by` over that asks it (#649).
  for (const [name, own] of Object.entries({ fold, nth, last, rfold, nthBack, count })) {
    if (own !== undefined) $owns(it, name);
  }
  it.of = iterator;
  // Another of a value of its type, stepped as it is: a clone's (ADR 0525,
  // amended).
  it.with = (value) =>
    $iterator(value, next, boxed, nextBack, len, hint, fold, nth, last, rfold, nthBack, tryRfold, count, advanceBackBy, provided);
  // The provided methods of `Iterator` its impl writes itself that an impl
  // in reach overrides, `ownPartition`, each called of its value, as generic
  // code's `$provided` asks it before std's default (#2414).
  for (const key of provided === undefined ? [] : Object.keys(provided)) {
    it[key] = function () {
      return provided[key].apply(undefined, [iterator].concat(Array.from(arguments)));
    };
  }
  // Which they are, which what holds it as the same value passes on,
  // `$closing` (#2653).
  if (provided !== undefined) it.ownProvided = Object.keys(provided);
  if (nextBack !== undefined) {
    it.back = () => step(nextBack(iterator));
  }
  if (len !== undefined) {
    it.len = () => len(iterator);
  }
  // Its own `size_hint`, the crate's impl's, which `$sizeHint` reads.
  if (hint !== undefined) {
    it.sizeHint = () => hint(iterator);
  }
  return it;
}

// `it`, a compiled std iterator's struct (ADR 0561), `$stdIterator`'s,
// given its back and length, a use site's, and its compiled `rfold` and
// `nth_back`, which pass the crate's own on (#224), and the provided
// methods of `DoubleEndedIterator` its impl writes, `provided`, `Fuse`'s
// `rfind`, which forward them to what it holds (#2653). Given back to JS by
// an exported function, its `back()` and `len()` are public API, as
// `$iterator`'s are (ADR 1169, #1999).
function $knowing(it, back, len, rfold, nthBack, tryRfold, advanceBackBy, provided) {
  let source = it;
  while (source.knowing === undefined && source.iter !== undefined) source = source.iter;
  source.knowing?.(back, len, rfold, nthBack, tryRfold, advanceBackBy, provided);
  return it;
}

// A value of a type parameter given as it is (ADR 0411), as a JS iterator
// stepped by its `Iterator` dictionary, `iterator`: its `next`, and its own
// `fold`, `nth` and `size_hint` where the crate's impl writes them (#162);
// `boxed` and its length as `$iterator`'s; its back by its
// `DoubleEndedIterator` dictionary, `back`: its `next_back`, and its own
// `rfold` and `nth_back` where the crate's impl writes them (#224).
// gives: an iterator
function $given(value, iterator, boxed = false, back, len) {
  // A JS iterator stepped as it is, its dictionary its own steps, each one
  // that calls the value's, `$next` and `$foldOf` of std's struct (ADR
  // 0912): itself, whose own `last`, `nth`, `fold`, `count` and `advanceBy`
  // are std's for its kind, a chain's sides' (#276, #505). Its reader by
  // index, which steps nothing, aside (ADR 0975). Made a JS iterator again,
  // it would lose its own `tryFold`, a `skip`'s source's `nth(n - 1)` (#520).
  // Given `boxed`, a step that boxes its `Some`, `$nextSome`'s, is the
  // value's too, which the JS iterator would unbox: generic code's of items
  // that may look like `None`, whose value may be JS's own, an array's, with
  // no `nth` to ask (#522).
  // A `Vec`'s, whose dictionary says its `advance_by` drops what it passes
  // as one slice, `$advanceSlice`: given those steps, `$slicing`'s, which
  // what steps it asks of it (#703, #704).
  if (iterator.advanceBy === $advanceSlice) $slicing(value);
  // The JS iterator a wrapper holds, a `Box`'s or a `&mut`'s, its
  // dictionary's `lent`: lent as each wrapper std steps it through,
  // innermost first, so what it steps is the wrapper's, never the JS
  // iterator's own `fold` (`wrapper_lends`, #2185, #2187).
  for (const kind of iterator.lent ?? []) value = $lent(value, kind);
  // Of one it lends, an entry its dictionary passes on of what it's of,
  // `$jsIterator.sizeHint`, that has none: no step of its own, the lend's,
  // which steps as the wrapper does (#2190).
  const lends = iterator.lent !== undefined;
  const own = (dictionary) =>
    Object.entries(dictionary).every(
      ([name, step]) =>
        name === "getUnchecked" || name === "lent" || (lends && step === undefined) || $askedStep(step, boxed) === name,
    );
  // Of a JS iterator, not what its impl writes of the provided methods,
  // `provided`, which no step asks: std's struct's of
  // `DoubleEndedIterator`, which `$owned` puts beside it (#2653).
  const { provided, ...stepping } = iterator;
  if (own(value instanceof $Steps ? stepping : iterator) && len === undefined && (back === undefined || own(back))) {
    return value;
  }
  const it = $iterator(
    value,
    iterator.next,
    boxed,
    back?.next_back,
    len,
    iterator.sizeHint,
    iterator.fold,
    iterator.nth,
    iterator.last,
    back?.rfold,
    back?.nthBack,
    back?.tryRfold,
    iterator.count,
    back?.advanceBackBy,
    iterator.provided,
  );
  // Its own steps that drop what they pass as one slice, a `Vec`'s
  // `$slicing` gave it, where its dictionary has none of its own: so a
  // JS iterator made of it, given its length, passes them over as it does
  // (#703, #704). A unit struct's value is `undefined`, which has none
  // (itertools' laziness tests).
  if ($sliced(value) && value.lends === undefined) {
    $forward(it, value, {
      advanceBy: "advanceBy",
      advanceBackBy: "advanceBackBy",
      nth: iterator.nth === undefined ? "nth" : undefined,
      nthBack: back?.nthBack === undefined ? "nthBack" : undefined,
    });
    it.dropItem = value.dropItem;
    it[$slicedKey] = true;
  }
  // Made of the value, which `$givenClone` clones.
  it.given = true;
  return it;
}

// Which step `step`, a dictionary's, is, where it's one of std's helpers
// that asks the value itself, `$foldOf`'s `fold`, its name in the
// dictionary: the one table of them (ADR 1089). A dictionary of only these
// is the value's own steps, which `$given` gives as it is; of one of them,
// whether it took the value is the value's own answer, `$took`'s. Given
// `boxed`, a step that boxes its `Some`, `$nextSome`'s, too (#522).
function $askedStep(step, boxed = false) {
  if (step === $next || (boxed && step === $nextSome)) return "next";
  if (step === $nextBack || (boxed && step === $nextBackSome)) return "next_back";
  if (step === $foldOf) return "fold";
  if (step === $foldBack) return "rfold";
  if (step === $nth || (boxed && step === $nthSome)) return "nth";
  if (step === $last || (boxed && step === $lastSome)) return "last";
  if (step === $nthBack || (boxed && step === $nthBackSome)) return "nthBack";
  if (step === $count) return "count";
  if (step === $advanceSlice) return "advanceBy";
  return undefined;
}

// Whether a dictionary's `step` of `it`, a value of a type parameter, took
// it whole and dropped it, as the crate's own `fold`, `last` and `count` do,
// so generic code drops nothing of it after: none didn't; the crate's own,
// or std's compiled one, did; std's helper that asks the value, `$foldOf`'s,
// did where the value's own step ran, the crate's (`ownFold`) or std's
// compiled struct's, which it takes (`takes`). A dictionary can't say which
// of a type parameter's values is which: generic code's of a `fuse()` of one
// it was given asks it at run time (#621, #649).
function $took(step, it) {
  if (step === undefined) return false;
  const name = $askedStep(step, true);
  return name === undefined || it[$ownStep(name)] === true || it.$steps?.takes?.includes(name) === true;
}

// What drops `it`, a value of a type parameter generic code was given,
// `$given`'s, by `drop`, the value's, if it has one: where `$given` made a
// JS iterator of the value, the value's, its `of`; else the value
// itself's (#766). And each item's own drop, `drop.each`, a `$dropEach`'s,
// which a slice it passes over is dropped by, as `$closing` asks it: so a
// `Vec`'s `IntoIter` the type parameter was given drops what its `nth`,
// `nth_back` and `advance_by` pass over (#718).
function $givenDrop(drop) {
  const dropped = (it) => {
    const value = it.given === true ? it.of : it;
    drop?.(value);
  };
  dropped.each = drop?.each;
  return dropped;
}

// A clone of `it`, what generic code's `copied()` of a value it was given
// is, `$given`'s, by `clone`, the value's `Clone` (#384): where `$given`
// made a JS iterator of the value, another of the value's clone, stepped
// as it is; of a `$copiedGiven` of one, that of a clone of it (#2130);
// else the value itself, `clone`'s.
function $givenClone(it, clone) {
  if (it.cloneBy !== undefined) return it.cloneBy(clone);
  if (it.given !== true) return clone(it);
  const again = it.with(clone(it.of));
  again.given = true;
  return again;
}
