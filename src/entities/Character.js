import * as THREE from 'three';
import { Entity } from './Entity.js';

/**
 * Third-person on-foot character controller.
 * Supports full rigged GLB character models with AnimationMixer cross-fading
 * (idle, walk, run, turn, wave), sprint, crouch, jump, and attack hooks.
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

    this._hasCustomModel = false;
    this._mixer = null;
    this._actions = {};
    this._activeActionName = null;

    this._buildPlaceholderMesh();

    // Grounded Contact AO shadow decal beneath character's feet
    if (this.world && this.world.textures && this.world.textures.getContactShadowTex) {
      const aoMat = new THREE.MeshBasicMaterial({
        map: this.world.textures.getContactShadowTex(),
        transparent: true,
        depthWrite: false,
        opacity: 0.65,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const aoPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), aoMat);
      aoPlane.name = 'ContactAOShadow';
      aoPlane.rotation.x = -Math.PI / 2;
      aoPlane.position.y = 0.02;
      this.root.add(aoPlane);
    }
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

  /**
   * Attaches the intact AAA GLB character model and binds its built-in animations
   * (idle, walk, run, turn, wave) without modifying any geometry, skeleton, or material.
   */
  attachModel(gltf) {
    if (this._visualGroup) {
      this.root.remove(this._visualGroup);
    }

    const modelRoot = new THREE.Group();
    modelRoot.name = 'CharacterModel';
    const scene = gltf.scene;

    scene.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.isSkinnedMesh) {
          obj.frustumCulled = false;
        }
      }
    });

    modelRoot.add(scene);
    this._visualGroup = modelRoot;
    this.root.add(this._visualGroup);
    this._hasCustomModel = true;

    if (gltf.animations && gltf.animations.length > 0) {
      this._mixer = new THREE.AnimationMixer(scene);
      this._actions = {};
      for (const clip of gltf.animations) {
        const key = (clip.name || '').toLowerCase();
        this._actions[key] = this._mixer.clipAction(clip);
      }
      if (this._actions.idle) {
        this._actions.idle.play();
        this._activeActionName = 'idle';
      }
    }
  }

  _fadeToAction(name, duration = 0.18, timeScale = 1.0) {
    const next = this._actions[name];
    if (!next) return;
    next.timeScale = timeScale;
    if (this._activeActionName === name) return;

    const prev = this._activeActionName ? this._actions[this._activeActionName] : null;
    next.reset().setEffectiveWeight(1).play();
    if (prev && prev !== next) {
      prev.crossFadeTo(next, duration, false);
    }
    this._activeActionName = name;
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
    this._attackTimer = 0.35;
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

    if (this._attackTimer > 0) {
      this._attackTimer = Math.max(0, this._attackTimer - dt);
    }

    if (this._hasCustomModel) {
      // Drive built-in skeletal animations without distorting the intact AAA mesh
      if (this._mixer) {
        if (mag > 0.08) {
          if (this.sprinting && this._actions.run) {
            this._fadeToAction('run', 0.16, 1.05);
          } else if (this._actions.walk) {
            this._fadeToAction('walk', 0.18, this.crouching ? 0.65 : 1.0);
          }
        } else if (this._attackTimer > 0 && this._actions.wave) {
          this._fadeToAction('wave', 0.12, 1.4);
        } else if (this._actions.idle) {
          this._fadeToAction('idle', 0.2, 1.0);
        }
        this._mixer.update(dt);
      }
    } else if (this._visualGroup) {
      const targetScaleY = this.crouching ? 0.68 : 1.0;
      this._visualGroup.scale.y += (targetScaleY - this._visualGroup.scale.y) * Math.min(1, dt * 14);
      if (this._attackTimer > 0) {
        const pulse = Math.sin((this._attackTimer / 0.35) * Math.PI);
        this._visualGroup.position.z = pulse * 0.35;
      } else {
        this._visualGroup.position.z = 0;
      }
    }
  }
}
