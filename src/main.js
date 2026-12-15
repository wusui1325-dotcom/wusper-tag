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
 * Wusper TAG — Open-World Character x Vehicle Framework Bootstrap
 */
function bootstrap() {
  const viewport = document.getElementById('viewport');
  const engine = new Engine(viewport);
  const events = new EventBus();
  const deviceManager = new DeviceManager(events);
  const input = new InputManager(engine.renderer.domElement);
  const assets = new AssetRegistry();

  // World & collision
  const collision = new CollisionSystem(240);
  const world = new WorldManager(engine.scene, collision);

  // Player character
  const player = new Character('player', collision, events);
  player.position.set(0, 0, 6);
  engine.scene.add(player.root);

  // Sample vehicles placed in the open world
  const vehicles = [
    new Vehicle('vehicle_sport_01', collision, { color: 0xf59e0b, maxSpeed: 38 }),
    new Vehicle('vehicle_sedan_02', collision, { color: 0x38bdf8, maxSpeed: 30 }),
  ];
  vehicles[0].position.set(5, 0, 0);
  vehicles[1].position.set(-10, 0, -8);
  vehicles[1].heading = Math.PI * 0.5;
  for (const v of vehicles) {
    engine.scene.add(v.root);
  }

  // Systems & UI
  const interaction = new InteractionSystem(player, vehicles, events);
  const cameraController = new CameraController(engine.camera);
  const hud = new HudManager();
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas'),
    document.getElementById('minimap-north'),
    collision
  );
  const touchControls = new TouchControls(input, events, player);
  const overlays = new OverlayPanels({
    deviceManager,
    input,
    touchControls,
    minimap,
    events,
  });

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

    hud.update({
      mode: interaction.getMode(),
      position: activeTarget.position,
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

  // Expose minimal debug handle on window for future module / GLB testing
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
  };

  engine.start();
}

bootstrap();
