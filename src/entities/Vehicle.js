import * as THREE from 'three';
import { Entity } from './Entity.js';

/**
 * Arcade Vehicle entity with throttle, brake/reverse, speed-scaled steering,
 * handbrake damping, terrain/bridge height tracking, and slope pitch alignment.
 */
export class Vehicle extends Entity {
  constructor(id = 'vehicle_01', collision, options = {}, world = null) {
    super(id);
    this.collision = collision;
    this.world = world;

    this.radius = options.radius ?? 1.85;
    this.maxSpeed = options.maxSpeed ?? 36;
    this.maxReverse = options.maxReverse ?? 12;
    this.acceleration = options.acceleration ?? 24;
    this.brakeForce = options.brakeForce ?? 34;
    this.drag = options.drag ?? 3.2;
    this.turnRate = options.turnRate ?? 2.3;

    this.speed = 0;
    this.heading = options.heading ?? 0;
    this.driver = null;
    this.interactRadius = 3.8;
    this.exitOffset = new THREE.Vector3(-2.3, 0, 0);

    this.rotation.order = 'YXZ';
    this.rotation.y = this.heading;
    this._buildPlaceholderMesh(options.color ?? 0xf59e0b);
  }

  _buildPlaceholderMesh(bodyColor) {
    const chassisMat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      roughness: 0.35,
      metalness: 0.45,
    });
    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.2,
      metalness: 0.6,
    });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 });
    const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.72, 4.4), chassisMat);
    chassis.position.y = 0.68;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.root.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.62, 2.2), cabinMat);
    cabin.position.set(0, 1.3, -0.2);
    cabin.castShadow = true;
    this.root.add(cabin);

    const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.28, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const wheelCoords = [
      [-1.02, 0.38, 1.35],
      [1.02, 0.38, 1.35],
      [-1.02, 0.38, -1.35],
      [1.02, 0.38, -1.35],
    ];
    for (const [wx, wy, wz] of wheelCoords) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(wx, wy, wz);
      wheel.castShadow = true;
      this.root.add(wheel);
    }

    for (const sx of [-0.65, 0.65]) {
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.08), lightMat);
      head.position.set(sx, 0.72, 2.21);
      this.root.add(head);

      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), tailMat);
      tail.position.set(sx, 0.72, -2.21);
      this.root.add(tail);
    }
  }

  getExitWorldPosition() {
    const offset = this.exitOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.heading);
    const pos = this.position.clone().add(offset);
    if (this.world) {
      pos.y = this.world.getGroundHeight(pos.x, pos.z);
    }
    return pos;
  }

  getSpeedKmh() {
    return Math.abs(this.speed) * 3.6;
  }

  update(dt, input) {
    if (this.driver && input) {
      const { forward, right } = input.getMoveAxes();
      const handbrake = input.isActionDown('handbrake');

      if (handbrake) {
        this.speed *= Math.max(0, 1 - dt * 6.0);
      } else if (forward > 0.05) {
        const accel = this.speed < 0 ? this.brakeForce : this.acceleration;
        this.speed = Math.min(this.maxSpeed, this.speed + accel * Math.min(1, forward) * dt);
      } else if (forward < -0.05) {
        const decel = this.speed > 0 ? this.brakeForce : this.acceleration * 0.7;
        this.speed = Math.max(-this.maxReverse, this.speed - decel * Math.min(1, -forward) * dt);
      } else {
        const sign = Math.sign(this.speed);
        const mag = Math.max(0, Math.abs(this.speed) - this.drag * dt);
        this.speed = sign * mag;
      }

      if (Math.abs(this.speed) > 0.25 && Math.abs(right) > 0.05) {
        const speedFactor = Math.min(1, Math.abs(this.speed) / 6);
        const dir = this.speed >= 0 ? 1 : -1;
        this.heading -= right * this.turnRate * speedFactor * dir * dt;
      }
    } else {
      const sign = Math.sign(this.speed);
      const mag = Math.max(0, Math.abs(this.speed) - this.drag * 2.5 * dt);
      this.speed = sign * mag;
    }

    const vx = Math.sin(this.heading) * this.speed;
    const vz = Math.cos(this.heading) * this.speed;
    this.velocity.set(vx, 0, vz);

    this.position.x += vx * dt;
    this.position.z += vz * dt;

    if (this.collision) {
      const hit = this.collision.resolveCircle(this.position, this.radius);
      if (hit) {
        this.speed *= -0.25;
      }
    }

    // Track elevation & smoothly tilt car along hills/bridge slopes
    if (this.world) {
      const hCenter = this.world.getGroundHeight(this.position.x, this.position.z);
      const fX = Math.sin(this.heading) * 1.8;
      const fZ = Math.cos(this.heading) * 1.8;
      const hFront = this.world.getGroundHeight(this.position.x + fX, this.position.z + fZ);
      const hRear = this.world.getGroundHeight(this.position.x - fX, this.position.z - fZ);
      this.position.y = hCenter;
      const targetPitch = -Math.atan2(hFront - hRear, 3.6);
      this.rotation.x += (targetPitch - this.rotation.x) * Math.min(1, dt * 10);
    }

    this.rotation.y = this.heading;

    if (this.driver) {
      this.driver.position.copy(this.position);
      this.driver.yaw = this.heading;
    }
  }
}
