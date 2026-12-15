/**
 * Unified keyboard and mouse-orbit input state manager.
 */
export class InputManager {
  constructor(domElement) {
    this.domElement = domElement;
    this._keys = new Set();
    this._justPressed = new Set();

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

  isDown(code) {
    return this._keys.has(code);
  }

  wasPressed(code) {
    return this._justPressed.has(code);
  }

  /** Returns normalized forward/right axes from WASD or Arrow keys. */
  getMoveAxes() {
    const forward =
      (this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0) -
      (this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0);
    const right =
      (this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0) -
      (this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0);
    return { forward, right };
  }

  consumeMouseDelta() {
    const delta = { x: this.mouseDeltaX, y: this.mouseDeltaY, wheel: this.wheelDelta };
    this.mouseDeltaX = 0;
    this.mouseDeltaY = 0;
    this.wheelDelta = 0;
    return delta;
  }

  endFrame() {
    this._justPressed.clear();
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
