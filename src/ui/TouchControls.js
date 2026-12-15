/**
 * Ergonomic mobile & tablet touch controls:
 * - Left-thumb floating/follow joystick (隨動移動鍵) with upward sprint-lock
 * - Right-side open-area touch camera orbit
 * - Right-thumb radial arc buttons (Attack, Jump, Crouch, Sprint, Interact, Equipment Wheel)
 * - Driving-mode adaptive layout (Throttle, Brake/Reverse, Handbrake, Exit)
 * - Interactive radial equipment wheel (切換裝備輪盤)
 */

const EQUIPMENT_SLOTS = [
  { id: 'unarmed', label: '徒手', icon: '✊', angle: -90 },
  { id: 'melee', label: '近戰', icon: '🏏', angle: -18 },
  { id: 'sidearm', label: '手槍', icon: '🔫', angle: 54 },
  { id: 'tool', label: '工具', icon: '🔧', angle: 126 },
  { id: 'remote', label: '車鑰匙', icon: '🔑', angle: 198 },
];

export class TouchControls {
  constructor(input, events, player) {
    this.input = input;
    this.events = events;
    this.player = player;

    this.floatingJoystick = true;
    this.sprintLocked = false;
    this._wheelOpen = false;
    this._wheelPointerId = null;
    this._wheelHoverIndex = 0;
    this._selectedEquip = EQUIPMENT_SLOTS[0];

    // DOM elements
    this.root = document.getElementById('touch-layer');
    this.joyZone = document.getElementById('touch-joystick-zone');
    this.joyBase = document.getElementById('joystick-base');
    this.joyKnob = document.getElementById('joystick-knob');
    this.joySprintHint = document.getElementById('joystick-sprint-lock');
    this.lookZone = document.getElementById('touch-look-zone');

    // Action buttons
    this.btnAttack = document.getElementById('btn-attack');
    this.btnJump = document.getElementById('btn-jump');
    this.btnCrouch = document.getElementById('btn-crouch');
    this.btnSprint = document.getElementById('btn-sprint');
    this.btnInteract = document.getElementById('btn-interact');
    this.btnInteractLabel = document.getElementById('btn-interact-label');
    this.btnWheel = document.getElementById('btn-wheel');
    this.btnWheelIcon = document.getElementById('btn-wheel-icon');
    this.btnWheelLabel = document.getElementById('btn-wheel-label');

    // Driving buttons
    this.onFootCluster = document.getElementById('cluster-onfoot');
    this.drivingCluster = document.getElementById('cluster-driving');
    this.btnThrottle = document.getElementById('btn-throttle');
    this.btnBrake = document.getElementById('btn-brake');
    this.btnHandbrake = document.getElementById('btn-handbrake');

    // Radial equipment wheel overlay
    this.wheelOverlay = document.getElementById('equip-wheel-overlay');
    this.wheelRing = document.getElementById('equip-wheel-ring');
    this.wheelCenterLabel = document.getElementById('equip-wheel-center');

    this._joyPointerId = null;
    this._joyOrigin = { x: 0, y: 0 };
    this._joyMaxRadius = 46;

    this._lookPointerId = null;
    this._lookLast = { x: 0, y: 0 };

    this._buildWheelItems();
    this._bindJoystick();
    this._bindLookZone();
    this._bindActionButtons();
    this._bindEquipmentWheel();
    this._bindEvents();
  }

  _bindEvents() {
    this.events.on('character:crouch', ({ crouching }) => {
      this.btnCrouch?.classList.toggle('is-active', crouching);
    });

    this.events.on('mode:changed', ({ mode }) => {
      const driving = mode === 'DRIVING';
      this.onFootCluster?.classList.toggle('hidden', driving);
      this.drivingCluster?.classList.toggle('hidden', !driving);
      this.sprintLocked = false;
      this.input.setVirtualAction('sprint', false);
      this.btnSprint?.classList.remove('is-active');
      if (driving) {
        this._closeWheel();
      }
    });
  }

