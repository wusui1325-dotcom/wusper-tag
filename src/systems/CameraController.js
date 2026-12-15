import * as THREE from 'three';

/**
 * Dual-mode third-person follow camera supporting on-foot and vehicle modes,
 * smooth damping, mouse orbit, and zoom.
 */
export class CameraController {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;
    this.pitch = 0.28;
    this.distance = 7.0;

    this._currentPos = new THREE.Vector3(0, 4, 8);
    this._currentLook = new THREE.Vector3();
  }

  update(dt, target, isDriving, input) {
    const mouse = input.consumeMouseDelta();
    this.yaw -= mouse.x * 0.0045;
    this.pitch = Math.max(0.08, Math.min(1.15, this.pitch + mouse.y * 0.0035));

    const minDist = isDriving ? 6.5 : 3.5;
    const maxDist = isDriving ? 16.0 : 11.0;
    const baseDist = isDriving ? 9.5 : 6.0;

    if (mouse.wheel !== 0) {
      this.distance = Math.max(minDist, Math.min(maxDist, this.distance + mouse.wheel * 0.8));
    } else {
      this.distance += (Math.max(minDist, Math.min(maxDist, baseDist)) - this.distance) * Math.min(1, dt * 1.5);
    }

    // Gentle auto-align behind vehicle when driving forward without mouse drag
    if (isDriving && Math.abs(mouse.x) < 0.01 && Math.abs(target.speed ?? 0) > 1.0) {
      const desiredYaw = target.heading + Math.PI;
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 2.5);
    }

    const lookHeight = isDriving ? 1.5 : 1.45;
    const desiredLook = new THREE.Vector3(
      target.position.x,
      target.position.y + lookHeight,
      target.position.z
    );

    const horiz = Math.cos(this.pitch) * this.distance;
    const vert = Math.sin(this.pitch) * this.distance;
    const desiredPos = new THREE.Vector3(
      desiredLook.x + Math.sin(this.yaw) * horiz,
      desiredLook.y + vert,
      desiredLook.z + Math.cos(this.yaw) * horiz
    );

    const smooth = Math.min(1, dt * (isDriving ? 10 : 14));
    this._currentPos.lerp(desiredPos, smooth);
    this._currentLook.lerp(desiredLook, smooth);

    this.camera.position.copy(this._currentPos);
    this.camera.lookAt(this._currentLook);
  }
}
