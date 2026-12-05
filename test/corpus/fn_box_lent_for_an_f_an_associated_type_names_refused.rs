//@ compile-fail: which `feed` calls and gives back or takes in another parameter, or bounds by another trait (#2720) or names as another's associated type (#2723)
// A `&mut` to a boxed function given for an `F` that another bound names
// as its associated type, `S: Sink<Item = F>`, is refused (#2723): `Sink`'s
// impl, made for what its caller holds, takes it through that type, and
// given the function, its write of a new box through the `&mut` is lost.

trait Sink {
    type Item;
    fn put(&mut self, item: Self::Item);
}

struct Rearms<'a>(std::marker::PhantomData<&'a ()>);

impl<'a> Sink for Rearms<'a> {
    type Item = &'a mut Box<dyn FnMut(u32) -> u32>;

    fn put(&mut self, item: Self::Item) {
        *item = Box::new(|x| x + 100);
    }
}

fn feed<F: FnMut(u32) -> u32, S: Sink<Item = F>>(f: F, sink: &mut S) {
    sink.put(f);
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    feed(&mut boxed, &mut Rearms(std::marker::PhantomData));
    println!("{}", boxed(1));
}
