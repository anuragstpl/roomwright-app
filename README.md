# Roomwright

A floor planner for Android and iOS. Draw your rooms to scale, add doors and windows, place
furniture from a library of 40 pieces (or type the size of something you're about to buy),
measure anything, then turn the plan round in 3D and try floors and wall colours. Export a
PDF to scale, a picture, or a list of room sizes. Free, with one banner ad: no watermark, no
credits, no account, no limit on plans or rooms.

Built with [Tauri 2](https://tauri.app): a Rust core shared by Android and iOS, and an
HTML/TypeScript interface.

## What it fixes

The 1- and 2-star reviews of popular room planners keep coming back to the same things, so:

- **"Exports are watermarked or need credits"**: PDF, picture and room-size exports are free
  and unmarked.
- **"It wants an account before I can draw"**: there is no account; plans stay on the phone.
- **"It's built for a tablet and a mouse"**: one-thumb tools, big handles, pinch to zoom,
  snapping to corners and walls, and undo for everything.
- **"I can't tell if the sofa will fit"**: "Will it fit?" takes the size from the shop and
  drops it on the plan.

## Layout

| Path | What |
| --- | --- |
| `crates/roomwright-core` | Plans, rooms, openings and furniture; starter layouts; the PDF drawn to scale; CSV (with tests) |
| `src-tauri` | App commands: plans on disk, exports |
| `plugins/mobilekit` | Native bits: AdMob banner, insets, share sheet, rating prompt (Kotlin + Swift) |
| `src` | Screens: plans, editor, furniture library, 3D view |
| `branding` | Icon and store graphics |

## Build

```
npm ci
npm run tauri android build -- --aab
```

Tests: `cargo test --manifest-path crates/roomwright-core/Cargo.toml`.
Browser preview of the screens: `npm run dev` (add `?sample=1` for two sample plans).
Starter layouts for the screens: `cargo run --example starters_json > ../../src/starters.json`
in `crates/roomwright-core`.

Privacy policy: [PRIVACY.md](PRIVACY.md).
