//! Projects: a named plan with its unit, saved as one JSON file each. Starter layouts and
//! the room list (CSV) live here too.

use crate::plan::{area, perimeter, Item, Opening, OpeningKind, Plan, Pt, Room, Unit};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub unit: Unit,
    pub plan: Plan,
    pub created_ms: i64,
    pub updated_ms: i64,
    pub version: u32,
}

impl Default for Project {
    fn default() -> Self {
        Project { id: String::new(), name: "My home".into(), unit: Unit::Metric, plan: Plan::default(), created_ms: 0, updated_ms: 0, version: 1 }
    }
}

/// What the projects list shows.
#[derive(Clone, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    pub id: String,
    pub name: String,
    pub unit: Unit,
    pub area: f64,
    pub rooms: usize,
    pub items: usize,
    pub updated_ms: i64,
    /// The plan itself, so the list can draw a thumbnail.
    pub plan: Plan,
}

pub fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub fn new(dir: PathBuf) -> Store {
        let _ = std::fs::create_dir_all(&dir);
        Store { dir }
    }

    fn path(&self, id: &str) -> Option<PathBuf> {
        safe_id(id).then(|| self.dir.join(format!("{id}.json")))
    }

    pub fn load(&self, id: &str) -> Option<Project> {
        let s = std::fs::read_to_string(self.path(id)?).ok()?;
        let mut p: Project = serde_json::from_str(&s).ok()?;
        p.id = id.into();
        p.plan = p.plan.cleaned();
        Some(p)
    }

    pub fn save(&self, p: &Project) -> std::io::Result<()> {
        let path = self.path(&p.id).ok_or_else(|| std::io::Error::other("bad project id"))?;
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec(p)?)?;
        std::fs::rename(&tmp, &path)
    }

    pub fn delete(&self, id: &str) -> std::io::Result<()> {
        match self.path(id) {
            Some(p) => std::fs::remove_file(p),
            None => Ok(()),
        }
    }

    pub fn list(&self) -> Vec<Meta> {
        let mut out: Vec<Meta> = std::fs::read_dir(&self.dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().into_owned();
                let id = name.strip_suffix(".json")?;
                let p = self.load(id)?;
                Some(Meta {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    unit: p.unit,
                    area: p.plan.total_area() / 10_000.0,
                    rooms: p.plan.rooms.len(),
                    items: p.plan.items.len(),
                    updated_ms: p.updated_ms,
                    plan: p.plan,
                })
            })
            .collect();
        out.sort_by(|a, b| b.updated_ms.cmp(&a.updated_ms));
        out
    }
}

// ---- Starter layouts -------------------------------------------------------------------

fn rect(x: f64, y: f64, w: f64, h: f64) -> Vec<Pt> {
    vec![Pt::new(x, y), Pt::new(x + w, y), Pt::new(x + w, y + h), Pt::new(x, y + h)]
}

fn room(id: &str, name: &str, pts: Vec<Pt>, floor: &str) -> Room {
    Room { id: id.into(), name: name.into(), pts, floor: floor.into() }
}

fn door(id: &str, room: &str, edge: usize, at: f64, width: f64) -> Opening {
    Opening { id: id.into(), kind: OpeningKind::Door, room: room.into(), edge, at, width, out: false, flip: false }
}

fn window(id: &str, room: &str, edge: usize, at: f64, width: f64) -> Opening {
    Opening { id: id.into(), kind: OpeningKind::Window, room: room.into(), edge, at, width, out: false, flip: false }
}

fn item(id: &str, kind: &str, x: f64, y: f64, w: f64, d: f64, rot: f64) -> Item {
    Item { id: id.into(), kind: kind.into(), label: String::new(), x, y, w, d, rot, color: String::new() }
}

