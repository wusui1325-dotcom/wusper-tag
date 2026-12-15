import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * AssetRegistry provides cached GLB/GLTF loading hooks so custom character,
 * vehicle, and world models can be plugged in without modifying core systems.
 */
export class AssetRegistry {
  constructor() {
    this._loader = new GLTFLoader();
    this._cache = new Map();
  }

  async loadGLB(url) {
    if (this._cache.has(url)) {
      return this._cache.get(url);
    }
    const gltf = await this._loader.loadAsync(url);
    this._cache.set(url, gltf);
    return gltf;
  }

  clear() {
    this._cache.clear();
  }
}
