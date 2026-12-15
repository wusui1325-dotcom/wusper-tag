import * as THREE from 'three';

/**
 * Dual-mode third-person follow camera:
 * - On-foot smooth orbit camera
 * - Driving chase camera with velocity-aligned drift tracking & speed-reactive dynamic FOV
 */
export class CameraController {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;
    this.pitch = 0.25;
    this.distance = 6.8;

    this._currentPos = new THREE.Vector3(0, 4, 8);
    this._currentLook = new THREE.Vector3();
    this._currentFov = 60;
  }

  update(dt, target, isDriving, input) {
    const mouse = input.consumeMouseDelta();
    this.yaw -= mouse.x * 0.0045;
    this.pitch = Math.max(0.08, Math.min(1.12, this.pitch + mouse.y * 0.0035));

    const speed = isDriving ? Math.hypot(target.vLong ?? target.speed ?? 0, target.vLat ?? 0) : 0;
    const minDist = isDriving ? 5.8 : 3.2;
    const maxDist = isDriving ? 14.5 : 10.5;
    const baseDist = isDriving ? 7.6 + Math.min(2.2, speed * 0.05) : 5.2;

    if (mouse.wheel !== 0) {
      this.distance = Math.max(minDist, Math.min(maxDist, this.distance + mouse.wheel * 0.75));
    } else {
      this.distance += (Math.max(minDist, Math.min(maxDist, baseDist)) - this.distance) * Math.min(1, dt * 1.8);
    }

    // Dynamic chase alignment: blend car heading & velocity vector so drifting feels dramatic
    if (isDriving && Math.abs(mouse.x) < 0.01 && speed > 1.2) {
      const headingBack = (target.vLong ?? 0) < -1.0 ? target.heading : target.heading + Math.PI;
      let desiredYaw = headingBack;
      if ((target.vLong ?? 0) > 4.0 && target.velocity) {
        const velYaw = Math.atan2(-target.velocity.x, -target.velocity.z);
        let vDiff = velYaw - headingBack;
        while (vDiff > Math.PI) vDiff -= Math.PI * 2;
        while (vDiff < -Math.PI) vDiff += Math.PI * 2;
        desiredYaw = headingBack + vDiff * 0.45;
      }
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 3.4);
    }

    // Speed-reactive FOV (60° -> 74°) for genuine speed sensation
    const targetFov = isDriving ? 60 + Math.min(14, speed * 0.28) : 60;
    if (Math.abs(targetFov - this._currentFov) > 0.05) {
      this._currentFov += (targetFov - this._currentFov) * Math.min(1, dt * 5);
      this.camera.fov = this._currentFov;
      this.camera.updateProjectionMatrix();
    }

    const lookHeight = isDriving ? 1.35 : target.crouching ? 1.05 : 1.48;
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

    const smooth = Math.min(1, dt * (isDriving ? 11 : 14));
    this._currentPos.lerp(desiredPos, smooth);
    this._currentLook.lerp(desiredLook, smooth);

    this.camera.position.copy(this._currentPos);
    this.camera.lookAt(this._currentLook);
  }
}