/// A new plan to start from: "blank", "room", "studio" or "flat".
pub fn starter(kind: &str) -> Plan {
    let mut p = Plan::default();
    match kind {
        "room" => {
            p.rooms.push(room("r1", "Living room", rect(0.0, 0.0, 450.0, 380.0), "oak"));
            p.openings.push(door("o1", "r1", 3, 300.0, 90.0));
            p.openings.push(window("o2", "r1", 0, 225.0, 160.0));
        }
        "studio" => {
            p.rooms.push(room("r1", "Living & sleeping", rect(0.0, 0.0, 520.0, 440.0), "oak"));
            p.rooms.push(room("r2", "Kitchen", rect(520.0, 0.0, 260.0, 260.0), "tile"));
            p.rooms.push(room("r3", "Bathroom", rect(520.0, 260.0, 260.0, 180.0), "tile"));
            p.openings.push(window("o1", "r1", 0, 260.0, 180.0));
            p.openings.push(door("o2", "r1", 1, 330.0, 80.0));
            p.openings.push(Opening { kind: OpeningKind::Gap, ..door("o3", "r1", 1, 120.0, 120.0) });
            p.openings.push(door("o4", "r1", 2, 420.0, 90.0));
            p.items.push(item("i1", "sofa2", 170.0, 380.0, 160.0, 88.0, 180.0));
            p.items.push(item("i2", "bed_double", 420.0, 120.0, 160.0, 200.0, 0.0));
            p.items.push(item("i3", "coffee_table", 170.0, 280.0, 100.0, 55.0, 0.0));
            p.items.push(item("i4", "counter", 650.0, 30.0, 240.0, 60.0, 0.0));
            p.items.push(item("i5", "bathtub", 670.0, 400.0, 170.0, 75.0, 0.0));
            p.items.push(item("i6", "toilet", 560.0, 300.0, 40.0, 65.0, 0.0));
        }
        "flat" => {
            p.rooms.push(room("r1", "Living", rect(0.0, 0.0, 460.0, 440.0), "oak"));
            p.rooms.push(room("r2", "Kitchen", rect(460.0, 0.0, 380.0, 300.0), "tile"));
            p.rooms.push(room("r3", "Bath", rect(460.0, 300.0, 380.0, 140.0), "tile"));
            p.rooms.push(room("r4", "Bedroom", rect(0.0, 440.0, 420.0, 400.0), "oak"));
            p.rooms.push(room("r5", "Study", rect(420.0, 440.0, 420.0, 400.0), "walnut"));
            // windows on the outside walls
            p.openings.push(window("w1", "r1", 3, 220.0, 160.0));
            p.openings.push(window("w2", "r2", 0, 190.0, 140.0));
            p.openings.push(window("w3", "r4", 3, 200.0, 160.0));
            p.openings.push(window("w4", "r5", 2, 210.0, 140.0));
            // doors between rooms
            p.openings.push(door("d1", "r1", 1, 330.0, 90.0));
            p.openings.push(door("d2", "r3", 3, 70.0, 80.0));
            p.openings.push(door("d3", "r4", 0, 340.0, 85.0));
            p.openings.push(door("d4", "r5", 0, 80.0, 85.0));
            p.openings.push(door("d5", "r1", 0, 90.0, 95.0));
            // living
            p.items.push(item("i1", "sofa3", 230.0, 380.0, 210.0, 90.0, 180.0));
            p.items.push(item("i2", "coffee_table", 230.0, 270.0, 110.0, 60.0, 0.0));
            p.items.push(item("i3", "rug", 230.0, 280.0, 200.0, 140.0, 0.0));
            p.items.push(item("i4", "tv_unit", 230.0, 30.0, 180.0, 40.0, 0.0));
            p.items.push(item("i5", "armchair", 400.0, 230.0, 80.0, 80.0, 270.0));
            p.items.push(item("i6", "plant", 40.0, 40.0, 40.0, 40.0, 0.0));
            // kitchen
            p.items.push(item("i7", "counter", 620.0, 30.0, 300.0, 60.0, 0.0));
            p.items.push(item("i8", "fridge", 805.0, 40.0, 70.0, 70.0, 0.0));
            p.items.push(item("i9", "dining4", 650.0, 190.0, 140.0, 80.0, 0.0));
            // bath
            p.items.push(item("i10", "bathtub", 750.0, 400.0, 170.0, 75.0, 0.0));
            p.items.push(item("i11", "toilet", 560.0, 335.0, 40.0, 65.0, 0.0));
            p.items.push(item("i12", "basin", 630.0, 325.0, 60.0, 45.0, 0.0));
            // bedroom
            p.items.push(item("i13", "bed_double", 210.0, 720.0, 160.0, 200.0, 180.0));
            p.items.push(item("i14", "nightstand", 105.0, 800.0, 45.0, 40.0, 180.0));
            p.items.push(item("i15", "nightstand", 315.0, 800.0, 45.0, 40.0, 180.0));
            p.items.push(item("i16", "wardrobe", 130.0, 480.0, 200.0, 60.0, 0.0));
            // study
            p.items.push(item("i17", "desk", 630.0, 800.0, 140.0, 70.0, 180.0));
            p.items.push(item("i18", "office_chair", 630.0, 740.0, 60.0, 60.0, 180.0));
            p.items.push(item("i19", "bookshelf", 800.0, 600.0, 90.0, 30.0, 90.0));
        }
        _ => {}
    }
    p
}

