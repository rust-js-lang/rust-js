//! What `size_of`, `align_of`, `type_name` and a `TypeId` tell of a type, and
//! which of std's functions ask them (ADR 0145).

use super::*;

/// What std lends a `&mut` to from inside its receiver's storage, of which
/// the receiver's own place is known (#1474): a `OnceCell`'s value, a
/// `LazyCell`'s, a `Peekable`'s item it peeked at, and a `Result`'s `Ok` or
/// `Err` payload; and the type fact of its offset there (#1478).
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Debug)]
pub enum Lend {
    OnceCell,
    LazyCell,
    Peekable,
    Ok,
    Err,
}

impl Lend {
    /// Every one.
    pub(crate) const ALL: [Lend; 5] = [Lend::OnceCell, Lend::LazyCell, Lend::Peekable, Lend::Ok, Lend::Err];

    /// The property of the receiver's JS that holds it: a cell's `value`, a
    /// `Peekable`'s `peeked`, a `Result`'s `_0`.
    pub(crate) fn key(self) -> &'static str {
        match self {
            Lend::OnceCell | Lend::LazyCell => "value",
            Lend::Peekable => "peeked",
            Lend::Ok | Lend::Err => "_0",
        }
    }
}

/// What `size_of`, `align_of` and `type_name` tell of a type (ADR 0145).
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Debug)]
pub enum TypeFact {
    Size,
    Align,
    Name,
    /// Its `TypeId`'s key (ADR 0331).
    Id,
    /// `mem::needs_drop::<T>()`: whether dropping one runs code, as rustc
    /// says (ADR 0145).
    NeedsDrop,
    /// The class of a `HashMap` of it, and of a `HashSet`, keyed as its
    /// type says: `Map`, or `$KeyMap` of one found by value (ADR 0466).
    Map,
    Set,
    /// The class of a `BTreeMap` of it, and of a `BTreeSet`: a hashed one's,
    /// or of one whose `Ord` is its own, `$ordMap(cmp)` (ADR 0404).
    TreeMap,
    TreeSet,
    /// What std's unstable sort picks for its items by their layout, its
    /// small sort or partition (ADRs 0342, 0471).
    Sort,
    /// What std's stable sort picks for its items by their type, its small
    /// sort (ADR 0036, #925).
    StableSort,
    /// Whether it's a `FusedIterator`, whose `Fuse` keeps it as it ends
    /// (ADRs 0473, 0543).
    Fused,
    /// How many items it has as an `IntoIterator` of a constant size, `N`
    /// of an array's, else none: std's `ConstSizeIntoIterator::size()`,
    /// which a flatten's `size_hint` asks of its items (ADR 0899).
    ConstSize,
    /// Whether it's std's `OneShot`, an iterator of one item at most, whose
    /// `flatten()` std specializes, its `size_hint` bounded (ADR 0899).
    OneShot,
    /// Whether it's std's `TrustedRandomAccess`, or only
    /// `TrustedRandomAccessNoCoerce`, or `TrustedLen`: what std's zip of it
    /// reads by index or folds only up to the shorter (ADR 0975).
    RandomAccess,
    RandomAccessNoCoerce,
    TrustedLen,
    /// Whether it's std's `TrustedStep`, by which std's compiled range
    /// steps it, `RangeIteratorImpl`'s specialized impl (Campaign 5 step 3b):
    /// each `Step` std has is.
    TrustedStep,
    /// Of an iterator, the size and alignment of the items of the buffer
    /// std's `collect()` into a `Vec` may collect it in, in place, `[size,
    /// align]`, or none, `undefined`: what a collect a panic stops drops
    /// first (#672).
    InPlace,
    /// Whether it's `Eq`, by which std's `==` of two `Rc`s or `Arc`s of it
    /// asks whether they're one allocation first, `RcEqIdent` (#931).
    Eq,
    /// Whether std clones it as its bits, `TrivialClone`, by which std's
    /// `clone_from_slice` of it is `copy_from_slice`, its panic's message
    /// too (#2318).
    TriviallyCloned,
    /// Of what generic code's `eq` compares, an `Iterator` or an
    /// `IntoIterator` its caller gives: whether std's `SpecIterEq` compares
    /// its length first, a `TrustedLen`'s, and how JS counts it, `true`
    /// where its value reports it, `"endless"` where its type has no end,
    /// its length none (#2168), `"pure"` where it's collected first, which
    /// runs nothing and drops nothing, or `false` of another (#1182).
    LengthFirst,
    /// How std's `SpecFromIter` collects an iterator into a `Vec`: in
    /// place, by its fold, a `TrustedLen`'s, or by `next` (#1239).
    VecCollect,
    /// Whether a counted `Rc` of it is its instance itself, a
    /// `#[rust_js::class]`'s, its counts hidden beside it, which generic
    /// code's `Rc::new` of a type parameter a counted class may be makes
    /// so, or a box (#1228, #1423).
    Instance,
    /// The size std grows a `Vec` by and checks its room by (ADR 0419,
    /// 0774): `Size`'s value, named as `Size` is, but given as `undefined`
    /// where no caller can give it, an impl's associated type its
    /// dictionary doesn't carry (#934), its growth then not kept and its
    /// room counted alone (#1260).
    Room,
    /// Of a receiver built of type parameters, `Result<T, E>`, the byte
    /// offset in it of what std lends a `&mut` to from inside it, rustc's
    /// layout of the caller's instance: asked where generic code's instances
    /// keep it at different offsets (#1478).
    LentOffset(Lend),
    /// Where in a slot of it the object its JS is, `object_within`'s: a
    /// number of bytes, an `Option`'s payload's past its tag, or `null` of
    /// a value that's an allocation of its own, a box's, an `Rc`'s, a
    /// reference's, which no slot holds. Asked of a type parameter whose
    /// instances generic code can't all see, an impl's own, where generic
    /// code records where its value is stored (#2697).
    Within,
}

