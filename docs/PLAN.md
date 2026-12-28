# Plan and status

## Agreed decisions

| Topic | Decision |
|---|---|
| Handling | One physics model, two modes. Arcade: more grip, counter-steer help, ABS, traction control, progressive steering (a tap corrects the line, never a lane change). Simcade: adjustable or disabled assists. Separate leaderboards. |
| Target | 1080p at 60 fps, high quality, on an RTX 3060. Lighter preset for weaker GPUs. |
| Cars | Modern and fictional. Start from a free, compatibly licensed base and rework it in Blender. One car done well first. |
| Setting | Alps and pre-Alps: forest, mountain pass, asphalt, dirt. |
| Rendering | Plain Three.js, `WebGPURenderer` with WebGL2 fallback. Pin the version. Compare both backends in milestone 1. |
| Physics | Rapier plus the custom vehicle model. |
| UI | React and Zustand, outside the game loop. |
| Backend | Supabase (hosted), milestone 6. Free projects pause after a week of inactivity, so the game must work offline with local times. |
| Desktop | Electron, milestone 7. |
| Hosting | Vercel, connected to the GitHub repository. |

Spotify is not integrated: its developer policy forbids games (checked 2026-12-25).

## Milestones

1. **Driving**: project, physics, two modes, keyboard and gamepad, WebGPU/WebGL comparison. Placeholder car on asphalt, gravel, mud, and snow.
2. **World**: chunked terrain, spline roads, forests, alpine passes. One full stage plus endless free roam.
3. **Car**: exterior, cockpit, animated driver, cameras, sound, damage and wear.
4. **UI and brand**: logos, menus, HUD, rebinding, garage, IT/EN, accessibility.
5. **Atmosphere**: weather, night, co-driver, spectators, marshals, animals.
6. **Competition**: championships, Time Attack, ghosts, replay, online leaderboards.
7. **Release**: more cars, optimisation, Electron build, documentation.

## Status

On 2026-12-24 the user asked for most of milestones 2 to 5 at once, so work no longer follows the milestone order.

Done:

