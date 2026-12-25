import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/dm-sans/800.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/700.css";
import "./styles.css";
import { CATS, FLOORS, FLOOR_TINT, KINDS, WALLS, kindOf, type Cat } from "./catalog";
import {
  area,
  bounds,
  centroid,
  contains,
  dist,
  edge,
  fmtArea,
  fmtLen,
  fmtSize,
  inItem,
  itemCorners,
  newId,
  openingGeom,
  snap,
  toSegment,
  totalArea,
  type Item,
  type Meta,
  type Opening,
  type OpeningKind,
  type Plan,
  type Project,
  type Pt,
  type Room,
  type Unit,
} from "./geom";
import { renderIso } from "./iso";
import { call, callRaw, inApp, onMobile, setMock, setupChrome, share } from "./native";
import { askIfDue, noteGoodMoment } from "./review";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// ---- State ----------------------------------------------------------------------------------

type Screen = "projects" | "editor" | "library" | "3d";
type Tool = "select" | "rooms" | "doors" | "measure";
type Sel = { type: "item" | "room" | "opening"; id: string } | null;

let metas: Meta[] = [];
let proj: Project | null = null;
let screen: Screen = "projects";
let tool: Tool = "select";
let sel: Sel = null;
let view = { x: -50, y: -50, s: 0.5 }; // screen px = (plan cm - x) * s
let snapOn = true;
let undoStack: string[] = [];
let redoStack: string[] = [];
let openKind: OpeningKind = "door";
let measure: { a: Pt; b: Pt } | null = null;
let draft: { a: Pt; b: Pt } | null = null; // a room being drawn
let libCat: Cat = "living";
let libQuery = "";
let yaw = 32;
let v3Room: string | null = null;

const OPEN_W: Record<OpeningKind, number> = { door: 85, window: 120, gap: 100 };
const OPEN_NAME: Record<OpeningKind, string> = { door: "Door", window: "Window", gap: "Opening" };

function toast(text: string, ms = 2400): void {
  const t = $("toast");
  t.textContent = text;
  t.hidden = false;
  clearTimeout((toast as unknown as { h?: number }).h);
  (toast as unknown as { h?: number }).h = window.setTimeout(() => (t.hidden = true), ms);
}

function err(e: unknown): void {
  toast(String(e).replace(/^Error: /, ""));
}

function show(s: Screen): void {
  screen = s;
  for (const id of ["projects", "editor", "library", "3d"]) $(`scr-${id}`).hidden = id !== s;
  if (s === "editor") requestAnimationFrame(draw);
  if (s === "3d") render3d();
}

// ---- Thumbnails (plans list, starters) ------------------------------------------------------

function thumbSvg(plan: Plan, w: number, h: number): string {
  const b = bounds(plan);
  if (!b) return `<svg width="${w}" height="${h}" aria-hidden="true"><rect x="${w / 2 - 14}" y="${h / 2 - 14}" width="28" height="28" rx="4" fill="none" stroke="#b9c1ce" stroke-dasharray="4 3"/></svg>`;
  const pad = 8;
  const s = Math.min((w - 2 * pad) / (b.maxX - b.minX || 1), (h - 2 * pad) / (b.maxY - b.minY || 1));
  const ox = (w - (b.maxX - b.minX) * s) / 2 - b.minX * s;
  const oy = (h - (b.maxY - b.minY) * s) / 2 - b.minY * s;
  const P = (p: Pt) => `${(ox + p.x * s).toFixed(1)},${(oy + p.y * s).toFixed(1)}`;
  let out = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">`;
  for (const r of plan.rooms) out += `<polygon points="${r.pts.map(P).join(" ")}" fill="${FLOOR_TINT[r.floor] ?? "#f2f2f2"}"/>`;
  for (const it of plan.items) out += `<polygon points="${itemCorners(it).map(P).join(" ")}" fill="#fff" stroke="#9aa3b5" stroke-width="0.6"/>`;
  for (const r of plan.rooms) out += `<polygon points="${r.pts.map(P).join(" ")}" fill="none" stroke="#1d2433" stroke-width="${Math.max(1.2, plan.wall * s)}" stroke-linejoin="miter"/>`;
  return out + "</svg>";
}

// ---- Plans list -----------------------------------------------------------------------------

