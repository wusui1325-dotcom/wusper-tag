import { Engine } from './core/Engine.js?v=20261215h';
import { EventBus } from './core/EventBus.js';
import { DeviceManager } from './core/DeviceManager.js';
import { InputManager } from './core/InputManager.js?v=20261215h';
import { AssetRegistry } from './core/AssetRegistry.js?v=20261215h';
import { CollisionSystem } from './world/CollisionSystem.js';
import { WorldManager } from './world/WorldManager.js?v=20261215h';
import { Character } from './entities/Character.js?v=20261215h';
import { Vehicle } from './entities/Vehicle.js?v=20261215h';
import { InteractionSystem } from './systems/InteractionSystem.js';
import { CameraController } from './systems/CameraController.js?v=20261215h';
import { VehicleAudio } from './systems/VehicleAudio.js?v=20261215h';
import { EquipmentSystem } from './systems/EquipmentSystem.js?v=20261215h';
import { HudManager } from './ui/HudManager.js?v=20261215h';
import { MinimapRenderer } from './ui/MinimapRenderer.js';
import { TouchControls } from './ui/TouchControls.js?v=20261215h';
import { OverlayPanels } from './ui/OverlayPanels.js?v=20261215h';

const CHARACTER_PARTS = [
  './assets/models/character_male_v2_aaa.glb.part0',
  './assets/models/character_male_v2_aaa.glb.part1',
];

const TESLA_PARTS = [
  './assets/models/tesla_model3_v4.glb.part0',
  './assets/models/tesla_model3_v4.glb.part1',
];

/**
 * Wusper TAG — 1:1 Photorealistic San Francisco Open-World with Real Vehicle Physics & Equipment
 */
function bootstrap() {
  const viewport = document.getElementById('viewport');
  const engine = new Engine(viewport);
  const events = new EventBus();
  const deviceManager = new DeviceManager(events);
  const input = new InputManager(engine.renderer.domElement);
  const assets = new AssetRegistry();

  const collision = new CollisionSystem();
  const world = new WorldManager(engine.scene, collision, engine.renderer);

  // Spawn player on Market Street, Downtown San Francisco
  const player = new Character('player', collision, events, world);
  player.position.set(0, 0, 0);
  engine.scene.add(player.root);

  // Tesla Model 3 Highland vehicles stationed near Market St & iconic SF landmarks
  const vehicleSpecs = [
    { id: 'tesla_market_01', lat: 37.79185, lon: -122.39814, heading: 0.78 },
    { id: 'tesla_wharf_02', lat: 37.8080, lon: -122.4177, heading: 1.5 },
    { id: 'tesla_park_03', lat: 37.7694, lon: -122.4862, heading: 0.0 },
    { id: 'tesla_union_04', lat: 37.7879, lon: -122.4075, heading: -1.5 },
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

  // Load intact 1:1 Character & Tesla Model 3 GLB models in parallel
  const modelsReady = { character: false, vehicle: false };

  assets
    .loadChunkedGLB(CHARACTER_PARTS, 'character_male_v2_aaa')
    .then((gltf) => {
      player.attachModel(gltf);
      modelsReady.character = true;
    })
    .catch((err) => console.error('Character model load error:', err));

  assets
    .loadChunkedGLB(TESLA_PARTS, 'tesla_model3_v4')
    .then((gltf) => {
      for (const v of vehicles) {
        v.attachModel(gltf.scene);
      }
      modelsReady.vehicle = true;
    })
    .catch((err) => console.error('Tesla model load error:', err));

  // Core Gameplay Systems & UI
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
      player.inVehicle.resetDynamics();
      player.position.copy(active.position);
    } else {
      vehicles[0].position.set(pt.x + 6, 0, pt.z + 4);
      vehicles[0].resetDynamics();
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

  const equipment = new EquipmentSystem({
    player,
    vehicles,
    world,
    events,
    scene: engine.scene,
    onOpenSettings: () => overlays.toggle(overlays.modalSettings),
  });

  // Kick off initial tile + satellite imagery stream immediately
  world.update(0, player.position);

  let streetTimer = 0;
  let currentStreet = 'Market St · 載入高精度模型中…';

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

    equipment.update(dt);

    const activeTarget = interaction.getActiveTarget();
    const isDriving = Boolean(player.inVehicle);

    // Distance-cull faraway high-poly vehicles (>260m) to save ~1,800 draw calls on mobile/tablet
    for (const v of vehicles) {
      v.root.visible = v === player.inVehicle || v.position.distanceToSquared(activeTarget.position) < 67600;
    }
    cameraController.update(dt, activeTarget, isDriving, input);
    world.update(dt, activeTarget.position);

    streetTimer += dt;
    if (streetTimer > 0.35) {
      streetTimer = 0;
      const loadedCount = world.streamer.loadedTiles.size;
      const st = world.getNearestStreetName(activeTarget.position.x, activeTarget.position.z);
      const pendingModels = !modelsReady.character || !modelsReady.vehicle;
      if (loadedCount === 0) {
        currentStreet = '載入 1:1 城市區塊中…';
      } else if (pendingModels) {
        currentStreet = `${st} · 載入模型中…`;
      } else {
        currentStreet = st;
      }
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
    equipment,
    minimap,
    touchControls,
    overlays,
    teleportTo,
  };

  engine.start();
}

bootstrap();
