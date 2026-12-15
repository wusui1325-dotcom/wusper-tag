/**
 * Minimal framework HUD manager: mode badge, live real street name,
 * realistic speedometer (gear + KM/H + DRIFT indicator), FPS, and prompts.
 */
export class HudManager {
  constructor() {
    this.elMode = document.getElementById('hud-mode');
    this.elCoords = document.getElementById('hud-coords');
    this.elFps = document.getElementById('hud-fps');
    this.elPrompt = document.getElementById('hud-prompt');
    this.elPromptText = document.getElementById('hud-prompt-text');
    this.elSpeedo = document.getElementById('hud-speedometer');
    this.elSpeedVal = document.getElementById('hud-speed-value');
    this.elSpeedGear = document.getElementById('hud-speed-gear');
    this.elSpeedDrift = document.getElementById('hud-speed-drift');
  }

  update({ mode, streetName, fps, nearbyVehicle, activeVehicle }) {
    const isDriving = mode === 'DRIVING';

    this.elMode.textContent = isDriving ? 'DRIVING' : 'ON FOOT';
    this.elMode.classList.toggle('badge-drive', isDriving);
    this.elMode.classList.toggle('badge-foot', !isDriving);

    this.elCoords.textContent = streetName || 'San Francisco';
    this.elFps.textContent = `${Math.round(fps)} FPS`;

    if (isDriving && activeVehicle) {
      this.elSpeedo.classList.remove('hidden');
      this.elSpeedVal.textContent = String(Math.round(activeVehicle.getSpeedKmh()));
      if (this.elSpeedGear) this.elSpeedGear.textContent = activeVehicle.gear || 'D';
      if (this.elSpeedDrift) {
        this.elSpeedDrift.classList.toggle('hidden', !activeVehicle.isDrifting);
      }
      this.elPrompt.classList.add('hidden');
    } else {
      this.elSpeedo.classList.add('hidden');
      if (nearbyVehicle) {
        this.elPromptText.textContent = 'Enter Tesla Model 3';
        this.elPrompt.classList.remove('hidden');
      } else {
        this.elPrompt.classList.add('hidden');
      }
    }
  }
}
