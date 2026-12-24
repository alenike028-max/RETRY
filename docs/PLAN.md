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
- Input: progressive keyboard steering, standard-layout gamepads (deadzone, sensitivity, rumble). Settings live in `DEFAULT_PAD_SETTINGS` until the milestone 4 menu.
- Game loop: fixed 240 Hz step, interpolation, pause (also on focus loss), reset to road, automatic recovery after a rollover or on leaving the map.
- Rendering: terrain, road, conifers with trunk colliders, sky, sun shadows, placeholder car built in code, dust, tyre marks.
- Cameras: chase and hood.
- Minimal HUD in IT/EN, start and pause screen, keys 1-4 to jump to each surface.
- `?renderer=webgl` forces the WebGL 2 fallback. Both backends run.

Waiting for the user to drive it and approve the handling. Rumble and gamepads have unit tests only: nobody has tried a physical controller yet.

To do:

- [ ] In-game benchmark comparing WebGPU and WebGL2
- [ ] README with installation, Vercel steps, `docs/ASSETS.md`
- [ ] Licence: ask the user (MIT is the suggestion for code)

## Measured handling (flat ground, 0-100 km/h)

| Asphalt | Gravel | Mud | Snow |
|---|---|---|---|
| 3.9 s | 4.7 s | 6.0 s | 8.0 s |

These come from simulation only. Nobody has driven the car yet, so expect to tune it by feel.