function ago(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return "today";
  if (diff === 1) return "yesterday";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

async function loadProjects(): Promise<void> {
  metas = await call<Meta[]>("list_projects");
  renderProjects();
}

function renderProjects(): void {
  const el = $("proj-list");
  if (!metas.length) {
    el.innerHTML = `<div class="empty">${thumbSvg(STARTERS.flat, 160, 120)}<h2>Plan your first room</h2><p>Draw your rooms to scale, add doors, windows and furniture, then see it in 3D. Everything is free: no watermark, no credits, no limits on plans.</p><button id="btn-new-2" class="solid-btn" style="width:100%;flex:none">Start a plan</button></div>`;
    return;
  }
  el.innerHTML = metas
    .map(
      (m) => `<div class="proj" data-open="${m.id}" role="button" tabindex="0" aria-label="Open ${esc(m.name)}">
        <span class="thumb">${thumbSvg(m.plan, 84, 84)}</span>
        <span class="info"><b>${esc(m.name)}</b><span>${fmtArea(m.area * 10000, m.unit)} · ${m.rooms} ${m.rooms === 1 ? "room" : "rooms"} · ${m.items} ${m.items === 1 ? "piece" : "pieces"}</span><span>Edited ${ago(m.updatedMs)}</span></span>
        <button class="proj-more" data-more="${m.id}" aria-label="Options for ${esc(m.name)}"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg></button>
      </div>`,
    )
    .join("");
}

// Starter layouts for the new-plan sheet's thumbnails (the real ones come from Rust).
const STARTERS: Record<string, Plan> = {};

function newPlanSheet(): void {
  let starter = metas.length ? "room" : "flat";
  let unit: Unit = navigator.language === "en-US" ? "imperial" : "metric";
  const opts: [string, string][] = [
    ["blank", "Blank"],
    ["room", "One room"],
    ["studio", "Studio flat"],
    ["flat", "Two-bed flat"],
  ];
  const sh = openSheet(`<h3>New plan</h3><p class="sub">Start blank or from a layout you can change.</p>
    <label class="field">Name<input id="np-name" maxlength="60" value="${metas.length ? "" : "My home"}" placeholder="My home" /></label>
    <div class="starters" role="radiogroup" aria-label="Start from">${opts
      .map(([k, l]) => `<button class="starter" role="radio" id="np-starter-${k}" data-starter="${k}" aria-checked="${k === starter}"><span class="thumb">${thumbSvg(STARTERS[k], 120, 70)}</span>${l}</button>`)
      .join("")}</div>
    <div class="opt-row" role="radiogroup" aria-label="Units"><button class="kchip" role="radio" id="np-unit-metric" data-unit="metric" aria-checked="${unit === "metric"}">Metres</button><button class="kchip" role="radio" id="np-unit-imperial" data-unit="imperial" aria-checked="${unit === "imperial"}">Feet &amp; inches</button></div>
    <div class="sheet-actions"><button id="np-cancel" class="ghost-btn">Cancel</button><button id="np-create" class="solid-btn">Create plan</button></div>`);
  sh.querySelectorAll<HTMLButtonElement>("[data-starter]").forEach((b) =>
    b.addEventListener("click", () => {
      starter = b.dataset.starter!;
      sh.querySelectorAll("[data-starter]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    }),
  );
  sh.querySelectorAll<HTMLButtonElement>("[data-unit]").forEach((b) =>
    b.addEventListener("click", () => {
      unit = b.dataset.unit as Unit;
      sh.querySelectorAll("[data-unit]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    }),
  );
  $("np-cancel").addEventListener("click", closeSheet);
  $("np-create").addEventListener("click", async () => {
    const name = ($("np-name") as HTMLInputElement).value.trim() || "My home";
    try {
      const p = await call<Project>("create_project", { spec: { name, starter, unit } });
      closeSheet();
      await loadProjects();
      openEditor(p, starter === "blank" ? "rooms" : "select");
    } catch (e) {
      err(e);
    }
  });
}

function projectMenu(id: string): void {
  const m = metas.find((x) => x.id === id);
  if (!m) return;
  openSheet(`<h3>${esc(m.name)}</h3><p class="sub">${fmtArea(m.area * 10000, m.unit)} · edited ${ago(m.updatedMs)}</p>
    <button class="list-btn" id="pm-open">Open</button>
    <button class="list-btn" id="pm-dup">Make a copy</button>
    <button class="list-btn danger" id="pm-del">Delete plan</button>`);
  $("pm-open").addEventListener("click", async () => {
    closeSheet();
    openEditor(await call<Project>("open_project", { id }));
  });
  $("pm-dup").addEventListener("click", async () => {
    metas = await call<Meta[]>("duplicate_project", { id });
    closeSheet();
    renderProjects();
    toast("Copy made");
  });
  $("pm-del").addEventListener("click", () =>
    confirmSheet(`Delete "${esc(m.name)}"?`, "The plan is removed from this phone. This can't be undone.", "Delete", true, async () => {
      metas = await call<Meta[]>("delete_project", { id });
      renderProjects();
      toast("Plan deleted");
    }),
  );
}

// ---- Editor: open, save, undo -----------------------------------------------------------------

function openEditor(p: Project, first: Tool = "select"): void {
  proj = p;
  sel = null;
  measure = null;
  draft = null;
  undoStack = [];
  redoStack = [];
  tool = "select";
  show("editor");
  requestAnimationFrame(() => {
    fit();
    setTool(first);
    header();
  });
}

let saveTimer = 0;
function scheduleSave(): void {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 450);
}

async function saveNow(): Promise<void> {
  clearTimeout(saveTimer);
  if (!proj) return;
  try {
    const saved = await call<Project>("save_project", { project: { id: proj.id, name: proj.name, unit: proj.unit, plan: proj.plan } });
    proj.updatedMs = saved.updatedMs;
  } catch (e) {
    err(e);
  }
}

/** Call before changing the plan: remembers the plan for undo. */
function checkpoint(): void {
  if (!proj) return;
  undoStack.push(JSON.stringify(proj.plan));
  if (undoStack.length > 120) undoStack.shift();
  redoStack = [];
}

function changed(): void {
  header();
  draw();
  scheduleSave();
}

function undo(): void {
  if (!proj || !undoStack.length) return;
  redoStack.push(JSON.stringify(proj.plan));
  proj.plan = JSON.parse(undoStack.pop()!);
  if (sel && !findSel()) sel = null;
  changed();
}

function redo(): void {
  if (!proj || !redoStack.length) return;
  undoStack.push(JSON.stringify(proj.plan));
  proj.plan = JSON.parse(redoStack.pop()!);
  if (sel && !findSel()) sel = null;
  changed();
}

function header(): void {
  if (!proj) return;
  $("ed-name").textContent = proj.name;
  const n = proj.plan.rooms.length;
  $("ed-sub").textContent = `${n ? fmtArea(totalArea(proj.plan), proj.unit) : "No rooms yet"} · ${n} ${n === 1 ? "room" : "rooms"}`;
  ($("ed-undo") as HTMLButtonElement).disabled = !undoStack.length;
  ($("ed-redo") as HTMLButtonElement).disabled = !redoStack.length;
}

function findSel(): Item | Room | Opening | undefined {
  if (!proj || !sel) return undefined;
  const p = proj.plan;
  return sel.type === "item" ? p.items.find((i) => i.id === sel!.id) : sel.type === "room" ? p.rooms.find((r) => r.id === sel!.id) : p.openings.find((o) => o.id === sel!.id);
}

// ---- Editor: view ----------------------------------------------------------------------------

function stageSize(): { w: number; h: number } {
  const r = $("stage").getBoundingClientRect();
  return { w: r.width, h: r.height };
}

const S = (p: Pt) => ({ x: (p.x - view.x) * view.s, y: (p.y - view.y) * view.s });
const P = (sx: number, sy: number) => ({ x: sx / view.s + view.x, y: sy / view.s + view.y });

function fit(): void {
  if (!proj) return;
  const { w, h } = stageSize();
  const b = bounds(proj.plan) ?? { minX: 0, minY: 0, maxX: 600, maxY: 500 };
  const pad = 40;
  const s = Math.min((w - 2 * pad) / (b.maxX - b.minX || 1), (h - 2 * pad) / (b.maxY - b.minY || 1));
  view.s = Math.max(0.08, Math.min(3, s));
  view.x = (b.minX + b.maxX) / 2 - w / 2 / view.s;
  view.y = (b.minY + b.maxY) / 2 - h / 2 / view.s;
  draw();
}

function zoomAt(f: number, sx: number, sy: number): void {
  const before = P(sx, sy);
  view.s = Math.max(0.06, Math.min(4, view.s * f));
  view.x = before.x - sx / view.s;
  view.y = before.y - sy / view.s;
  draw();
}

/** A 1:N label for the chip, as if this screen were printed at 160 dpi. */
function scaleLabel(): string {
  const pxPerCm = view.s; // screen px per real cm
  const n = 1 / (pxPerCm / (160 / 2.54));
  const nice = [10, 20, 25, 50, 75, 100, 150, 200, 250, 500, 1000].reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
  return `1:${nice}`;
}

// ---- Editor: drawing -------------------------------------------------------------------------

function draw(): void {
  if (!proj || screen !== "editor") return;
  const plan = proj.plan;
  const { w, h } = stageSize();
  const svg = $("plan-svg");
  svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
  // grid: 50 cm squares (or 1 ft)
  const g = proj.unit === "metric" ? 50 : 30.48;
  const gp = Math.max(4, g * view.s);
  const stage = $("stage");
  stage.style.backgroundSize = gp < 10 ? `${gp * 4}px ${gp * 4}px` : `${gp}px ${gp}px`;
  stage.style.backgroundPosition = `${(-view.x * view.s) % gp}px ${(-view.y * view.s) % gp}px`;
  $("scale-chip").textContent = scaleLabel();

  const T = `translate(${(-view.x * view.s).toFixed(2)} ${(-view.y * view.s).toFixed(2)}) scale(${view.s.toFixed(5)})`;
  let o = `<g transform="${T}">`;
  for (const r of plan.rooms) o += `<polygon points="${r.pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="${FLOOR_TINT[r.floor] ?? "#f4f4f4"}"/>`;
  if (sel?.type === "room") {
    const r = plan.rooms.find((x) => x.id === sel!.id);
    if (r) o += `<polygon points="${r.pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="#2f5bea" fill-opacity="0.08"/>`;
  }
  for (const it of plan.items) {
    const k = kindOf(it.kind);
    o += `<g transform="translate(${it.x} ${it.y}) rotate(${it.rot})">${k.draw(it.w, it.d)}</g>`;
  }
  for (const r of plan.rooms) o += `<polygon points="${r.pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="#1d2433" stroke-width="${plan.wall}" stroke-linejoin="miter" stroke-miterlimit="4"/>`;
  for (const op of plan.openings) {
    const gm = openingGeom(plan, op);
    if (!gm) continue;
    o += `<line x1="${gm.s.x}" y1="${gm.s.y}" x2="${gm.e.x}" y2="${gm.e.y}" stroke="${FLOOR_TINT[gm.room.floor] ?? "#fbfaf7"}" stroke-width="${plan.wall + 2 / view.s}"/>`;
    if (op.kind === "door") {
      o += `<line x1="${gm.hinge.x}" y1="${gm.hinge.y}" x2="${gm.leaf.x}" y2="${gm.leaf.y}" stroke="#1d2433" stroke-width="1.6" vector-effect="non-scaling-stroke"/>`;
      const sweep = cross(gm.hinge, gm.leaf, gm.other) > 0 ? 1 : 0;
      o += `<path d="M${gm.leaf.x} ${gm.leaf.y} A${op.width} ${op.width} 0 0 ${sweep} ${gm.other.x} ${gm.other.y}" fill="none" stroke="#7a8496" stroke-width="1" vector-effect="non-scaling-stroke"/>`;
    } else if (op.kind === "window") {
      const n = gm.edge.inward;
      const off = plan.wall * 0.32;
      for (const k of [-1, 0, 1]) o += `<line x1="${gm.s.x + n.x * off * k}" y1="${gm.s.y + n.y * off * k}" x2="${gm.e.x + n.x * off * k}" y2="${gm.e.y + n.y * off * k}" stroke="#2f5bea" stroke-width="1.4" vector-effect="non-scaling-stroke"/>`;
    }
  }
  o += "</g>";

  // labels and selection, in screen pixels
  for (const r of plan.rooms) {
    const c = S(centroid(r.pts));
    const ar = area(r.pts) * view.s * view.s;
    if (ar < 2200) continue;
    o += `<text x="${c.x}" y="${c.y - 3}" text-anchor="middle" font-size="13" font-weight="700" fill="#1d2433" font-family="DM Sans, sans-serif" paint-order="stroke" stroke="${FLOOR_TINT[r.floor] ?? "#fff"}" stroke-width="3">${esc(r.name || "Room")}</text>`;
    o += `<text x="${c.x}" y="${c.y + 12}" text-anchor="middle" font-size="11" fill="#5f6675" font-family="DM Sans, sans-serif" paint-order="stroke" stroke="${FLOOR_TINT[r.floor] ?? "#fff"}" stroke-width="3">${fmtArea(area(r.pts), proj.unit)}</text>`;
  }
  o += selectionOverlay();
  if (draft) {
    const a = S(draft.a);
    const b = S(draft.b);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    o += `<rect x="${x}" y="${y}" width="${Math.abs(b.x - a.x)}" height="${Math.abs(b.y - a.y)}" fill="#2f5bea" fill-opacity="0.1" stroke="#2f5bea" stroke-width="2" stroke-dasharray="6 4"/>`;
    o += sizeTag((a.x + b.x) / 2, y - 14, `${fmtLen(Math.abs(draft.b.x - draft.a.x), proj.unit)} × ${fmtLen(Math.abs(draft.b.y - draft.a.y), proj.unit)}`);
  }
  if (measure) {
    const a = S(measure.a);
    const b = S(measure.b);
    o += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#b35a00" stroke-width="2.5"/><circle cx="${a.x}" cy="${a.y}" r="5" fill="#b35a00"/><circle cx="${b.x}" cy="${b.y}" r="5" fill="#b35a00"/>`;
    o += sizeTag((a.x + b.x) / 2, (a.y + b.y) / 2 - 16, fmtLen(dist(measure.a, measure.b), proj.unit), "#b35a00");
  }
  if (!plan.rooms.length && !draft) {
    o += `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" font-size="14" fill="#5f6675" font-family="DM Sans, sans-serif">Choose Rooms, then drag here to draw your first room</text>`;
  }
  svg.innerHTML = o;
  selCard();
}

function cross(o: Pt, a: Pt, b: Pt): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function sizeTag(x: number, y: number, text: string, color = "#2f5bea"): string {
  const w = text.length * 7.4 + 14;
  return `<g><rect x="${x - w / 2}" y="${y - 11}" width="${w}" height="20" rx="6" fill="${color}"/><text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" font-family="JetBrains Mono, monospace">${esc(text)}</text></g>`;
}

const HANDLE = 22; // touch radius in px

function selectionOverlay(): string {
  if (!proj || !sel) return "";
  const s = findSel();
  if (!s) return "";
  let o = "";
  if (sel.type === "item") {
    const it = s as Item;
    const c = itemCorners(it).map(S);
    o += `<polygon points="${c.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="#2f5bea" stroke-width="2"/>`;
    for (const p of c) o += `<circle cx="${p.x}" cy="${p.y}" r="5" fill="#fff" stroke="#2f5bea" stroke-width="2"/>`;
    const rh = rotateHandle(it);
    const top = S(rh.base);
    const hp = S(rh.at);
    o += `<line x1="${top.x}" y1="${top.y}" x2="${hp.x}" y2="${hp.y}" stroke="#2f5bea" stroke-width="1.5"/><circle cx="${hp.x}" cy="${hp.y}" r="9" fill="#2f5bea"/><path d="M${hp.x - 3} ${hp.y} a3 3 0 1 1 3 3" fill="none" stroke="#fff" stroke-width="1.6"/>`;
    const right = Math.max(...c.map((p) => p.x));
    const midY = (Math.min(...c.map((p) => p.y)) + Math.max(...c.map((p) => p.y))) / 2;
    const tag = proj.unit === "metric" ? `${Math.round(it.w)} × ${Math.round(it.d)}` : fmtSize(it.w, it.d, proj.unit);
    o += sizeTag(right + tag.length * 3.7 + 14, midY, tag);
  } else if (sel.type === "room") {
    const r = s as Room;
    for (let i = 0; i < r.pts.length; i++) {
      const e = edge(r, i);
      const m = S({ x: (e.a.x + e.b.x) / 2 + e.inward.x * (proj.plan.wall / 2 + 14 / view.s), y: (e.a.y + e.b.y) / 2 + e.inward.y * (proj.plan.wall / 2 + 14 / view.s) });
      if (e.len * view.s > 48) o += sizeTag(m.x, m.y, fmtLen(e.len, proj.unit));
    }
    for (const p of r.pts.map(S)) o += `<circle cx="${p.x}" cy="${p.y}" r="8" fill="#fff" stroke="#2f5bea" stroke-width="2.5"/>`;
  } else {
    const gm = openingGeom(proj.plan, s as Opening);
    if (gm) {
      const a = S(gm.s);
      const b = S(gm.e);
      o += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#2f5bea" stroke-width="6" stroke-opacity="0.35" stroke-linecap="round"/>`;
      o += `<circle cx="${a.x}" cy="${a.y}" r="5" fill="#fff" stroke="#2f5bea" stroke-width="2"/><circle cx="${b.x}" cy="${b.y}" r="5" fill="#fff" stroke="#2f5bea" stroke-width="2"/>`;
    }
  }
  return o;
}

function rotateHandle(it: Item): { base: Pt; at: Pt } {
  const t = (it.rot * Math.PI) / 180;
  const up = { x: Math.sin(t), y: -Math.cos(t) }; // the item's "back" direction
  const base = { x: it.x + up.x * (it.d / 2), y: it.y + up.y * (it.d / 2) };
  const off = 26 / view.s;
  return { base, at: { x: base.x + up.x * off, y: base.y + up.y * off } };
}

// ---- Editor: the card under the plan ------------------------------------------------------------

const ICON = {
  rotate: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg>`,
  dup: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>`,
  size: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M3 12h18M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/></svg>`,
  del: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`,
  edit: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L20 8l-4-4L4 16z"/></svg>`,
  corner: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V4h16"/><circle cx="12" cy="4" r="2.5" fill="currentColor"/></svg>`,
  flip: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M7 7l-4 5 4 5M17 7l4 5-4 5"/></svg>`,
  swing: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20V6M5 6a14 14 0 0 1 14 14M5 20h16"/><path d="M15 9l3 0 0-3"/></svg>`,
};

const sq = (id: string, label: string, icon: string, danger = false) => `<button id="${id}" class="sq-btn${danger ? " danger" : ""}" aria-label="${label}">${icon}</button>`;

function selCard(): void {
  if (!proj) return;
  const el = $("sel-card");
  const plan = proj.plan;
  const s = findSel();
  if (tool === "doors" && !(sel?.type === "opening" && s)) {
    el.innerHTML = `<div class="sel-info"><b>Tap a wall to add</b><small>${OPEN_NAME[openKind]} · ${fmtLen(OPEN_W[openKind], proj.unit, true)} wide</small></div><div class="kind-chips" role="radiogroup" aria-label="What to add">${(["door", "window", "gap"] as OpeningKind[])
      .map((k) => `<button class="kchip" role="radio" id="ok-${k}" data-okind="${k}" aria-checked="${k === openKind}">${OPEN_NAME[k]}</button>`)
      .join("")}</div>`;
    return;
  }
  if (tool === "rooms" && !(sel?.type === "room" && s)) {
    el.innerHTML = `<div class="sel-info"><b>Drag on the plan to draw a room</b><small>Snap ${snapOn ? "on: sizes round to 5 cm" : "off"} · tap a room to change it</small></div>`;
    return;
  }
  if (tool === "measure") {
    el.innerHTML = `<div class="sel-info"><b>${measure ? fmtLen(dist(measure.a, measure.b), proj.unit) : "Drag to measure"}</b><small>${measure ? "Drag again for a new measurement" : "Ends snap to corners and walls"}</small></div>${measure ? `<button id="m-clear" class="ghost-btn" style="height:44px">Clear</button>` : ""}`;
    return;
  }
  if (!s || !sel) {
    const n = plan.items.length;
    el.innerHTML = `<div class="sel-info"><b>${plan.rooms.length ? `${plan.rooms.length} ${plan.rooms.length === 1 ? "room" : "rooms"} · ${fmtArea(totalArea(plan), proj.unit)}` : "An empty plan"}</b><small>${n} ${n === 1 ? "piece" : "pieces"} · tap anything to change it, drag to move around</small></div>`;
    return;
  }
  if (sel.type === "item") {
    const it = s as Item;
    const room = plan.rooms.find((r) => contains(r.pts, it));
    el.innerHTML = `<div class="sel-info"><b>${esc(it.label || kindOf(it.kind).name)}</b><small><span class="mono">${fmtSize(it.w, it.d, proj.unit)}</span>${room ? ` · ${esc(room.name)}` : ""}</small></div>
      <div class="sel-btns">${sq("sel-rotate", "Rotate 90 degrees", ICON.rotate)}${sq("sel-dup", "Duplicate", ICON.dup)}${sq("sel-size", "Size and name", ICON.size)}${sq("sel-del", "Delete", ICON.del, true)}</div>`;
  } else if (sel.type === "room") {
    const r = s as Room;
    el.innerHTML = `<div class="sel-info"><b>${esc(r.name || "Room")}</b><small>${fmtArea(area(r.pts), proj.unit)} · drag corners to reshape</small></div>
      <div class="sel-btns">${sq("sel-edit", "Name, floor and size", ICON.edit)}${sq("sel-corner", "Add a corner", ICON.corner)}${sq("sel-dup", "Duplicate", ICON.dup)}${sq("sel-del", "Delete room", ICON.del, true)}</div>`;
  } else {
    const op = s as Opening;
    el.innerHTML = `<div class="sel-info"><b>${OPEN_NAME[op.kind]}</b><small>${fmtLen(op.width, proj.unit, true)} wide · drag along the wall</small></div>
      <div class="sel-btns">${op.kind === "door" ? sq("sel-flip", "Hinge on the other side", ICON.flip) + sq("sel-swing", "Open into the other room", ICON.swing) : ""}${sq("sel-size", "Width", ICON.size)}${sq("sel-del", "Delete", ICON.del, true)}</div>`;
  }
}

function setTool(t: Tool): void {
  tool = t;
  document.querySelectorAll<HTMLButtonElement>(".tool").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === t)));
  if (t !== "measure") measure = null;
  if (t === "doors" && sel?.type !== "opening") sel = null;
  if (t === "rooms" && sel?.type !== "room") sel = null;
  draw();
}

// ---- Editor: touch -----------------------------------------------------------------------------

type Drag =
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { kind: "item"; start: Pt; orig: Item; moved: boolean }
  | { kind: "rotate"; orig: Item }
  | { kind: "room"; start: Pt; orig: Room; items: Item[]; origItems: Item[]; moved: boolean }
  | { kind: "corner"; room: Room; i: number; moved: boolean }
  | { kind: "opening"; op: Opening; moved: boolean }
  | { kind: "draw"; a: Pt }
  | { kind: "measure"; a: Pt }
  | { kind: "pinch"; d0: number; s0: number; mid: Pt; vx: number; vy: number };

const pointers = new Map<number, Pt>();
let drag: Drag | null = null;
let downAt: Pt = { x: 0, y: 0 };
let snapshot = "";

function local(e: PointerEvent): Pt {
  const r = $("plan-svg").getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

/** Snap a plan point: to corners nearby, then to the grid. */
function snapPt(p: Pt, except?: Room): Pt {
  if (!proj) return p;
  const tol = 12 / view.s;
  let best: Pt | null = null;
  let bd = tol;
  for (const r of proj.plan.rooms) {
    for (const q of r.pts) {
      if (except && r === except) continue;
      const d = dist(p, q);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
  }
  if (best) return { ...best };
  if (!snapOn) return p;
  // line up with other corners on one axis
  let x = snap(p.x, 5);
  let y = snap(p.y, 5);
  for (const r of proj.plan.rooms) {
    if (except && r === except) continue;
    for (const q of r.pts) {
      if (Math.abs(q.x - p.x) < tol) x = q.x;
      if (Math.abs(q.y - p.y) < tol) y = q.y;
    }
  }
  return { x, y };
}

function hitTest(sp: Pt): Sel | { type: "corner"; room: Room; i: number } | { type: "rotate"; item: Item } | null {
  if (!proj) return null;
  const plan = proj.plan;
  const p = P(sp.x, sp.y);
  // handles of the current selection first
  const s = findSel();
  if (sel?.type === "room" && s) {
    const r = s as Room;
    for (let i = 0; i < r.pts.length; i++) if (dist(S(r.pts[i]), sp) < HANDLE) return { type: "corner", room: r, i };
  }
  if (sel?.type === "item" && s && dist(S(rotateHandle(s as Item).at), sp) < HANDLE) return { type: "rotate", item: s as Item };
  if (tool === "select") {
    for (let i = plan.items.length - 1; i >= 0; i--) {
      const it = plan.items[i];
      if (it.kind === "rug") continue;
      if (inItem(it, p, 6 / view.s)) return { type: "item", id: it.id };
    }
  }
  if (tool === "select" || tool === "doors") {
    for (const op of plan.openings) {
      const gm = openingGeom(plan, op);
      if (gm && toSegment(p, gm.s, gm.e).d * view.s < 16) return { type: "opening", id: op.id };
    }
  }
  if (tool === "select") {
    const rug = [...plan.items].reverse().find((it) => it.kind === "rug" && inItem(it, p));
    if (rug) return { type: "item", id: rug.id };
  }
  if (tool === "select" || tool === "rooms") {
    const rooms = plan.rooms.filter((r) => contains(r.pts, p)).sort((a, b) => area(a.pts) - area(b.pts));
    if (rooms.length) return { type: "room", id: rooms[0].id };
  }
  return null;
}

function nearestEdge(p: Pt): { room: Room; i: number; t: number; d: number } | null {
  if (!proj) return null;
  let best: { room: Room; i: number; t: number; d: number } | null = null;
  for (const r of proj.plan.rooms) {
    for (let i = 0; i < r.pts.length; i++) {
      const e = edge(r, i);
      const h = toSegment(p, e.a, e.b);
      if (!best || h.d < best.d) best = { room: r, i, t: h.t, d: h.d };
    }
  }
  return best;
}

function onDown(e: PointerEvent): void {
  if (!proj) return;
  try {
    $("plan-svg").setPointerCapture(e.pointerId);
  } catch {
    /* a pointer the browser no longer tracks */
  }
  const sp = local(e);
  pointers.set(e.pointerId, sp);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    if (drag && "moved" in drag && drag.moved) commitDrag();
    drag = { kind: "pinch", d0: dist(a, b), s0: view.s, mid: P((a.x + b.x) / 2, (a.y + b.y) / 2), vx: view.x, vy: view.y };
    return;
  }
  if (pointers.size > 2) return;
  downAt = sp;
  snapshot = JSON.stringify(proj.plan);
  const p = P(sp.x, sp.y);
  const hit = hitTest(sp);
  if (tool === "measure") {
    const a = snapPt(p);
    measure = { a, b: a };
    drag = { kind: "measure", a };
    draw();
    return;
  }
  if (hit && hit.type === "corner") {
    drag = { kind: "corner", room: hit.room, i: hit.i, moved: false };
    return;
  }
  if (hit && hit.type === "rotate") {
    drag = { kind: "rotate", orig: { ...hit.item } };
    return;
  }
  if (tool === "doors") {
    if (hit && hit.type === "opening") {
      sel = hit;
      drag = { kind: "opening", op: proj.plan.openings.find((o) => o.id === hit.id)!, moved: false };
      draw();
      return;
    }
    const ne = nearestEdge(p);
    if (ne && ne.d * view.s < 30) {
      const len = edge(ne.room, ne.i).len;
      const w = Math.min(OPEN_W[openKind], len - 10);
      if (w < 40) return toast("That wall is too short");
      checkpoint();
      const op: Opening = { id: newId("o"), kind: openKind, room: ne.room.id, edge: ne.i, at: Math.max(w / 2, Math.min(len - w / 2, snapOn ? snap(ne.t, 5) : ne.t)), width: w, out: false, flip: false };
      proj.plan.openings.push(op);
      sel = { type: "opening", id: op.id };
      snapshot = JSON.stringify(proj.plan);
      drag = { kind: "opening", op, moved: false };
      changed();
      return;
    }
    drag = { kind: "pan", sx: sp.x, sy: sp.y, vx: view.x, vy: view.y };
    return;
  }
  if (tool === "rooms" && (!hit || hit.type !== "room")) {
    const a = snapPt(p);
    draft = { a, b: a };
    drag = { kind: "draw", a };
    return;
  }
  if (hit && (hit.type === "item" || hit.type === "room" || hit.type === "opening")) {
    sel = { type: hit.type, id: hit.id };
    if (hit.type === "item") {
      const it = proj.plan.items.find((i) => i.id === hit.id)!;
      drag = { kind: "item", start: p, orig: { ...it }, moved: false };
    } else if (hit.type === "room") {
      const r = proj.plan.rooms.find((x) => x.id === hit.id)!;
      const items = proj.plan.items.filter((it) => contains(r.pts, it));
      drag = { kind: "room", start: p, orig: JSON.parse(JSON.stringify(r)), items, origItems: items.map((i) => ({ ...i })), moved: false };
    } else {
      drag = { kind: "opening", op: proj.plan.openings.find((o) => o.id === hit.id)!, moved: false };
    }
    draw();
    return;
  }
  sel = null;
  drag = { kind: "pan", sx: sp.x, sy: sp.y, vx: view.x, vy: view.y };
  draw();
}

function onMove(e: PointerEvent): void {
  if (!proj || !pointers.has(e.pointerId)) return;
  const sp = local(e);
  pointers.set(e.pointerId, sp);
  if (!drag) return;
  const p = P(sp.x, sp.y);
  const far = dist(sp, downAt) > 6;
  switch (drag.kind) {
    case "pinch": {
      if (pointers.size < 2) return;
      const [a, b] = [...pointers.values()];
      view.s = Math.max(0.06, Math.min(4, (drag.s0 * dist(a, b)) / drag.d0));
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      view.x = drag.mid.x - m.x / view.s;
      view.y = drag.mid.y - m.y / view.s;
      draw();
      return;
    }
    case "pan":
      view.x = drag.vx - (sp.x - drag.sx) / view.s;
      view.y = drag.vy - (sp.y - drag.sy) / view.s;
      draw();
      return;
    case "measure":
      measure = { a: drag.a, b: snapPt(p) };
      draw();
      return;
    case "draw":
      draft = { a: drag.a, b: snapPt(p) };
      draw();
      return;
    case "item": {
      if (!far && !drag.moved) return;
      drag.moved = true;
      const oid = drag.orig.id;
      const it = proj.plan.items.find((i) => i.id === oid)!;
      const dx = p.x - drag.start.x;
      const dy = p.y - drag.start.y;
      it.x = snapOn ? snap(drag.orig.x + dx, 5) : drag.orig.x + dx;
      it.y = snapOn ? snap(drag.orig.y + dy, 5) : drag.orig.y + dy;
      draw();
      return;
    }
    case "rotate": {
      const oid = drag.orig.id;
      const it = proj.plan.items.find((i) => i.id === oid)!;
      let deg = (Math.atan2(p.x - it.x, -(p.y - it.y)) * 180) / Math.PI;
      deg = snapOn ? snap(deg, 15) : Math.round(deg);
      it.rot = (deg + 360) % 360;
      draw();
      return;
    }
    case "room": {
      if (!far && !drag.moved) return;
      drag.moved = true;
      const rid = drag.orig.id;
      const r = proj.plan.rooms.find((x) => x.id === rid)!;
      let dx = p.x - drag.start.x;
      let dy = p.y - drag.start.y;
      if (snapOn) {
        dx = snap(dx, 5);
        dy = snap(dy, 5);
      }
      // stick to another room's corner when one comes close
      const tol = 12 / view.s;
      let stick: Pt | null = null;
      for (const q of drag.orig.pts) {
        const moved = { x: q.x + dx, y: q.y + dy };
        for (const o of proj.plan.rooms) {
          if (o.id === r.id) continue;
          for (const c of o.pts) if (!stick && dist(moved, c) < tol) stick = { x: c.x - q.x, y: c.y - q.y };
        }
      }
      if (stick) {
        dx = stick.x;
        dy = stick.y;
      }
      r.pts = drag.orig.pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
      const origItems = drag.origItems;
      drag.items.forEach((it, i) => {
        it.x = origItems[i].x + dx;
        it.y = origItems[i].y + dy;
      });
      draw();
      return;
    }
    case "corner": {
      if (!far && !drag.moved) return;
      drag.moved = true;
      drag.room.pts[drag.i] = snapPt(p, drag.room);
      draw();
      return;
    }
    case "opening": {
      if (!far && !drag.moved) return;
      drag.moved = true;
      const roomId = drag.op.room;
      const r = proj.plan.rooms.find((x) => x.id === roomId);
      if (!r) return;
      const ed = edge(r, drag.op.edge);
      const h = toSegment(p, ed.a, ed.b);
      const w = drag.op.width;
      drag.op.at = Math.max(w / 2, Math.min(ed.len - w / 2, snapOn ? snap(h.t, 5) : h.t));
      draw();
      return;
    }
  }
}

function commitDrag(): void {
  if (!proj) return;
  if (JSON.stringify(proj.plan) !== snapshot) {
    undoStack.push(snapshot);
    if (undoStack.length > 120) undoStack.shift();
    redoStack = [];
    changed();
  }
}

function onUp(e: PointerEvent): void {
  if (!proj) return;
  pointers.delete(e.pointerId);
  if (!drag) return;
  if (drag.kind === "pinch") {
    if (pointers.size === 0) drag = null;
    return;
  }
  if (drag.kind === "draw" && draft) {
    const x0 = Math.min(draft.a.x, draft.b.x);
    const y0 = Math.min(draft.a.y, draft.b.y);
    let w = Math.abs(draft.b.x - draft.a.x);
    let h = Math.abs(draft.b.y - draft.a.y);
    draft = null;
    let x = x0;
    let y = y0;
    if (w < 60 || h < 60) {
      // a tap: a 3.5 × 3 m room centred there
      w = 350;
      h = 300;
      x = snap(drag.a.x - w / 2, 5);
      y = snap(drag.a.y - h / 2, 5);
    }
    checkpoint();
    const n = proj.plan.rooms.length + 1;
    const room: Room = { id: newId("r"), name: n === 1 ? "Living room" : `Room ${n}`, floor: "oak", pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] };
    proj.plan.rooms.push(room);
    sel = { type: "room", id: room.id };
    drag = null;
    changed();
    toast(`${fmtLen(w, proj.unit)} × ${fmtLen(h, proj.unit)} room added`);
    return;
  }
  if (drag.kind === "measure") {
    drag = null;
    selCard();
    return;
  }
  commitDrag();
  drag = null;
  draw();
}

// ---- Editor: actions ---------------------------------------------------------------------------

function addItem(key: string, w?: number, d?: number, label = ""): void {
  if (!proj) return;
  const k = kindOf(key);
  const { w: sw, h: sh } = stageSize();
  let c = P(sw / 2, sh / 2);
  const roomAtCentre = proj.plan.rooms.find((r) => contains(r.pts, c));
  if (!roomAtCentre && proj.plan.rooms.length) c = centroid(proj.plan.rooms[0].pts);
  checkpoint();
  const it: Item = { id: newId("i"), kind: k.key, label, x: snap(c.x, 5), y: snap(c.y, 5), w: w ?? k.w, d: d ?? k.d, rot: 0, color: "" };
  proj.plan.items.push(it);
  sel = { type: "item", id: it.id };
  setTool("select");
  show("editor");
  changed();
  noteGoodMoment(0.5);
}

function itemSheet(it: Item): void {
  if (!proj) return;
  const k = kindOf(it.kind);
  const metric = proj.unit === "metric";
  const toU = (cm: number) => (metric ? Math.round(cm) : Math.round((cm / 2.54) * 10) / 10);
  const fromU = (v: number) => (metric ? v : v * 2.54);
  const u = metric ? "cm" : "in";
  openSheet(`<h3>${esc(k.name)}</h3><p class="sub">Type the size from the shop or your tape measure.</p>
    <div class="row2"><label class="field">Width (${u})<input id="is-w" type="number" inputmode="decimal" value="${toU(it.w)}" /></label><label class="field">Depth (${u})<input id="is-d" type="number" inputmode="decimal" value="${toU(it.d)}" /></label></div>
    <label class="field">Label (optional)<input id="is-label" maxlength="40" value="${esc(it.label)}" placeholder="${esc(k.name)}" /></label>
    <div class="sheet-actions"><button id="is-cancel" class="ghost-btn">Cancel</button><button id="is-save" class="solid-btn">Save</button></div>`);
  $("is-cancel").addEventListener("click", closeSheet);
  $("is-save").addEventListener("click", () => {
    const w = fromU(Number(($("is-w") as HTMLInputElement).value));
    const d = fromU(Number(($("is-d") as HTMLInputElement).value));
    if (!(w >= 5 && w <= 2000 && d >= 5 && d <= 2000)) return toast(metric ? "Sizes from 5 to 2000 cm" : "Sizes from 2 to 787 in");
    checkpoint();
    it.w = w;
    it.d = d;
    it.label = ($("is-label") as HTMLInputElement).value.trim();
    closeSheet();
    changed();
  });
}

function roomSheet(r: Room): void {
  if (!proj) return;
  const rect = r.pts.length === 4 && r.pts.every((p, i) => {
    const q = r.pts[(i + 1) % 4];
    return Math.abs(p.x - q.x) < 0.5 || Math.abs(p.y - q.y) < 0.5;
  });
  const xs = r.pts.map((p) => p.x);
  const ys = r.pts.map((p) => p.y);
  const W = Math.max(...xs) - Math.min(...xs);
  const H = Math.max(...ys) - Math.min(...ys);
  const metric = proj.unit === "metric";
  const toU = (cm: number) => (metric ? Math.round(cm) : Math.round((cm / 2.54) * 10) / 10);
  const fromU = (v: number) => (metric ? v : v * 2.54);
  const u = metric ? "cm" : "in";
  let floor = r.floor;
  const sh = openSheet(`<h3>Room</h3><p class="sub">${fmtArea(area(r.pts), proj.unit)}</p>
    <label class="field">Name<input id="rs-name" maxlength="40" value="${esc(r.name)}" /></label>
    ${rect ? `<div class="row2"><label class="field">Width (${u})<input id="rs-w" type="number" inputmode="decimal" value="${toU(W)}" /></label><label class="field">Depth (${u})<input id="rs-h" type="number" inputmode="decimal" value="${toU(H)}" /></label></div>` : ""}
    <div class="field">Floor</div><div class="swatches4" role="radiogroup" aria-label="Floor">${FLOORS.map(([k, l, c]) => `<button class="swatch" role="radio" data-floor="${k}" aria-checked="${k === floor}"><i style="background:${c}"></i>${l}</button>`).join("")}</div>
    <div class="sheet-actions"><button id="rs-cancel" class="ghost-btn">Cancel</button><button id="rs-save" class="solid-btn">Save</button></div>`);
  sh.querySelectorAll<HTMLButtonElement>("[data-floor]").forEach((b) =>
    b.addEventListener("click", () => {
      floor = b.dataset.floor!;
      sh.querySelectorAll("[data-floor]").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
    }),
  );
  $("rs-cancel").addEventListener("click", closeSheet);
  $("rs-save").addEventListener("click", () => {
    checkpoint();
    r.name = ($("rs-name") as HTMLInputElement).value.trim() || r.name;
    r.floor = floor;
    if (rect) {
      const nw = fromU(Number(($("rs-w") as HTMLInputElement).value));
      const nh = fromU(Number(($("rs-h") as HTMLInputElement).value));
      if (nw >= 50 && nh >= 50 && nw <= 10000 && nh <= 10000) {
        const x0 = Math.min(...xs);
        const y0 = Math.min(...ys);
        r.pts = r.pts.map((p) => ({ x: p.x > x0 + 0.5 ? x0 + nw : x0, y: p.y > y0 + 0.5 ? y0 + nh : y0 }));
      }
    }
    closeSheet();
    changed();
  });
}

function openingSheet(op: Opening): void {
  if (!proj) return;
  const metric = proj.unit === "metric";
  const u = metric ? "cm" : "in";
  openSheet(`<h3>${OPEN_NAME[op.kind]}</h3><p class="sub">Standard doors are 76–90 cm wide.</p>
    <label class="field">Width (${u})<input id="os-w" type="number" inputmode="decimal" value="${metric ? Math.round(op.width) : Math.round((op.width / 2.54) * 10) / 10}" /></label>
    <div class="sheet-actions"><button id="os-cancel" class="ghost-btn">Cancel</button><button id="os-save" class="solid-btn">Save</button></div>`);
  $("os-cancel").addEventListener("click", closeSheet);
  $("os-save").addEventListener("click", () => {
    const v = Number(($("os-w") as HTMLInputElement).value);
    const w = metric ? v : v * 2.54;
    const r = proj!.plan.rooms.find((x) => x.id === op.room);
    if (!r) return;
    const len = edge(r, op.edge).len;
    if (!(w >= 30 && w <= len)) return toast(`From 30 cm up to the wall's ${fmtLen(len, proj!.unit)}`);
    checkpoint();
    op.width = w;
    op.at = Math.max(w / 2, Math.min(len - w / 2, op.at));
    closeSheet();
    changed();
  });
}

function addCorner(r: Room): void {
  // split the longest edge in two; the new corner can then be dragged
  let best = 0;
  let bl = 0;
  for (let i = 0; i < r.pts.length; i++) {
    const l = edge(r, i).len;
    if (l > bl) {
      bl = l;
      best = i;
    }
  }
  checkpoint();
  const e = edge(r, best);
  const mid = { x: snap((e.a.x + e.b.x) / 2, 5), y: snap((e.a.y + e.b.y) / 2, 5) };
  r.pts.splice(best + 1, 0, mid);
  // openings on later edges shift by one; ones on the split edge stay on its first half or move
  for (const o of proj!.plan.openings) {
    if (o.room !== r.id) continue;
    if (o.edge > best) o.edge += 1;
    else if (o.edge === best && o.at > bl / 2) {
      o.edge = best + 1;
      o.at -= bl / 2;
    }
  }
  changed();
  toast("Corner added in the middle of the longest wall: drag it");
}

function deleteSel(): void {
  if (!proj || !sel) return;
  checkpoint();
  const p = proj.plan;
  if (sel.type === "item") p.items = p.items.filter((i) => i.id !== sel!.id);
  else if (sel.type === "opening") p.openings = p.openings.filter((o) => o.id !== sel!.id);
  else {
    const id = sel.id;
    p.rooms = p.rooms.filter((r) => r.id !== id);
    p.openings = p.openings.filter((o) => o.room !== id);
  }
  sel = null;
  changed();
}

function duplicateSel(): void {
  if (!proj || !sel) return;
  const s = findSel();
  if (!s) return;
  checkpoint();
  if (sel.type === "item") {
    const it = { ...(s as Item), id: newId("i"), x: (s as Item).x + 30, y: (s as Item).y + 30 };
    proj.plan.items.push(it);
    sel = { type: "item", id: it.id };
  } else if (sel.type === "room") {
    const r = s as Room;
    const xs = r.pts.map((p) => p.x);
    const w = Math.max(...xs) - Math.min(...xs);
    const copy: Room = { ...r, id: newId("r"), name: `${r.name} copy`, pts: r.pts.map((p) => ({ x: p.x + w, y: p.y })) };
    proj.plan.rooms.push(copy);
    sel = { type: "room", id: copy.id };
  }
  changed();
}

function moreSheet(): void {
  if (!proj) return;
  const p = proj;
  openSheet(`<h3>${esc(p.name)}</h3><p class="sub">${fmtArea(totalArea(p.plan), p.unit)} · ${p.plan.rooms.length} rooms · ${p.plan.items.length} pieces</p>
    <button class="list-btn" id="mo-rename">Rename</button>
    <button class="list-btn" id="mo-units">Units <small>${p.unit === "metric" ? "Metres" : "Feet & inches"}</small></button>
    <button class="list-btn" id="mo-wall">Wall thickness <small>${fmtLen(p.plan.wall, p.unit, true)}</small></button>
    <button class="list-btn" id="mo-pdf">Export PDF to scale</button>
    <button class="list-btn" id="mo-png">Export picture of the plan</button>
    <button class="list-btn" id="mo-csv">Export room sizes</button>
    <button class="list-btn danger" id="mo-del">Delete plan</button>`);
  $("mo-rename").addEventListener("click", () => {
    openSheet(`<h3>Rename</h3><label class="field">Name<input id="rn-name" maxlength="60" value="${esc(p.name)}" /></label><div class="sheet-actions"><button id="rn-cancel" class="ghost-btn">Cancel</button><button id="rn-save" class="solid-btn">Save</button></div>`);
    $("rn-cancel").addEventListener("click", closeSheet);
    $("rn-save").addEventListener("click", () => {
      p.name = ($("rn-name") as HTMLInputElement).value.trim() || p.name;
      closeSheet();
      changed();
    });
  });
  $("mo-units").addEventListener("click", () => {
    p.unit = p.unit === "metric" ? "imperial" : "metric";
    closeSheet();
    changed();
    toast(p.unit === "metric" ? "Showing metres" : "Showing feet and inches");
  });
  $("mo-wall").addEventListener("click", () => {
    const opts = [10, 12, 15, 20, 25, 30];
    openSheet(`<h3>Wall thickness</h3><p class="sub">Inside walls are usually 10–12 cm, outside walls 25–30 cm.</p><div class="opt-row" style="flex-wrap:wrap">${opts.map((v) => `<button class="kchip" data-wall="${v}" aria-checked="${p.plan.wall === v}">${fmtLen(v, p.unit, true)}</button>`).join("")}</div>`);
    document.querySelectorAll<HTMLButtonElement>("[data-wall]").forEach((b) =>
      b.addEventListener("click", () => {
        checkpoint();
        p.plan.wall = Number(b.dataset.wall);
        closeSheet();
        changed();
      }),
    );
  });
  $("mo-pdf").addEventListener("click", () => void exportPdf());
  $("mo-png").addEventListener("click", () => void exportPlanImage());
  $("mo-csv").addEventListener("click", () => void exportCsv());
  $("mo-del").addEventListener("click", () =>
    confirmSheet(`Delete "${esc(p.name)}"?`, "The plan is removed from this phone. This can't be undone.", "Delete", true, async () => {
      clearTimeout(saveTimer);
      metas = await call<Meta[]>("delete_project", { id: p.id });
      proj = null;
      renderProjects();
      show("projects");
      toast("Plan deleted");
    }),
  );
}

// ---- Exports -----------------------------------------------------------------------------------

async function exportPdf(): Promise<void> {
  if (!proj) return;
  closeSheet();
  await saveNow();
  try {
    const date = new Date().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    const path = await call<string>("export_pdf", { id: proj.id, date });
    if (onMobile) await share([path], "application/pdf", proj.name);
    else toast("PDF written");
    noteGoodMoment();
    askIfDue(4);
  } catch (e) {
    err(e);
  }
}

async function exportCsv(): Promise<void> {
  if (!proj) return;
  closeSheet();
  await saveNow();
  try {
    const path = await call<string>("export_csv", { id: proj.id });
    if (onMobile) await share([path], "text/csv", `${proj.name}: room sizes`);
    else toast("Room list written");
  } catch (e) {
    err(e);
  }
}

/** The plan drawn on white for a picture: rooms, walls, doors, furniture, names and areas. */
function planImageSvg(W: number): { svg: string; w: number; h: number } {
  const plan = proj!.plan;
  const b = bounds(plan) ?? { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const pad = 60;
  const s = (W - 2 * pad) / (b.maxX - b.minX || 1);
  const H = Math.round((b.maxY - b.minY) * s + 2 * pad + 80);
  const saved = { ...view };
  view = { x: b.minX - pad / s, y: b.minY - pad / s, s };
  const plainSel = sel;
  sel = null;
  // reuse the editor's drawing, into a string
  const T = `translate(${(-view.x * s).toFixed(2)} ${(-view.y * s).toFixed(2)}) scale(${s.toFixed(5)})`;
  let o = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/><g transform="${T}">`;
  for (const r of plan.rooms) o += `<polygon points="${r.pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="${FLOOR_TINT[r.floor] ?? "#f4f4f4"}"/>`;
  for (const it of plan.items) o += `<g transform="translate(${it.x} ${it.y}) rotate(${it.rot})">${kindOf(it.kind).draw(it.w, it.d).replace(/vector-effect="non-scaling-stroke"/g, "").replace(/stroke-width="1.4"/g, `stroke-width="${(1.6 / s).toFixed(2)}"`)}</g>`;
  for (const r of plan.rooms) o += `<polygon points="${r.pts.map((p) => `${p.x},${p.y}`).join(" ")}" fill="none" stroke="#1d2433" stroke-width="${plan.wall}" stroke-linejoin="miter"/>`;
  for (const op of plan.openings) {
    const gm = openingGeom(plan, op);
    if (!gm) continue;
    o += `<line x1="${gm.s.x}" y1="${gm.s.y}" x2="${gm.e.x}" y2="${gm.e.y}" stroke="${FLOOR_TINT[gm.room.floor] ?? "#fff"}" stroke-width="${plan.wall + 2 / s}"/>`;
    if (op.kind === "door") {
      const sweep = cross(gm.hinge, gm.leaf, gm.other) > 0 ? 1 : 0;
      o += `<line x1="${gm.hinge.x}" y1="${gm.hinge.y}" x2="${gm.leaf.x}" y2="${gm.leaf.y}" stroke="#1d2433" stroke-width="${2 / s}"/><path d="M${gm.leaf.x} ${gm.leaf.y} A${op.width} ${op.width} 0 0 ${sweep} ${gm.other.x} ${gm.other.y}" fill="none" stroke="#7a8496" stroke-width="${1.2 / s}"/>`;
    } else if (op.kind === "window") {
      o += `<line x1="${gm.s.x}" y1="${gm.s.y}" x2="${gm.e.x}" y2="${gm.e.y}" stroke="#2f5bea" stroke-width="${2 / s}"/>`;
    }
  }
  o += "</g>";
  for (const r of plan.rooms) {
    const c = S(centroid(r.pts));
    o += `<text x="${c.x}" y="${c.y - 4}" text-anchor="middle" font-size="26" font-weight="700" fill="#1d2433" font-family="sans-serif">${esc(r.name)}</text><text x="${c.x}" y="${c.y + 26}" text-anchor="middle" font-size="21" fill="#5f6675" font-family="sans-serif">${fmtArea(area(r.pts), proj!.unit)}</text>`;
  }
  o += `<text x="${pad}" y="${H - 30}" font-size="26" font-weight="700" fill="#1d2433" font-family="sans-serif">${esc(proj!.name)} · ${fmtArea(totalArea(plan), proj!.unit)}</text><text x="${W - pad}" y="${H - 30}" text-anchor="end" font-size="20" fill="#8a93a6" font-family="sans-serif">Roomwright</text></svg>`;
  view = saved;
  sel = plainSel;
  return { svg: o, w: W, h: H };
}

function svgToPng(svg: string, w: number, h: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a))) : reject(new Error("Couldn't draw the picture"))), "image/png");
    };
    img.onerror = () => reject(new Error("Couldn't draw the picture"));
    img.src = url;
  });
}

