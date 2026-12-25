// The 3D view: a cut-away "doll's house" drawing of the plan (low walls, so you see into
// every room), turned to any angle. Furniture is built from simple shaded blocks.

import { kindOf, FLOORS, WALLS } from "./catalog";
import { edge, itemCorners, openingGeom, type Item, type Plan, type Pt } from "./geom";

const WALL_H = 110;
const PITCH = (34 * Math.PI) / 180;

interface Face {
  pts: [number, number, number][]; // world x, y, z
  color: string;
  shade: number;
  depth: number;
  stroke?: string;
}

function shadeHex(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}

/** Boxes that make up a piece, in its local coordinates (x across, y back→front, z up). */
function blocks(it: Item): [number, number, number, number, number, number, string][] {
  const k = kindOf(it.kind);
  const c = it.color || k.color;
  const w = it.w;
  const d = it.d;
  const W = -w / 2;
  const D = -d / 2;
  const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, col = c) => [x0, y0, x1, y1, z0, z1, col] as [number, number, number, number, number, number, string];
  switch (it.kind) {
    case "sofa3":
    case "sofa2":
    case "armchair": {
      const arm = Math.min(18, w * 0.12);
      return [box(W, D, -W, -D, 0, 42), box(W, D, -W, D + Math.min(22, d * 0.25), 42, 80), box(W, D, W + arm, -D, 42, 62), box(-W - arm, D, -W, -D, 42, 62)];
    }
    case "corner_sofa":
      return [box(W, D, -W, D + 90, 0, 42), box(W, D, W + 90, -D, 0, 42), box(W, D, -W, D + 22, 42, 80), box(W, D, W + 22, -D, 42, 80)];
    case "bed_double":
    case "bed_king":
    case "bed_single":
      return [box(W, D, -W, -D, 0, 48, "#f3f3f6"), box(W, D, -W, D + 8, 0, 95, "#cfc6b8"), box(W + 6, D + 12, -W - 6, D + 40, 48, 58, "#ffffff"), box(W, D + d * 0.34, -W, -D, 48, 52, "#c9d6ee")];
    case "coffee_table":
    case "side_table":
    case "dining4":
    case "dining6":
    case "desk":
    case "island": {
      const h = k.h;
      const legs = [box(W + 3, D + 3, W + 7, D + 7, 0, h - 4), box(-W - 7, D + 3, -W - 3, D + 7, 0, h - 4), box(W + 3, -D - 7, W + 7, -D - 3, 0, h - 4), box(-W - 7, -D - 7, -W - 3, -D - 3, 0, h - 4)];
      const top = it.kind.startsWith("dining") || it.kind === "island" ? box(W + 6, D + 6, -W - 6, -D - 6, h - 4, h) : box(W, D, -W, -D, h - 4, h);
      return it.kind === "island" ? [box(W, D, -W, -D, 0, h)] : [...legs, top];
    }
    case "round_table":
      return [box(-6, -6, 6, 6, 0, 71), box(W, D, -W, -D, 71, 75)];
    case "tv_unit":
      return [box(W, D, -W, -D, 0, 50), box(W * 0.62, D + 2, -W * 0.62, D + 6, 50, 112, "#1d2433")];
    case "plant":
      return [box(W * 0.5, D * 0.5, -W * 0.5, -D * 0.5, 0, 34, "#d9cbb4"), box(W, D, -W, -D, 34, 90, "#5f9e6e")];
    case "floor_lamp":
      return [box(-3, -3, 3, 3, 0, 140, "#7a8496"), box(W, D, -W, -D, 140, 165, "#f3e7c3")];
    case "rug":
      return [box(W, D, -W, -D, 0, 1)];
    case "toilet":
      return [box(W, D, -W, D + d * 0.3, 0, 78), box(W * 0.9, D + d * 0.25, -W * 0.9, -D, 0, 42)];
    default:
      return [box(W, D, -W, -D, 0, k.h)];
  }
}

