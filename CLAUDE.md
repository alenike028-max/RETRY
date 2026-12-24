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
- Respect licences: no real car brands, recognisable real car designs, or protected music. Record every third-party asset with source, author, and licence in `docs/ASSETS.md`.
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
- `src/world/`: test circuit, noise, Rapier world. `TestTrack` implements the `Ground` interface used by the wheels.
- `tests/`: headless simulations. Extend these when tuning handling.
- `src/input/`: keyboard and gamepad, merged into one `DriveInput`. One-shot commands are `Action`s.
- `src/game/`: `Game` owns the loop and wires physics, input, rendering, and the store together.
- `src/render/`: Three.js scene through `three/webgpu` and TSL. `CameraRig` and `SkidTrail` have no GPU code, so they are unit tested.
- `src/state/store.ts`: what the interface shows. The game writes it, React reads it.
- `src/ui/`: React HUD and menus. All text is in `i18n.ts`, in Italian and English.

## Conventions

- Vehicle frame: +Y up, +Z forward, +X left. Origin is the centre of mass. SI units.
- Steering input: -1 left, 1 right. Wheel angle: positive to the left.
- Physics runs at a fixed 240 Hz; rendering interpolates between steps.
- Keep the game loop outside React.
- TypeScript stays on 6.0 while `typescript-eslint` does not support 7.