async function savePng(svg: string, w: number, h: number, name: string): Promise<void> {
  try {
    const bytes = await svgToPng(svg, w, h);
    const path = await callRaw<string>("save_image", bytes, { "x-name": encodeURIComponent(name) });
    if (onMobile) await share([path], "image/png", name);
    else toast("Picture written");
  } catch (e) {
    err(e);
  }
}

async function exportPlanImage(): Promise<void> {
  if (!proj) return;
  closeSheet();
  const { svg, w, h } = planImageSvg(1800);
  await savePng(svg, w, h, `${proj.name} plan`);
}

async function export3dImage(): Promise<void> {
  if (!proj) return;
  closeSheet();
  const svg = renderIso(proj.plan, yaw, 1800, 1300, v3Room).replace("<svg ", '<svg style="background:#fbfaf7" ');
  await savePng(svg.replace(">", `><rect width="1800" height="1300" fill="#fbfaf7"/>`), 1800, 1300, `${proj.name} 3D`);
}

// ---- Furniture library -------------------------------------------------------------------------

function renderLibrary(): void {
  $("lib-cats").innerHTML = CATS.map(([k, l]) => `<button class="cat" role="tab" id="lib-cat-${k}" data-cat="${k}" aria-selected="${!libQuery && k === libCat}">${l}</button>`).join("");
  const q = libQuery.trim().toLowerCase();
  const list = q ? KINDS.filter((k) => k.name.toLowerCase().includes(q) || k.key.includes(q) || k.cat.includes(q)) : KINDS.filter((k) => k.cat === libCat && k.key !== "box");
  const unit = proj?.unit ?? "metric";
  $("lib-head").innerHTML = `<span>${q ? `${list.length} found` : `${CATS.find((c) => c[0] === libCat)![1]} · ${list.length} pieces`}</span><small>Tap to place · sizes editable</small>`;
  const icon = (key: string) => {
    const k = kindOf(key);
    const f = Math.min(70 / k.w, 50 / k.d) * 0.95;
    return `<svg width="78" height="56" viewBox="-39 -28 78 56" aria-hidden="true"><g transform="scale(${f.toFixed(4)})">${k.draw(k.w, k.d)}</g></svg>`;
  };
  $("lib-grid").innerHTML =
    list.map((k) => `<button class="lib-item" id="lib-item-${k.key}" data-add="${k.key}">${icon(k.key)}<b>${esc(k.name)}</b><small>${unit === "metric" ? `${k.w}×${k.d}` : fmtSize(k.w, k.d, unit)}</small></button>`).join("") +
    `<button class="lib-item custom" id="lib-custom"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#2f5bea" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M12 8v8M8 12h8"/></svg><b>Custom shape</b><small>any size</small></button>`;
}

