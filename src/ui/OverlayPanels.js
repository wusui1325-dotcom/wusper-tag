/**
 * Framework modal overlays for Backpack (背包) and Settings (設定).
 */
export class OverlayPanels {
  constructor({ deviceManager, input, touchControls, minimap, events }) {
    this.deviceManager = deviceManager;
    this.input = input;
    this.touchControls = touchControls;
    this.minimap = minimap;
    this.events = events;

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