impl TypeFact {
    /// Every fact: the one list of them.
    pub(crate) const ALL: [TypeFact; 31] = [
        TypeFact::Size,
        TypeFact::Align,
        TypeFact::Name,
        TypeFact::Id,
        TypeFact::NeedsDrop,
        TypeFact::Map,
        TypeFact::Set,
        TypeFact::TreeMap,
        TypeFact::TreeSet,
        TypeFact::Sort,
        TypeFact::StableSort,
        TypeFact::Fused,
        TypeFact::ConstSize,
        TypeFact::OneShot,
        TypeFact::RandomAccess,
        TypeFact::RandomAccessNoCoerce,
        TypeFact::TrustedLen,
        TypeFact::TrustedStep,
        TypeFact::InPlace,
        TypeFact::Eq,
        TypeFact::TriviallyCloned,
        TypeFact::LengthFirst,
        TypeFact::VecCollect,
        TypeFact::Instance,
        TypeFact::Room,
        TypeFact::LentOffset(Lend::ALL[0]),
        TypeFact::LentOffset(Lend::ALL[1]),
        TypeFact::LentOffset(Lend::ALL[2]),
        TypeFact::LentOffset(Lend::ALL[3]),
        TypeFact::LentOffset(Lend::ALL[4]),
        TypeFact::Within,
    ];

