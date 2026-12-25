# RETRY

Realistic, modern-looking rally game for desktop browsers. Personal project by Ale.
Read `docs/PLAN.md` for agreed decisions, milestones, and current status before working.
The full original brief is in `docs/BRIEF.md`.

## Working agreement

- Reply to the user in Italian. Code, comments, docs in code, and commits are in English.
- Work on one milestone at a time. When it is done, explain what changed and how to try it, then wait for the user's OK before starting the next.
- Small atomic commits, Conventional Commits format.
- Commits must be authored with the user's own name and email. Check `git config user.name` and `git config user.email` before the first commit. If either is missing or is not the user's, ask. Never invent an identity.
- Run `npm run check` (lint, tests, typecheck, build) before every commit.
- Report problems and limits immediately. Give honest opinions, including when they contradict the user's idea.
- Respect licences: apart from the two cars and the driver that the user chose to publish on 2026-12-25 (see `docs/ASSETS.md`), no real car brands, recognisable real car designs, or protected music. Record every third-party asset with source, author, and licence in `docs/ASSETS.md`.
- Free assets only.
- Do all Blender work yourself; do not ask the user to model. Blender needs to be open with its MCP add-on server running.
- Do not add the game to the user's portfolio until the user asks.

## Commands

- `npm run dev`: local server
- `npm test`: unit and physics simulation tests
- `npm run lint`, `npm run typecheck`, `npm run build`
- `npm run check`: all of the above

## Architecture

- `src/physics/`: vehicle model. No rendering, DOM, or React imports.
  - Rapier integrates the chassis and resolves collisions. Suspension, tyres, and drivetrain are custom (`vehicle.ts`, `tire.ts`, `drivetrain.ts`).
  - Wheel spin is solved implicitly from tyre secant stiffness. Keep it that way: an explicit solve is unstable at 240 Hz.
  - `assists.ts` holds the only differences between Arcade and Simcade.
  - `damage.ts` turns collisions into broken panels, parts, wheels, and engine.
- `src/world/`: `route.ts` lays out a road from a `StageSpec`, `stage.ts` answers ground queries (`Ground`), `tile.ts` builds terrain and road chunks, `streamer.ts` loads them around the car. No rendering imports.
  - `roadside.ts` plans spectators, parked and crashed cars, checkpoints' arches, and service parks. Sponsor names there must stay invented.
- `src/input/`: keyboard and gamepad, merged into one `DriveInput`. One-shot commands are `Action`s. Keys are in `bindings.ts`.
- `src/game/`: `Game` owns the loop, the phases, and the commands from the interface. `Session` is one run, rebuilt at every restart. `course.ts` detects checkpoints and cutting. `cars.ts` lists cars and upgrades.
- `src/render/`: Three.js scene through `three/webgpu` and TSL. `environment.ts` holds values shared by all shaders. `CameraRig` and `SkidTrail` have no GPU code, so they are unit tested.
  - Keep `smoothstep` edges in ascending order: WGSL leaves the reverse undefined.
  - Very distant objects must be transparent, or the ambient occlusion pass turns them black.
- `src/audio/`: synthesised sounds and the co-driver's voice.
- `src/music/`: player for the user's own files. `library.ts` (playlists, queue) and `tags.ts` (titles, covers) are pure; `storage.ts` is IndexedDB. Never upload or bundle songs.
- `src/state/`: `store.ts` is what the interface shows; the game writes it, React reads it. `profile.ts` is what is saved in the browser.
- `src/ui/`: React HUD and menus. All text is in `i18n.ts` and `notes.ts`, in Italian and English.
- `public/models/`: third-party models. The game must work if a car or the driver is missing.
- `src/ui/Credits.tsx`: the author and the credits required by the model licences. Keep it in step with `docs/ASSETS.md`.
- `tests/`: headless simulations. Extend these when tuning handling.
- `tools/blender/`: scripts that convert downloaded models.

## Conventions

- Vehicle frame: +Y up, +Z forward, +X left. Origin is the centre of mass. SI units.
- Steering input: -1 left, 1 right. Wheel angle: positive to the left.
- Physics runs at a fixed 240 Hz; rendering interpolates between steps.
- Keep the game loop outside React.
- TypeScript stays on 6.0 while `typescript-eslint` does not support 7.