function fitSheet(): void {
  if (!proj) return;
  const metric = proj.unit === "metric";
  const u = metric ? "cm" : "in";
  openSheet(`<h3>Will it fit?</h3><p class="sub">Type the size from the shop. It's placed in the middle of your plan to move around.</p>
    <label class="field">What is it?<input id="fit-label" maxlength="40" placeholder="New sofa" /></label>
    <div class="row2"><label class="field">Width (${u})<input id="fit-w" type="number" inputmode="decimal" placeholder="${metric ? 220 : 87}" /></label><label class="field">Depth (${u})<input id="fit-d" type="number" inputmode="decimal" placeholder="${metric ? 95 : 37}" /></label></div>
    <div class="sheet-actions"><button id="fit-cancel" class="ghost-btn">Cancel</button><button id="fit-add" class="solid-btn">Place it</button></div>`);
  $("fit-cancel").addEventListener("click", closeSheet);
  $("fit-add").addEventListener("click", () => {
    const k = metric ? 1 : 2.54;
    const w = Number(($("fit-w") as HTMLInputElement).value) * k;
    const d = Number(($("fit-d") as HTMLInputElement).value) * k;
    if (!(w >= 5 && d >= 5 && w <= 2000 && d <= 2000)) return toast("Type a width and depth");
    closeSheet();
    addItem("box", w, d, ($("fit-label") as HTMLInputElement).value.trim() || "New piece");
  });
}

