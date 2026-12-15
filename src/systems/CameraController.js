import * as THREE from 'three';

const DRIVE_MODES = [
  { id: 'chase_far',   label: '遠景追尾', dist: 7.4, height: 1.45, pitch: 0.22, fovBase: 60 },
  { id: 'chase_sport', label: '運動低角度', dist: 5.5, height: 1.18, pitch: 0.15, fovBase: 64 },
  { id: 'hood',        label: '引擎蓋第一人稱', dist: 0.0, height: 1.38, pitch: 0.0,  fovBase: 72 },
];

/**
 * Dual-mode third-person & multi-angle driving camera:
 * - On-foot smooth orbit camera
 * - 3 Driving camera modes (Chase Far / Chase Sport / Hood First-Person) cycled with V
 * - Velocity-aligned drift tracking, speed-reactive dynamic FOV, micro-vibration & collision shake
 */
export class CameraController {
  constructor(camera) {
    this.camera = camera;
    this.yaw = 0;
    this.pitch = 0.25;
    this.distance = 6.8;
    this.driveModeIndex = 0;

    this._currentPos = new THREE.Vector3(0, 4, 8);
    this._currentLook = new THREE.Vector3();
    this._currentFov = 60;
    this._shake = 0;
    this._time = 0;
  }

  cycleDriveMode() {
    this.driveModeIndex = (this.driveModeIndex + 1) % DRIVE_MODES.length;
    return DRIVE_MODES[this.driveModeIndex];
  }

  getDriveMode() {
    return DRIVE_MODES[this.driveModeIndex];
  }

  addShake(amount) {
    this._shake = Math.min(1.0, this._shake + amount);
  }

  update(dt, target, isDriving, input) {
    this._time += dt;
    this._shake = Math.max(0, this._shake - dt * 2.8);

    const mouse = input.consumeMouseDelta();
    this.yaw -= mouse.x * 0.0045;
    this.pitch = Math.max(0.06, Math.min(1.12, this.pitch + mouse.y * 0.0035));

    const speed = isDriving ? Math.hypot(target.vLong ?? target.speed ?? 0, target.vLat ?? 0) : 0;
    const driveMode = DRIVE_MODES[this.driveModeIndex];

    // Speed-reactive FOV (up to +16 deg at 240 km/h)
    const targetFov = isDriving ? driveMode.fovBase + Math.min(16, speed * 0.28) : 60;
    if (Math.abs(targetFov - this._currentFov) > 0.05) {
      this._currentFov += (targetFov - this._currentFov) * Math.min(1, dt * 5.5);
      this.camera.fov = this._currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Hood / First-Person Cockpit Driving Camera
    if (isDriving && driveMode.id === 'hood') {
      const sinH = Math.sin(target.heading);
      const cosH = Math.cos(target.heading);
      const hoodPos = new THREE.Vector3(
        target.position.x + sinH * 0.35,
        target.position.y + driveMode.height,
        target.position.z + cosH * 0.35
      );
      const lookAhead = new THREE.Vector3(
        target.position.x + sinH * 28,
        target.position.y + 1.12,
        target.position.z + cosH * 28
      );
      const vib = (speed > 18 ? (speed - 18) * 0.0005 : 0) + this._shake * 0.14;
      if (vib > 0.0002) {
        hoodPos.x += Math.sin(this._time * 47) * vib;
        hoodPos.y += Math.cos(this._time * 53) * vib * 0.7;
      }
      this._currentPos.copy(hoodPos);
      this._currentLook.copy(lookAhead);
      this.camera.position.copy(hoodPos);
      this.camera.lookAt(lookAhead);
      return;
    }

    const minDist = isDriving ? 4.8 : 3.2;
    const maxDist = isDriving ? 14.5 : 10.5;
    const baseDist = isDriving ? driveMode.dist + Math.min(2.1, speed * 0.045) : 5.2;

    if (mouse.wheel !== 0) {
      this.distance = Math.max(minDist, Math.min(maxDist, this.distance + mouse.wheel * 0.75));
    } else {
      this.distance += (Math.max(minDist, Math.min(maxDist, baseDist)) - this.distance) * Math.min(1, dt * 2.2);
    }

    // Dynamic chase alignment: blend car heading & velocity vector so drifting feels dramatic
    if (isDriving && Math.abs(mouse.x) < 0.01 && speed > 1.0) {
      const headingBack = (target.vLong ?? 0) < -1.0 ? target.heading : target.heading + Math.PI;
      let desiredYaw = headingBack;
      if ((target.vLong ?? 0) > 3.5 && target.velocity) {
        const velYaw = Math.atan2(-target.velocity.x, -target.velocity.z);
        let vDiff = velYaw - headingBack;
        while (vDiff > Math.PI) vDiff -= Math.PI * 2;
        while (vDiff < -Math.PI) vDiff += Math.PI * 2;
        desiredYaw = headingBack + vDiff * 0.48;
      }
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 3.8);

      // Gently guide pitch toward mode's ideal driving pitch
      if (Math.abs(mouse.y) < 0.01) {
        this.pitch += (driveMode.pitch - this.pitch) * Math.min(1, dt * 1.4);
      }
    }

    const lookHeight = isDriving ? driveMode.height : target.crouching ? 1.05 : 1.48;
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

    const smooth = Math.min(1, dt * (isDriving ? 12 : 14));
    this._currentPos.lerp(desiredPos, smooth);
    this._currentLook.lerp(desiredLook, smooth);

    // Subtle high-speed road vibration + collision impact camera shake
    const vib = (isDriving && speed > 22 ? (speed - 22) * 0.0007 : 0) + this._shake * 0.22;
    this.camera.position.copy(this._currentPos);
    if (vib > 0.0005) {
      this.camera.position.x += Math.sin(this._time * 43) * vib;
      this.camera.position.y += Math.cos(this._time * 57) * vib * 0.7;
    }
    this.camera.lookAt(this._currentLook);
  }
}
