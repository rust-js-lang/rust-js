// A trait's provided method called through `dictionary`, a type parameter's
// or a `dyn`'s, or of a crate's iterator its value, which carries its own
// (#2414): its impl's own where it writes one, `dictionary[key]`, given
// `entry`, what that entry takes; else the trait's default over `Self`,
// `byDefault`, its call, made only then, as what it converts may change what
// it's given, `Iterator.from` arming a `$Steps` to close. As Rust's dispatch
// picks.
function $provided(dictionary, key, entry, byDefault) {
  const written = dictionary?.[key];
  return written === undefined ? byDefault() : written.apply(undefined, entry);
}

// What `$provided` asks for the own provided methods of `value`, a type
// parameter's, stepped by its `Iterator` dictionary `iterator` (#2421):
// what `$given` makes of it, where that dictionary carries its impl's own,
// `provided`, or it's a JS iterator, which carries its own; else none,
// made of nothing, as `$given`'s would carry none. std's compiled bodies ask
// it of every call that may dispatch, `Filter::next`'s `find`, made a JS
// iterator of each step it was 65% slower (#2653).
function $owned(value, iterator, boxed = false) {
  return iterator.provided === undefined && !(value instanceof $Steps) ? undefined : $given(value, iterator, boxed);
}
