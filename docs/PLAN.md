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

## Milestones

1. **Driving**: project, physics, two modes, keyboard and gamepad, WebGPU/WebGL comparison. Placeholder car on asphalt, gravel, mud, and snow.
2. **World**: chunked terrain, spline roads, forests, alpine passes. One full stage plus endless free roam.
3. **Car**: exterior, cockpit, animated driver, cameras, sound, damage and wear.
4. **UI and brand**: logos, menus, HUD, rebinding, garage, IT/EN, accessibility.
5. **Atmosphere**: weather, night, co-driver, spectators, marshals, animals.
6. **Competition**: championships, Time Attack, ghosts, replay, online leaderboards.
7. **Release**: more cars, optimisation, Electron build, documentation.

## Status: milestone 1 in progress

Done:

- Project configuration, lint, tests, `vercel.json`, Git LFS attributes.
- Vehicle physics, five surfaces, Arcade and Simcade assists, automatic and manual gearbox.
- Closed test circuit with one sector per surface, terrain heights, terrain collider.
- Headless tests, including a scripted driver completing a lap in both modes.

Not started. `src/main.tsx` does not exist yet, so `npm run dev` shows a blank page and `npm run build` fails:

- [ ] Input: keyboard with smoothed steering, Gamepad API (Xbox, PlayStation), deadzone, sensitivity, rumble (Chromium only)
- [ ] Game loop: fixed 240 Hz step, interpolation, pause, reset to road
- [ ] Rendering: terrain, road, conifers, sky, shadows, placeholder car, dust, skid marks
- [ ] Cameras: chase and hood
- [ ] Minimal HUD in IT/EN, plus shortcuts to jump to each surface sector
- [ ] In-game benchmark comparing WebGPU and WebGL2
- [ ] README with installation, Vercel steps, `docs/ASSETS.md`
- [ ] Licence: ask the user (MIT is the suggestion for code)

## Measured handling (flat ground, 0-100 km/h)

| Asphalt | Gravel | Mud | Snow |
|---|---|---|---|
| 3.9 s | 4.7 s | 6.0 s | 8.0 s |

These come from simulation only. Nobody has driven the car yet, so expect to tune it by feel.