// ---- 3D -----------------------------------------------------------------------------------------

function render3d(): void {
  if (!proj) return;
  $("v3-title").textContent = v3Room ? `${proj.plan.rooms.find((r) => r.id === v3Room)?.name ?? "Room"} in 3D` : `${proj.name} in 3D`;
  const box = $("v3-view");
  const w = box.clientWidth || 390;
  box.innerHTML = renderIso(proj.plan, yaw, w, 330, v3Room);
  $("v3-rooms").innerHTML =
    `<button class="cat" role="tab" id="v3-room-all" data-v3room="" aria-selected="${!v3Room}">Whole plan</button>` +
    proj.plan.rooms.map((r) => `<button class="cat" role="tab" id="v3-room-${r.id}" data-v3room="${r.id}" aria-selected="${v3Room === r.id}">${esc(r.name)}</button>`).join("");
  const targets = v3Room ? proj.plan.rooms.filter((r) => r.id === v3Room) : proj.plan.rooms;
  const cur = targets.length && targets.every((r) => r.floor === targets[0].floor) ? targets[0].floor : "";
  $("v3-floor-lbl").textContent = v3Room ? "Floor" : "Floor (every room)";
  $("v3-floors").innerHTML = FLOORS.map(([k, l, c]) => `<button class="swatch" role="radio" id="v3-floor-${k}" data-v3floor="${k}" aria-checked="${k === cur}"><i style="background:${c}"></i>${l}</button>`).join("");
  $("v3-walls").innerHTML = WALLS.map(([k, l, c]) => `<button class="wdot" role="radio" id="v3-wall-${k}" data-v3wall="${k}" aria-checked="${proj!.plan.wallColor === k}" aria-label="Wall colour: ${l}" style="background:${c}"></button>`).join("");
  $("x-csv-unit").textContent = proj.unit === "metric" ? "list in m²" : "list in ft²";
}

