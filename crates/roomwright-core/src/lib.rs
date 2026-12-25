//! Roomwright's engine: plans (rooms as polygons, doors and windows on their edges,
//! furniture), areas and lengths, starter layouts, the room list and a PDF to scale.

pub mod pdf;
pub mod plan;
pub mod project;

pub use plan::{area, centroid, contains, perimeter, Item, Opening, OpeningKind, Plan, Pt, Room, Unit};
pub use project::{fmt_area, fmt_len, room_list_csv, safe_id, starter, Meta, Project, Store};