    /// What it is, as an error or a note says it: `size_of`, `the
    /// \`TypeId\``.
    pub(crate) fn described(self) -> &'static str {
        match self {
            TypeFact::Size => "size_of",
            TypeFact::Room => "the size std grows a `Vec` by",
            TypeFact::Align => "align_of",
            TypeFact::Name => "type_name",
            TypeFact::Id => "the `TypeId`",
            TypeFact::NeedsDrop => "needs_drop",
            TypeFact::Map | TypeFact::Set | TypeFact::TreeMap | TypeFact::TreeSet => "a map's class",
            TypeFact::Sort => "an unstable sort",
            TypeFact::StableSort => "a stable sort",
            TypeFact::Fused => "whether it's a `FusedIterator`",
            TypeFact::ConstSize => "its constant size",
            TypeFact::OneShot => "whether it's a `OneShot`",
            TypeFact::RandomAccess => "whether it's a `TrustedRandomAccess`",
            TypeFact::RandomAccessNoCoerce => "whether it's a `TrustedRandomAccessNoCoerce`",
            TypeFact::TrustedLen => "whether it's a `TrustedLen`",
            TypeFact::TrustedStep => "whether it's a `TrustedStep`",
            TypeFact::VecCollect => "how std collects it into a `Vec`",
            TypeFact::Instance => "whether a counted `Rc` of it is its class's instance",
            TypeFact::InPlace => "the buffer std collects an iterator in place in",
            TypeFact::Eq => "whether it's `Eq`, which std's `==` of two `Rc`s of it asks",
            TypeFact::TriviallyCloned => "whether std clones it as its bits, which `clone_from_slice` asks",
            TypeFact::LengthFirst => "whether `eq` compares its length first",
            TypeFact::LentOffset(_) => "the offset of what std lends a `&mut` to from inside it",
            TypeFact::Within => "where its object is in a slot of it",
        }
    }

    /// Its word in the name of a type parameter's, `TSize`.
    /// The fact a word names, a library's manifest's (ADR 0145).
    /// The fact a library's manifest names `key`, `key()`'s.
    pub(crate) fn of_key(key: &str) -> Option<TypeFact> {
        TypeFact::ALL.into_iter().find(|fact| fact.key() == key)
    }

    /// Its name in a library's manifest: its `word()`, but `Room`'s, which
    /// is named in JS as `Size` is, `RoomSize`.
    pub(crate) fn key(self) -> &'static str {
        match self {
            TypeFact::Room => "RoomSize",
            _ => self.text(),
        }
    }

    /// Its name in JS, after its type's, `TSize`: `Room`'s is `Size`'s, so
    /// a slot is never asked both (`settle_room`).
    pub(crate) fn text(self) -> &'static str {
        match self {
            TypeFact::Size | TypeFact::Room => "Size",
            TypeFact::Align => "Align",
            TypeFact::Name => "Name",
            TypeFact::Id => "Id",
            TypeFact::NeedsDrop => "NeedsDrop",
            TypeFact::Map => "Map",
            TypeFact::Set => "Set",
            TypeFact::TreeMap => "TreeMap",
            TypeFact::TreeSet => "TreeSet",
            TypeFact::Sort => "Sort",
            TypeFact::StableSort => "StableSort",
            TypeFact::Fused => "Fused",
            TypeFact::ConstSize => "ConstSize",
            TypeFact::OneShot => "OneShot",
            TypeFact::RandomAccess => "RandomAccess",
            TypeFact::RandomAccessNoCoerce => "RandomAccessNoCoerce",
            TypeFact::TrustedLen => "TrustedLen",
            TypeFact::TrustedStep => "TrustedStep",
            TypeFact::VecCollect => "VecCollect",
            TypeFact::Instance => "Instance",
            TypeFact::InPlace => "InPlace",
            TypeFact::Eq => "Eq",
            TypeFact::TriviallyCloned => "TriviallyCloned",
            TypeFact::LengthFirst => "LengthFirst",
            TypeFact::LentOffset(Lend::OnceCell) => "OnceCellOffset",
            TypeFact::LentOffset(Lend::LazyCell) => "LazyCellOffset",
            TypeFact::LentOffset(Lend::Peekable) => "PeekableOffset",
            TypeFact::LentOffset(Lend::Ok) => "OkOffset",
            TypeFact::LentOffset(Lend::Err) => "ErrOffset",
            TypeFact::Within => "Within",
        }
    }

    /// The fact of a map's class, or a set's, hashed or a B-tree.
    pub(crate) fn of_map(set: bool, sorted: bool) -> TypeFact {
        [[TypeFact::Map, TypeFact::Set], [TypeFact::TreeMap, TypeFact::TreeSet]][usize::from(sorted)][usize::from(set)]
    }

    /// Of a map's class, or a set's: whether a set's, and whether a B-tree's.
    pub(crate) fn map_kind(self) -> Option<(bool, bool)> {
        [(false, false), (true, false), (false, true), (true, true)]
            .into_iter()
            .find(|&(set, sorted)| TypeFact::of_map(set, sorted) == self)
    }
}

