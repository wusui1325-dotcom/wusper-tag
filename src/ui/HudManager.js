/**
 * Framework HUD manager: mode badge, live real street name,
 * Tesla Model 3 digital driving cluster (Gear + KM/H + Power/Regen kW bar + DRIFT/BOOST),
 * quick driving controls (Camera / Headlights / Horn), FPS, and prompts.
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
    this.elPowerFill = document.getElementById('hud-power-fill');
    this.elDriveTools = document.getElementById('hud-drive-tools');
    this.btnLights = document.getElementById('btn-drive-lights');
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
      this.elDriveTools?.classList.remove('hidden');
      this.elSpeedVal.textContent = String(Math.round(activeVehicle.getSpeedKmh()));
      if (this.elSpeedGear) this.elSpeedGear.textContent = activeVehicle.gear || 'D';
      if (this.elSpeedDrift) {
        if (activeVehicle.isDrifting) {
          this.elSpeedDrift.textContent = 'DRIFT';
          this.elSpeedDrift.classList.remove('hidden', 'is-boost');
        } else if (activeVehicle.isBoosting) {
          this.elSpeedDrift.textContent = 'BOOST';
          this.elSpeedDrift.classList.remove('hidden');
          this.elSpeedDrift.classList.add('is-boost');
        } else {
          this.elSpeedDrift.classList.add('hidden');
        }
      }
      if (this.elPowerFill) {
        const pr = Math.max(-1, Math.min(1.35, activeVehicle.powerRatio || 0));
        if (pr >= 0) {
          const w = Math.min(50, (pr / 1.35) * 50);
          this.elPowerFill.style.left = '50%';
          this.elPowerFill.style.width = `${w.toFixed(1)}%`;
          this.elPowerFill.style.background = pr > 1.02 ? '#f59e0b' : '#38bdf8';
        } else {
          const w = Math.min(50, Math.abs(pr) * 50);
          this.elPowerFill.style.left = `${(50 - w).toFixed(1)}%`;
          this.elPowerFill.style.width = `${w.toFixed(1)}%`;
          this.elPowerFill.style.background = '#22c55e';
        }
      }
      this.btnLights?.classList.toggle('is-active', Boolean(activeVehicle.headlightsOn));
      this.elPrompt.classList.add('hidden');
    } else {
      this.elSpeedo.classList.add('hidden');
      this.elDriveTools?.classList.add('hidden');
      if (nearbyVehicle) {
        this.elPromptText.textContent = 'Enter Tesla Model 3';
        this.elPrompt.classList.remove('hidden');
      } else {
        this.elPrompt.classList.add('hidden');
      }
    }
  }
}
