//@ compile-fail: inside `std::vec::Vec<F>`, which `feed_all` calls and gives back
// A `&mut` to a boxed function given to generic code inside a `Vec<F>`,
// each of which it gives on through a bound's associated type, `S:
// Sink<Item = F>`, is refused (#2721, #2723): its code names no call of
// `F`, but `Sink`'s impl, generic code of its own, calls each item it's
// given, which would be the place that holds the box. Refused too where
// the impl is concrete code that holds what its caller holds, which
// generic code can't tell apart.

trait Sink {
    type Item;
    fn put(&mut self, item: Self::Item) -> u32;
}

struct Caller<F>(std::marker::PhantomData<F>);

impl<F: FnMut(u32) -> u32> Sink for Caller<F> {
    type Item = F;

    fn put(&mut self, mut item: F) -> u32 {
        item(1)
    }
}

fn feed_all<F: FnMut(u32) -> u32, S: Sink<Item = F>>(fs: Vec<F>, sink: &mut S) -> u32 {
    let mut total = 0;
    for f in fs {
        total += sink.put(f);
    }
    total
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("{}", feed_all(vec![&mut boxed], &mut Caller(std::marker::PhantomData)));
    println!("{}", boxed(1));
}
