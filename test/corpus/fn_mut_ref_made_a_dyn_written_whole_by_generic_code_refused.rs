//@ compile-fail: a `&mut` to a function, `&mut G`, read as a value, made a `dyn GetMut<G>`
// A `&mut` to a function read as a value, generic code's own `g: &mut G`,
// made a `&mut dyn` whose trait names its type, so its impl may give
// generic code a `&mut G` it writes whole with another: JS's function has
// no place to keep that write, so it's refused (#2748).
trait GetMut<T: ?Sized> {
    fn get_mut(&mut self) -> &mut T;
}

impl<T: ?Sized> GetMut<T> for T {
    fn get_mut(&mut self) -> &mut T {
        self
    }
}

fn set<T>(r: &mut dyn GetMut<T>, v: T) {
    *r.get_mut() = v;
}

fn outer<G: FnMut(u32) -> u32>(g: &mut G, other: G) {
    set(g, other);
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    outer(&mut c, make(100));
    println!("{}", c(0));
}
