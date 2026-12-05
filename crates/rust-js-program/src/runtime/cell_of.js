// `Cell::from_mut` of a `&mut` to an object, an array's or a struct's: a
// cell whose `value` is the object, which a write changes in place, as
// writing through the `&mut` does (ADR 0153).
function $cellOf(object) {
  return {
    get value() {
      return object;
    },
    set value(value) {
      $assign(object, value);
    },
  };
}

// A `&mut` to a place that holds a `&mut` to an object, `cell`, a box of
// it, as generic code has it where that `&mut` is its type parameter's
// value, `&mut W` of `W = &mut v`: its `value` the object's in-place cell,
// as a `W` given `&mut v` by value is, and a write of it puts the `&mut`
// that cell holds in the place (#1300).
function $heldCellOf(cell) {
  return {
    get value() {
      return $cellOf(cell.value);
    },
    set value(value) {
      cell.value = value.value;
    },
  };
}

// What generic code gives back of a `&mut W` whose `W` is a `&mut` to an
// object, `box`, its box of the object's in-place cell, as its caller has
// it: a box whose `value` is the object, and a write of it puts that
// object's cell in generic code's box (#1303).
function $heldObjectOf(box) {
  return {
    get value() {
      return box.value.value;
    },
    set value(value) {
      box.value = $cellOf(value);
    },
  };
}

// The dictionary of a `&mut` generic code holds as its box, where std passes
// its trait on to what it's to, `impl<T: Display> Display for &mut T`: what
// it's to's, each entry given what each box holds, `given`'s `1` of a
// box, `2` of a list of them (ADR 0454, #1414).
function $throughBox(dictionary, entries) {
  const through = { ...dictionary };
  for (const [name, given] of Object.entries(entries)) {
    const entry = dictionary[name];
    if (entry === undefined) continue;
    through[name] = (...args) =>
      entry(...args.map((arg, i) => (given[i] === 1 ? arg.value : given[i] === 2 ? arg.map((item) => item.value) : arg)));
  }
  return through;
}

// The dictionary of a trait whose entries give back a `&mut F` generic code
// calls, where its caller's `F` is a `&mut` to a function JS holds in a cell,
// `&mut Box<dyn FnMut()>`: each entry `back` names giving back what its
// function makes of what the entry gives, the box of the function itself,
// `(given) => ({ value: given.value.value })` (#2706).
function $givingBack(dictionary, back) {
  const giving = { ...dictionary };
  for (const [name, made] of Object.entries(back)) {
    const entry = dictionary[name];
    giving[name] = (...args) => made(entry(...args));
  }
  return giving;
}

// A value given generic code that holds, inside it, a `&mut` to a function
// JS holds in a cell, `Vec<&mut Box<dyn FnMut()>>`, where generic code holds
// a function-bound `F` and its `&mut F` as the function: made anew with each
// read through, as `shape` says, a number the boxes read through, a list a
// tuple's parts, each `0` as it is, `{ each }` an array's items and `{ some }`
// what an `Option` holds (#2721); `{ fields }` a struct's fields by name, the
// rest as they are, of a closure or an iterator its caller holds in a field's
// box, `$cellOf(c)` (#2724).
function $readThrough(value, shape) {
  if (typeof shape === "number") {
    for (let i = 0; i < shape; i++) value = value.value;
    return value;
  }
  if (Array.isArray(shape)) return shape.map((part, i) => $readThrough(value[i], part));
  if ("each" in shape) return value.map((item) => $readThrough(item, shape.each));
  if ("fields" in shape) {
    const made = Object.assign(Object.create(Object.getPrototypeOf(value)), value);
    for (const [key, field] of Object.entries(shape.fields)) made[key] = $readThrough(value[key], field);
    return made;
  }
  return value == null ? value : $some($readThrough($someValue(value), shape.some));
}

// A value given generic code that holds an iterator JS holds as no object
// in a place of its own, `{ value }`, in its form there: as `shape` says,
// `1` in a place, a list a tuple's parts each in its own, `0` as it is
// (#2255), a function what it makes of it, the crate's iterator a JS one
// where generic code steps that part so (#2268). `$fromPlace` gives
// generic code's back as its caller holds it.
function $inPlace(value, shape) {
  if (shape === 1) return { value };
  if (typeof shape === "function") return shape(value);
  return Array.isArray(shape) ? shape.map((part, i) => $inPlace(value[i], part)) : value;
}

function $fromPlace(value, shape) {
  if (shape === 1) return value.value;
  return Array.isArray(shape) ? shape.map((part, i) => $fromPlace(value[i], part)) : value;
}

// `dictionary`, each entry `given` names taking each argument through
// `take` as its shape there says, and each `back` names giving its value
// through `give` (`$throughPlace`'s, `$intoPlace`'s).
function $placedEntries(dictionary, given, back, take, give) {
  const placed = { ...dictionary };
  for (const name of new Set([...Object.keys(given), ...Object.keys(back)])) {
    const entry = dictionary[name];
    if (entry === undefined) continue;
    const shapes = given[name] ?? [];
    const made = back[name] ?? 0;
    placed[name] = (...args) => give(entry(...args.map((arg, i) => take(arg, shapes[i] ?? 0))), made);
  }
  return placed;
}

// The dictionary of an iterator JS holds as no object, given generic code
// that holds it in a place of its own, `{ value }`: what it's of's, each
// entry given what each place holds, `given`'s shapes (`$inPlace`'s), and
// giving back in a place what `made` names (#2255).
function $throughPlace(dictionary, given, made = {}) {
  return $placedEntries(dictionary, given, made, $fromPlace, $inPlace);
}

// The dictionary of an impl whose generic code holds an iterator JS holds
// as no object in a place of its own, given its instance's caller, which
// holds it as it is: each entry given each value in a place, `given`'s
// shapes, and giving back what generic code's place holds, `back`'s
// (#2255).
function $intoPlace(dictionary, given, back = {}) {
  return $placedEntries(dictionary, given, back, $inPlace, $fromPlace);
}
