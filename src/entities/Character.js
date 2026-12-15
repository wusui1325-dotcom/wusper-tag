import * as THREE from 'three';
import { Entity } from './Entity.js';

/**
 * Third-person on-foot character controller.
 * Supports walk, sprint, crouch, jump, attack action hook, and terrain/bridge height tracking.
 */
export class Character extends Entity {
  constructor(id = 'player', collision, events, world) {
    super(id);
    this.collision = collision;
    this.events = events;
    this.world = world;

    this.radius = 0.45;
    this.walkSpeed = 6.2;
    this.sprintSpeed = 10.8;
    this.crouchSpeed = 3.2;
    this.jumpSpeed = 7.2;
    this.gravity = 20.0;
    this.grounded = true;
    this.crouching = false;
    this.sprinting = false;
    this.yaw = 0;
    this.inVehicle = null;
    this.equippedSlot = 'unarmed';
    this._attackTimer = 0;

    this._buildPlaceholderMesh();
  }

  _buildPlaceholderMesh() {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.5 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 });

    this._visualGroup = new THREE.Group();
    this.root.add(this._visualGroup);

    this._torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 6, 12), bodyMat);
    this._torso.position.y = 0.92;
    this._torso.castShadow = true;
    this._visualGroup.add(this._torso);

    this._head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), headMat);
    this._head.position.y = 1.66;
    this._head.castShadow = true;
    this._visualGroup.add(this._head);

    this._visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.12), visorMat);
    this._visor.position.set(0, 1.68, 0.2);
    this._visualGroup.add(this._visor);
  }

  setVisible(visible) {
    this.root.visible = visible;
  }

  toggleCrouch() {
    this.crouching = !this.crouching;
    this.events?.emit('character:crouch', { crouching: this.crouching });
  }

  triggerAttack() {
    if (this._attackTimer > 0) return;
    this._attackTimer = 0.28;
    this.events?.emit('action:attack', {
      entity: this,
      equipped: this.equippedSlot,
      position: this.position.clone(),
      yaw: this.yaw,
    });
  }

  update(dt, input, cameraYaw) {
    if (this.inVehicle) return;

    if (input.wasActionPressed('crouch')) {
      this.toggleCrouch();
    }

    if (input.wasActionPressed('attack')) {
      this.triggerAttack();
    }

    const { forward, right } = input.getMoveAxes();
    const wantsSprint = input.isActionDown('sprint');
    if (wantsSprint && this.crouching) {
      this.crouching = false;
      this.events?.emit('character:crouch', { crouching: false });
    }
    this.sprinting = wantsSprint && (Math.abs(forward) > 0.1 || Math.abs(right) > 0.1);

    const speed = this.crouching
      ? this.crouchSpeed
      : this.sprinting
      ? this.sprintSpeed
      : this.walkSpeed;

    let moveX = 0;
    let moveZ = 0;
    const mag = Math.min(1, Math.hypot(forward, right));
    if (mag > 0.05) {
      const nf = forward / Math.max(Math.hypot(forward, right), 1e-5);
      const nr = right / Math.max(Math.hypot(forward, right), 1e-5);

      const sinY = Math.sin(cameraYaw);
      const cosY = Math.cos(cameraYaw);
      moveX = (-sinY * nf + cosY * nr) * speed * mag;
      moveZ = (-cosY * nf - sinY * nr) * speed * mag;

      const targetYaw = Math.atan2(moveX, moveZ);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 12);
      this.rotation.y = this.yaw;
    }

    if (this.grounded && input.wasActionPressed('jump')) {
      if (this.crouching) {
        this.crouching = false;
        this.events?.emit('character:crouch', { crouching: false });
      }
      this.velocity.y = this.jumpSpeed;
      this.grounded = false;
    }

    this.velocity.y -= this.gravity * dt;

    this.position.x += moveX * dt;
    this.position.z += moveZ * dt;
    this.position.y += this.velocity.y * dt;

    if (this.collision) {
      this.collision.resolveCircle(this.position, this.radius);
    }

    const groundY = this.world ? this.world.getGroundHeight(this.position.x, this.position.z) : 0;
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      this.velocity.y = 0;
      this.grounded = true;
    }

    if (this._visualGroup) {
      const targetScaleY = this.crouching ? 0.68 : 1.0;
      this._visualGroup.scale.y += (targetScaleY - this._visualGroup.scale.y) * Math.min(1, dt * 14);

      if (this._attackTimer > 0) {
        this._attackTimer = Math.max(0, this._attackTimer - dt);
        const pulse = Math.sin((this._attackTimer / 0.28) * Math.PI);
        this._visualGroup.position.z = pulse * 0.35;
      } else {
        this._visualGroup.position.z = 0;
      }
    }
  }
}
