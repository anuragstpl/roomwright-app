// A stand-in for the Rust commands when the screens run in a plain browser (design work and
// screen tests on a computer). ?sample=1 starts with the two-bed flat already made.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { starterPlans } from "./starters";
import { totalArea, type Project } from "./geom";

export function mockBackend(): (cmd: string, args?: Record<string, unknown>) => Promise<unknown> {
  const projects: Project[] = [];
  const starters = starterPlans();
  let n = 0;
  const make = (name: string, starter: string, unit: "metric" | "imperial"): Project => {
    const t = Date.now() - 1000 * n;
    return { id: `p${++n}`, name, unit, plan: JSON.parse(JSON.stringify(starters[starter] ?? starters.blank)), createdMs: t, updatedMs: t, version: 1 };
  };
  if (new URLSearchParams(location.search).get("sample")) {
    projects.push(make("Flat 4B", "flat", "metric"));
    projects.push(make("Mum's studio", "studio", "metric"));
  }
  const metas = () =>
    [...projects]
      .sort((a, b) => b.updatedMs - a.updatedMs)
      .map((p) => ({ id: p.id, name: p.name, unit: p.unit, area: totalArea(p.plan) / 10000, rooms: p.plan.rooms.length, items: p.plan.items.length, updatedMs: p.updatedMs, plan: p.plan }));
  const get = (id: string) => {
    const p = projects.find((x) => x.id === id);
    if (!p) throw new Error("That plan couldn't be found.");
    return p;
  };
  return async (cmd, a: any = {}) => {
    switch (cmd) {
      case "list_projects":
        return metas();
      case "create_project": {
        const p = make(a.spec.name, a.spec.starter, a.spec.unit);
        projects.push(p);
        return JSON.parse(JSON.stringify(p));
      }
      case "open_project":
        return JSON.parse(JSON.stringify(get(a.id)));
      case "save_project": {
        const p = get(a.project.id);
        Object.assign(p, JSON.parse(JSON.stringify(a.project)), { updatedMs: Date.now() });
        return JSON.parse(JSON.stringify(p));
      }
      case "duplicate_project": {
        const p = JSON.parse(JSON.stringify(get(a.id)));
        p.id = `p${++n}`;
        p.name += " (copy)";
        p.updatedMs = Date.now();
        projects.push(p);
        return metas();
      }
      case "delete_project":
        projects.splice(projects.findIndex((x) => x.id === a.id), 1);
        return metas();
      case "export_pdf":
      case "export_csv":
      case "save_image":
        return "/tmp/export";
      default:
        throw new Error(`unknown command ${cmd}`);
    }
  };
}