function imageChoice(): void {
  openSheet(`<h3>Export a picture</h3><p class="sub">A PNG you can send or print.</p><button class="list-btn" id="xi-plan">The floor plan</button><button class="list-btn" id="xi-3d">This 3D view</button>`);
  $("xi-plan").addEventListener("click", () => void exportPlanImage());
  $("xi-3d").addEventListener("click", () => void export3dImage());
}

// ---- Sheets -------------------------------------------------------------------------------------

function openSheet(html: string): HTMLElement {
  const s = $("sheet");
  s.innerHTML = html;
  s.hidden = false;
  $("scrim").hidden = false;
  return s;
}

function closeSheet(): void {
  $("sheet").hidden = true;
  $("scrim").hidden = true;
}

function confirmSheet(title: string, text: string, yes: string, danger: boolean, onYes: () => void): void {
  openSheet(`<h3>${title}</h3><p class="sub">${text}</p><div class="sheet-actions"><button id="c-no" class="ghost-btn">Cancel</button><button id="c-yes" class="solid-btn${danger ? " danger" : ""}">${yes}</button></div>`);
  $("c-no").addEventListener("click", closeSheet);
  $("c-yes").addEventListener("click", () => {
    closeSheet();
    onYes();
  });
}

// ---- Wiring ---------------------------------------------------------------------------------------

