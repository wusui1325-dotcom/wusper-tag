# Wusper TAG

An open-source, lightweight **Character × Vehicle Open-World Web Game Framework** built with native ES Modules and Three.js, featuring targeted **mobile** and **independent tablet** ergonomic layouts.

Live preview: **https://tag.wusper.com**

## Framework Scope

- **Core Engine (`src/core/`)**
  - `Engine.js` — WebGL renderer, update loop, resize handling, scene lifecycle.
  - `EventBus.js` — Decoupled pub/sub event system for gameplay and UI hooks.
  - `DeviceManager.js` — Automatic `desktop` / `mobile` / `tablet` profile & orientation detection with manual override.
  - `InputManager.js` — Unified keyboard, mouse orbit, virtual floating joystick, and touch action channels.
  - `AssetRegistry.js` — `GLTFLoader` abstraction ready to mount external `.glb` character and vehicle models.
- **World (`src/world/`)**
  - `WorldManager.js` — Open-world road grid, city blocks, lighting, and atmosphere.
  - `CollisionSystem.js` — Lightweight 2D XZ AABB / circle collision resolver.
- **Entities (`src/entities/`)**
  - `Entity.js` — Base entity contract with `attachModel()` hook.
  - `Character.js` — Third-person on-foot controller (walk, sprint, crouch, jump, attack action hook).
  - `Vehicle.js` — Arcade vehicle controller (throttle, brake/reverse, analog steering, handbrake).
- **Systems (`src/systems/`)**
  - `InteractionSystem.js` — Proximity detection and `ON_FOOT` ↔ `DRIVING` state transitions.
  - `CameraController.js` — Dual-mode third-person follow camera (standing/crouching & driving).
- **HUD & Mobile/Tablet UI (`src/ui/`)**
  - `MinimapRenderer.js` — Live circular radar minimap (roads, blocks, vehicles, player heading, North marker).
  - `TouchControls.js` — Floating follow joystick (`隨動移動鍵`), ergonomic dual-thumb comfort zone buttons (`攻擊`, `跳躍`, `蹲下`, `奔跑`, `互動`), driving-mode pedals, and radial equipment wheel (`切換裝備輪盤`).
  - `OverlayPanels.js` — Framework modals for Backpack (`背包`) and Settings (`設定`, including Mobile / Tablet / Desktop layout switcher).
  - `HudManager.js` — Mode badge, speedometer, coordinates, and FPS.

## Controls

- **Desktop**: `WASD` Move/Drive · `Shift` Sprint · `C` Crouch · `Space` Jump/Handbrake · `J` Attack · `F`/`E` Enter/Exit Vehicle · Drag Mouse to Orbit.
- **Mobile & Tablet**: Left-half floating joystick (drag up past rim or tap `奔跑` to sprint), right-half drag to orbit camera, right-thumb radial comfort arc for `攻擊` / `跳躍` / `蹲下` / `互動` / `切換裝備輪盤`, top-left circular minimap, top-right `背包` & `設定`.

## License

MIT
