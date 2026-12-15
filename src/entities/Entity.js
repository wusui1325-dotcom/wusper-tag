import * as THREE from 'three';

/**
 * Base Entity contract for characters, vehicles, and world actors.
 */
export class Entity {
  constructor(id) {
    this.id = id;
    this.root = new THREE.Group();
    this.root.name = id;
    this.position = this.root.position;
    this.rotation = this.root.rotation;
    this.velocity = new THREE.Vector3();
    this.active = true;
  }

  /**
   * Replaces placeholder visual mesh with a custom Three.js Object3D / GLB scene.
   */
  attachModel(object3D) {
    this.root.clear();
    this.root.add(object3D);
  }

  update(_dt) {}
}
