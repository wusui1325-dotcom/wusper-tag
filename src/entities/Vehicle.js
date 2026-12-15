import * as THREE from 'three';
import { Entity } from './Entity.js';

/**
 * Arcade Vehicle entity with throttle, brake/reverse, speed-scaled steering,
 * handbrake damping, intact GLB model support, and live wheel spin + steering.
 */
export class Vehicle extends Entity {
  constructor(id = 'vehicle_01', collision, options = {}, world = null) {
    super(id);
    this.collision = collision;
    this.world = world;

    this.radius = options.radius ?? 2.0;
    this.maxSpeed = options.maxSpeed ?? 42;
    this.maxReverse = options.maxReverse ?? 12;
    this.acceleration = options.acceleration ?? 26;
    this.brakeForce = options.brakeForce ?? 36;
    this.drag = options.drag ?? 3.2;
    this.turnRate = options.turnRate ?? 2.25;

    this.speed = 0;
    this.heading = options.heading ?? 0;
    this.steerAngle = 0;
    this.driver = null;
    this.interactRadius = 4.2;
    // Left-hand drive driver door is on +X side when vehicle faces +Z
    this.exitOffset = new THREE.Vector3(2.15, 0, 0);

    this._wheelRadius = 0.337;
    this._spinWheels = [];
    this._steerPivots = [];
    this._steeringWheel = null;
    this._steeringWheelBaseRotZ = 0;

    this.rotation.order = 'YXZ';
    this.rotation.y = this.heading;
    this._buildPlaceholderMesh(options.color ?? 0xf59e0b);
  }

  _buildPlaceholderMesh(bodyColor) {
    this._visualGroup = new THREE.Group();
    this.root.add(this._visualGroup);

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

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.7, 4.6), chassisMat);
    chassis.position.y = 0.66;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this._visualGroup.add(chassis);

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.66, 0.58, 2.2), cabinMat);
    cabin.position.set(0, 1.24, -0.15);
    cabin.castShadow = true;
    this._visualGroup.add(cabin);

    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const [wx, wy, wz] of [
      [-0.86, 0.34, 1.48],
      [0.86, 0.34, 1.48],
      [-0.86, 0.34, -1.38],
      [0.86, 0.34, -1.38],
    ]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(wx, wy, wz);
      wheel.castShadow = true;
      this._visualGroup.add(wheel);
    }
  }

  /**
   * Attaches the intact Tesla Model 3 Highland GLB (cloned cleanly to share GPU resources)
   * without altering any geometry or material, and binds real wheel spin + front steering.
   */
  attachModel(gltfScene) {
    if (this._visualGroup) {
      this.root.remove(this._visualGroup);
    }

    const clone = gltfScene.clone(true);
    clone.traverse((obj) => {
      if (obj.isMesh) {
        const isTransparentGlass = obj.material && obj.material.transparent && obj.material.opacity < 0.7;
        obj.castShadow = !isTransparentGlass;
        obj.receiveShadow = true;
      }
    });

    this._spinWheels = [];
    this._steerPivots = [];
    this._steeringWheel = null;

    // Wire up front steering pivots & all 4 spinning wheels using exact original node positions
    for (const name of ['Wheel_FL', 'Wheel_FR']) {
      const wheel = clone.getObjectByName(name);
      if (wheel && wheel.parent) {
        const pivot = new THREE.Group();
        pivot.name = `${name}_SteerPivot`;
        pivot.position.copy(wheel.position);
        wheel.parent.add(pivot);
        wheel.position.set(0, 0, 0);
        pivot.add(wheel);
        this._steerPivots.push(pivot);
        this._spinWheels.push(wheel);
      }
    }

    for (const name of ['Wheel_RL', 'Wheel_RR']) {
      const wheel = clone.getObjectByName(name);
      if (wheel) {
        this._spinWheels.push(wheel);
      }
    }

    const sw = clone.getObjectByName('Steering_Wheel');
    if (sw) {
      this._steeringWheel = sw;
      this._steeringWheelBaseRotZ = sw.rotation.z;
    }

    this._visualGroup = clone;
    this.root.add(this._visualGroup);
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
    let targetSteer = 0;

    if (this.driver && input) {
      const { forward, right } = input.getMoveAxes();
      const handbrake = input.isActionDown('handbrake');
      targetSteer = -right * 0.48;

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

    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * 10);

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

    // Animate real wheels & steering wheel
    if (this._spinWheels.length > 0) {
      const spinDelta = (this.speed * dt) / this._wheelRadius;
      for (const w of this._spinWheels) {
        w.rotation.x += spinDelta;
      }
      for (const p of this._steerPivots) {
        p.rotation.y = this.steerAngle;
      }
      if (this._steeringWheel) {
        this._steeringWheel.rotation.z = this._steeringWheelBaseRotZ - this.steerAngle * 2.2;
      }
    }

    if (this.driver) {
      this.driver.position.copy(this.position);
      this.driver.yaw = this.heading;
    }
  }
}
