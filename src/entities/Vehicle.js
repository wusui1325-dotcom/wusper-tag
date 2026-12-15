import * as THREE from 'three';
import { Entity } from './Entity.js';

/**
 * AAA 4-Wheel Dynamic Vehicle Physics & Drift System tuned for Tesla Model 3 Highland:
 * - 4-substep planar rigid-body dynamics + nonlinear Pacejka lateral tire curves
 * - Smooth progressive rear traction state (zero snap-oversteer when releasing handbrake)
 * - True sustained power-sliding (handbrake kick -> throttle holds 20-42 deg drift -> clean exit)
 * - Shift Performance Boost (up to 265 km/h), 3D tire skid marks & drift smoke, twin LED headlights
 */
export class Vehicle extends Entity {
  constructor(id = 'vehicle_01', collision, options = {}, world = null) {
    super(id);
    this.collision = collision;
    this.world = world;

    // Real Tesla Model 3 Performance physical constants
    this.mass = 1844;
    this.inertia = 2950;
    this.Lf = 1.492;
    this.Lr = 1.383;
    this.wheelbase = this.Lf + this.Lr;
    this.cgHeight = 0.46;
    this.maxSpeed = options.maxSpeed ?? 64.0;
    this.boostSpeed = 73.5;
    this.maxReverse = 16.5;
    this.radius = options.radius ?? 2.0;

    // Rigid-body dynamic state
    this.vLong = 0;
    this.vLat = 0;
    this.yawRate = 0;
    this.speed = 0;
    this.heading = options.heading ?? 0;
    this.steerAngle = 0;
    this.gear = 'P';
    this.isBraking = false;
    this.isDrifting = false;
    this.driftAngleDeg = 0;
    this.isBoosting = false;
    this.powerRatio = 0;
    this.lastImpactStrength = 0;
    this._rearGrip = 1.0; // Smooth rear traction state (0.28 drifting .. 1.0 full grip)
    this._flashTimer = 0;
    this._manualHeadlights = null;
    this.headlightsOn = false;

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

    this._setupHeadlights();
    this._setupSkidAndSmokePools();

    this.rotation.order = 'YXZ';
    this.rotation.y = this.heading;
    this._buildPlaceholderMesh(options.color ?? 0xf59e0b);
  }

  _setupHeadlights() {
    this._headlights = [];
    for (const sx of [-0.68, 0.68]) {
      const beam = new THREE.SpotLight(0xeef6ff, 0, 58, Math.PI / 4.4, 0.48, 1.35);
      beam.position.set(sx, 0.74, 2.15);
      const tgt = new THREE.Object3D();
      tgt.position.set(sx * 0.7, 0.1, 24);
      this._bodyTiltGroup.add(beam);
      this._bodyTiltGroup.add(tgt);
      beam.target = tgt;
      this._headlights.push(beam);
    }
  }