  _bindJoystick() {
    if (!this.joyZone || !this.joyBase || !this.joyKnob) return;

    this.joyZone.addEventListener('pointerdown', (e) => {
      if (this._joyPointerId !== null) return;
      e.preventDefault();
      this._joyPointerId = e.pointerId;
      this.joyZone.setPointerCapture(e.pointerId);

      const zoneRect = this.joyZone.getBoundingClientRect();
      this._joyMaxRadius = Math.max(38, this.joyBase.offsetWidth * 0.38);

      if (this.floatingJoystick) {
        // Clamp spawn slightly inside zone so the base stays cleanly visible
        const pad = 54;
        const localX = Math.max(pad, Math.min(zoneRect.width - pad, e.clientX - zoneRect.left));
        const localY = Math.max(pad, Math.min(zoneRect.height - pad, e.clientY - zoneRect.top));
        this._joyOrigin.x = zoneRect.left + localX;
        this._joyOrigin.y = zoneRect.top + localY;
        this.joyBase.style.left = `${localX}px`;
        this.joyBase.style.top = `${localY}px`;
        this.joyBase.style.bottom = 'auto';
      } else {
        const baseRect = this.joyBase.getBoundingClientRect();
        this._joyOrigin.x = baseRect.left + baseRect.width * 0.5;
        this._joyOrigin.y = baseRect.top + baseRect.height * 0.5;
      }

      this.joyBase.classList.add('is-active');
      this._updateJoystick(e.clientX, e.clientY);
    });

    this.joyZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._joyPointerId) return;
      e.preventDefault();
      this._updateJoystick(e.clientX, e.clientY);
    });

    const releaseJoy = (e) => {
      if (e.pointerId !== this._joyPointerId) return;
      this._joyPointerId = null;
      this.joyBase.classList.remove('is-active');
      this.joyBase.classList.remove('is-sprint-drag');
      this.joyKnob.style.transform = 'translate(-50%, -50%)';
      if (this.floatingJoystick) {
        this.joyBase.style.left = '';
        this.joyBase.style.top = '';
        this.joyBase.style.bottom = '';
      }
      this.input.setVirtualMove(0, 0);
      if (!this.sprintLocked) {
        this.input.setVirtualAction('sprint', false);
      }
    };

    this.joyZone.addEventListener('pointerup', releaseJoy);
    this.joyZone.addEventListener('pointercancel', releaseJoy);
  }

  _updateJoystick(clientX, clientY) {
    const dx = clientX - this._joyOrigin.x;
    const dy = clientY - this._joyOrigin.y;
    const dist = Math.hypot(dx, dy);
    const maxR = this._joyMaxRadius;
    const clamped = Math.min(dist, maxR);
    const angle = Math.atan2(dy, dx);

    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    this.joyKnob.style.transform = `translate(calc(-50% + ${kx.toFixed(1)}px), calc(-50% + ${ky.toFixed(1)}px))`;

    const nx = clamped / maxR;
    const right = Math.cos(angle) * nx;
    const forward = -Math.sin(angle) * nx; // screen Y down = backward
    this.input.setVirtualMove(right, forward);

    // Dragging strongly forward past outer ring triggers auto-sprint
    const sprintDrag = forward > 0.88 && dist > maxR * 1.18 && !this.player.inVehicle;
    this.joyBase.classList.toggle('is-sprint-drag', sprintDrag);
    if (sprintDrag) {
      this.input.setVirtualAction('sprint', true);
    } else if (!this.sprintLocked) {
      this.input.setVirtualAction('sprint', false);
    }
  }

  _bindLookZone() {
    if (!this.lookZone) return;

    this.lookZone.addEventListener('pointerdown', (e) => {
      if (this._lookPointerId !== null) return;
      e.preventDefault();
      this._lookPointerId = e.pointerId;
      this._lookLast.x = e.clientX;
      this._lookLast.y = e.clientY;
      this.lookZone.setPointerCapture(e.pointerId);
    });

    this.lookZone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._lookPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this._lookLast.x;
      const dy = e.clientY - this._lookLast.y;
      this._lookLast.x = e.clientX;
      this._lookLast.y = e.clientY;
      this.input.addLookDelta(dx * 1.45, dy * 1.35);
    });

    const releaseLook = (e) => {
      if (e.pointerId !== this._lookPointerId) return;
      this._lookPointerId = null;
    };

    this.lookZone.addEventListener('pointerup', releaseLook);
    this.lookZone.addEventListener('pointercancel', releaseLook);
  }

  _bindHoldButton(el, action) {
    if (!el) return;
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-pressed');
      this.input.setVirtualAction(action, true);
    };
    const up = (e) => {
      e.preventDefault();
      el.classList.remove('is-pressed');
      this.input.setVirtualAction(action, false);
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  _bindTapButton(el, onTap) {
    if (!el) return;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('is-pressed');
      onTap();
    });
    const clear = () => el.classList.remove('is-pressed');
    el.addEventListener('pointerup', clear);
    el.addEventListener('pointercancel', clear);
    el.addEventListener('pointerleave', clear);
  }

  _bindActionButtons() {
    this._bindHoldButton(this.btnAttack, 'attack');
    this._bindTapButton(this.btnJump, () => this.input.triggerVirtualAction('jump'));
    this._bindTapButton(this.btnCrouch, () => this.input.triggerVirtualAction('crouch'));
    this._bindTapButton(this.btnInteract, () => this.input.triggerVirtualAction('interact'));

    // Sprint toggle button (ergonomic for thumb play)
    this._bindTapButton(this.btnSprint, () => {
      this.sprintLocked = !this.sprintLocked;
      this.input.setVirtualAction('sprint', this.sprintLocked);
      this.btnSprint.classList.toggle('is-active', this.sprintLocked);
    });

    // Driving controls
    this._bindHoldButton(this.btnThrottle, 'throttle');
    this._bindHoldButton(this.btnBrake, 'brake');
    this._bindHoldButton(this.btnHandbrake, 'handbrake');
  }

  _buildWheelItems() {
    if (!this.wheelRing) return;
    this.wheelRing.innerHTML = '';
    const radius = 84;
    this._wheelSlotEls = EQUIPMENT_SLOTS.map((slot, idx) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'wheel-slot';
      el.dataset.index = String(idx);
      const rad = (slot.angle * Math.PI) / 180;
      const x = Math.cos(rad) * radius;
      const y = Math.sin(rad) * radius;
      el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      el.innerHTML = `<span class="wheel-slot-icon">${slot.icon}</span><span class="wheel-slot-name">${slot.label}</span>`;
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this._selectEquipment(idx);
        this._closeWheel();
      });
      this.wheelRing.appendChild(el);
      return el;
    });
    this._selectEquipment(0);
  }

  _bindEquipmentWheel() {
    if (!this.btnWheel || !this.wheelOverlay) return;

    this.btnWheel.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this._wheelOpen) {
        this._closeWheel();
        return;
      }
      this._wheelPointerId = e.pointerId;
      this._wheelOpenTime = performance.now();
      this.btnWheel.setPointerCapture(e.pointerId);
      this._openWheel();
    });

    this.btnWheel.addEventListener('pointermove', (e) => {
      if (!this._wheelOpen || e.pointerId !== this._wheelPointerId) return;
      const rect = this.wheelRing.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      if (Math.hypot(dx, dy) < 22) return;

      const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
      let bestIdx = 0;
      let bestDiff = 360;
      EQUIPMENT_SLOTS.forEach((slot, idx) => {
        let diff = Math.abs(deg - slot.angle);
        if (diff > 180) diff = 360 - diff;
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = idx;
        }
      });
      this._highlightWheelSlot(bestIdx);
    });

    const endWheel = (e) => {
      if (e.pointerId !== this._wheelPointerId) return;
      this._wheelPointerId = null;
      const heldMs = performance.now() - (this._wheelOpenTime || 0);
      // If held > 180ms (press-drag-release), confirm hovered slot and close;
      // if quick tap, leave wheel open so user can tap a slot directly.
      if (heldMs > 180) {
        this._selectEquipment(this._wheelHoverIndex);
        this._closeWheel();
      }
    };

    this.btnWheel.addEventListener('pointerup', endWheel);
    this.btnWheel.addEventListener('pointercancel', endWheel);

    // Clicking backdrop closes wheel
    this.wheelOverlay.addEventListener('pointerdown', (e) => {
      if (e.target === this.wheelOverlay) {
        this._closeWheel();
      }
    });
  }

  _openWheel() {
    this._wheelOpen = true;
    this.wheelOverlay.classList.remove('hidden');
    this._highlightWheelSlot(EQUIPMENT_SLOTS.findIndex((s) => s.id === this._selectedEquip.id));
  }

  _closeWheel() {
    this._wheelOpen = false;
    this.wheelOverlay?.classList.add('hidden');
  }

  _highlightWheelSlot(index) {
    this._wheelHoverIndex = index;
    this._wheelSlotEls?.forEach((el, i) => {
      el.classList.toggle('is-hovered', i === index);
    });
    if (this.wheelCenterLabel && EQUIPMENT_SLOTS[index]) {
      this.wheelCenterLabel.textContent = EQUIPMENT_SLOTS[index].label;
    }
  }

  _selectEquipment(index) {
    const slot = EQUIPMENT_SLOTS[index] || EQUIPMENT_SLOTS[0];
    this._selectedEquip = slot;
    this.player.equippedSlot = slot.id;
    if (this.btnWheelIcon) this.btnWheelIcon.textContent = slot.icon;
    if (this.btnWheelLabel) this.btnWheelLabel.textContent = slot.label;
    this.events.emit('equipment:changed', { slot });
  }

  updateContext({ isDriving, nearbyVehicle }) {
    if (!this.btnInteract || !this.btnInteractLabel) return;
    if (isDriving) {
      this.btnInteract.classList.add('is-highlighted');
      this.btnInteractLabel.textContent = '下車';
    } else if (nearbyVehicle) {
      this.btnInteract.classList.add('is-highlighted');
      this.btnInteractLabel.textContent = '上車';
    } else {
      this.btnInteract.classList.remove('is-highlighted');
      this.btnInteractLabel.textContent = '互動';
    }
  }
}