// ---- Units and the room list --------------------------------------------------------------

pub fn fmt_area(cm2: f64, unit: Unit) -> String {
    match unit {
        Unit::Metric => format!("{:.1} m²", cm2 / 10_000.0),
        Unit::Imperial => format!("{:.0} ft²", cm2 / 929.0304),
    }
}

pub fn fmt_len(cm: f64, unit: Unit) -> String {
    match unit {
        Unit::Metric => format!("{:.2} m", cm / 100.0),
        Unit::Imperial => {
            let inches = (cm / 2.54).round() as i64;
            format!("{}′{}″", inches / 12, inches % 12)
        }
    }
}

fn csv_field(s: &str) -> String {
    // quote, and neutralise spreadsheet formulas
    let s = if s.starts_with(['=', '+', '-', '@']) { format!("'{s}") } else { s.to_string() };
    format!("\"{}\"", s.replace('"', "\"\""))
}

pub fn room_list_csv(p: &Project) -> String {
    let (a_unit, l_unit) = match p.unit {
        Unit::Metric => ("m²", "m"),
        Unit::Imperial => ("ft²", "ft"),
    };
    let a = |cm2: f64| match p.unit {
        Unit::Metric => format!("{:.2}", cm2 / 10_000.0),
        Unit::Imperial => format!("{:.1}", cm2 / 929.0304),
    };
    let l = |cm: f64| match p.unit {
        Unit::Metric => format!("{:.2}", cm / 100.0),
        Unit::Imperial => format!("{:.2}", cm / 30.48),
    };
    let mut out = format!("Room,Area ({a_unit}),Perimeter ({l_unit}),Floor\n");
    for r in &p.plan.rooms {
        out.push_str(&format!("{},{},{},{}\n", csv_field(&r.name), a(area(&r.pts)), l(perimeter(&r.pts)), csv_field(&r.floor)));
    }
    out.push_str(&format!("{},{},,\n", csv_field("Total"), a(p.plan.total_area())));
    out
}

pub fn exists(path: &Path) -> bool {
    path.exists()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starters_are_clean_and_sized() {
        for k in ["blank", "room", "studio", "flat"] {
            let p = starter(k);
            assert_eq!(p.clone().cleaned(), p, "{k} should survive cleaning unchanged");
        }
        let f = starter("flat");
        assert_eq!(f.rooms.len(), 5);
        assert!((f.total_area() / 10_000.0 - 70.56).abs() < 0.01);
        // every item stands inside a room
        for it in &f.items {
            assert!(f.room_of(it).is_some(), "{} is outside every room", it.kind);
        }
    }

    #[test]
    fn units() {
        assert_eq!(fmt_area(184_000.0, Unit::Metric), "18.4 m²");
        assert_eq!(fmt_area(184_000.0, Unit::Imperial), "198 ft²");
        assert_eq!(fmt_len(210.0, Unit::Metric), "2.10 m");
        assert_eq!(fmt_len(210.0, Unit::Imperial), "6′11″");
    }

    #[test]
    fn room_list() {
        let p = Project { name: "Flat".into(), plan: starter("room"), ..Default::default() };
        let csv = room_list_csv(&p);
        assert_eq!(csv, "Room,Area (m²),Perimeter (m),Floor\n\"Living room\",17.10,16.60,\"oak\"\n\"Total\",17.10,,\n");
        let mut q = p.clone();
        q.plan.rooms[0].name = "=HYPERLINK(1)".into();
        assert!(room_list_csv(&q).contains("\"'=HYPERLINK(1)\""));
    }

    #[test]
    fn store_round_trip() {
        let dir = std::env::temp_dir().join(format!("rw-test-{}", std::process::id()));
        let s = Store::new(dir.clone());
        let p = Project { id: "p1".into(), name: "Flat 4B".into(), plan: starter("flat"), updated_ms: 5, ..Default::default() };
        s.save(&p).unwrap();
        assert_eq!(s.load("p1").unwrap(), p);
        assert!(s.load("../etc").is_none());
        let l = s.list();
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].rooms, 5);
        s.delete("p1").unwrap();
        assert!(s.list().is_empty());
        std::fs::remove_dir_all(dir).ok();
    }
}
