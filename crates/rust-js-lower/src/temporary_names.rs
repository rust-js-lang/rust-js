//! The names a temporary is given, one rule (ADR 0569, #890): what made
//! it, as rust-analyzer suggests a Rust developer name it, the call the
//! source writes by its name or the program's type it holds; else the word
//! of the role it has, `value`, `arg`, `tmp`. Each place that names a
//! temporary asks here; none spells a temporary's word itself.

use crate::FnCx;
use crate::recognition::StdItem;
use rust_js_program::js;
use rustc_middle::ty::{self, Ty, TyCtxt};
use rustc_span::def_id::DefId;

/// What a name the compiler picks is given for, where nothing the program
/// wrote names it: a temporary held, a callback's parameter, a `catch`'s
/// binding. Each is one word, `word()`'s, given apart where another has it;
/// lowering names nothing by a word of its own (#890).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    A,
    AKey,
    Any,
    /// An argument held, `_arg`.
    Arg,
    Args,
    At,
    Atomic,
    B,
    BKey,
    Base,
    /// A `let` its branches set.
    BranchSet,
    By,
    Bytes,
    C,
    Capacity,
    Captured,
    Cell,
    Check,
    /// What an element is given as its child.
    Children,
    Closing,
    Collection,
    Compare,
    Component,
    Condition,
    Contained,
    Content,
    Cow,
    D,
    Defaults,
    Drained,
    Drop,
    E,
    Each,
    Entry,
    Error,
    Exact,
    Exchanged,
    Exp,
    Expected,
    F,
    Fallback,
    From,
    Given,
    Grown,
    Guard,
    H,
    Handle,
    Hasher,
    Holds,
    I,
    Index,
    Inner,
    Inspect,
    Inspected,
    It,
    Item,
    Items,
    Iter,
    J,
    Json,
    Keep,
    Kept,
    Key,
    Kind,
    Last,
    Lazy,
    Left,
    List,
    Length,
    Letter,
    Load,
    Location,
    M,
    Made,
    Make,
    Map,
    Mapped,
    N,
    Nanos,
    Next,
    Object,
    Old,
    Operand,
    Option,
    Options,
    Other,
    Parent,
    Part,
    Parts,
    Payload,
    Peekable,
    Piece,
    Place,
    Pointer,
    Popped,
    Previous,
    Props,
    R,
    Range,
    Rc,
    Reader,
    /// A trait object whose method is called, `_5.impl.add(_5.value)`.
    Receiver,
    Removed,
    Result,
    Right,
    S,
    Set,
    Shown,
    Slice,
    Slot,
    Slots,
    Source,
    Split,
    Spread,
    Start,
    State,
    /// The status a `main`'s value reports, `Termination::report`'s (#2292).
    Status,
    Step,
    Struct,
    T,
    Taken,
    Test,
    Tuple,
    /// A tagged enum's tag a check reads (#2403).
    Tag,
    Text,
    Then,
    To,
    /// What nothing reads, `_`.
    Unread,
    Unset,
    Unzipped,
    V,
    /// A value held to be read more than once.
    Value,
    Values,
    Variant,
    Visitor,
    /// Where a check is, its function and parameter (#2403).
    Where,
    Wrapping,
    Word,
    X,
    Y,
}

impl Role {
    /// Whether this role's word says nothing of the value, `value` or
    /// `option`, so what made it names it better, its call's name (#890);
    /// not a word the lowering chose for what it holds, `at` of a found
    /// index, as upstream's `idx`, `fallback` of `a || fallback`, nor a
    /// `Result`'s `result`, which its call names worse, `parse` (#769).
    pub(crate) fn says_nothing(self) -> bool {
        matches!(self, Role::Value | Role::Option)
    }

