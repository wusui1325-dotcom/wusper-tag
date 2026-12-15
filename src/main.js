import { Engine } from './core/Engine.js';
import { EventBus } from './core/EventBus.js';
import { DeviceManager } from './core/DeviceManager.js';
import { InputManager } from './core/InputManager.js';
import { AssetRegistry } from './core/AssetRegistry.js';
import { CollisionSystem } from './world/CollisionSystem.js';
import { WorldManager } from './world/WorldManager.js';
import { Character } from './entities/Character.js';
import { Vehicle } from './entities/Vehicle.js';
import { InteractionSystem } from './systems/InteractionSystem.js';
import { CameraController } from './systems/CameraController.js';
import { HudManager } from './ui/HudManager.js';
import { MinimapRenderer } from './ui/MinimapRenderer.js';
import { TouchControls } from './ui/TouchControls.js';
import { OverlayPanels } from './ui/OverlayPanels.js';

/**
 * Wusper TAG — 1:1 Complete Open-World City with Dynamic Tile Streaming (San Francisco, CA)
 */
function bootstrap() {
  const viewport = document.getElementById('viewport');
  const engine = new Engine(viewport);
  const events = new EventBus();
  const deviceManager = new DeviceManager(events);
  const input = new InputManager(engine.renderer.domElement);
  const assets = new AssetRegistry();

  // Dynamic 1:1 OpenFreeMap vector tile world (unbounded streaming across entire SF & beyond)
  const collision = new CollisionSystem();
  const world = new WorldManager(engine.scene, collision, engine.renderer);

  // Spawn player on Market Street, Downtown San Francisco
  const player = new Character('player', collision, events, world);
  player.position.set(0, 0, 0);
  engine.scene.add(player.root);

  // Vehicles stationed near Market St & iconic SF landmarks
  const vehicleSpecs = [
    { id: 'vehicle_market_01', lat: 37.79185, lon: -122.39815, heading: -0.79, color: 0xf59e0b, maxSpeed: 46, acceleration: 28 },
    { id: 'vehicle_wharf_02', lat: 37.8080, lon: -122.4177, heading: 1.5, color: 0x38bdf8, maxSpeed: 40, acceleration: 24 },
    { id: 'vehicle_park_03', lat: 37.7694, lon: -122.4862, heading: 0.0, color: 0x10b981, maxSpeed: 38, acceleration: 23 },
    { id: 'vehicle_union_04', lat: 37.7879, lon: -122.4075, heading: -1.5, color: 0xef4444, maxSpeed: 44, acceleration: 26 },
  ];

  const vehicles = vehicleSpecs.map((spec) => {
    const pos = world.latLonToWorld(spec.lat, spec.lon);
    const v = new Vehicle(spec.id, collision, spec, world);
    v.position.set(pos.x, 0, pos.z);
    v.heading = spec.heading;
    v.rotation.y = spec.heading;
    engine.scene.add(v.root);
    return v;
  });

  // Systems & UI
  const interaction = new InteractionSystem(player, vehicles, events);
  const cameraController = new CameraController(engine.camera);
  const hud = new HudManager();
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas'),
    document.getElementById('minimap-north'),
    world.streamer
  );
  const touchControls = new TouchControls(input, events, player);

  const teleportTo = (lat, lon) => {
    const pt = world.latLonToWorld(lat, lon);
    const active = interaction.getActiveTarget();
    active.position.set(pt.x, 0, pt.z);
    if (player.inVehicle) {
      player.inVehicle.speed = 0;
      player.position.copy(active.position);
    } else {
      // Bring primary sport car nearby for instant driving
      vehicles[0].position.set(pt.x + 6, 0, pt.z + 4);
      vehicles[0].speed = 0;
    }
    world.update(0, active.position);
  };

  const overlays = new OverlayPanels({
    deviceManager,
    input,
    touchControls,
    minimap,
    events,
    onTeleport: teleportTo,
  });

  // Kick off initial tile stream immediately around Market St
  world.update(0, player.position);

  let streetTimer = 0;
  let currentStreet = 'Market St · San Francisco';

  // Main update pipeline
  engine.addUpdatable((dt) => {
    interaction.update(input);

    if (player.inVehicle) {
      for (const v of vehicles) {
        v.update(dt, v === player.inVehicle ? input : null);
      }
    } else {
      player.update(dt, input, cameraController.yaw);
      for (const v of vehicles) {
        v.update(dt, null);
      }
    }

    const activeTarget = interaction.getActiveTarget();
    const isDriving = Boolean(player.inVehicle);
    cameraController.update(dt, activeTarget, isDriving, input);
    world.update(dt, activeTarget.position);

    streetTimer += dt;
    if (streetTimer > 0.35) {
      streetTimer = 0;
      const loadedCount = world.streamer.loadedTiles.size;
      const st = world.getNearestStreetName(activeTarget.position.x, activeTarget.position.z);
      currentStreet = loadedCount > 0 ? st : '載入 1:1 城市區塊中…';
    }

    hud.update({
      mode: interaction.getMode(),
      streetName: currentStreet,
      fps: engine.fps,
      nearbyVehicle: interaction.nearbyVehicle,
      activeVehicle: player.inVehicle,
    });

    minimap.update({
      position: activeTarget.position,
      playerYaw: isDriving ? activeTarget.heading : player.yaw,
      cameraYaw: cameraController.yaw,
      isDriving,
      vehicles,
    });

    touchControls.updateContext({
      isDriving,
      nearbyVehicle: interaction.nearbyVehicle,
    });

    input.endFrame();
  });

  window.WUSPER_TAG = {
    engine,
    events,
    deviceManager,
    assets,
    world,
    collision,
    player,
    vehicles,
    interaction,
    cameraController,
    minimap,
    touchControls,
    overlays,
    teleportTo,
  };

  engine.start();
}

bootstrap();
