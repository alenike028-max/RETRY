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
- Respect licences: apart from the cars and the driver that the user chose to publish on 2026-12-25 (see `docs/ASSETS.md`), no real car brands, recognisable real car designs, or protected music. Record every third-party asset with source, author, and licence in `docs/ASSETS.md`.
- Free assets only.
- Do all Blender work yourself; do not ask the user to model. Blender needs to be open with its MCP add-on server running.
- The game is in the user's portfolio (project page, trailer, arcade cabinet). The trailer is made with `tools/trailer/`.

## Commands

- `npm run dev`: local server
- `npm test`: unit and physics simulation tests
- `npm run lint`, `npm run typecheck`, `npm run build`
- `npm run check`: all of the above

## Architecture

- `src/physics/`: vehicle model. No rendering, DOM, or React imports.
  - Rapier integrates the chassis and resolves collisions. Suspension, tyres, and drivetrain are custom (`vehicle.ts`, `tire.ts`, `drivetrain.ts`).
  - Wheel spin is solved implicitly from tyre secant stiffness. Keep it that way: an explicit solve is unstable at 240 Hz.
  - `assists.ts` holds the only differences between Arcade and Simcade. Arcade must stay easy and hardly slide; Simcade slides but can be caught (`tests/handling.test.ts`).
  - `damage.ts` turns collisions into broken panels, parts, wheels, headlights, radiator, and engine. `heat.ts` is the engine temperature once the radiator leaks.
  - `Tune` also carries the chassis set-up (`PRESETS` in `game/cars.ts`). The torque curve is flat, so short gears get a little extra pull in `vehicle.ts`; without it they would only cost speed.
- `src/world/`: `route.ts` lays out a road from a `StageSpec`, `stage.ts` answers ground queries (`Ground`), `tile.ts` builds terrain and road chunks, `streamer.ts` loads them around the car. No rendering imports.
  - `roadside.ts` plans spectators, parked and crashed cars, checkpoints' arches, and service parks. Sponsor names there must stay invented.
  - `fauna.ts` says which animals live in each landscape. A `frozen` stage in `stages.ts` stays snowy in any weather, and its rain falls as snow.
- `src/input/`: keyboard and gamepad, merged into one `DriveInput`. One-shot commands are `Action`s. Keys are in `bindings.ts`.
- `src/game/`: `Game` owns the loop, the phases, and the commands from the interface. `Session` is one run, rebuilt at every restart. `course.ts` detects checkpoints and cutting. `cars.ts` lists cars and upgrades.
  - `event.ts` turns a free run, a daily challenge, or a cup stage into a `RunPlan`. The same plan must give the same run: anything random on a stage comes from its `luck`.
  - `economy.ts` (credits) and `cup.ts` (championships, service park) are pure rules.
  - `style.ts` (drift and jump points), `awards.ts`, and `ghostGap.ts` are pure rules too.
  - `rivals.ts` drives the other cars of a championship. Their times come from `cup.ts`, so the road agrees with the standings. They launch as hard as the player's car can and give the gained time back little by little. They follow the road, avoid the player and accidents, and touch only cars. Their mistakes (`mishapOf`) come from the cup's seed too: they run wide, puncture, or retire on the road and in the standings alike. The tape records them for the replay.
  - `knockout.ts` holds the arena, the bracket, and the heats of the knock-out. The heat goes to whoever crosses the line first, so the opponent's real arrival counts, not its planned time.
  - `legs.ts` has the difficulty levels (`RULES`), and draws the stages, weather, and kind of start of each championship from its seed. The drawn stages are saved with the cup, so later changes to the draw do not touch one under way. In a `snap` or `grid` start the light stays red for an unknown time and the car is free: leaving early costs 5 s. The knock-out uses the same levels and `heatAt` picks its place and weather for each round from `ARENAS`. `ARENAS[0]` must stay as it is: older saves use it.
  - `lost.ts` splits a run into stretches and says how much time each cost against the ghost.
  - `school.ts` has the lessons and the `Trainer` that checks the driving. A lesson has no clock, records, or ghost. The texts are in `ui/lessons.ts`.
  - `tape.ts` records a run and `Session.stepReplay` plays it back without simulating the car. `director.ts` chooses the cameras. `ghost.ts` is the compact recording that is saved and sent online.
- `src/render/`: Three.js scene through `three/webgpu` and TSL. `environment.ts` holds values shared by all shaders. `CameraRig` and `SkidTrail` have no GPU code, so they are unit tested.
  - Keep `smoothstep` edges in ascending order: WGSL leaves the reverse undefined.
  - Very distant objects must be transparent, or the ambient occlusion pass turns them black.
  - Crowds, parked cars, props, and grass sit on `DETAIL_LAYER`, which that pass skips. Drawing them twice costs frames at the crowded start.
  - `snow.ts` whitens any material when it snows. `beast.ts` plays the animals' clips.
