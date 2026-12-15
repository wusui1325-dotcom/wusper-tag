# Wusper TAG

An open-source, lightweight **Character × Vehicle Open-World Web Game Framework** built with native ES Modules and Three.js.

Live preview: **https://tag.wusper.com**

## Framework Scope

This repository provides the core architectural skeleton for a GTA-style open-world web game:

- **Core Engine (`src/core/`)**
  - `Engine.js` — WebGL renderer, fixed-step update loop, resize handling, scene lifecycle.
  - `EventBus.js` — Decoupled pub/sub event system for gameplay and UI hooks.
  - `InputManager.js` — Unified keyboard, mouse orbit / pointer-lock, and state queries.
  - `AssetRegistry.js` — `GLTFLoader` abstraction ready to mount external `.glb` character and vehicle models.
- **World (`src/world/`)**
  - `WorldManager.js` — Open-world grid, roads, city block layout, lighting, sky, and spatial registration.
  - `CollisionSystem.js` — Lightweight 2D AABB / circle collision resolver for buildings, characters, and vehicles.
- **Entities (`src/entities/`)**
  - `Entity.js` — Base entity contract (`position`, `rotation`, `velocity`, `mesh`, `update`).
  - `Character.js` — Third-person on-foot controller (walk, sprint, jump, smooth facing, model mount hook).
  - `Vehicle.js` — Arcade vehicle controller (throttle, reverse/brake, speed-scaled steering, handbrake drift, driver seat anchor).
- **Systems (`src/systems/`)**
  - `InteractionSystem.js` — Proximity detection and `ON_FOOT` ↔ `DRIVING` state transitions.
  - `CameraController.js` — Dual-mode third-person follow camera (on-foot & driving offsets + orbit).
- **HUD (`src/ui/`)**
  - `HudManager.js` — Minimal mode badge, speedometer, world coordinates, and contextual interaction prompt.

## Controls

| Action | Key |
| --- | --- |
| Move / Steer | `W` `A` `S` `D` or Arrow Keys |
| Sprint (On Foot) | `Shift` |
| Jump (On Foot) / Handbrake (Driving) | `Space` |
| Enter / Exit Vehicle | `F` or `E` |
| Orbit Camera | Click & Drag or Click Viewport (Pointer Lock) |
| Release Cursor | `Esc` |

## Plugging in Custom `.glb` Models

Use `AssetRegistry` inside `src/main.js` to replace the placeholder meshes on `Character` or `Vehicle`:

```js
const model = await assets.loadGLB('/assets/character_male_v1.glb');
player.attachModel(model.scene);
```

## Local Development

Zero build step required. Serve the repository root with any static HTTP server:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.

## License

MIT
