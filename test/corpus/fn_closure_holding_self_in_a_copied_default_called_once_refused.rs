//@ compile-fail: a closure that holds a value with a destructor, called by `FnOnce`, which drops none of it
// A closure rustc infers `Fn`, made in a trait's default copied into an
// impl, holding `self`, called by `&` and then moved into a generic
// function that calls it by `FnOnce` (#995): that call drops none of what
// it took, so it's refused, as one in a plain function is. Its THIR names
// the trait's `Self`, which drops nothing in the trait's terms; asked in
// the impl's, `Loud`, it drops. Asked in the trait's, it compiled, and
// `drop called first` was never printed (#2607).
struct Loud(&'static str);

impl Drop for Loud {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

fn call_once<F: FnOnce() -> u32>(f: F) -> u32 {
    f()
}

trait Named {
    fn name(&self) -> &'static str;

    fn called_twice(self) -> u32
    where
        Self: Sized,
    {
        let f = move || {
            let held = &self;
            println!("in {}", held.name());
            1
        };
        println!("{}", f());
        let n = call_once(f);
        println!("after");
        n
    }
}

impl Named for Loud {
    fn name(&self) -> &'static str {
        self.0
    }
}

fn main() {
    println!("{}", Loud("called first").called_twice());
}