- Physics at 240 Hz, seven surfaces, Arcade and Simcade, automatic and manual gearbox.
- Six timed stages (3 to 6.2 km) and an endless open world. Roads are generated from a seed, with hairpins, bridges, fords, jumps, narrows, and barriers.
- Seven weathers with their own grip. The open world drifts between them.
- Damage: dents, scratches, cracked glass, bumpers, hood, doors, and wing that hang and then fall off, punctures, bent steering, lost wheels, engine failure. Two lost wheels or a dead engine end the run.
- Damage that is felt: a leaking radiator overheats the engine unless the driver eases off, bent suspension sags and pulls to one side, and each headlight breaks on its own.
- Chassis set-up for every car (ride height, stiffness, gear ratios, brake balance) with presets for asphalt, gravel, and snow. The daily challenge ignores it.
- Free look with the mouse while driving, from outside and in the cockpit.
- Marshal in work clothes with a flag, start lights, 3-2-1 start, finish, results, best time per stage and weather.
- Driver and co-driver in the car, pace notes on screen and spoken by a recorded, natural voice in Italian and English over a helmet intercom. The co-driver also comments on crashes, spins, damage, splits, jumps, drifts, and a record in sight, when the notes leave time for it. They sit in the second seat of each car and hold a tablet that shows the stage and where the car is.
- Borgo dei Falchi, an eighth stage, and the open world have tunnels with lamps and an echo, villages with houses tight against the road, big jumps between crowds, and deep fords. Custom stages do not, so that old codes keep giving the same road.
- 21 awards. Five of them also open a prize for the garage: two rims and three graphics (`PRIZES` in `awards.ts`).
- In the cockpit the driver's arms, in suit and gloves, hold the wheel and turn with it. The right hand takes the handbrake lever and pulls it.
- Animals crossing (stags, does, boars, camels), others grazing, road signs, minimap.
- Downloaded people, animals, rocks, guardrails, stone bridges, and houses instead of hand-built ones.
- A coherent snow stage: snow on trees, houses, rails, parked cars, and people; flakes that land on the lens and melt.
- Checkpoints about every 800 m with times against the best run. Cutting costs 5 s; skipping a stretch or a checkpoint also puts the car back where it left the road.
- Service parks at the start and finish, spectators who jump clear of the car, parked rally cars. Sponsors are invented.
- Accidents in different places on every run, with a pace note, a warning triangle, and somebody waving.
- Restart from the line at any time (Backspace, on-screen button, pause menu).
- Title screen with a random stage and weather at each visit, 3D garage (five cars, upgrades, paint, rims), stage selection, pause menu, settings behind a cog (rebindable keys, graphics, credits).
- In the cockpit view, rain, snow, and mud lie on the car's own windows. Snow settles, and the wipers clear what their blades touch. Outside views get a light touch on the lens. The dashboard shows gear and speed.
- Optional changing weather with a forecast, and five tyre compounds to choose from. Such runs have their own records and stay off the online boards. New championships always use it.
- A night special (Notte delle Lanterne), extra lamps to buy, and fans with flares and phones after dark. It stays out of the daily challenge, so past and present challenges never change.
- Duels: a finished run becomes a link (`/?duello=CODE`, `server/duel.ts`, kept 30 days). Whoever opens it drives the same stage, with the same accidents and weather, against that ghost.
- Seven school lessons. The timed exam opens after the other six.
- Sound computed from physical models on the audio thread: engine, turbo, gearbox, tyres on each surface, weather, impacts.
- Radio with five stations, tech house by default, of freely licensed music, streamed from the Internet Archive. Every song has a cover designed for the game from CC0 museum works.
- Lamps light up on the car itself. In the garage, a click opens the doors and the bonnet, with an engine underneath.
- Music player for the user's own files: playlists, shuffle, covers, card while driving, quieter when the co-driver speaks. Copies stay in the browser (IndexedDB).
- Ghost cars: the player's best run or the online leader's.
- Challenge of the day: same stage, weather, standard car, and hazards for everybody, with its own leaderboard for a week.
- Credits for driving, spent on upgrades. Players from before credits keep the upgrades they had fitted.
- Three championships against seven computed rivals. Damage lasts until the service park, where time is limited.
- Replay with trackside, helicopter, drone, on-board, and free cameras, slow motion, and photos. Stages only, and only the run just driven.
- Live gap to the ghost, style points for drifts and jumps, and awards with credits.
- Rivals on the road in championships: four of the seven start before or after the player, can be passed, and appear in the replay. Their wheels turn, their engines are heard, and they run wide, puncture, or retire.
- Service park with the damaged car on show, a running clock, and suggested work.
- Mechanics in team colours who lean over cars and carry tyres.
- Race number, driver's name, and five graphics for every car, drawn on the bodywork.
- Prova spettacolo: a knock-out for eight drivers in an arena with stands and floodlights, over a quarter-final, a semi-final, and a final at night. Two cars race side by side on one road with walls along its edges and two narrow parts. They can hit each other, and the first across the line goes on.
- Prize giving at the end of a championship: the top three on the podium, a cup, confetti, and fans.
- Time won and lost against the ghost, stretch by stretch, on the results page.
- Rally school: handbrake, drifting, and pace notes, with tasks checked while driving.
- Custom stages: landscape, surface, length, bends, and hills, shared with a code. Each has its own leaderboard, kept for 90 days after its last run.

The online leaderboard keeps each driver's best time for every stage, weather, and driving mode. The server checks that a time is possible, but it cannot prove that a run was really driven.

The game is live at https://retry-peach.vercel.app and updates on every push to `main`. The user chose to publish the supplied cars and driver. See `ASSETS.md`.

To do:

- [ ] More handling feedback from the user. On 2026-12-25 they asked for an easier Arcade and a Simcade that slides less; both were retuned.
- [ ] A physical gamepad and rumble have never been tried
- [ ] In-game benchmark comparing WebGPU and WebGL2
- [x] Accounts with online progress, levels, and unlocks
- [x] Friends, lobbies, and live races for up to six players
- [x] Drawn championship stages, four difficulty levels, surprise lights, and grid starts
- [x] Knock-out in eight places with their own ground and weather
- [x] Menus with pictures from the game: career, cars, stages, friends, settings, pause, and results
- [x] Rivals that launch as hard as the player can
- [x] Lighter drawing: copies are uploaded only when they change and skipped when out of view, and the picture is lightened by itself below 48 fps
- [ ] Password recovery and email verification (needs an email service)
- [ ] A relay for players whose networks block direct connections
- [ ] Licence: ask the user (MIT is the suggestion for code)
- [ ] Fictional cars to replace the branded ones

## Measured handling (flat ground, 0-100 km/h)

| Asphalt | Gravel | Mud | Snow |
|---|---|---|---|
| 3.9 s | 4.4 s | 5.2 s | 6.1 s |

Widest slide in a long bend with the throttle and the steering held down: under 11° in Arcade on every surface and in every weather, 14° to 42° in Simcade on loose ground. `tests/handling.test.ts` keeps it so.

These come from simulation only. Expect to tune the handling by feel.
