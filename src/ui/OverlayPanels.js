/**
 * Framework modal overlays for Backpack (背包) and Settings (設定),
 * including 1:1 San Francisco landmark quick-jump teleportation.
 */
export class OverlayPanels {
  constructor({ deviceManager, input, touchControls, minimap, events, onTeleport, onTimeChange }) {
    this.deviceManager = deviceManager;
    this.input = input;
    this.touchControls = touchControls;
    this.minimap = minimap;
    this.events = events;
    this.onTeleport = onTeleport;
    this.onTimeChange = onTimeChange;

    this.btnBackpack = document.getElementById('btn-backpack');
    this.btnSettings = document.getElementById('btn-settings');
    this.modalBackpack = document.getElementById('modal-backpack');
    this.modalSettings = document.getElementById('modal-settings');
    this.backpackEquipped = document.getElementById('backpack-equipped');

    this._bindTriggers();
    this._bindSettingsControls();

    this.events.on('equipment:changed', ({ slot }) => {
      if (this.backpackEquipped) {
        this.backpackEquipped.textContent = `${slot.icon} ${slot.label}`;
      }
    });
  }

  _bindTriggers() {
    this.btnBackpack?.addEventListener('click', () => this.toggle(this.modalBackpack));
    this.btnSettings?.addEventListener('click', () => this.toggle(this.modalSettings));

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.closeAll();
      });
    });

    [this.modalBackpack, this.modalSettings].forEach((modal) => {
      modal?.addEventListener('click', (e) => {
        if (e.target === modal) this.closeAll();
      });
    });
  }

  _bindSettingsControls() {
    const teleportSelect = document.getElementById('setting-teleport');
    teleportSelect?.addEventListener('change', (e) => {
      const val = e.target.value;
      if (!val) return;
      const [lat, lon] = val.split(',').map(Number);
      if (Number.isFinite(lat) && Number.isFinite(lon) && this.onTeleport) {
        this.onTeleport(lat, lon);
        this.closeAll();
      }
      teleportSelect.value = '';
    });

    const timeSelect = document.getElementById('setting-time-of-day');
    timeSelect?.addEventListener('change', (e) => {
      const hr = Number(e.target.value);
      if (Number.isFinite(hr) && this.onTimeChange) {
        this.onTimeChange(hr);
      }
    });

    const layoutSelect = document.getElementById('setting-layout-mode');
    layoutSelect?.addEventListener('change', (e) => {
      this.deviceManager.setOverride(e.target.value);
    });

    const sensSlider = document.getElementById('setting-sensitivity');
    const sensVal = document.getElementById('setting-sensitivity-val');
    sensSlider?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      this.input.lookSensitivity = v;
      if (sensVal) sensVal.textContent = `${v.toFixed(1)}x`;
    });

    const floatToggle = document.getElementById('setting-floating-joy');
    floatToggle?.addEventListener('change', (e) => {
      this.touchControls.floatingJoystick = e.target.checked;
    });

    const mapRotToggle = document.getElementById('setting-minimap-rotate');
    mapRotToggle?.addEventListener('change', (e) => {
      this.minimap.rotateWithCamera = e.target.checked;
    });
  }

  toggle(targetModal) {
    if (!targetModal) return;
    const isHidden = targetModal.classList.contains('hidden');
    this.closeAll();
    if (isHidden) {
      targetModal.classList.remove('hidden');
    }
  }

  closeAll() {
    this.modalBackpack?.classList.add('hidden');
    this.modalSettings?.classList.add('hidden');
  }
}
