//! The plan: rooms (polygons in centimetres), doors and windows sitting on room edges, and
//! furniture. Walls are the rooms' edges, drawn with the plan's wall thickness.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Debug, Default, Serialize, Deserialize)]
pub struct Pt {
    pub x: f64,
    pub y: f64,
}

impl Pt {
    pub fn new(x: f64, y: f64) -> Pt {
        Pt { x, y }
    }
    pub fn dist(self, o: Pt) -> f64 {
        ((self.x - o.x).powi(2) + (self.y - o.y).powi(2)).sqrt()
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    #[default]
    Metric,
    Imperial,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Room {
    pub id: String,
    pub name: String,
    pub pts: Vec<Pt>,
    pub floor: String,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OpeningKind {
    #[default]
    Door,
    Window,
    /// A gap in the wall with no door (an archway).
    Gap,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Opening {
    pub id: String,
    pub kind: OpeningKind,
    pub room: String,
    /// Edge `edge` of the room runs from pts[edge] to pts[edge + 1].
    pub edge: usize,
    /// Distance along the edge from its start to the opening's centre (cm).
    pub at: f64,
    pub width: f64,
    /// Door swings out of the room instead of in.
    pub out: bool,
    /// Hinge at the other end.
    pub flip: bool,
}

#[derive(Clone, PartialEq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Item {
    pub id: String,
    /// Catalogue key (sofa3, bed_double, ...); the screens know how to draw each.
    pub kind: String,
    pub label: String,
    /// Centre (cm), size (width along x, depth along y before rotation), rotation (deg).
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub d: f64,
    pub rot: f64,
    pub color: String,
}

impl Item {
    /// The four corners after rotation.
    pub fn corners(&self) -> [Pt; 4] {
        let (s, c) = self.rot.to_radians().sin_cos();
        let (hw, hd) = (self.w / 2.0, self.d / 2.0);
        let p = |dx: f64, dy: f64| Pt::new(self.x + dx * c - dy * s, self.y + dx * s + dy * c);
        [p(-hw, -hd), p(hw, -hd), p(hw, hd), p(-hw, hd)]
    }
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Plan {
    pub rooms: Vec<Room>,
    pub openings: Vec<Opening>,
    pub items: Vec<Item>,
    pub wall: f64,
    pub wall_color: String,
}

impl Default for Plan {
    fn default() -> Self {
        Plan { rooms: vec![], openings: vec![], items: vec![], wall: 12.0, wall_color: "cloud".into() }
    }
}

pub fn area(pts: &[Pt]) -> f64 {
    if pts.len() < 3 {
        return 0.0;
    }
    let mut a = 0.0;
    for i in 0..pts.len() {
        let (p, q) = (pts[i], pts[(i + 1) % pts.len()]);
        a += p.x * q.y - q.x * p.y;
    }
    (a / 2.0).abs()
}

pub fn perimeter(pts: &[Pt]) -> f64 {
    if pts.len() < 2 {
        return 0.0;
    }
    (0..pts.len()).map(|i| pts[i].dist(pts[(i + 1) % pts.len()])).sum()
}

/// Area-weighted centroid (falls back to the average of the corners).
pub fn centroid(pts: &[Pt]) -> Pt {
    let n = pts.len();
    if n == 0 {
        return Pt::default();
    }
    let (mut a, mut cx, mut cy) = (0.0, 0.0, 0.0);
    for i in 0..n {
        let (p, q) = (pts[i], pts[(i + 1) % n]);
        let cr = p.x * q.y - q.x * p.y;
        a += cr;
        cx += (p.x + q.x) * cr;
        cy += (p.y + q.y) * cr;
    }
    if a.abs() < 1e-9 {
        let sx: f64 = pts.iter().map(|p| p.x).sum();
        let sy: f64 = pts.iter().map(|p| p.y).sum();
        return Pt::new(sx / n as f64, sy / n as f64);
    }
    Pt::new(cx / (3.0 * a), cy / (3.0 * a))
}

pub fn contains(pts: &[Pt], p: Pt) -> bool {
    let mut inside = false;
    let n = pts.len();
    let mut j = n.wrapping_sub(1);
    for i in 0..n {
        let (a, b) = (pts[i], pts[j]);
        if (a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x {
            inside = !inside;
        }
        j = i;
    }
    inside
}

/// Whether the polygon's corners run clockwise on screen (y grows downwards).
pub fn clockwise(pts: &[Pt]) -> bool {
    let mut a = 0.0;
    for i in 0..pts.len() {
        let (p, q) = (pts[i], pts[(i + 1) % pts.len()]);
        a += p.x * q.y - q.x * p.y;
    }
    a > 0.0
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Bounds {
    pub min: Pt,
    pub max: Pt,
}

impl Bounds {
    pub fn w(&self) -> f64 {
        self.max.x - self.min.x
    }
    pub fn h(&self) -> f64 {
        self.max.y - self.min.y
    }
}

impl Plan {
    pub fn room(&self, id: &str) -> Option<&Room> {
        self.rooms.iter().find(|r| r.id == id)
    }

    pub fn total_area(&self) -> f64 {
        self.rooms.iter().map(|r| area(&r.pts)).sum()
    }

    pub fn bounds(&self) -> Option<Bounds> {
        let mut pts: Vec<Pt> = self.rooms.iter().flat_map(|r| r.pts.iter().copied()).collect();
        pts.extend(self.items.iter().flat_map(|i| i.corners()));
        let first = *pts.first()?;
        let mut b = Bounds { min: first, max: first };
        for p in pts {
            b.min.x = b.min.x.min(p.x);
            b.min.y = b.min.y.min(p.y);
            b.max.x = b.max.x.max(p.x);
            b.max.y = b.max.y.max(p.y);
        }
        Some(b)
    }

    /// The room an item stands in (by its centre).
    pub fn room_of(&self, item: &Item) -> Option<&Room> {
        self.rooms.iter().find(|r| contains(&r.pts, Pt::new(item.x, item.y)))
    }

    /// Keeps the plan within sensible limits so a damaged or hostile file can't break the
    /// screens: finite numbers, bounded sizes and counts, openings that point at real edges.
    pub fn cleaned(mut self) -> Plan {
        const LIM: f64 = 100_000.0;
        let ok = |v: f64| v.is_finite() && v.abs() <= LIM;
        let short = |s: &str, n: usize| s.chars().take(n).collect::<String>();
        self.wall = if self.wall.is_finite() { self.wall.clamp(5.0, 60.0) } else { 12.0 };
        self.wall_color = short(&self.wall_color, 24);
        self.rooms.truncate(200);
        for r in &mut self.rooms {
            r.id = short(&r.id, 40);
            r.name = short(r.name.trim(), 40);
            r.floor = short(&r.floor, 24);
            r.pts.retain(|p| ok(p.x) && ok(p.y));
            r.pts.truncate(64);
        }
        self.rooms.retain(|r| r.pts.len() >= 3 && !r.id.is_empty());
        let rooms = self.rooms.clone();
        self.openings.truncate(500);
        self.openings.retain(|o| {
            rooms.iter().any(|r| r.id == o.room && o.edge < r.pts.len()) && o.width.is_finite() && o.at.is_finite()
        });
        for o in &mut self.openings {
            let r = rooms.iter().find(|r| r.id == o.room).unwrap();
            let len = r.pts[o.edge].dist(r.pts[(o.edge + 1) % r.pts.len()]);
            o.width = o.width.clamp(30.0, len.max(30.0).min(600.0));
            o.at = o.at.clamp(o.width / 2.0, (len - o.width / 2.0).max(o.width / 2.0));
        }
        self.items.truncate(1000);
        self.items.retain(|i| ok(i.x) && ok(i.y) && i.w.is_finite() && i.d.is_finite() && i.rot.is_finite());
        for i in &mut self.items {
            i.kind = short(&i.kind, 32);
            i.label = short(i.label.trim(), 40);
            i.color = short(&i.color, 24);
            i.w = i.w.clamp(5.0, 2000.0);
            i.d = i.d.clamp(5.0, 2000.0);
            i.rot = i.rot.rem_euclid(360.0);
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, w: f64, h: f64) -> Vec<Pt> {
        vec![Pt::new(x, y), Pt::new(x + w, y), Pt::new(x + w, y + h), Pt::new(x, y + h)]
    }

    #[test]
    fn geometry() {
        let r = rect(0.0, 0.0, 400.0, 350.0);
        assert_eq!(area(&r), 140_000.0);
        assert_eq!(perimeter(&r), 1500.0);
        assert_eq!(centroid(&r), Pt::new(200.0, 175.0));
        assert!(contains(&r, Pt::new(10.0, 10.0)));
        assert!(!contains(&r, Pt::new(410.0, 10.0)));
        assert!(clockwise(&r));
        // an L-shaped room
        let l = vec![Pt::new(0.0, 0.0), Pt::new(400.0, 0.0), Pt::new(400.0, 200.0), Pt::new(200.0, 200.0), Pt::new(200.0, 400.0), Pt::new(0.0, 400.0)];
        assert_eq!(area(&l), 120_000.0);
        assert!(!contains(&l, Pt::new(300.0, 300.0)));
    }

    #[test]
    fn item_corners_rotate() {
        let it = Item { x: 100.0, y: 100.0, w: 200.0, d: 100.0, rot: 90.0, ..Default::default() };
        let c = it.corners();
        assert!((c[0].x - 150.0).abs() < 1e-9 && (c[0].y - 0.0).abs() < 1e-9);
    }

    #[test]
    fn cleaning_drops_broken_parts() {
        let mut p = Plan::default();
        p.rooms.push(Room { id: "a".into(), name: "  Living  ".into(), pts: rect(0.0, 0.0, 300.0, 300.0), floor: "oak".into() });
        p.rooms.push(Room { id: "b".into(), pts: vec![Pt::new(0.0, 0.0), Pt::new(f64::NAN, 1.0)], ..Default::default() });
        p.openings.push(Opening { id: "d".into(), room: "a".into(), edge: 0, at: 5.0, width: 90.0, ..Default::default() });
        p.openings.push(Opening { id: "x".into(), room: "a".into(), edge: 9, at: 5.0, width: 90.0, ..Default::default() });
        p.items.push(Item { id: "i".into(), w: 0.0, d: 99999.0, rot: -90.0, ..Default::default() });
        let c = p.cleaned();
        assert_eq!(c.rooms.len(), 1);
        assert_eq!(c.rooms[0].name, "Living");
        assert_eq!(c.openings.len(), 1);
        assert_eq!(c.openings[0].at, 45.0);
        assert_eq!((c.items[0].w, c.items[0].d, c.items[0].rot), (5.0, 2000.0, 270.0));
    }
}