export function renderIso(plan: Plan, yawDeg: number, width: number, height: number, onlyRoom: string | null = null): string {
  const rooms = onlyRoom ? plan.rooms.filter((r) => r.id === onlyRoom) : plan.rooms;
  if (!rooms.length) return `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"></svg>`;
  const pts = rooms.flatMap((r) => r.pts);
  const cx = (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2;
  const cy = (Math.min(...pts.map((p) => p.y)) + Math.max(...pts.map((p) => p.y))) / 2;
  const t = (yawDeg * Math.PI) / 180;
  const ct = Math.cos(t);
  const st = Math.sin(t);
  const rot = (x: number, y: number) => ({ x: (x - cx) * ct - (y - cy) * st, y: (x - cx) * st + (y - cy) * ct });
  const proj = (x: number, y: number, z: number) => {
    const r = rot(x, y);
    return { X: r.x, Y: r.y * Math.sin(PITCH) - z * Math.cos(PITCH), depth: r.y + z * 0.001 };
  };
  const faces: Face[] = [];
  const light = (nx: number, ny: number) => {
    // normal in world → turned; light from the viewer's upper left
    const r = { x: nx * ct - ny * st, y: nx * st + ny * ct };
    return 0.78 + 0.2 * (r.x * -0.45 + r.y * 0.89);
  };
  const facing = (nx: number, ny: number) => nx * st + ny * ct > 0.01; // faces toward the viewer
  const floorCol = (f: string) => FLOORS.find((x) => x[0] === f)?.[2] ?? "#e6e6e2";
  const wallCol = WALLS.find((x) => x[0] === plan.wallColor)?.[2] ?? "#eef0f4";

  // floors
  const floorFaces = rooms.map((r) => ({ pts: r.pts.map((p) => [p.x, p.y, 0] as [number, number, number]), color: floorCol(r.floor), shade: 1, depth: -1e9 }));

  // walls: each room edge once (shared edges are drawn by the first room), split at openings
  const seen = new Set<string>();
  const key = (a: Pt, b: Pt) => [a, b].map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).sort().join("|");
  const thick = plan.wall;
  for (const r of rooms) {
    for (let i = 0; i < r.pts.length; i++) {
      const e = edge(r, i);
      const k = key(e.a, e.b);
      if (seen.has(k)) continue;
      seen.add(k);
      // openings on this edge (from either room sharing it)
      const cuts: { s: number; e: number; kind: string }[] = [];
      for (const o of plan.openings) {
        const g = openingGeom(plan, o);
        if (!g) continue;
        if (key(g.edge.a, g.edge.b) !== k) continue;
        const along = (p: Pt) => (p.x - e.a.x) * e.u.x + (p.y - e.a.y) * e.u.y;
        const a1 = along(g.s);
        const a2 = along(g.e);
        cuts.push({ s: Math.min(a1, a2), e: Math.max(a1, a2), kind: o.kind });
      }
      cuts.sort((a, b) => a.s - b.s);
      const pieces: { s: number; e: number; z0: number; z1: number; glass?: boolean }[] = [];
      let pos = 0;
      for (const c of cuts) {
        if (c.s > pos) pieces.push({ s: pos, e: c.s, z0: 0, z1: WALL_H });
        if (c.kind === "window") {
          pieces.push({ s: c.s, e: c.e, z0: 0, z1: 85 });
          pieces.push({ s: c.s, e: c.e, z0: 85, z1: WALL_H, glass: true });
        }
        pos = Math.max(pos, c.e);
      }
      if (pos < e.len) pieces.push({ s: pos, e: e.len, z0: 0, z1: WALL_H });
      const n = e.inward;
      for (const p of pieces) {
        const A = { x: e.a.x + e.u.x * p.s, y: e.a.y + e.u.y * p.s };
        const B = { x: e.a.x + e.u.x * p.e, y: e.a.y + e.u.y * p.e };
        const off = thick / 2;
        const a1 = { x: A.x + n.x * off, y: A.y + n.y * off };
        const b1 = { x: B.x + n.x * off, y: B.y + n.y * off };
        const a2 = { x: A.x - n.x * off, y: A.y - n.y * off };
        const b2 = { x: B.x - n.x * off, y: B.y - n.y * off };
        const col = p.glass ? "#bcd3f2" : wallCol;
        for (const [q1, q2, nx, ny] of [
          [a1, b1, n.x, n.y],
          [a2, b2, -n.x, -n.y],
        ] as [Pt, Pt, number, number][]) {
          if (!facing(nx, ny)) continue;
          faces.push({ pts: [[q1.x, q1.y, p.z0], [q2.x, q2.y, p.z0], [q2.x, q2.y, p.z1], [q1.x, q1.y, p.z1]], color: col, shade: light(nx, ny), depth: 0 });
        }
        // ends of wall pieces (at openings)
        for (const [q1, q2, nx, ny] of [
          [a1, a2, -e.u.x, -e.u.y],
          [b2, b1, e.u.x, e.u.y],
        ] as [Pt, Pt, number, number][]) {
          if (!facing(nx, ny)) continue;
          faces.push({ pts: [[q1.x, q1.y, p.z0], [q2.x, q2.y, p.z0], [q2.x, q2.y, p.z1], [q1.x, q1.y, p.z1]], color: col, shade: light(nx, ny) * 0.92, depth: 0 });
        }
        if (!p.glass) faces.push({ pts: [[a1.x, a1.y, p.z1], [b1.x, b1.y, p.z1], [b2.x, b2.y, p.z1], [a2.x, a2.y, p.z1]], color: "#2b3242", shade: 1, depth: 0 });
      }
    }
  }

  // furniture
  const items = onlyRoom ? plan.items.filter((it) => rooms.some((r) => r.pts.length && containsPt(r.pts, it))) : plan.items;
  for (const it of items) {
    const tr = (it.rot * Math.PI) / 180;
    const c = Math.cos(tr);
    const s = Math.sin(tr);
    const W = (lx: number, ly: number) => ({ x: it.x + lx * c - ly * s, y: it.y + lx * s + ly * c });
    for (const [x0, y0, x1, y1, z0, z1, col] of blocks(it)) {
      const P = [W(x0, y0), W(x1, y0), W(x1, y1), W(x0, y1)];
      const sides: [Pt, Pt][] = [
        [P[0], P[1]],
        [P[1], P[2]],
        [P[2], P[3]],
        [P[3], P[0]],
      ];
      const mid = W((x0 + x1) / 2, (y0 + y1) / 2);
      for (const [p, q] of sides) {
        // outward normal of this side
        const ex = q.x - p.x;
        const ey = q.y - p.y;
        const len = Math.hypot(ex, ey) || 1;
        let nx = ey / len;
        let ny = -ex / len;
        const mx = (p.x + q.x) / 2 - mid.x;
        const my = (p.y + q.y) / 2 - mid.y;
        if (nx * mx + ny * my < 0) {
          nx = -nx;
          ny = -ny;
        }
        if (!facing(nx, ny)) continue;
        faces.push({ pts: [[p.x, p.y, z0], [q.x, q.y, z0], [q.x, q.y, z1], [p.x, p.y, z1]], color: col, shade: light(nx, ny) * 0.9, depth: 0, stroke: "rgba(29,36,51,0.18)" });
      }
      faces.push({ pts: P.map((p) => [p.x, p.y, z1] as [number, number, number]), color: col, shade: 1.03, depth: 0, stroke: "rgba(29,36,51,0.18)" });
    }
  }

  // depth: the centre of each face (further back drawn first); tops lift slightly
  for (const f of faces) {
    let d = 0;
    for (const [x, y, z] of f.pts) d += proj(x, y, z).depth + z * 0.35;
    f.depth = d / f.pts.length;
  }
  faces.sort((a, b) => a.depth - b.depth);

  // fit to the box
  const all = [...floorFaces, ...faces].flatMap((f) => f.pts.map(([x, y, z]) => proj(x, y, z)));
  const minX = Math.min(...all.map((p) => p.X));
  const maxX = Math.max(...all.map((p) => p.X));
  const minY = Math.min(...all.map((p) => p.Y));
  const maxY = Math.max(...all.map((p) => p.Y));
  const pad = 16;
  const s = Math.min((width - 2 * pad) / (maxX - minX || 1), (height - 2 * pad) / (maxY - minY || 1));
  const ox = (width - (maxX - minX) * s) / 2 - minX * s;
  const oy = (height - (maxY - minY) * s) / 2 - minY * s;
  const path = (f: Face) =>
    f.pts
      .map(([x, y, z], i) => {
        const p = proj(x, y, z);
        return `${i ? "L" : "M"}${(ox + p.X * s).toFixed(1)} ${(oy + p.Y * s).toFixed(1)}`;
      })
      .join(" ") + " Z";
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`;
  for (const f of floorFaces) svg += `<path d="${path(f)}" fill="${f.color}" stroke="rgba(29,36,51,0.25)" stroke-width="0.8"/>`;
  // floor boards / tiles hint
  for (const f of faces) svg += `<path d="${path(f)}" fill="${shadeHex(f.color.startsWith("#") ? f.color : "#cccccc", f.shade)}" stroke="${f.stroke ?? "rgba(29,36,51,0.22)"}" stroke-width="0.7" stroke-linejoin="round"/>`;
  return svg + "</svg>";
}

function containsPt(pts: Pt[], it: Item): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > it.y !== b.y > it.y && it.x < ((b.x - a.x) * (it.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export { itemCorners };