  _setupSkidAndSmokePools() {
    this._fxRoot = null;
    this._skidPool = [];
    this._skidIdx = 0;
    this._skidAccum = 0;
    this._smokePool = [];
    this._smokeIdx = 0;
    this._smokeAccum = 0;

    if (!this.world || !this.world.root) return;

    this._fxRoot = new THREE.Group();
    this._fxRoot.name = `${this.id}_TireFX`;
    this.world.root.add(this._fxRoot);

    const skidGeo = new THREE.PlaneGeometry(0.30, 1.05);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x0c0e12,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });

    for (let i = 0; i < 200; i++) {
      const m = new THREE.Mesh(skidGeo, skidMat);
      m.visible = false;
      this._fxRoot.add(m);
      this._skidPool.push(m);
    }

    const smokeGeo = new THREE.SphereGeometry(0.34, 6, 5);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xe8edf4,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const m = new THREE.Mesh(smokeGeo, mat);
      m.visible = false;
      this._fxRoot.add(m);
      this._smokePool.push({ mesh: m, mat, life: 0, maxLife: 0.75, vx: 0, vy: 0, vz: 0 });
    }
  }

  _spawnSkidAndSmoke(dt, intensity) {
    if (!this._fxRoot) return;
    const sinH = Math.sin(this.heading);
    const cosH = Math.cos(this.heading);
    const rearZ = -1.36;
    const trackX = 0.80;

    for (const p of this._smokePool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const prog = 1 - p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      const sc = 0.75 + prog * 2.8;
      p.mesh.scale.setScalar(sc);
      p.mat.opacity = (1 - prog) * 0.40;
    }

    if (intensity <= 0.1) return;

    this._skidAccum += Math.hypot(this.vLong, this.vLat) * dt;
    if (this._skidAccum >= 0.72) {
      this._skidAccum = 0;
      const travelYaw = Math.atan2(this.velocity.x, this.velocity.z);
      for (const side of [-trackX, trackX]) {
        const wx = this.position.x + sinH * rearZ + cosH * side;
        const wz = this.position.z + cosH * rearZ - sinH * side;
        const m = this._skidPool[this._skidIdx];
        this._skidIdx = (this._skidIdx + 1) % this._skidPool.length;
        m.position.set(wx, 0.026, wz);
        m.rotation.y = travelYaw;
        m.visible = true;
      }
    }

    this._smokeAccum += dt * intensity;
    if (this._smokeAccum >= 0.04) {
      this._smokeAccum = 0;
      for (const side of [-trackX, trackX]) {
        const wx = this.position.x + sinH * rearZ + cosH * side;
        const wz = this.position.z + cosH * rearZ - sinH * side;
        const p = this._smokePool[this._smokeIdx];
        this._smokeIdx = (this._smokeIdx + 1) % this._smokePool.length;
        p.mesh.position.set(wx, 0.22, wz);
        p.mesh.scale.setScalar(0.68);
        p.mesh.visible = true;
        p.life = 0.6 + Math.random() * 0.35;
        p.maxLife = p.life;
        p.vx = (Math.random() - 0.5) * 1.5;
        p.vy = 0.95 + Math.random() * 0.75;
        p.vz = (Math.random() - 0.5) * 1.5;
        p.mat.opacity = 0.38;
      }
    }
  }

  toggleHeadlights() {
    this._manualHeadlights = !this.headlightsOn;
    return this._manualHeadlights;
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
    this.powerRatio = 0;
    this.isDrifting = false;
    this.driftAngleDeg = 0;
    this._rearGrip = 1.0;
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

  _tireLateralForce(slipAngle, Fz, mu, stiffness = 7.2) {
    const C = 1.48;
    return -Fz * mu * Math.sin(C * Math.atan(stiffness * slipAngle));
  }

  update(dt, input) {
    const subSteps = 4;
    const subDt = dt / subSteps;

    let throttleInput = 0;
    let brakeInput = 0;
    let steerInput = 0;
    let handbrake = false;
    let boost = false;

    if (this.driver && input) {
      const { forward, right } = input.getMoveAxes();
      handbrake = input.isActionDown('handbrake');
      boost = input.isActionDown('boost') && forward > 0.2;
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
          throttleInput = -Math.min(1, -forward);
        }
      }
    }

    this.isBraking = brakeInput > 0.05 || (handbrake && throttleInput <= 0.1);
    this.isBoosting = boost && this.vLong >= 0;

    // Speed-sensitive steering lock; widen lock slightly during drift so counter-steering feels effortless!
    const totalSpeed = Math.hypot(this.vLong, this.vLat);
    const absSpeed = Math.abs(this.vLong);
    const baseMaxSteer = THREE.MathUtils.lerp(0.64, 0.20, Math.min(1, absSpeed / 48));
    const maxSteer = this.isDrifting ? Math.max(baseMaxSteer, 0.56) : baseMaxSteer;
    const targetSteer = steerInput * maxSteer;
    const steerRate = Math.abs(steerInput) > 0.05 ? 8.5 : 11.0;
    this.steerAngle += (targetSteer - this.steerAngle) * Math.min(1, dt * steerRate);

    // Smooth rear tire traction state:
    // - Handbrake breaks rear traction cleanly (0.30)
    // - Keeping throttle on while already drifting sustains a smooth power-slide (0.44)
    // - Lifting throttle or straightening smoothly restores full grip (1.0) with ZERO snap-oversteer!
    const curSlipDeg = totalSpeed > 2.0 ? Math.abs((Math.atan2(this.vLat, Math.max(absSpeed, 0.5)) * 180) / Math.PI) : 0;
    let targetRearGrip = 1.0;
    if (handbrake && totalSpeed > 3.0) {
      targetRearGrip = 0.28;
    } else if (curSlipDeg > 9.0 && throttleInput > 0.25 && Math.abs(steerInput) > 0.15 && totalSpeed > 5.0) {
      targetRearGrip = 0.48; // Sustained power-slide while actively steering!
    }
    const gripRate = targetRearGrip < this._rearGrip ? 11.0 : 4.2;
    this._rearGrip += (targetRearGrip - this._rearGrip) * Math.min(1, dt * gripRate);

    let latAccel = 0;
    const topSpeed = this.isBoosting ? this.boostSpeed : this.maxSpeed;

    for (let s = 0; s < subSteps; s++) {
      // 1. Longitudinal Forces (Dual-motor torque + Boost + Drift-friendly Handbrake)
      let Fdrive = 0;
      if (throttleInput > 0) {
        const speedRatio = Math.min(1, Math.max(0, this.vLong / topSpeed));
        const torqueBoost = this.isBoosting ? 1.38 : 1.0;
        // Carry strong forward drive during power-slides so drifting never bogs down
        const driftDriveBonus = this._rearGrip < 0.7 ? 1.18 : 1.0;
        const peakForce = 13200 * torqueBoost * driftDriveBonus * (1 - 0.54 * speedRatio * speedRatio);
        Fdrive = throttleInput * peakForce;
      } else if (throttleInput < 0) {
        const revRatio = Math.min(1, Math.max(0, -this.vLong / this.maxReverse));
        Fdrive = throttleInput * 7600 * (1 - 0.7 * revRatio);
      }

      let Fbrake = 0;
      if (brakeInput > 0) {
        Fbrake = -Math.sign(this.vLong || 1) * brakeInput * 19000;
      } else if (handbrake && absSpeed > 0.15) {
        // When on gas + handbrake: light rear lock drag (keeps drift momentum!); off gas: full e-brake stop
        const hbForce = throttleInput > 0.1 ? 2100 : 9800;
        Fbrake = -Math.sign(this.vLong) * hbForce;
      } else if (Math.abs(throttleInput) < 0.05 && absSpeed > 0.1) {
        const regen = this.driver ? 2200 : 5400;
        Fbrake = -Math.sign(this.vLong) * regen;
      }

      const Faero = -0.27 * this.vLong * Math.abs(this.vLong);
      const Froll = -Math.sign(this.vLong) * Math.min(Math.abs(this.vLong) * 600, 260);
      const Flong = Fdrive + Fbrake + Faero + Froll;
      const aLong = Flong / this.mass;

      // 2. Dynamic Axle Weight Transfer
      const g = 9.81;
      const weightTransfer = (this.mass * aLong * this.cgHeight) / this.wheelbase;
      const FzF = Math.max(2200, this.mass * g * (this.Lr / this.wheelbase) - weightTransfer);
      const FzR = Math.max(2200, this.mass * g * (this.Lf / this.wheelbase) + weightTransfer);

      // 3. Nonlinear Pacejka Tire Lateral Forces
      const speedFloor = Math.max(Math.abs(this.vLong), 1.6);
      let FyF = 0;
      let FyR = 0;

      if (Math.hypot(this.vLong, this.vLat) > 0.12 || Math.abs(this.yawRate) > 0.02) {
        const slipF = Math.atan2(this.vLat + this.yawRate * this.Lf, speedFloor) - this.steerAngle * Math.sign(this.vLong || 1);
        const slipR = Math.atan2(this.vLat - this.yawRate * this.Lr, speedFloor);

        const muF = 1.20;
        const muR = 1.18 * this._rearGrip;
        const rearStiff = THREE.MathUtils.lerp(3.2, 7.8, this._rearGrip);
        FyF = this._tireLateralForce(slipF, FzF, muF, 7.6);
        FyR = this._tireLateralForce(slipR, FzR, muR, rearStiff);
      }

      // 4. Integrate Rigid Body Equations in Local Frame
      const aLongTotal = (Flong - FyF * Math.sin(this.steerAngle)) / this.mass + this.yawRate * this.vLat;
      const aLatTotal = (FyF * Math.cos(this.steerAngle) + FyR) / this.mass - this.yawRate * this.vLong;
      let yawAccel = (this.Lf * FyF * Math.cos(this.steerAngle) - this.Lr * FyR) / this.inertia;

      // Crisp Handbrake Drift Kick: reliably steps the tail out in the turn direction when initiating!
      if (handbrake && Math.abs(steerInput) > 0.1 && this.vLong > 4.5) {
        const kickDir = Math.sign(steerInput);
        if (Math.abs(this.yawRate) < 2.2) {
          yawAccel += kickDir * 3.8 * Math.min(1, this.vLong / 12);
        }
      }

      // Smart Drift Angle Limiter (prevents spinning out past ~46° while keeping huge smoky slides!)
      const bodySlip = Math.atan2(this.vLat, Math.max(Math.abs(this.vLong), 1.0));
      const maxDriftRad = 0.80; // ~46 deg sweet-spot ceiling
      if (this.vLong > 3.0 && Math.abs(bodySlip) > maxDriftRad) {
        const excess = Math.abs(bodySlip) - maxDriftRad;
        // bodySlip > 0 means tail slid right (nose left); oppose further nose-left yaw
        yawAccel += Math.sign(bodySlip) * excess * 14.0;
        this.vLat *= Math.max(0, 1 - 3.5 * subDt);
      }

      // Smooth counter-steer & yaw damping so transitions feel like Forza / GTA V
      const yawDamp = this._rearGrip < 0.7 ? 1.85 : 1.35;
      this.vLong += aLongTotal * subDt;
      this.vLat += aLatTotal * subDt;
      this.yawRate += yawAccel * subDt;

      if (Math.abs(throttleInput) < 0.05 && Math.abs(this.vLong) < 0.14 && Math.abs(this.vLat) < 0.14) {
        this.vLong = 0;
        this.vLat = 0;
        this.yawRate *= 0.6;
      } else {
        this.yawRate *= Math.max(0, 1 - yawDamp * subDt);
        if (Math.abs(this.vLong) < 1.2) {
          this.vLat *= Math.max(0, 1 - 6.0 * subDt);
        }
      }

      this.vLong = THREE.MathUtils.clamp(this.vLong, -this.maxReverse, topSpeed);
      this.heading += this.yawRate * subDt;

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
    const endSpeed = Math.hypot(this.vLong, this.vLat);
    this.driftAngleDeg = endSpeed > 2.5 ? (Math.atan2(this.vLat, Math.max(Math.abs(this.vLong), 0.5)) * 180) / Math.PI : 0;
    this.isDrifting = Math.abs(this.driftAngleDeg) > 10.5 && endSpeed > 4.5;

    // Live Power / Regen Telemetry
    if (throttleInput > 0.05) {
      this.powerRatio = throttleInput * (this.isBoosting ? 1.35 : 1.0);
    } else if (brakeInput > 0.05) {
      this.powerRatio = -brakeInput;
    } else if (Math.abs(this.vLong) > 0.5 && this.driver) {
      this.powerRatio = -0.22;
    } else {
      this.powerRatio = 0;
    }

    // Gear indicator
    if (!this.driver || (Math.abs(this.vLong) < 0.15 && Math.abs(throttleInput) < 0.05)) {
      this.gear = 'P';
    } else if (this.vLong < -0.1 || throttleInput < -0.05) {
      this.gear = 'R';
    } else {
      this.gear = 'D';
    }

    // Smooth wall-sliding building collision response
    this.lastImpactStrength = 0;
    if (this.collision) {
      const preX = this.position.x;
      const preZ = this.position.z;
      const hit = this.collision.resolveCircle(this.position, this.radius);
      if (hit) {
        const impactSpeed = Math.hypot(this.vLong, this.vLat);
        if (impactSpeed > 2.5) {
          this.lastImpactStrength = Math.min(1.0, impactSpeed / 26);
        }
        const nx = this.position.x - preX;
        const nz = this.position.z - preZ;
        const nLen = Math.hypot(nx, nz);
        if (nLen > 0.001) {
          const unx = nx / nLen;
          const unz = nz / nLen;
          const vn = this.velocity.x * unx + this.velocity.z * unz;
          if (vn < 0) {
            const newVx = (this.velocity.x - 1.28 * vn * unx) * 0.72;
            const newVz = (this.velocity.z - 1.28 * vn * unz) * 0.72;
            const sinH = Math.sin(this.heading);
            const cosH = Math.cos(this.heading);
            this.vLong = newVx * sinH + newVz * cosH;
            this.vLat = newVx * cosH - newVz * sinH;
          }
        } else {
          this.vLong *= -0.25;
          this.vLat *= 0.4;
        }
        this.yawRate *= 0.45;
      }
    }

    // 3D Spring-Damper Chassis Suspension Pitch & Roll
    const measuredALong = (this.vLong - this._prevVLong) / Math.max(dt, 0.004);
    this._prevVLong = this.vLong;
    const targetPitch = THREE.MathUtils.clamp(-measuredALong * 0.0054, -0.058, 0.058);
    const targetRoll = THREE.MathUtils.clamp(-latAccel * 0.0072, -0.082, 0.082);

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

    // 3D Tire Skid Marks & Drift Smoke
    const fxIntensity =
      this.isDrifting
        ? Math.min(1, Math.abs(this.driftAngleDeg) / 26)
        : handbrake && absSpeed > 4.0
          ? 0.9
          : brakeInput > 0.7 && absSpeed > 18
            ? 0.55
            : 0;
    this._spawnSkidAndSmoke(dt, fxIntensity);

    // Animate 4 real wheels + front steering + cabin steering wheel
    if (this._spinWheels.length > 0) {
      const spinDelta = (this.vLong * dt) / this._wheelRadius;
      for (let i = 0; i < this._spinWheels.length; i++) {
        const locked = handbrake && i >= 2 && throttleInput <= 0.1;
        if (!locked) {
          this._spinWheels[i].rotation.x += spinDelta * (this.isDrifting && i >= 2 ? 1.55 : 1.0);
        }
      }
      for (const p of this._steerPivots) {
        p.rotation.y = this.steerAngle;
      }
      if (this._steeringWheel) {
        this._steeringWheel.rotation.z = this._steeringWheelBaseRotZ - this.steerAngle * 2.6;
      }
    }

    // Auto-night or manual Tesla Twin LED Headlight Beams
    const autoNight = this.world && (this.world.timeOfDay < 6.8 || this.world.timeOfDay > 17.8);
    this.headlightsOn = this._manualHeadlights !== null ? this._manualHeadlights : Boolean(autoNight);
    const beamPower = this.headlightsOn && this.driver ? 42 : this.headlightsOn ? 18 : 0;
    for (const beam of this._headlights) {
      beam.intensity = beamPower;
    }

    // Dynamic Brake Lights & Reverse Lights
    if (this._flashTimer > 0) this._flashTimer = Math.max(0, this._flashTimer - dt);
    const flashOn = this._flashTimer > 0 && Math.floor(this._flashTimer * 8) % 2 === 0;

    if (this._brakeMats.length > 0) {
      const em = this.isBraking || flashOn ? 2.6 : this.headlightsOn ? 0.85 : 0.35;
      for (const m of this._brakeMats) {
        if (m.emissive) {
          m.emissive.setHex(0xdd1111);
          m.emissiveIntensity = em;
        }
      }
    }
    if (this._reverseMats.length > 0) {
      const revEm = this.gear === 'R' || flashOn ? 2.4 : 0.0;
      for (const m of this._reverseMats) {
        if (m.emissive) {
          m.emissive.setHex(0xffffff);
          m.emissiveIntensity = revEm;
        }
      }
    }
  }
}
