// Plan types (mirror the Rust side) and the geometry the screens need.

export interface Pt {
  x: number;
  y: number;
}
export type OpeningKind = "door" | "window" | "gap";
export interface Room {
  id: string;
  name: string;
  pts: Pt[];
  floor: string;
}
export interface Opening {
  id: string;
  kind: OpeningKind;
  room: string;
  edge: number;
  at: number;
  width: number;
  out: boolean;
  flip: boolean;
}
export interface Item {
  id: string;
  kind: string;
  label: string;
  x: number;
  y: number;
  w: number;
  d: number;
  rot: number;
  color: string;
}
export interface Plan {
  rooms: Room[];
  openings: Opening[];
  items: Item[];
  wall: number;
  wallColor: string;
}
export type Unit = "metric" | "imperial";
export interface Project {
  id: string;
  name: string;
  unit: Unit;
  plan: Plan;
  createdMs: number;
  updatedMs: number;
  version: number;
}
export interface Meta {
  id: string;
  name: string;
  unit: Unit;
  area: number;
  rooms: number;
  items: number;
  updatedMs: number;
  plan: Plan;
}

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function area(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a / 2);
}

export function clockwise(pts: Pt[]): boolean {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a > 0;
}

export function centroid(pts: Pt[]): Pt {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const cr = p.x * q.y - q.x * p.y;
    a += cr;
    cx += (p.x + q.x) * cr;
    cy += (p.y + q.y) * cr;
  }
  if (Math.abs(a) < 1e-9) {
    const n = pts.length || 1;
    return { x: pts.reduce((s, p) => s + p.x, 0) / n, y: pts.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function contains(pts: Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export interface Edge {
  a: Pt;
  b: Pt;
  len: number;
  u: Pt;
  inward: Pt;
}

export function edge(room: Room, i: number): Edge {
  const a = room.pts[i];
  const b = room.pts[(i + 1) % room.pts.length];
  const len = Math.max(1e-6, dist(a, b));
  const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
  const inward = clockwise(room.pts) ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
  return { a, b, len, u, inward };
}

/** Where an opening sits: its two ends, and for a door the hinge, leaf end and swing end. */
export function openingGeom(plan: Plan, o: Opening) {
  const room = plan.rooms.find((r) => r.id === o.room);
  if (!room || o.edge >= room.pts.length) return null;
  const e = edge(room, o.edge);
  const at = (t: number) => ({ x: e.a.x + e.u.x * t, y: e.a.y + e.u.y * t });
  const s = at(o.at - o.width / 2);
  const f = at(o.at + o.width / 2);
  const hinge = o.flip ? f : s;
  const other = o.flip ? s : f;
  const n = o.out ? { x: -e.inward.x, y: -e.inward.y } : e.inward;
  const leaf = { x: hinge.x + n.x * o.width, y: hinge.y + n.y * o.width };
  return { s, e: f, hinge, other, leaf, edge: e, room };
}

export function itemCorners(it: Item): Pt[] {
  const t = (it.rot * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const p = (dx: number, dy: number) => ({ x: it.x + dx * c - dy * s, y: it.y + dx * s + dy * c });
  return [p(-it.w / 2, -it.d / 2), p(it.w / 2, -it.d / 2), p(it.w / 2, it.d / 2), p(-it.w / 2, it.d / 2)];
}

/** The point in the item's own (unrotated) coordinates. */
export function toLocal(it: Item, p: Pt): Pt {
  const t = (-it.rot * Math.PI) / 180;
  const dx = p.x - it.x;
  const dy = p.y - it.y;
  return { x: dx * Math.cos(t) - dy * Math.sin(t), y: dx * Math.sin(t) + dy * Math.cos(t) };
}

export function inItem(it: Item, p: Pt, pad = 0): boolean {
  const l = toLocal(it, p);
  return Math.abs(l.x) <= it.w / 2 + pad && Math.abs(l.y) <= it.d / 2 + pad;
}

/** Distance from p to segment ab, and how far along it (0..len) the nearest point is. */
export function toSegment(p: Pt, a: Pt, b: Pt): { d: number; t: number; len: number } {
  const len = dist(a, b);
  if (len < 1e-9) return { d: dist(p, a), t: 0, len };
  const t = Math.max(0, Math.min(len, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / len));
  const q = { x: a.x + ((b.x - a.x) * t) / len, y: a.y + ((b.y - a.y) * t) / len };
  return { d: dist(p, q), t, len };
}

export function bounds(plan: Plan): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const pts: Pt[] = [...plan.rooms.flatMap((r) => r.pts), ...plan.items.flatMap(itemCorners)];
  if (!pts.length) return null;
  return {
    minX: Math.min(...pts.map((p) => p.x)),
    minY: Math.min(...pts.map((p) => p.y)),
    maxX: Math.max(...pts.map((p) => p.x)),
    maxY: Math.max(...pts.map((p) => p.y)),
  };
}

export const snap = (v: number, step: number) => Math.round(v / step) * step;

export function totalArea(plan: Plan): number {
  return plan.rooms.reduce((s, r) => s + area(r.pts), 0);
}

export function fmtArea(cm2: number, unit: Unit): string {
  return unit === "metric" ? `${(cm2 / 10000).toFixed(1)} m²` : `${Math.round(cm2 / 929.0304)} ft²`;
}

export function fmtLen(cm: number, unit: Unit, precise = false): string {
  if (unit === "metric") return precise || cm < 100 ? `${Math.round(cm)} cm` : `${(cm / 100).toFixed(2)} m`;
  const inches = Math.round(cm / 2.54);
  if (precise && inches < 36) return `${inches}″`;
  return `${Math.floor(inches / 12)}′${inches % 12}″`;
}

/** Size as shown on furniture: "210 × 90 cm" or "6′11″ × 2′11″". */
export function fmtSize(w: number, d: number, unit: Unit): string {
  return unit === "metric" ? `${Math.round(w)} × ${Math.round(d)} cm` : `${fmtLen(w, unit)} × ${fmtLen(d, unit)}`;
}

export function newId(prefix: string): string {
  return prefix + Math.random().toString(36).slice(2, 9);
}