    /// The word a name of this role is.
    pub fn text(self) -> &'static str {
        match self {
            Role::A => "a",
            Role::AKey => "aKey",
            Role::Any => "any",
            Role::Arg => "arg",
            Role::Args => "args",
            Role::At => "at",
            Role::Atomic => "atomic",
            Role::B => "b",
            Role::BKey => "bKey",
            Role::Base => "base",
            Role::BranchSet => "tmp",
            Role::By => "by",
            Role::Bytes => "bytes",
            Role::C => "c",
            Role::Capacity => "capacity",
            Role::Captured => "captured",
            Role::Cell => "cell",
            Role::Check => "check",
            Role::Children => "children",
            Role::Closing => "closing",
            Role::Collection => "collection",
            Role::Compare => "compare",
            Role::Component => "Component",
            Role::Condition => "condition",
            Role::Contained => "contained",
            Role::Content => "content",
            Role::Cow => "cow",
            Role::D => "d",
            Role::Defaults => "defaults",
            Role::Drained => "drained",
            Role::Drop => "drop",
            Role::E => "e",
            Role::Each => "each",
            Role::Entry => "entry",
            Role::Error => "error",
            Role::Exact => "exact",
            Role::Exchanged => "exchanged",
            Role::Exp => "exp",
            Role::Expected => "expected",
            Role::F => "f",
            Role::Fallback => "fallback",
            Role::From => "from",
            Role::Given => "given",
            Role::Grown => "grown",
            Role::Guard => "guard",
            Role::H => "H",
            Role::Handle => "handle",
            Role::Hasher => "hasher",
            Role::Holds => "holds",
            Role::I => "i",
            Role::Index => "index",
            Role::Inner => "inner",
            Role::Inspect => "inspect",
            Role::Inspected => "inspected",
            Role::It => "it",
            Role::Item => "item",
            Role::Items => "items",
            Role::Iter => "iter",
            Role::J => "j",
            Role::Json => "json",
            Role::Keep => "keep",
            Role::Kept => "kept",
            Role::Key => "key",
            Role::Kind => "kind",
            Role::Last => "last",
            Role::Lazy => "lazy",
            Role::Left => "left",
            Role::List => "list",
            Role::Length => "length",
            Role::Letter => "letter",
            Role::Load => "load",
            Role::Location => "location",
            Role::M => "m",
            Role::Made => "made",
            Role::Make => "make",
            Role::Map => "map",
            Role::Mapped => "mapped",
            Role::N => "n",
            Role::Nanos => "nanos",
            Role::Next => "next",
            Role::Object => "object",
            Role::Old => "old",
            Role::Operand => "operand",
            Role::Option => "option",
            Role::Options => "options",
            Role::Other => "other",
            Role::Parent => "parent",
            Role::Part => "part",
            Role::Parts => "parts",
            Role::Payload => "payload",
            Role::Peekable => "peekable",
            Role::Piece => "piece",
            Role::Place => "place",
            Role::Pointer => "pointer",
            Role::Popped => "popped",
            Role::Previous => "previous",
            Role::Props => "props",
            Role::R => "r",
            Role::Range => "range",
            Role::Rc => "rc",
            Role::Reader => "reader",
            Role::Receiver => "receiver",
            Role::Removed => "removed",
            Role::Result => "result",
            Role::Right => "right",
            Role::S => "s",
            Role::Set => "set",
            Role::Shown => "shown",
            Role::Slice => "slice",
            Role::Slot => "slot",
            Role::Slots => "slots",
            Role::Source => "source",
            Role::Split => "split",
            Role::Spread => "spread",
            Role::Start => "start",
            Role::State => "state",
            Role::Status => "status",
            Role::Step => "step",
            Role::Struct => "struct",
            Role::T => "t",
            Role::Taken => "taken",
            Role::Test => "test",
            Role::Tuple => "tuple",
            Role::Tag => "tag",
            Role::Text => "text",
            Role::Then => "then",
            Role::To => "to",
            Role::Unread => "_",
            Role::Unset => "unset",
            Role::Unzipped => "unzipped",
            Role::V => "v",
            Role::Value => "value",
            Role::Values => "values",
            Role::Variant => "variant",
            Role::Visitor => "visitor",
            Role::Where => "where",
            Role::Wrapping => "wrapping",
            Role::Word => "word",
            Role::X => "x",
            Role::Y => "y",
        }
    }
}

/// The name MIR's lowering holds an argument by, `_arg`, which tidy names
/// `arg` (`Role::Arg`).
pub(crate) const HELD_ARG: &str = "_arg";

/// A MIR local's name until tidy names it, `_12`.
pub fn temporary(local: usize) -> String {
    format!("_{local}")
}

