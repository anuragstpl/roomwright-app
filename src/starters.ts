// The starter layouts, generated from the Rust engine (crates/roomwright-core/examples/starters_json.rs).
import data from "./starters.json";
import type { Plan } from "./geom";

export function starterPlans(): Record<string, Plan> {
  return JSON.parse(JSON.stringify(data)) as Record<string, Plan>;
}
