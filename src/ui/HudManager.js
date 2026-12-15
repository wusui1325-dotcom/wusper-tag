/**
 * Minimal framework HUD manager: mode badge, speedometer, coordinates, FPS,
 * contextual prompts, and synchronization with touch controls.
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
  }

  update({ mode, position, fps, nearbyVehicle, activeVehicle }) {
    const isDriving = mode === 'DRIVING';

    this.elMode.textContent = isDriving ? 'DRIVING' : 'ON FOOT';
    this.elMode.classList.toggle('badge-drive', isDriving);
    this.elMode.classList.toggle('badge-foot', !isDriving);

    this.elCoords.textContent = `X ${position.x.toFixed(0)} · Z ${position.z.toFixed(0)}`;
    this.elFps.textContent = `${Math.round(fps)} FPS`;

    if (isDriving && activeVehicle) {
      this.elSpeedo.classList.remove('hidden');
      this.elSpeedVal.textContent = String(Math.round(activeVehicle.getSpeedKmh()));
      this.elPrompt.classList.add('hidden');
    } else {
      this.elSpeedo.classList.add('hidden');
      if (nearbyVehicle) {
        this.elPromptText.textContent = 'Enter Vehicle';
        this.elPrompt.classList.remove('hidden');
      } else {
        this.elPrompt.classList.add('hidden');
      }
    }
  }
}