/// Whether `word` is spelled as a temporary's is: `_5`, `_5$1` or `_$`.
/// Asked of a name as it's made (`Base::name`), of a positional field's,
/// `_0`, and of a drop flag's base; tidy asks a variable's name its form
/// (S4b).
pub fn spelled_as_temporary(word: &str) -> bool {
    word.strip_prefix('_')
        .is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit() || c == '$'))
}

/// What a name lowering picks is made of: a role's word (`Role`), the `i`th
/// of a role's, `arg0` (`Numbered`), a role's word before a name as it's
/// written, `dropT`, or after one, capitalised, `countValue` (`Prefixed`,
/// `Suffixed`); a name the program
/// wrote, a field's, a key's, a binding's, or what's made of one, `Named`;
/// or what tidy names later, a MIR local, `Local`, a temporary of MIR's
/// kind, `Temporary`, or an argument held, `HeldArg`. The one thing `spill` and `fresh` take, so
/// lowering writes no word of its own (#890).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Base<'a> {
    Role(Role),
    Numbered(Role, usize),
    Prefixed(Role, &'a str),
    /// What a `js::Suffix` says of a variable, `keyValue` of `key`, of it
    /// by its id, spelled by preparation (`js::Name::suffixed`).
    Suffixed(&'a rust_js_program::js::Name, rust_js_program::js::Suffix),
    Named(&'a str),
    /// A local the program named, `let state`'s: of its word, the
    /// program's own variable (`js::Name::program`, ADR 1150), a
    /// variable it names again, one a closure moves in, of its own.
    Program(&'a rust_js_program::js::Name),
    /// A holder of another variable's value, of it by its id, not spelled
    /// yet: preparation spells it of what the source is spelled then
    /// (`js::Name::derived`).
    Derived(&'a rust_js_program::js::Name),
    Local(usize),
    Temporary,
    HeldArg,
}

impl From<Role> for Base<'_> {
    fn from(role: Role) -> Self {
        Base::Role(role)
    }
}

/// A variable of `base`'s word as it is, the item's (`js::Name::declared`),
/// given apart by preparation, not here, where `FnCx::fresh` gives it apart
/// as it's made: a callback's parameter or a helper's local whose word is
/// its role's, `(key) => ..` of `Role::Key`. The one way lowering names a
/// variable by a word, so no word is spelled outside this file (#890).
pub fn declared<'b>(base: impl Into<Base<'b>>) -> rust_js_program::js::Name {
    rust_js_program::js::Name::declared(base.into().text().into_owned())
}

impl Base<'_> {
    /// A name spelled `word` of the form it makes: a temporary's of a MIR
    /// local or of `Temporary`, a held argument's, else the item's. One
    /// spelled as a temporary's is one, `_0` of a positional field's or
    /// `_$1` of an unread parameter's `_` given apart; a held argument's is
    /// one by its base, `HeldArg`, never by its word: its form is decided
    /// once, here, as it's made, and tidy asks that (#1681 change 3, S4).
    pub fn name(&self, word: String) -> rust_js_program::js::Name {
        match self {
            Base::Local(_) | Base::Temporary => rust_js_program::js::Name::temporary(word),
            Base::HeldArg => rust_js_program::js::Name::held_arg(word),
            // What Rust leaves `_`: a value nothing reads, or a parameter
            // the program names `_`, an `async` closure's `|_|`.
            Base::Role(Role::Unread) => rust_js_program::js::Name::unread(word),
            Base::Program(name) if name.source() == rustc_span::symbol::kw::Underscore.as_u32() => {
                rust_js_program::js::Name::unread(word)
            }
            _ if spelled_as_temporary(&word) => rust_js_program::js::Name::temporary(word),
            Base::Program(name) => rust_js_program::js::Name::program(word, name.source()),
            _ => rust_js_program::js::Name::declared(word),
        }
    }

    /// The name it's made of, before it's given apart.
    pub(crate) fn text(&self) -> std::borrow::Cow<'_, str> {
        match *self {
            Base::Role(role) => role.text().into(),
            Base::Numbered(role, i) => format!("{}{i}", role.text()).into(),
            Base::Prefixed(role, name) => format!("{}{name}", role.text()).into(),
            Base::Suffixed(..) => unreachable!("made unspelled, by `FnCx::fresh`"),
            Base::Named(name) => name.into(),
            Base::Program(name) => name.word().into(), // word: the program's variable's, named again
            Base::Derived(source) => source.word().into(), // word: a holder's spelling made of its source's
            Base::Local(local) => temporary(local).into(),
            Base::Temporary => "_$".into(),
            Base::HeldArg => HELD_ARG.into(),
        }
    }
}

