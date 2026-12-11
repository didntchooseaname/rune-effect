macro_rules! vocabulary {
    ($(#[$meta:meta])* $enum:ident { $($(#[$vmeta:meta])* $variant:ident = $name:literal,)* }) => {
        $(#[$meta])*
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
        #[repr(u16)]
        pub enum $enum { $($(#[$vmeta])* $variant,)* }

        impl $enum {
            pub const ALL: &'static [$enum] = &[$($enum::$variant,)*];

            pub fn name(self) -> &'static str {
                match self { $($enum::$variant => $name,)* }
            }

            pub fn from_id(id: u32) -> Option<Self> {
                Self::ALL.get(id as usize).copied()
            }

            pub fn from_name(name: &str) -> Option<Self> {
                match name { $($name => Some($enum::$variant),)* _ => None }
            }
        }
    };
}

mod calls;
mod events;
mod props;
mod tags;
#[cfg(test)]
mod tests;

pub use calls::Call;
pub use events::Event;
pub use props::Prop;
pub use tags::Tag;

/// The most events a vocabulary holds: a handler mask travels as two JavaScript numbers, `low`
/// for ids under 53 and `high` for the rest, each an integer exact up to 2^53.
pub const MAX_EVENTS: usize = 2 * WORD as usize;

/// Event ids one transport word carries.
const WORD: u32 = 53;

/// An element's handlers, one bit per event id.
pub type EventMask = u128;

/// An element's handler mask as the transport carries it: `low` sums `2 ** id` over its events
/// under 53, `high` sums `2 ** (id - 53)` over the rest.
pub fn mask_of(low: f64, high: f64) -> EventMask {
    fn word(n: f64) -> EventMask {
        if n.is_finite() && n >= 0.0 && n < 2f64.powi(WORD as i32) { n as u64 as EventMask } else { 0 }
    }
    word(low) | (word(high) << WORD)
}

pub mod answer {
    pub const HANDLED: u32 = 1;
    pub const PREVENTED: u32 = 2;
}

pub fn protocol_ts() -> String {
    fn table(out: &mut String, name: &str, doc: &str, names: impl Iterator<Item = &'static str>) {
        out.push_str(&format!("/** {doc} */\nexport const {name} = {{\n"));
        for (i, n) in names.enumerate() {
            out.push_str(&format!("  {n}: {i},\n"));
        }
        out.push_str("} as const\n\n");
    }
    let mut out = String::from(
        "// Generated from crates/rune-effect/src/protocol/: do not edit.\n\
         // Regenerate with `RUNE_EFFECT_BLESS=1 cargo test -p rune-effect protocol`.\n\n",
    );
    table(&mut out, "tags", "Element tags by id.", Tag::ALL.iter().map(|t| t.name()));
    table(&mut out, "props", "Element props by id.", Prop::ALL.iter().map(|p| p.name()));
    table(&mut out, "events", "Events by id (a handler mask adds `2 ** id` below 53 and `2 ** (id - 53)` to its high word from 53).", Event::ALL.iter().map(|e| e.name()));
    table(&mut out, "calls", "Host services by id, for `call`.", Call::ALL.iter().map(|c| c.name()));
    let live: Vec<String> = Prop::LIVE.iter().map(|p| (*p as u16).to_string()).collect();
    out.push_str(&format!("/** Props sent as live values. */\nexport const liveProps: ReadonlySet<number> = new Set([{}])\n\n", live.join(", ")));
    out.push_str(&format!(
        "/** Bits of a dispatch answer. */\nexport const answer = {{\n  handled: {},\n  prevented: {}\n}} as const\n\n\
         export type TagName = keyof typeof tags\nexport type PropName = keyof typeof props\nexport type EventName = keyof typeof events\nexport type CallName = keyof typeof calls\n",
        answer::HANDLED,
        answer::PREVENTED
    ));
    out
}