function wire(): void {
  const svg = $("plan-svg");
  svg.addEventListener("pointerdown", onDown);
  svg.addEventListener("pointermove", onMove);
  svg.addEventListener("pointerup", onUp);
  svg.addEventListener("pointercancel", onUp);
  svg.addEventListener("wheel", (e) => {
    e.preventDefault();
    const sp = { x: e.offsetX, y: e.offsetY };
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, sp.x, sp.y);
  });
  window.addEventListener("resize", () => {
    if (screen === "editor") draw();
    if (screen === "3d") render3d();
  });
  $("scrim").addEventListener("click", closeSheet);
  $("btn-new").addEventListener("click", newPlanSheet);
  $("ed-back").addEventListener("click", async () => {
    await saveNow();
    await loadProjects();
    show("projects");
  });
  $("ed-title").addEventListener("click", moreSheet);
  $("ed-more").addEventListener("click", moreSheet);
  $("ed-undo").addEventListener("click", undo);
  $("ed-redo").addEventListener("click", redo);
  $("ed-3d").addEventListener("click", () => {
    v3Room = null;
    show("3d");
  });
  $("zoom-in").addEventListener("click", () => zoomAt(1.25, stageSize().w / 2, stageSize().h / 2));
  $("zoom-out").addEventListener("click", () => zoomAt(0.8, stageSize().w / 2, stageSize().h / 2));
  $("zoom-fit").addEventListener("click", fit);
  $("snap-chip").addEventListener("click", () => {
    snapOn = !snapOn;
    $("snap-chip").setAttribute("aria-pressed", String(snapOn));
    selCard();
  });
  document.querySelectorAll<HTMLButtonElement>(".tool").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.dataset.tool === "furniture") {
        libQuery = "";
        ($("lib-search") as HTMLInputElement).value = "";
        renderLibrary();
        show("library");
      } else setTool(b.dataset.tool as Tool);
    }),
  );
  $("lib-back").addEventListener("click", () => show("editor"));
  $("lib-search").addEventListener("input", (e) => {
    libQuery = (e.target as HTMLInputElement).value;
    renderLibrary();
  });
  $("lib-fit").addEventListener("click", fitSheet);
  $("v3-back").addEventListener("click", () => show("editor"));
  $("v3-left").addEventListener("click", () => {
    yaw = (yaw + 45) % 360;
    render3d();
  });
  $("v3-right").addEventListener("click", () => {
    yaw = (yaw + 315) % 360;
    render3d();
  });
  $("x-pdf").addEventListener("click", () => void exportPdf());
  $("x-image").addEventListener("click", imageChoice);
  $("x-csv").addEventListener("click", () => void exportCsv());
  // drag sideways on the 3D view to turn it
  let turn: { x: number; yaw: number } | null = null;
  const v = $("v3-view");
  v.addEventListener("pointerdown", (e) => (turn = { x: e.clientX, yaw }));
  v.addEventListener("pointermove", (e) => {
    if (!turn || !proj) return;
    const ny = (turn.yaw + (e.clientX - turn.x) * 0.5 + 360) % 360;
    if (Math.abs(ny - yaw) >= 2) {
      yaw = ny;
      $("v3-view").innerHTML = renderIso(proj.plan, yaw, $("v3-view").clientWidth || 390, 330, v3Room);
    }
  });
  v.addEventListener("pointerup", () => (turn = null));
  v.addEventListener("pointercancel", () => (turn = null));

  document.addEventListener("click", async (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[id], [data-open], [data-more], [data-add], [data-cat], [data-okind], [data-v3room], [data-v3floor], [data-v3wall]");
    if (!t) return;
    if (t.dataset.more) {
      e.stopPropagation();
      return projectMenu(t.dataset.more);
    }
    if (t.dataset.open) {
      try {
        openEditor(await call<Project>("open_project", { id: t.dataset.open }));
      } catch (x) {
        err(x);
      }
      return;
    }
    if (t.dataset.add) return addItem(t.dataset.add);
    if (t.dataset.cat) {
      libCat = t.dataset.cat as Cat;
      libQuery = "";
      ($("lib-search") as HTMLInputElement).value = "";
      return renderLibrary();
    }
    if (t.dataset.okind) {
      openKind = t.dataset.okind as OpeningKind;
      return selCard();
    }
    if (t.dataset.v3room !== undefined) {
      v3Room = t.dataset.v3room || null;
      return render3d();
    }
    if (t.dataset.v3floor && proj) {
      checkpoint();
      for (const r of proj.plan.rooms) if (!v3Room || r.id === v3Room) r.floor = t.dataset.v3floor;
      scheduleSave();
      return render3d();
    }
    if (t.dataset.v3wall && proj) {
      checkpoint();
      proj.plan.wallColor = t.dataset.v3wall;
      scheduleSave();
      return render3d();
    }
    const s = findSel();
    switch (t.id) {
      case "btn-new-2":
        return newPlanSheet();
      case "lib-custom":
        return addItem("box");
      case "m-clear":
        measure = null;
        return draw();
      case "sel-rotate":
        if (s && sel?.type === "item") {
          checkpoint();
          (s as Item).rot = ((s as Item).rot + 90) % 360;
          changed();
        }
        return;
      case "sel-dup":
        return duplicateSel();
      case "sel-del":
        return deleteSel();
      case "sel-size":
        if (s && sel?.type === "item") itemSheet(s as Item);
        else if (s && sel?.type === "opening") openingSheet(s as Opening);
        return;
      case "sel-edit":
        if (s && sel?.type === "room") roomSheet(s as Room);
        return;
      case "sel-corner":
        if (s && sel?.type === "room") addCorner(s as Room);
        return;
      case "sel-flip":
        if (s && sel?.type === "opening") {
          checkpoint();
          (s as Opening).flip = !(s as Opening).flip;
          changed();
        }
        return;
      case "sel-swing":
        if (s && sel?.type === "opening") {
          checkpoint();
          (s as Opening).out = !(s as Opening).out;
          changed();
        }
        return;
    }
  });

  // Android back: close a sheet, then step back through the screens, then leave
  history.replaceState({ root: true }, "");
  history.pushState({}, "");
  window.addEventListener("popstate", () => {
    if (!$("sheet").hidden) closeSheet();
    else if (screen === "library" || screen === "3d") show("editor");
    else if (screen === "editor") void saveNow().then(loadProjects).then(() => show("projects"));
    else {
      history.back();
      return;
    }
    history.pushState({}, "");
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) void saveNow();
  });
}

