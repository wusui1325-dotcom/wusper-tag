import * as THREE from 'three';
import { Entity } from './Entity.js';

/**
 * Third-person on-foot character controller.
 * Supports camera-relative movement, sprint, jump, and mounting/dismounting vehicles.
 */
export class Character extends Entity {
  constructor(id = 'player', collision) {
    super(id);
    this.collision = collision;

    this.radius = 0.45;
    this.walkSpeed = 6.0;
    this.sprintSpeed = 10.5;
    this.jumpSpeed = 7.2;
    this.gravity = 20.0;
    this.grounded = true;
    this.yaw = 0;
    this.inVehicle = null;

    this._buildPlaceholderMesh();
  }

  _buildPlaceholderMesh() {
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.5 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.4 });
    const visorMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2 });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.72, 6, 12), bodyMat);
    torso.position.y = 0.92;
    torso.castShadow = true;
    this.root.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), headMat);
    head.position.y = 1.66;
    head.castShadow = true;
    this.root.add(head);

    // Facing indicator (+Z forward in local space)
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.12), visorMat);
    visor.position.set(0, 1.68, 0.2);
    this.root.add(visor);
  }

  setVisible(visible) {
    this.root.visible = visible;
  }

  update(dt, input, cameraYaw) {
    if (this.inVehicle) return;

    const { forward, right } = input.getMoveAxes();
    const sprinting = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    const speed = sprinting ? this.sprintSpeed : this.walkSpeed;

    let moveX = 0;
    let moveZ = 0;
    if (forward !== 0 || right !== 0) {
      const len = Math.hypot(forward, right);
      const nf = forward / len;
      const nr = right / len;

      // Camera forward on XZ plane
      const sinY = Math.sin(cameraYaw);
      const cosY = Math.cos(cameraYaw);
      moveX = (-sinY * nf + cosY * nr) * speed;
      moveZ = (-cosY * nf - sinY * nr) * speed;

      const targetYaw = Math.atan2(moveX, moveZ);
      let diff = targetYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.yaw += diff * Math.min(1, dt * 12);
      this.rotation.y = this.yaw;
    }

    if (this.grounded && input.wasPressed('Space')) {
      this.velocity.y = this.jumpSpeed;
      this.grounded = false;
    }

    this.velocity.y -= this.gravity * dt;

    this.position.x += moveX * dt;
    this.position.z += moveZ * dt;
    this.position.y += this.velocity.y * dt;

    if (this.position.y <= 0) {
      this.position.y = 0;
      this.velocity.y = 0;
      this.grounded = true;
    }

    if (this.collision) {
      this.collision.resolveCircle(this.position, this.radius);
    }
  }
}
