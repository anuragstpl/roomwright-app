// The furniture catalogue: each piece has a default size (cm), a height and colour for the
// 3D view, and a top-view drawing in its own coordinates (centred on 0,0, w across, d deep;
// the back of the piece is at -d/2, the side facing the room at +d/2).

export type Cat = "living" | "dining" | "bedroom" | "kitchen" | "bath" | "office" | "other";
export interface Kind {
  key: string;
  name: string;
  cat: Cat;
  w: number;
  d: number;
  h: number;
  color: string;
  draw: (w: number, d: number) => string;
}

export const CATS: [Cat, string][] = [
  ["living", "Living"],
  ["dining", "Dining"],
  ["bedroom", "Bedroom"],
  ["kitchen", "Kitchen"],
  ["bath", "Bath"],
  ["office", "Office"],
  ["other", "Other"],
];

const S = 'stroke="#7a8496" stroke-width="1.4" vector-effect="non-scaling-stroke"';
const F = "#ffffff";
const r = (x: number, y: number, w: number, h: number, rx = 0, fill = F, extra = "") =>
  `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" rx="${rx}" fill="${fill}" ${S} ${extra}/>`;
const c = (x: number, y: number, rad: number, fill = F) => `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${rad.toFixed(1)}" fill="${fill}" ${S}/>`;
const line = (x1: number, y1: number, x2: number, y2: number) => `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" ${S}/>`;

// building blocks
function sofa(w: number, d: number, seats: number): string {
  const back = Math.min(22, d * 0.24);
  const arm = Math.min(18, w * 0.09);
  let out = r(-w / 2, -d / 2, w, d, 8) + r(-w / 2, -d / 2, w, back, 6, "#f1f2f5");
  out += r(-w / 2, -d / 2, arm, d, 6, "#f1f2f5") + r(w / 2 - arm, -d / 2, arm, d, 6, "#f1f2f5");
  const sw = (w - 2 * arm) / seats;
  for (let i = 0; i < seats; i++) out += r(-w / 2 + arm + i * sw + 2, -d / 2 + back + 2, sw - 4, d - back - 6, 5);
  return out;
}
function bed(w: number, d: number, pillows: number): string {
  let out = r(-w / 2, -d / 2, w, d, 4) + r(-w / 2, -d / 2, w, 8, 2, "#e7e9ee");
  const pw = (w - 10 - (pillows - 1) * 6) / pillows;
  for (let i = 0; i < pillows; i++) out += r(-w / 2 + 5 + i * (pw + 6), -d / 2 + 12, pw, Math.min(30, d * 0.16), 6, "#f6f7f9");
  out += line(-w / 2, -d / 2 + d * 0.32, w / 2, -d / 2 + d * 0.32);
  return out;
}
function tableWithChairs(w: number, d: number, perSide: number, ends: boolean): string {
  let out = "";
  const ch = 38;
  const sp = w / perSide;
  for (let i = 0; i < perSide; i++) {
    const x = -w / 2 + sp * (i + 0.5) - ch / 2;
    out += r(x, -d / 2 - 22, ch, 34, 6) + r(x, d / 2 - 12, ch, 34, 6);
  }
  if (ends) out += r(-w / 2 - 22, -ch / 2, 34, ch, 6) + r(w / 2 - 12, -ch / 2, 34, ch, 6);
  return out + r(-w / 2 + 6, -d / 2 + 6, w - 12, d - 12, 4);
}

const K = (key: string, name: string, cat: Cat, w: number, d: number, h: number, color: string, draw: (w: number, d: number) => string): Kind => ({ key, name, cat, w, d, h, color, draw });