- `src/audio/`: synthesised sounds and the co-driver's voice. `engineSynth.ts`, `groundSynth.ts`, and `impacts.ts` are pure and tested by rendering samples; `worklet.ts` runs the first two on the audio thread. The co-driver plays recorded lines from `public/voice/`. After changing a line in `src/ui/crewLines.ts`, `notes.ts`, or `lessons.ts`, record again with `tools/voice/` (`tests/codriver.test.ts` fails until then).
- `src/render/smooth.ts`: light smoothing of the finished picture. The user chose this strength on 2026-12-25 over two softer ones.
- `src/render/lamps.ts` (glow, flares, and light spill from the places in `CarSpec.lamps`), `src/render/engineBay.ts` (engine for models without one).
- `public/covers/`: one cover per radio song, named after its title. Made by `tools/covers/`, sources in `docs/COVERS.md`. A new song needs one.
- `public/scenes/`: pictures of the stages, arenas, and cars in the menus, taken from the game by `tools/scenes/capture.mjs`. A new one needs a picture (`tests/scenes.test.ts`).
- `src/music/`: radio and player for the user's own files. `stationData.ts` is generated by `tools/radio/build_stations.py`: only CC0 and CC BY music. `library.ts` (playlists, queue) and `tags.ts` (titles, covers) are pure; `storage.ts` is IndexedDB. Never upload or bundle songs.
- `src/state/`: `store.ts` is what the interface shows; the game writes it, React reads it. `profile.ts` is what is saved in the browser.
- `src/ui/`: React HUD and menus. In the menus a chosen option is light, orange is only for the button that starts something, and strips of pictures (`.strip`) lean like the wordmark. All text is in `i18n.ts` and `notes.ts`, in Italian and English.
- Smooth running: nothing may be added to the scene mid-run that the graphics card has not drawn before, and lights stay in the scene at zero power, because either rebuilds materials and stops the game. `SceneRenderer.warmUp` draws everything once behind the loading screen (`src/render/effects.ts`); `tests/smooth.test.ts` guards the rules.
- Accounts: `api/account.ts`, `server/accounts.ts` over `server/database.ts` (the same Redis, or memory in `npm run dev`). Passwords are kept as scrypt hashes, sessions as fingerprints behind an HttpOnly cookie, and emails are never sent to anyone. In the game, `state/sync.ts` uploads the save a few seconds after each change; the newer of the online and the local copy wins. `game/access.ts` works out levels from what the player has done and decides what is open; guests get three stages and two cars.
- Friends and lobbies: `server/friends.ts` and `server/lobby.ts`. Each member writes only their own entry of a lobby, and the first member is the host. The service decides the moment of the go signal and keeps the results; `online/party.ts` polls it. During a race the browsers send each other poses directly (`online/mesh.ts`, WebRTC without a relay), and `game/remotes.ts` moves the other cars. Each computer decides where its own car is and how long it took, so results are only as honest as the players.
- `api/times.ts`, `server/leaderboard.ts`: the online leaderboard, a Vercel function over Upstash Redis (`KV_REST_API_URL`, `KV_REST_API_TOKEN`). Without them it answers 503 and the game carries on. `server/stageCode.ts` packs a custom stage into a seven-character code. Codes already shared must keep giving the same road: do not reorder its parts, `LANDS`, or `ROADS`, nor change `customStage.ts` or the road generator without a new code format. `server/daily.ts` picks the challenge of a UTC day and is shared with the game. Server code imports nothing from `src/`; a test keeps its stage, weather, and car lists in step. `api/duel.ts`, `server/duel.ts`: runs sent to a friend as a link, in the same store. `npm run dev` has an in-memory copy.
- `src/online/`: the game's side of it. Times are sent only after the player picks a name.
- `public/models/`: third-party models. The game must work if any of them is missing.
- `src/ui/Credits.tsx`: the author and the credits required by the model licences. Keep it in step with `docs/ASSETS.md`.
- `tests/`: headless simulations. Extend these when tuning handling.
- `tools/blender/`: scripts that convert downloaded models. Then run `node tools/pack_models.mjs public/models/*.glb`, which compresses them without visible change; a test checks that every model is packed.

## Conventions

- Vehicle frame: +Y up, +Z forward, +X left. Origin is the centre of mass. SI units.
- Steering input: -1 left, 1 right. Wheel angle: positive to the left.
- Physics runs at a fixed 240 Hz; rendering interpolates between steps.
- Keep the game loop outside React.
- TypeScript stays on 6.0 while `typescript-eslint` does not support 7.