/// Whether `of` is an associated type, `<I as Iterator>::Item`: where its
/// facts aren't given, #934's case, which an impl's dictionary, carrying its
/// own type parameters', can't give (`room_value`'s `undefined`); of a std
/// trait's, `size_of` refuses it (`uncarried_std_item`).
pub(crate) fn is_associated_type(of: Ty<'_>) -> bool {
    matches!(
        of.kind(),
        ty::Alias(
            _,
            ty::AliasTy {
                kind: ty::Projection { .. },
                ..
            }
        )
    )
}

/// Whether `of` is a std trait's associated type, whose `size_of` no
/// caller gives and no dictionary carries is refused (`layout_bytes`, #934).
pub(crate) fn uncarried_std_item(tcx: TyCtxt<'_>, of: Ty<'_>) -> bool {
    matches!(
        of.kind(),
        ty::Alias(_, ty::AliasTy { kind: ty::Projection { def_id }, .. }) if is_std_crate(tcx, *def_id)
    )
}

/// Whether `ty`, a type only a caller knows, may have a constant size,
/// std's `ConstSizeIntoIterator::size()`, which only an array of `N` items
/// or a reference to one has: not where its bounds make it an `Iterator`,
/// which no array is, so its constant size is none however it's given
/// (#1341): which associated types' constant size a trait's dictionaries
/// carry, whatever asks it.
pub(crate) fn const_size_unknown<'tcx>(tcx: TyCtxt<'tcx>, typing_env: ty::TypingEnv<'tcx>, ty: Ty<'tcx>) -> bool {
    let ty = ty.peel_refs();
    known_by_bounds(ty) && trait_holds_in(tcx, typing_env, ty, std_item(tcx, StdItem::Iterator)) != Some(true)
}

/// A map or a set, hashed or a B-tree, of a type parameter's keys, or a
/// std associated type's of one, `ty` itself: each key part a caller gives
/// the class of, and the class's fact, `Map`, `Set`, `TreeMap` or
/// `TreeSet` (ADRs 0466, 0404): the key's own, or of a key that's a tuple
/// or an array, each part's, whose classes `$keyClassOf` and
/// `$arrayKeyClassOf` compose (`key_class_parts`, #1346, #1371).
pub(crate) fn map_of_param<'tcx>(tcx: TyCtxt<'tcx>, ty: Ty<'tcx>) -> Vec<(Ty<'tcx>, TypeFact)> {
    let ty::Adt(adt, args) = ty.kind() else {
        return Vec::new();
    };
    let is = |item| is_std_def(tcx, adt.did(), item);
    let fact = match () {
        _ if is(StdItem::HashMap) => TypeFact::Map,
        _ if is(StdItem::HashSet) => TypeFact::Set,
        _ if is(StdItem::BTreeMap) => TypeFact::TreeMap,
        _ if is(StdItem::BTreeSet) => TypeFact::TreeSet,
        _ => return Vec::new(),
    };
    let Some(key) = args.types().next() else {
        return Vec::new();
    };
    let mut given = Vec::new();
    let mut each = vec![class_key(key)];
    while let Some(key) = each.pop() {
        if known_by_bounds(key) {
            given.push((key, fact));
        } else if let Some(parts) = key_class_parts(tcx, key, fact.map_kind().is_some_and(|(_, sorted)| sorted)) {
            // An array's item is one part, of however many: one an item, an
            // array of half a billion bytes, `HashMap<[u8; 536870907], ()>`,
            // held 8.6 GB of the compiler's memory (#1368, #1371). A part of
            // no type parameter's gives nothing.
            each.extend(parts.types().iter().rev().map(|&part| class_key(part)));
        }
    }
    given
}

/// Whether `key` is built of a type parameter, or a std associated type of
/// one, a part of it a caller may give the class of.
pub(crate) fn mentions_param(key: Ty<'_>) -> bool {
    (key.walk()).any(|part| part.as_type().is_some_and(known_by_bounds))
}