// Screen tests drive the editor through these (pointer gestures are covered by the same code).
(window as unknown as { __rw: unknown }).__rw = {
  state: () => ({ screen, tool, sel, rooms: proj?.plan.rooms.length, items: proj?.plan.items.length, openings: proj?.plan.openings.length, view: { ...view } }),
  toScreen: (x: number, y: number) => {
    const p = S({ x, y });
    const r = $("plan-svg").getBoundingClientRect();
    return { x: p.x + r.left, y: p.y + r.top };
  },
  plan: () => proj?.plan,
  /** A finger on the plan: taps or drags through plan points (cm), one pointer. */
  gesture: async (pts: [number, number][]) => {
    const svg = $("plan-svg");
    const r = svg.getBoundingClientRect();
    const at = (x: number, y: number) => {
      const q = S({ x, y });
      return { clientX: q.x + r.left, clientY: q.y + r.top, pointerId: 41, pointerType: "touch", isPrimary: true, bubbles: true };
    };
    const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
    svg.dispatchEvent(new PointerEvent("pointerdown", at(...pts[0])));
    for (const p of pts.slice(1)) {
      await wait(30);
      svg.dispatchEvent(new PointerEvent("pointermove", at(...p)));
    }
    await wait(30);
    svg.dispatchEvent(new PointerEvent("pointerup", at(...pts[pts.length - 1])));
    await wait(100);
    return JSON.stringify({ tool, sel, rooms: proj?.plan.rooms.length, items: proj?.plan.items.length, openings: proj?.plan.openings.length });
  },
};

async function start(): Promise<void> {
  if (!inApp) {
    const { mockBackend } = await import("./mock");
    setMock(mockBackend());
  }
  // starter thumbnails come from the same layouts the app creates
  const { starterPlans } = await import("./starters");
  Object.assign(STARTERS, starterPlans());
  wire();
  await loadProjects();
  void setupChrome("#ece9e1", false);
}

void start();
