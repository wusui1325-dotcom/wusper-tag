import * as THREE from 'three';
import { Entity } from './Entity.js';

/**
 * Realistic 4-Wheel Dynamic Vehicle Physics Model tuned for Tesla Model 3 Highland:
 * - Planar rigid-body dynamics (longitudinal + lateral velocity, yaw inertia)
 * - Nonlinear Pacejka-style tire grip & slip angle curves on front/rear axles
 * - Longitudinal weight transfer, electric motor torque curve & regenerative braking
 * - Handbrake rear-axle lockup for controlled counter-steer drifting
 * - Speed-sensitive Ackermann steering + 3D spring-damper chassis pitch & body roll
 * - Live wheel spin, front steering pivots, interior steering wheel & brake/reverse lights
 */
export class Vehicle extends Entity {
  constructor(id = 'vehicle_01', collision, options = {}, world = null) {
    super(id);
    this.collision = collision;
    this.world = world;

    // Real Tesla Model 3 Highland physical constants
    this.mass = 1844;         // kg
    this.inertia = 2950;      // kg·m² yaw inertia
    this.Lf = 1.492;          // CG to front axle (m)
    this.Lr = 1.383;          // CG to rear axle (m)
    this.wheelbase = this.Lf + this.Lr;
    this.cgHeight = 0.46;     // Low EV battery CG (m)
    this.maxSpeed = options.maxSpeed ?? 62.5; // ~225 km/h
    this.maxReverse = 16.0;   // ~58 km/h
    this.radius = options.radius ?? 2.0;

    // Rigid-body dynamic state
    this.vLong = 0;           // Forward velocity in car local frame (m/s)
    this.vLat = 0;            // Lateral slip velocity in car local frame (m/s)
    this.yawRate = 0;         // Angular velocity around Y (rad/s)
    this.speed = 0;           // Signed longitudinal speed (m/s)
    this.heading = options.heading ?? 0;
    this.steerAngle = 0;
    this.gear = 'P';          // 'P' | 'D' | 'R'
    this.isBraking = false;
    this.isDrifting = false;
    this._flashTimer = 0;

    // 3D spring-damper body pitch & roll
    this._bodyPitch = 0;
    this._bodyPitchVel = 0;
    this._bodyRoll = 0;
    this._bodyRollVel = 0;
    this._prevVLong = 0;

    this.driver = null;
    this.interactRadius = 4.2;
    this.exitOffset = new THREE.Vector3(2.15, 0, 0);

    this._wheelRadius = 0.337;
    this._spinWheels = [];
    this._steerPivots = [];
    this._steeringWheel = null;
    this._steeringWheelBaseRotZ = 0;
    this._brakeMats = [];
    this._reverseMats = [];

    this._bodyTiltGroup = new THREE.Group();
    this._bodyTiltGroup.name = 'ChassisSuspensionGroup';
    this.root.add(this._bodyTiltGroup);

    // Grounded Contact AO shadow decal so Tesla tires stay physically planted on asphalt
    if (this.world && this.world.textures && this.world.textures.getContactShadowTex) {
      const aoMat = new THREE.MeshBasicMaterial({
        map: this.world.textures.getContactShadowTex(),
        transparent: true,
        depthWrite: false,
        opacity: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const aoPlane = new THREE.Mesh(new THREE.PlaneGeometry(2.85, 5.55), aoMat);
      aoPlane.name = 'ContactAOShadow';
      aoPlane.rotation.x = -Math.PI / 2;
      aoPlane.position.y = 0.022;
      this.root.add(aoPlane);
    }

    this.rotation.order = 'YXZ';
    this.rotation.y = this.heading;
    this._buildPlaceholderMesh(options.color ?? 0xf59e0b);
  }

  _buildPlaceholderMesh(bodyColor) {
    this._visualGroup = new THREE.Group();
    this._bodyTiltGroup.add(this._visualGroup);

    const chassisMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.32, metalness: 0.48 });
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.6 });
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
      [-0.86, 0.34, 1.48], [0.86, 0.34, 1.48],
      [-0.86, 0.34, -1.38], [0.86, 0.34, -1.38],
    ]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(wx, wy, wz);
      wheel.castShadow = true;
      this._visualGroup.add(wheel);
    }
  }

  /**
   * Attaches the intact Tesla Model 3 Highland GLB model without modifying any geometry or
   * material, wires up real 4-wheel spin + front steering pivots + dynamic brake/reverse lamps.
   */
  attachModel(gltfScene) {
    if (this._visualGroup) {
      this._bodyTiltGroup.remove(this._visualGroup);
    }

    const clone = gltfScene.clone(true);
    this._brakeMats = [];
    this._reverseMats = [];

    clone.traverse((obj) => {
      if (!obj.isMesh) return;
      const isTransparentGlass = obj.material && obj.material.transparent && obj.material.opacity < 0.7;
      obj.castShadow = !isTransparentGlass;
      obj.receiveShadow = true;

      const nm = obj.name || '';
      if (nm.includes('Taillight') || nm.includes('High_Mounted_Stop_Lamp')) {
        obj.material = obj.material.clone();
        this._brakeMats.push(obj.material);
      } else if (nm.includes('Rear_Reverse_Light')) {
        obj.material = obj.material.clone();
        this._reverseMats.push(obj.material);
      }
    });

    this._spinWheels = [];
    this._steerPivots = [];
    this._steeringWheel = null;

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
      if (wheel) this._spinWheels.push(wheel);
    }

    const sw = clone.getObjectByName('Steering_Wheel');
    if (sw) {
      this._steeringWheel = sw;
      this._steeringWheelBaseRotZ = sw.rotation.z;
    }

    this._visualGroup = clone;
    this._bodyTiltGroup.add(this._visualGroup);
  }

  resetDynamics() {
    this.vLong = 0;
    this.vLat = 0;
    this.yawRate = 0;
    this.speed = 0;
    this.steerAngle = 0;
    this._bodyPitch = 0;
    this._bodyPitchVel = 0;
    this._bodyRoll = 0;
    this._bodyRollVel = 0;
    this._bodyTiltGroup.rotation.set(0, 0, 0);
  }

  flashLights(duration = 1.0) {
    this._flashTimer = Math.max(this._flashTimer, duration);
  }

  getExitWorldPosition() {
    const offset = this.exitOffset.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.heading);
    const pos = this.position.clone().add(offset);
    if (this.world) pos.y = this.world.getGroundHeight(pos.x, pos.z);
    return pos;
  }

  getSpeedKmh() {
    return Math.hypot(this.vLong, this.vLat) * 3.6;
  }

  /** Nonlinear Pacejka-like lateral tire curve: Fy = -Fz * mu * sin(C * atan(B * slip)) */
  _tireLateralForce(slipAngle, Fz, mu, stiffness = 7.2) {
    const C = 1.55;
    return -Fz * mu * Math.sin(C * Math.atan(stiffness * slipAngle));
  }

  update(dt, input) {
    // Substep physics (2 substeps per frame) for crisp, unconditionally stable tire dynamics
    const subSteps = 2;
    const subDt = dt / subSteps;

    let throttleInput = 0;
    let brakeInput = 0;
    let steerInput = 0;
    let handbrake = false;

    if (this.driver && input) {
      const { forward, right } = input.getMoveAxes();
      handbrake = input.isActionDown('handbrake');
      steerInput = -right; // +steerAngle turns left (+yaw)

      if (forward > 0.05) {
        if (this.vLong < -0.8) {
          brakeInput = Math.min(1, forward);
        } else {
          throttleInput = Math.min(1, forward);
        }
      } else if (forward < -0.05) {
        if (this.vLong > 0.8) {
          brakeInput = Math.min(1, -forward);
        } else {
          throttleInput = -Math.min(1, -forward); // Reverse gear
        }
      }
    }

    this.isBraking = brakeInput > 0.05 || handbrake;

    // Speed-sensitive max steering lock (33 deg at low speed -> 10 deg at highway speed)
    const absSpeed = Math.abs(this.vLong);
    const maxSteer = THREE.MathUtils.lerp(0.58, 0.17, Math.min(1, absSpeed / 42));
    const targetSteer = steerInput * maxSteer;
    const steerRate = Math.abs(steerInput) > 0.05 ? 6.8 : 9.5; // Faster self-centering caster
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * steerRate);

    let latAccel = 0;

    for (let s = 0; s < subSteps; s++) {
      // 1. Longitudinal Forces (Tesla dual-motor torque + regen + disc brakes + aero drag)
      let Fdrive = 0;
      if (throttleInput > 0) {
        const speedRatio = Math.min(1, Math.max(0, this.vLong / this.maxSpeed));
        const peakForce = 12200 * (1 - 0.58 * speedRatio * speedRatio);
        Fdrive = throttleInput * peakForce;
      } else if (throttleInput < 0) {
        const revRatio = Math.min(1, Math.max(0, -this.vLong / this.maxReverse));
        Fdrive = throttleInput * 7200 * (1 - 0.7 * revRatio);
      }

      // Hydraulic brake + EV regenerative braking
      let Fbrake = 0;
      if (brakeInput > 0) {
        Fbrake = -Math.sign(this.vLong || 1) * brakeInput * 17500;
      } else if (handbrake && absSpeed > 0.15) {
        Fbrake = -Math.sign(this.vLong) * 9500;
      } else if (Math.abs(throttleInput) < 0.05 && absSpeed > 0.1) {
        // Authentic Tesla one-pedal regen braking when coasting (stronger when driverless)
        const regen = this.driver ? 2100 : 5200;
        Fbrake = -Math.sign(this.vLong) * regen;
      }

      // Aerodynamic drag (Cd=0.219, A=2.22 m²) + rolling resistance
      const Faero = -0.3 * this.vLong * Math.abs(this.vLong);
      const Froll = -Math.sign(this.vLong) * Math.min(Math.abs(this.vLong) * 600, 260);

      const Flong = Fdrive + Fbrake + Faero + Froll;
      const aLong = Flong / this.mass;

      // 2. Dynamic Axle Weight Transfer
      const g = 9.81;
      const weightTransfer = (this.mass * aLong * this.cgHeight) / this.wheelbase;
      const FzF = Math.max(2000, this.mass * g * (this.Lr / this.wheelbase) - weightTransfer);
      const FzR = Math.max(2000, this.mass * g * (this.Lf / this.wheelbase) + weightTransfer);

      // 3. Tire Slip Angles & Nonlinear Pacejka Lateral Forces
      const speedFloor = Math.max(Math.abs(this.vLong), 1.4);
      let FyF = 0;
      let FyR = 0;

      if (Math.hypot(this.vLong, this.vLat) > 0.12 || Math.abs(this.yawRate) > 0.02) {
        const slipF = Math.atan2(this.vLat + this.yawRate * this.Lf, speedFloor) - this.steerAngle * Math.sign(this.vLong || 1);
        const slipR = Math.atan2(this.vLat - this.yawRate * this.Lr, speedFloor);

        // Grip coefficients (handbrake breaks rear traction for real drifting!)
        const muF = 1.12;
        const muR = handbrake ? 0.36 : 1.15;
        FyF = this._tireLateralForce(slipF, FzF, muF, 7.4);
        FyR = this._tireLateralForce(slipR, FzR, muR, handbrake ? 4.2 : 7.8);
      }

      // 4. Integrate Rigid Body Equations in Local Frame
      const aLongTotal = (Flong - FyF * Math.sin(this.steerAngle)) / this.mass + this.yawRate * this.vLat;
      const aLatTotal = (FyF * Math.cos(this.steerAngle) + FyR) / this.mass - this.yawRate * this.vLong;
      const yawAccel = (this.Lf * FyF * Math.cos(this.steerAngle) - this.Lr * FyR) / this.inertia;

      this.vLong += aLongTotal * subDt;
      this.vLat += aLatTotal * subDt;
      this.yawRate += yawAccel * subDt;

      // Clean low-speed static friction stop (prevents micro-creep)
      if (Math.abs(throttleInput) < 0.05 && Math.abs(this.vLong) < 0.14 && Math.abs(this.vLat) < 0.14) {
        this.vLong = 0;
        this.vLat = 0;
        this.yawRate *= 0.6;
      } else {
        // High-speed aerodynamic yaw stability & lateral damping at low speeds
        this.yawRate *= Math.max(0, 1 - 1.15 * subDt);
        if (Math.abs(this.vLong) < 1.2) {
          this.vLat *= Math.max(0, 1 - 6.0 * subDt);
        }
      }

      this.vLong = THREE.MathUtils.clamp(this.vLong, -this.maxReverse, this.maxSpeed);
      this.heading += this.yawRate * subDt;

      // Transform local velocity to world space
      const sinH = Math.sin(this.heading);
      const cosH = Math.cos(this.heading);
      const vx = sinH * this.vLong + cosH * this.vLat;
      const vz = cosH * this.vLong - sinH * this.vLat;

      this.position.x += vx * subDt;
      this.position.z += vz * subDt;
      this.velocity.set(vx, 0, vz);
      latAccel = aLatTotal;
    }

    this.speed = this.vLong;
    this.isDrifting = Math.abs(this.vLat) > 2.4 && Math.abs(this.vLong) > 6.5;

    // Gear indicator
    if (!this.driver || (Math.abs(this.vLong) < 0.15 && Math.abs(throttleInput) < 0.05)) {
      this.gear = 'P';
    } else if (this.vLong < -0.1 || throttleInput < -0.05) {
      this.gear = 'R';
    } else {
      this.gear = 'D';
    }

    // Building collision response with realistic velocity deflection
    if (this.collision) {
      const hit = this.collision.resolveCircle(this.position, this.radius);
      if (hit) {
        this.vLong *= -0.22;
        this.vLat *= 0.35;
        this.yawRate *= 0.4;
      }
    }

    // 3D Spring-Damper Chassis Suspension Pitch (squat/dive) & Roll (corner lean)
    const measuredALong = (this.vLong - this._prevVLong) / Math.max(dt, 0.004);
    this._prevVLong = this.vLong;
    const targetPitch = THREE.MathUtils.clamp(-measuredALong * 0.0052, -0.055, 0.055);
    const targetRoll = THREE.MathUtils.clamp(-latAccel * 0.0068, -0.075, 0.075);

    const kSpring = 68;
    const cDamp = 12;
    this._bodyPitchVel += ((targetPitch - this._bodyPitch) * kSpring - this._bodyPitchVel * cDamp) * dt;
    this._bodyPitch += this._bodyPitchVel * dt;
    this._bodyRollVel += ((targetRoll - this._bodyRoll) * kSpring - this._bodyRollVel * cDamp) * dt;
    this._bodyRoll += this._bodyRollVel * dt;

    this._bodyTiltGroup.rotation.x = this._bodyPitch;
    this._bodyTiltGroup.rotation.z = this._bodyRoll;

    if (this.world) {
      this.position.y = this.world.getGroundHeight(this.position.x, this.position.z);
    }
    this.rotation.y = this.heading;

    // Animate 4 real wheels + front steering + cabin steering wheel
    if (this._spinWheels.length > 0) {
      const spinDelta = (this.vLong * dt) / this._wheelRadius;
      for (let i = 0; i < this._spinWheels.length; i++) {
        // Rear wheels lock visually during handbrake drift
        const locked = handbrake && i >= 2;
        if (!locked) {
          this._spinWheels[i].rotation.x += spinDelta;
        }
      }
      for (const p of this._steerPivots) {
        p.rotation.y = this.steerAngle;
      }
      if (this._steeringWheel) {
        this._steeringWheel.rotation.z = this._steeringWheelBaseRotZ - this.steerAngle * 2.6;
      }
    }

    // Dynamic Brake Lights & Reverse Lights
    if (this._flashTimer > 0) this._flashTimer = Math.max(0, this._flashTimer - dt);
    const flashOn = this._flashTimer > 0 && Math.floor(this._flashTimer * 8) % 2 === 0;

    if (this._brakeMats.length > 0) {
      const em = this.isBraking || flashOn ? 2.4 : 0.35;
      for (const m of this._brakeMats) {
        if (m.emissive) {
          m.emissive.setHex(0xdd1111);
          m.emissiveIntensity = em;
        }
      }
    }
    if (this._reverseMats.length > 0) {
      const em = this.gear === 'R' || flashOn ? 2.2 : 0.0;
      for (const m of this._reverseMats) {
        if (m.emissive) {
          m.emissive.setHex(0xffffff);
          m.emissiveIntensity = em;
        }
      }
    }

    if (this.driver) {
      this.driver.position.copy(this.position);
      this.driver.yaw = this.heading;
    }
  }
}