/// The parts of a key whose class is its parts' classes composed, as std's
/// derived `Hash`, `PartialEq` and `Ord` of a tuple, and std's of an array,
/// a slice's, ask each part's in turn (#1346): a tuple's, each part its
/// own class, `$keyClassOf`; an array's, its item's class for every item,
/// `$arrayKeyClassOf`, of whatever length, one class however many items
/// (#1371); and a struct's whose `Hash` and `PartialEq`, or a B-tree's
/// `Ord`, are derived, its fields' in their order, as a tuple's (#1360).
pub(crate) enum KeyParts<'tcx> {
    Tuple(Vec<Ty<'tcx>>),
    Array(Ty<'tcx>),
    /// A struct's fields its derives ask, by their indices and types: each
    /// but a `PhantomData`, which hashes nothing and is always equal.
    Fields(Vec<usize>, Vec<Ty<'tcx>>),
}

impl<'tcx> KeyParts<'tcx> {
    /// The types whose classes make the key's: a tuple's parts, an
    /// array's item once, a struct's fields.
    pub(crate) fn types(&self) -> &[Ty<'tcx>] {
        match self {
            KeyParts::Tuple(parts) | KeyParts::Fields(_, parts) => parts,
            KeyParts::Array(item) => std::slice::from_ref(item),
        }
    }
}

/// A key's parts whose classes make its own, a tuple's, an array's, or a
/// struct's whose traits a map of `sorted` keys asks are derived: `None` of
/// another key.
pub(crate) fn key_class_parts<'tcx>(tcx: TyCtxt<'tcx>, key: Ty<'tcx>, sorted: bool) -> Option<KeyParts<'tcx>> {
    match key.kind() {
        ty::Tuple(parts) if !parts.is_empty() => Some(KeyParts::Tuple(parts.to_vec())),
        ty::Array(item, _) => Some(KeyParts::Array(*item)),
        ty::Adt(adt, args) if adt.is_struct() && derives_its_finding(tcx, adt.did(), sorted) => {
            let phantom = tcx.lang_items().phantom_data();
            let (indices, types) = (adt.non_enum_variant().fields.iter().enumerate())
                .map(|(i, field)| (i, field.ty(tcx, args).skip_normalization()))
                .filter(|(_, ty)| !matches!(ty.kind(), ty::Adt(of, _) if Some(of.did()) == phantom))
                .unzip();
            Some(KeyParts::Fields(indices, types))
        }
        _ => None,
    }
}

/// Whether the struct `adt` derives what a map of its keys finds them by:
/// `Hash` and `PartialEq` of a hashed one, `Ord` of a B-tree. Each impl of
/// the trait for it derived, as `#[derive]` writes one (#1360).
fn derives_its_finding(tcx: TyCtxt<'_>, adt: DefId, sorted: bool) -> bool {
    let traits = match sorted {
        true => vec![tcx.get_diagnostic_item(sym::Ord)],
        false => vec![Some(std_item(tcx, StdItem::Hash)), tcx.lang_items().eq_trait()],
    };
    traits.into_iter().all(|tr| {
        let Some(tr) = tr else { return false };
        let simplified = rustc_middle::ty::fast_reject::SimplifiedType::Adt(adt);
        let impls = tcx.trait_impls_of(tr).non_blanket_impls().get(&simplified);
        impls.is_some_and(|impls| !impls.is_empty() && impls.iter().all(|&imp| tcx.is_automatically_derived(imp)))
    })
}

/// A map's or a set's key as its class is found: a `&K`'s is its `K`'s, a
/// shared reference being its value (ADR 0023), `HashSet<&T>`'s `T`'s.
pub(crate) fn class_key(key: Ty<'_>) -> Ty<'_> {
    match *key.kind() {
        ty::Ref(_, inner, rustc_ast::Mutability::Not) => class_key(inner),
        _ => key,
    }
}

/// The layout `def_id` asks of its type argument, its size or alignment, and
/// whether of a value's: `size_of`, `align_of`, `size_of_val` and
/// `align_of_val`. None of any other function.
pub(super) fn layout_query(tcx: TyCtxt<'_>, def_id: DefId) -> Option<(TypeFact, bool)> {
    let diagnostic = |name: &str| tcx.is_diagnostic_item(Symbol::intern(name), def_id);
    Some(match () {
        _ if diagnostic("mem_size_of") => (TypeFact::Size, false),
        _ if diagnostic("mem_size_of_val") => (TypeFact::Size, true),
        _ if diagnostic("mem_align_of") => (TypeFact::Align, false),
        // It has no diagnostic name.
        _ if is_std_path(tcx, def_id, StdPath::MemAlignOfValFn) => (TypeFact::Align, true),
        // Of a type alone too, std's `ConstSizeIntoIterator::size()`, private
        // to `flatten`'s module, which std specializes on arrays (ADR 0899).
        _ if tcx
            .trait_of_assoc(def_id)
            .is_some_and(|tr| tcx.item_name(tr).as_str() == "ConstSizeIntoIterator")
            && super::is_std_crate(tcx, def_id) =>
        {
            (TypeFact::ConstSize, false)
        }
        _ => return None,
    })
}

/// The facts `def_id` asks of its type argument: `size_of` and
/// `size_of_val` its size, `align_of` its alignment, `Layout::new` both,
/// `type_name` and `type_name_of_val` its name. None of any other function.
pub(crate) fn type_facts(tcx: TyCtxt<'_>, def_id: DefId) -> &'static [TypeFact] {
    if let Some((fact, _)) = layout_query(tcx, def_id) {
        return match fact {
            TypeFact::Align => &[TypeFact::Align],
            TypeFact::ConstSize => &[TypeFact::ConstSize],
            _ => &[TypeFact::Size],
        };
    }
    match std_path_item(tcx, def_id) {
        Some(StdPath::AnyTypeNameFn | StdPath::AnyTypeNameOfValFn) => return &[TypeFact::Name],
        Some(StdPath::TypeIdOf) => return &[TypeFact::Id],
        Some(StdPath::MemNeedsDropFn) => return &[TypeFact::NeedsDrop],
        // Its size and its alignment (ADR 0417).
        Some(StdPath::LayoutNew) => return &[TypeFact::Size, TypeFact::Align],
        // An address asks the pointee's size, an item's stride; a dangling
        // pointer its alignment (ADR 0562).
        Some(
            StdPath::PtrWithExposedProvenanceFn
            | StdPath::PtrWithExposedProvenanceMutFn
            | StdPath::PtrWithoutProvenanceFn
            | StdPath::PtrWithoutProvenanceMutFn,
        ) => return &[TypeFact::Size],
        Some(StdPath::PtrDanglingFn | StdPath::PtrDanglingMutFn | StdPath::NonNullDangling) => {
            return &[TypeFact::Size, TypeFact::Align];
        }
        _ => {}
    }
    if let Some(facts) = crate::pointers::address_facts(tcx, def_id) {
        return facts;
    }
    // `x.type_id()`, and a downcast's type, its last type argument (ADR 0331).
    let any = tcx.get_diagnostic_item(Symbol::intern("Any"));
    let name = tcx.item_name(def_id);
    if tcx.trait_of_assoc(def_id) == any && name.as_str() == "type_id" {
        return &[TypeFact::Id];
    }
    let Some(owner) = tcx.inherent_impl_of_assoc(def_id) else {
        return &[];
    };
    let owner = tcx.type_of(owner).instantiate_identity().skip_normalization();
    let of_any = owner.walk().any(|part| {
        part.as_type().is_some_and(|t| {
            matches!(t.kind(), ty::Dynamic(traits, ..)
            if traits.principal_def_id().is_some() && traits.principal_def_id() == any)
        })
    });
    match of_any && matches!(name.as_str(), "is" | "downcast_ref" | "downcast_mut" | "downcast") {
        true => &[TypeFact::Id],
        false => &[],
    }
}
