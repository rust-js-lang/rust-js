use dep::*;

pub fn main() {
    let pairs = [(1, 2), (3, 4), (5, 6), (7, 8)];
    // A tuple, which a dictionary copies: compiled here.
    println!("{:?} {:?} {:?}", f(&[(1, 2)]), f(&pairs), f::<(u8, u8)>(&[]));
    println!("{:?} {:?}", g(&pairs), g(&[(1.5f64, 'a')]));
    println!("{:?} {:?}", h(&pairs, &(3, 4)), h(&[("x", 1)], &("y", 2)));
    println!("{:?} {:?}", taken(&pairs), taken(&[(0u8, 1u8)]));
    println!("{:?} {:?}", in_a_closure(&[&pairs, &pairs[3..]]), in_a_closure(&[&[1, 2]]));
    println!("{:?} {:?}", mapped(&pairs), kept(&pairs, (3, 4)));
    println!("{:?} {:?}", counted(&pairs), every_other(&pairs));
    println!("{}", stepped(&pairs));
    println!("{}", both(&pairs));
    // A number's, the library's own JS.
    println!("{:?} {:?} {:?}", f(&[1u8, 2, 3]), g(&[1u32, 2, 3, 4]), taken(&["a"]));
    println!("{} | {}", stepped(&[1, 2, 3]), both(&[1, 2]));
    println!("{:?} {:?} {:?}", mapped(&[1u8]), kept(&[1, 2], 2), every_other(&[1, 2, 3]));
}