/// What rust-analyzer names a call's result: a method's name without a
/// conversion's prefix, `uppercase` of `to_uppercase`, and none of a
/// method that names nothing; a function's without a constructor's
/// prefix, `config` of `from_config`; and none of a name that's no noun of
/// what it gives, `new`, `default`, `str`. Rust's spelling, before
/// `suggested` makes it a JS variable's.
pub fn call_name(tcx: TyCtxt<'_>, def_id: DefId) -> Option<String> {
    const USELESS_METHODS: &[&str] = &[
        "to_string",
        "as_str",
        "to_owned",
        "as_ref",
        "clone",
        "cloned",
        "expect",
        "expect_none",
        "unwrap",
        "unwrap_none",
        "unwrap_or",
        "unwrap_or_default",
        "unwrap_or_else",
        "unwrap_unchecked",
        "iter",
        "into_iter",
        "iter_mut",
        "into_future",
        // And the `Err` side of what rust-analyzer's list has, as it names
        // nothing either.
        "unwrap_err",
        "expect_err",
    ];
    const USELESS_NAMES: &[&str] = &[
        "new", "default", "option", "some", "none", "ok", "err", "str", "string", "from", "into",
    ];
    let name = tcx.item_name(def_id);
    let name = name.as_str();
    let method = tcx.opt_associated_item(def_id).is_some_and(|item| item.is_method());
    let name = match method {
        true if USELESS_METHODS.contains(&name) => return None,
        true => ["into_", "as_", "to_"]
            .iter()
            .find_map(|p| name.strip_prefix(p))
            .unwrap_or(name),
        false => ["from_", "with_", "into_"]
            .iter()
            .find_map(|p| name.strip_prefix(p))
            .unwrap_or(name),
    };
    let plain = name.starts_with(|c: char| c.is_ascii_lowercase()) && !name.starts_with('_');
    let keyword = rustc_span::symbol::Ident::from_str(name).is_reserved();
    (plain && !keyword && !USELESS_NAMES.contains(&name)).then(|| name.to_string())
}

/// What a call names its result as a JS variable, `trailingZeros` of
/// `a.trailing_zeros()`: `call_name`'s, `suggested`.
/// Whether a call of `def_id` is named first after the place it's called
/// on, as rust-analyzer names a method by its receiver: a guard's maker,
/// `RefCell::borrow_mut`, `Mutex::lock`, whose guard is the place's, `log`
/// of `request.log.borrow_mut()`, and else its own name, `borrowMut`, where
/// the place's word is taken there, a parameter's own (#1715).
pub fn names_its_receiver(tcx: TyCtxt<'_>, def_id: DefId) -> bool {
    let is_method = tcx.opt_associated_item(def_id).is_some_and(|item| item.is_method());
    is_method && matches!(tcx.item_name(def_id).as_str(), "borrow" | "borrow_mut" | "lock")
}

pub fn call_suggestion(tcx: TyCtxt<'_>, def_id: DefId) -> Option<String> {
    suggested(&call_name(tcx, def_id)?)
}

/// A name rust-analyzer suggests, Rust's spelling or a type's, as a JS
/// variable's, lower camel case: `trailingZeros` of `trailing_zeros`,
/// `httpServer` of `HTTPServer`; none where that's no JS identifier, a
/// word JS keeps or one a digit starts, a tuple struct's field `0` (#1715).
pub fn suggested(name: &str) -> Option<String> {
    let name = variable_name(&rust_js_program::casing::camel_case(name));
    let starts_a_word = name.starts_with(|c: char| c.is_alphabetic() || c == '_' || c == '$');
    (starts_a_word && rust_js_program::names::js_ident(&name) == name).then_some(name)
}