export const KINDS: Kind[] = [
  // living
  K("sofa3", "Sofa, 3-seat", "living", 210, 90, 80, "#5b7fe8", (w, d) => sofa(w, d, 3)),
  K("sofa2", "Sofa, 2-seat", "living", 160, 88, 80, "#5b7fe8", (w, d) => sofa(w, d, 2)),
  K("corner_sofa", "Corner sofa", "living", 260, 170, 80, "#5b7fe8", (w, d) =>
    `<path d="M${-w / 2} ${-d / 2} H${w / 2} V${-d / 2 + 90} H${-w / 2 + 90} V${d / 2} H${-w / 2} Z" fill="${F}" ${S} stroke-linejoin="round"/>` +
    `<path d="M${-w / 2} ${-d / 2} H${w / 2} V${-d / 2 + 22} H${-w / 2 + 22} V${d / 2} H${-w / 2} Z" fill="#f1f2f5" ${S}/>`),
  K("armchair", "Armchair", "living", 80, 80, 80, "#8aa2ec", (w, d) => r(-w / 2, -d / 2, w, d, 10) + r(-w / 2, -d / 2, w, d * 0.26, 8, "#f1f2f5") + r(-w / 2, -d / 2, w * 0.16, d, 6, "#f1f2f5") + r(w / 2 - w * 0.16, -d / 2, w * 0.16, d, 6, "#f1f2f5")),
  K("coffee_table", "Coffee table", "living", 110, 60, 42, "#f2f2ee", (w, d) => r(-w / 2, -d / 2, w, d, 6)),
  K("side_table", "Side table", "living", 45, 45, 55, "#e8dcc8", (w, d) => r(-w / 2, -d / 2, w, d, 4)),
  K("tv_unit", "TV unit", "living", 180, 40, 50, "#f3f3f0", (w, d) => r(-w / 2, -d / 2, w, d, 2) + r(-w * 0.32, -d / 2 + 2, w * 0.64, 4, 1, "#1d2433")),
  K("bookshelf", "Bookshelf", "living", 90, 30, 180, "#e8d8bc", (w, d) => r(-w / 2, -d / 2, w, d, 1) + line(-w / 6, -d / 2, -w / 6, d / 2) + line(w / 6, -d / 2, w / 6, d / 2)),
  K("rug", "Rug", "living", 200, 140, 1, "#d9dfe9", (w, d) => `<rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" fill="#eef1f6" stroke="#b9c1ce" stroke-width="1.2" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"/>`),
  K("floor_lamp", "Floor lamp", "living", 40, 40, 160, "#f0e6c8", (w) => c(0, 0, w / 2) + c(0, 0, w / 5, "#f3e7c3")),
  K("plant", "Plant", "living", 40, 40, 90, "#5f9e6e", (w) => c(0, 0, w / 2, "#e3eedf") + c(-w / 8, -w / 10, w / 4, "#bcd8b6") + c(w / 7, w / 9, w / 5, "#a6cc9f")),
  // dining
  K("dining4", "Dining for 4", "dining", 140, 80, 75, "#e8d8bc", (w, d) => tableWithChairs(w, d, 2, false)),
  K("dining6", "Dining for 6", "dining", 180, 90, 75, "#e8d8bc", (w, d) => tableWithChairs(w, d, 2, true)),
  K("round_table", "Round table", "dining", 100, 100, 75, "#e8d8bc", (w) => c(0, -w / 2 - 6, 17) + c(0, w / 2 + 6, 17) + c(-w / 2 - 6, 0, 17) + c(w / 2 + 6, 0, 17) + c(0, 0, w / 2)),
  K("chair", "Chair", "dining", 45, 50, 85, "#e8d8bc", (w, d) => r(-w / 2, -d / 2, w, d, 6) + r(-w / 2, -d / 2, w, d * 0.2, 4, "#f1f2f5")),
  K("bar_stool", "Bar stool", "dining", 40, 40, 75, "#cfd4dc", (w) => c(0, 0, w / 2)),
  // bedroom
  K("bed_double", "Double bed", "bedroom", 160, 200, 50, "#f3f3f6", (w, d) => bed(w, d, 2)),
  K("bed_king", "King bed", "bedroom", 180, 200, 50, "#f3f3f6", (w, d) => bed(w, d, 2)),
  K("bed_single", "Single bed", "bedroom", 90, 200, 50, "#f3f3f6", (w, d) => bed(w, d, 1)),
  K("wardrobe", "Wardrobe", "bedroom", 120, 60, 210, "#e8e2d6", (w, d) => r(-w / 2, -d / 2, w, d, 1) + line(0, -d / 2, 0, d / 2) + line(-w / 2, d / 2 - 2, w / 2, d / 2 - 2)),
  K("dresser", "Chest of drawers", "bedroom", 100, 50, 85, "#e8e2d6", (w, d) => r(-w / 2, -d / 2, w, d, 1) + line(-w / 2, d / 2 - 3, w / 2, d / 2 - 3)),
  K("nightstand", "Bedside table", "bedroom", 45, 40, 55, "#e8e2d6", (w, d) => r(-w / 2, -d / 2, w, d, 3) + c(0, 0, Math.min(w, d) / 5, "#f3e7c3")),
  K("crib", "Cot", "bedroom", 70, 130, 90, "#f3f3f6", (w, d) => r(-w / 2, -d / 2, w, d, 3) + r(-w / 2 + 4, -d / 2 + 4, w - 8, d - 8, 2, "#f6f7f9")),
  // kitchen
  K("counter", "Worktop", "kitchen", 120, 60, 90, "#f4f4f1", (w, d) => r(-w / 2, -d / 2, w, d, 1) + line(-w / 2, d / 2 - 4, w / 2, d / 2 - 4)),
  K("sink_counter", "Sink unit", "kitchen", 120, 60, 90, "#f4f4f1", (w, d) => r(-w / 2, -d / 2, w, d, 1) + r(-w * 0.25, -d / 2 + 8, w * 0.5, d - 18, 6, "#eef2f6")),
  K("hob", "Hob / cooker", "kitchen", 60, 60, 90, "#f4f4f1", (w, d) => r(-w / 2, -d / 2, w, d, 1) + c(-w / 5, -d / 5, w / 7) + c(w / 5, -d / 5, w / 9) + c(-w / 5, d / 5, w / 9) + c(w / 5, d / 5, w / 7)),
  K("fridge", "Fridge", "kitchen", 70, 70, 190, "#f6f7f8", (w, d) => r(-w / 2, -d / 2, w, d, 3) + line(-w / 2, d / 2 - 5, w / 2, d / 2 - 5)),
  K("dishwasher", "Dishwasher", "kitchen", 60, 60, 85, "#f6f7f8", (w, d) => r(-w / 2, -d / 2, w, d, 2) + line(-w / 3, d / 2 - 6, w / 3, d / 2 - 6)),
  K("island", "Kitchen island", "kitchen", 180, 90, 90, "#f4f4f1", (w, d) => r(-w / 2, -d / 2, w, d, 3)),
  // bath
  K("bathtub", "Bath", "bath", 170, 75, 58, "#f7f9fb", (w, d) => r(-w / 2, -d / 2, w, d, 10) + r(-w / 2 + 7, -d / 2 + 7, w - 14, d - 14, 22, "#eef3f7") + c(w / 2 - 20, 0, 3, "#cfd6de")),
  K("shower", "Shower", "bath", 90, 90, 200, "#eef3f7", (w, d) => r(-w / 2, -d / 2, w, d, 2) + line(-w / 2, -d / 2, w / 2, d / 2) + line(w / 2, -d / 2, -w / 2, d / 2) + c(0, 0, 4, "#cfd6de")),
  K("toilet", "Toilet", "bath", 40, 65, 75, "#f7f9fb", (w, d) => r(-w / 2, -d / 2, w, d * 0.28, 4) + `<ellipse cx="0" cy="${(d * 0.12).toFixed(1)}" rx="${(w * 0.46).toFixed(1)}" ry="${(d * 0.36).toFixed(1)}" fill="${F}" ${S}/>`),
  K("basin", "Basin", "bath", 60, 45, 85, "#f7f9fb", (w, d) => r(-w / 2, -d / 2, w, d, 4) + `<ellipse cx="0" cy="${(d * 0.06).toFixed(1)}" rx="${(w * 0.32).toFixed(1)}" ry="${(d * 0.3).toFixed(1)}" fill="#eef3f7" ${S}/>`),
  K("washer", "Washing machine", "bath", 60, 60, 85, "#f6f7f8", (w, d) => r(-w / 2, -d / 2, w, d, 3) + c(0, d * 0.06, Math.min(w, d) * 0.3, "#eef2f6")),
  // office
  K("desk", "Desk", "office", 140, 70, 75, "#e8d8bc", (w, d) => r(-w / 2, -d / 2, w, d, 2) + r(-w * 0.2, -d / 2 + 4, w * 0.4, 5, 1, "#1d2433")),
  K("office_chair", "Office chair", "office", 60, 60, 100, "#3d4659", (w) => c(0, 0, w / 2) + r(-w * 0.32, -w / 2, w * 0.64, w * 0.22, 6, "#f1f2f5")),
  K("filing", "Filing cabinet", "office", 45, 60, 100, "#dfe3ea", (w, d) => r(-w / 2, -d / 2, w, d, 2) + line(-w / 2, d / 2 - 4, w / 2, d / 2 - 4)),
  // other
  K("stairs", "Stairs", "other", 100, 260, 300, "#e2e5ea", (w, d) => {
    let out = r(-w / 2, -d / 2, w, d, 1);
    const n = Math.max(3, Math.round(d / 26));
    for (let i = 1; i < n; i++) out += line(-w / 2, -d / 2 + (d * i) / n, w / 2, -d / 2 + (d * i) / n);
    return out + `<path d="M0 ${d / 2 - 10} V${-d / 2 + 14} M-8 ${-d / 2 + 26} L0 ${-d / 2 + 14} L8 ${-d / 2 + 26}" fill="none" ${S}/>`;
  }),
  K("column", "Column", "other", 30, 30, 260, "#c9ced8", (w, d) => r(-w / 2, -d / 2, w, d, 0, "#dfe3ea")),
  K("box", "Custom shape", "other", 100, 100, 80, "#c9ced8", (w, d) => r(-w / 2, -d / 2, w, d, 4, "#f4f5f7")),
];

export const KIND: Record<string, Kind> = Object.fromEntries(KINDS.map((k) => [k.key, k]));

export function kindOf(key: string): Kind {
  return KIND[key] ?? KIND.box;
}

export const FLOORS: [string, string, string][] = [
  ["oak", "Oak", "#e8c995"],
  ["walnut", "Walnut", "#8a5a36"],
  ["tile", "Tile", "#e6e6e2"],
  ["marble", "Marble", "#f1efea"],
  ["carpet", "Carpet", "#d9d2e2"],
  ["concrete", "Concrete", "#c9c9c4"],
];
/** Plan tints: light versions of each floor, so the plan stays readable. */
export const FLOOR_TINT: Record<string, string> = {
  oak: "#f6ecd9",
  walnut: "#efe2d6",
  tile: "#eef0f1",
  marble: "#f5f4f0",
  carpet: "#f0ebf4",
  concrete: "#ecece8",
};
export const WALLS: [string, string, string][] = [
  ["cloud", "Cloud white", "#eef0f4"],
  ["sage", "Sage", "#c9d6c3"],
  ["sand", "Sand", "#e9dcc5"],
  ["terracotta", "Terracotta", "#d9937a"],
  ["navy", "Navy", "#34405e"],
];
