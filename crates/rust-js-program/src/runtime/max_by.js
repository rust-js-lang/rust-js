// `max_by(compare)` and `min_by(compare)` of `items`, an array or an
// iterator: std's `reduce`, its first item, then its fold of the rest, which
// an iterator rust-js makes routes through the crate's own `fold` (#162),
// `compare(kept, item)` as each comes (#179), the later kept where they're
// equal for `max`, the earlier for `min`; each passed over given to `drop`
// as it's passed, of items with a destructor (ADR 0098); boxed where it may
// look like `None` (ADR 0051).
//
// Where `compare` throws, a panic, the item it was asked of dropped, then
// the one kept, as std's `max_by(v1, v2)` drops its own as it unwinds,
// then what's left of `items`, an array's too, as its `fold` drops what it
// took; where stepping them throws, a stage's panic, the one kept (#423).
// Of a function that drops, what drops with it, `ends`: `$consume`'s
// `reduce`, which drops it before what's left of `items`, as std's
// `reduce(self, f)` does (#734).
function $extremeBy(items, compare, max, boxed, drop, ends) {
  const it = Array.isArray(items) && drop !== undefined ? $closing($iter(items), $dropEach(drop)) : Iterator.from(items);
  let held;
  let holding = false;
  // The one kept dropped where a stage throws, as std's fold closure drops
  // the accumulator it holds, before what's left (#423).
  const unwind = (kept) => {
    holding = false;
    drop(kept);
  };
  const keep = (kept, item) => {
    const later = $unwinds(
      () => (compare(kept, item) > 0) !== max,
      () => {
        holding = false;
      },
      () => drop?.(item),
      () => drop?.(kept),
    );
    // Where the one passed over panics as it drops, the one kept is
    // leaked, as rustc leaks what `max_by(v1, v2)` returns while a later
    // drop unwinds (ADR 0465's #648 amendment), a pair's too (#776): the
    // fold's `ends`, `given`, marks it given back as that panic unwinds
    // (#1655).
    if (later) {
      drop?.(kept);
      return (held = item);
    }
    drop?.(item);
    return kept;
  };
  if (ends !== undefined) {
    const kept = $consume(
      it,
      "reduce",
      false,
      (kept, item) => {
        held = kept;
        holding = drop !== undefined;
        return keep(kept, item);
      },
      drop && unwind,
      ends,
    );
    return boxed && kept !== undefined ? $some(kept) : kept;
  }
  // What's left closed where its first step throws, as `reduce` drops
  // what it took.
  const first = $unwinds(
    () => it.next(),
    () => $closeBare(it),
  );
  // None, `reduce`'s `next()?`, which drops it (#242).
  if (first.done) {
    $closeBare(it);
    return undefined;
  }
  held = first.value;
  holding = drop !== undefined;
  // At the fold's end, before what it steps is closed, the one kept is
  // given back: its `ends`, which runs then, and after a stage's panic has
  // dropped it. Std's fold drops `self` once it has what it folded, so where
  // that drop panics, the one kept is leaked, never dropped, as rustc leaks
  // what a function gives back as a later drop unwinds (#648, #1655).
  const given =
    drop &&
    (() => {
      holding = false;
    });
  held = $unwinds(
    () => $foldDropping(it, first.value, keep, drop && unwind, given),
    () => holding && drop(held),
  );
  return boxed ? $some(held) : held;
}
// What std's `max_by(compare)` and `min_by(compare)` give the `reduce` they
// call, an iterator's own (#2742): their `fold(compare)`, `cmp::max_by(x,
// y, &mut compare)` of each two, `compare(x, y)`, the later kept where
// they're equal for `max`, the earlier for `min`, as `$extremeBy` keeps;
// the one passed over given to `drop`, of items with a destructor. Where
// `compare` throws, a panic, both dropped, the later first, as std's
// `max_by(v1, v2)` drops its own as it unwinds. Of a `compare` that drops,
// `dropCompare`, which the function carries, as std's closure holds it and
// the `reduce` it's given drops it (ADR 0484).
function $extremeFold(compare, max, drop, dropCompare) {
  const fold = (x, y) => {
    const later = $unwinds(
      () => (compare(x, y) > 0) !== max,
      () => drop?.(y),
      () => drop?.(x),
    );
    if (later) {
      drop?.(x);
      return y;
    }
    drop?.(y);
    return x;
  };
  return dropCompare === undefined ? fold : $dropping(fold, dropCompare);
}
function $maxByFold(compare, drop = undefined, dropCompare = undefined) {
  return $extremeFold(compare, true, drop, dropCompare);
}
function $minByFold(compare, drop = undefined, dropCompare = undefined) {
  return $extremeFold(compare, false, drop, dropCompare);
}
function $maxBy(items, compare, boxed = false, drop = undefined, ends = undefined) {
  return $extremeBy(items, compare, true, boxed, drop, ends);
}
function $minBy(items, compare, boxed = false, drop = undefined, ends = undefined) {
  return $extremeBy(items, compare, false, boxed, drop, ends);
}
// `max_by_key(key)` and `min_by_key(key)`: each item's key made once, as it
// comes, as std pairs them, and the keys compared by `compare`.
// Where `key` throws, the item it was asked of dropped, as std's pairing
// closure holds it (#423).
// Of keys with a destructor, given their drop, `dropKey`: each pair passed
// over dropped as a tuple is, its key, then its item, though the key's
// drop panics; the kept pair's key dropped before its item is given back,
// as `let (_, x) = ..?` drops what it doesn't bind, the item dropped as
// that drop panics (#776).
function $extremeByKey(items, key, compare, max, boxed, drop, ends, dropKey) {
  const owned = Array.isArray(items) && drop !== undefined ? $closing($iter(items), $dropEach(drop)) : items;
  // Its first pair made, so the `Map` std pairs them by is folded, which
  // moves `key` into its source's fold, dropped before what's left; till
  // then, where `reduce`'s first `next` ends or throws, the `Map` is
  // dropped whole, its source, then `key` (#734).
  let folding = false;
  let after = false;
  const keyed = Iterator.from(owned).map((item) => {
    const pair = $unwinds(
      () => [key(item), item],
      () => drop?.(item),
    );
    folding = true;
    return pair;
  });
  const dropped =
    ends &&
    (() => {
      if (folding) ends();
      else after = true;
    });
  const dropPair =
    dropKey === undefined
      ? drop && ((pair) => drop(pair[1]))
      : (pair) =>
          $inTurn(
            () => dropKey(pair[0]),
            drop && (() => drop(pair[1])),
          );
  const pair = $endsAfter(
    () => after && ends(),
    () => $extremeBy(keyed, (a, b) => compare(a[0], b[0]), max, false, dropPair, dropped),
  );
  if (pair === undefined) return undefined;
  if (dropKey !== undefined) {
    $unwinds(
      () => dropKey(pair[0]),
      () => drop?.(pair[1]),
    );
  }
  return boxed ? $some(pair[1]) : pair[1];
}
function $maxByKey(items, key, compare, boxed = false, drop = undefined, ends = undefined, dropKey = undefined) {
  return $extremeByKey(items, key, compare, true, boxed, drop, ends, dropKey);
}
function $minByKey(items, key, compare, boxed = false, drop = undefined, ends = undefined, dropKey = undefined) {
  return $extremeByKey(items, key, compare, false, boxed, drop, ends, dropKey);
}