impl<'tcx> FnCx<'_, 'tcx> {
    /// The name a value of `ty` is kept by, its type's, `order` of an
    /// `Order`, through a reference and what JS holds as the value it
    /// holds, an `Option`, a `Box`, an `Rc`, a `Cell` and a `RefCell` of the
    /// value itself: of the program's own or a library's type, `None` of
    /// std's. Not a `Result`'s `Ok`, as rust-analyzer's is: JS holds a
    /// `Result` as `{ TAG, _0 }`, which `order.TAG` would misname.
    pub fn held_type_name(&self, ty: Ty<'tcx>) -> Option<String> {
        let mut ty = ty.peel_refs();
        loop {
            ty = match ty.kind() {
                _ if let Some(inner) = self.option_of(ty) => inner.peel_refs(),
                ty::Adt(_, args) if ty.is_box() || self.is_std_type(ty, StdItem::Rc) => args.type_at(0).peel_refs(),
                // A `Cell` a temporary holds, and a `RefCell` of the value
                // itself, are what they hold: `Cell::new(Some(error))`'s
                // `error` (rd413).
                ty::Adt(_, args) if self.is_std_type(ty, StdItem::Cell) || self.is_value_cell(ty) => {
                    args.type_at(0).peel_refs()
                }
                _ => break,
            };
        }
        let ty::Adt(adt, _) = ty.kind() else { return None };
        if crate::recognition::is_std_crate(self.tcx, adt.did()) {
            return None;
        }
        Some(self.tcx.item_name(adt.did()).to_string())
    }
}

/// A type's name as a variable's, lower camel case, as JS names one:
/// `order` of `Order`, `httpServer` of `HTTPServer`, `url` of `URL`.
fn variable_name(type_name: &str) -> String {
    let chars: Vec<char> = type_name.chars().collect();
    // The capitals it starts with, but for one that starts the next word.
    let run = chars.iter().take_while(|c| c.is_ascii_uppercase()).count();
    let lowered = match run > 1 && run < chars.len() {
        true => run - 1,
        false => run,
    };
    (chars.iter().enumerate())
        .map(|(i, c)| match i < lowered.max(1) {
            true => c.to_ascii_lowercase(),
            false => *c,
        })
        .collect()
}

/// A loop's item's name, `name`, where the loop's `body` loops over it in
/// turn, a `Vec<Vec<T>>`'s, an `Option<Vec<T>>`'s, a map's values that are
/// lists: `list`, `fresh`'s of that role, read so through `body`, its own
/// loop's item `item`, as a person names them, `for (const list of items)
/// { for (const item of list) .. }`, not `item` and `item$1` (#1347); not
/// `items`, which what it runs over is often named already. Else `name`.
/// The one rule of a loop's item's name, a drop's (drops/parts.rs) and a
/// hash's (std_types/hash.rs).
pub(crate) fn named_by_its_loop(
    name: js::Name,
    body: &mut [js::Stmt],
    fresh: impl FnOnce(Role) -> js::Name,
) -> js::Name {
    let mut looped = false;
    js::each_list(body, &mut |list| {
        for stmt in list {
            if let js::StmtKind::ForOf { iterable, .. } = &stmt.kind {
                iterable.visit_names(&mut |v| looped |= *v == name);
            }
        }
    });
    if !looped {
        return name;
    }
    let items = fresh(Role::List);
    js::each_expr_mut(body, &mut |e| {
        if matches!(&e.kind, js::ExprKind::Var(v) if *v == name) {
            *e = js::Expr::var(&items);
        }
    });
    items
}

#[cfg(test)]
mod tests {
    use super::variable_name;

    // A type's name as a variable's: its first capital lowered, a run of them
    // too, but for the one that starts the next word.
    #[test]
    fn a_type_name_is_a_variable_name() {
        assert_eq!(variable_name("Order"), "order");
        assert_eq!(variable_name("HTTPServer"), "httpServer");
        assert_eq!(variable_name("URL"), "url");
        assert_eq!(variable_name("IOError"), "ioError");
        assert_eq!(variable_name("trailingZeros"), "trailingZeros");
    }
}
