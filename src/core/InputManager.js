/**
 * Unified keyboard, mouse, and virtual touch input manager.
 * Guarantees dedicated driving pedals (throttle/brake) always override joystick vertical drift.
 */
export class InputManager {
  constructor(domElement) {
    this.domElement = domElement;
    this._keys = new Set();
    this._justPressed = new Set();

    // Virtual touch channels
    this._virtualMove = { forward: 0, right: 0 };
    this._virtualHeld = new Set();
    this._virtualPressed = new Set();
    this.lookSensitivity = 1.0;

    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    this._dragging = false;

    this._onKeyDown = (e) => {
      if (!this._keys.has(e.code)) {
        this._justPressed.add(e.code);
      }
      this._keys.add(e.code);
    };

    this._onKeyUp = (e) => {
      this._keys.delete(e.code);
    };

    this._onBlur = () => {
      this._keys.clear();
      this._justPressed.clear();
      this._virtualHeld.clear();
      this._virtualPressed.clear();
      this._virtualMove.forward = 0;
      this._virtualMove.right = 0;
      this._dragging = false;
    };

    this._onMouseDown = (e) => {
      if (e.button === 0) {
        this._dragging = true;
      }
    };

    this._onMouseUp = () => {
      this._dragging = false;
    };

    this._onMouseMove = (e) => {
      if (this._dragging || document.pointerLockElement === this.domElement) {
        this.mouseDeltaX += e.movementX;
        this.mouseDeltaY += e.movementY;
      }
    };

    this._onWheel = (e) => {
      this.wheelDelta += Math.sign(e.deltaY);
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    domElement.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    domElement.addEventListener('wheel', this._onWheel, { passive: true });
  }

  // --- Virtual Touch Input API ---
  setVirtualMove(right, forward) {
    this._virtualMove.right = right;
    this._virtualMove.forward = forward;
  }

  setVirtualAction(action, active) {
    if (active) {
      if (!this._virtualHeld.has(action)) {
        this._virtualPressed.add(action);
      }
      this._virtualHeld.add(action);
    } else {
      this._virtualHeld.delete(action);
    }
  }

  triggerVirtualAction(action) {
    this._virtualPressed.add(action);
  }

  addLookDelta(dx, dy) {
    this.mouseDeltaX += dx * this.lookSensitivity;
    this.mouseDeltaY += dy * this.lookSensitivity;
  }

  // --- Unified Query API ---
  isDown(code) {
    return this._keys.has(code);
  }

  wasPressed(code) {
    return this._justPressed.has(code);
  }

  isActionDown(action) {
    if (this._virtualHeld.has(action)) return true;
    switch (action) {
      case 'sprint':
      case 'boost':
        return this.isDown('ShiftLeft') || this.isDown('ShiftRight');
      case 'jump':
      case 'handbrake':
        return this.isDown('Space');
      case 'attack':
        return this.isDown('KeyJ');
      case 'throttle':
        return this.isDown('KeyW') || this.isDown('ArrowUp');
      case 'brake':
        return this.isDown('KeyS') || this.isDown('ArrowDown');
      default:
        return false;
    }
  }

  wasActionPressed(action) {
    if (this._virtualPressed.has(action)) return true;
    switch (action) {
      case 'interact':
        return this.wasPressed('KeyF') || this.wasPressed('KeyE');
      case 'jump':
        return this.wasPressed('Space');
      case 'crouch':
        return this.wasPressed('KeyC') || this.wasPressed('ControlLeft');
      case 'attack':
        return this.wasPressed('KeyJ');
      case 'camera':
        return this.wasPressed('KeyV');
      case 'headlights':
        return this.wasPressed('KeyL');
      case 'horn':
        return this.wasPressed('KeyH');
      default:
        return false;
    }
  }

  /** Returns forward/right axes combining keyboard + virtual joystick + pedals (pedals take strict priority!). */
  getMoveAxes() {
    let forward =
      (this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0) -
      (this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0);
    let right =
      (this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0) -
      (this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0);

    const pedalThrottle = this._virtualHeld.has('throttle');
    const pedalBrake = this._virtualHeld.has('brake');

    if (pedalThrottle && !pedalBrake) {
      forward = 1;
    } else if (pedalBrake) {
      forward = -1;
    } else if (Math.abs(this._virtualMove.forward) > 0.08) {
      forward = this._virtualMove.forward;
    }

    if (Math.abs(this._virtualMove.right) > 0.05) {
      right = this._virtualMove.right;
    }

    const mag = Math.hypot(forward, right);
    if (mag > 1) {
      // Only normalize diagonal walk; when using dedicated driving pedals, preserve full steer + full throttle!
      if (!pedalThrottle && !pedalBrake) {
        forward /= mag;
        right /= mag;
      }
    }
    return { forward, right };
  }

  consumeMouseDelta() {
    const out = { x: this.mouseDeltaX, y: this.mouseDeltaY, wheel: this.wheelDelta };
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    return out;
  }

  endFrame() {
    this._justPressed.clear();
    this._virtualPressed.clear();
  }

  dispose() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    this.domElement.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    this.domElement.removeEventListener('wheel', this._onWheel);
  }
}
