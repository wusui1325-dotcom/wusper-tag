import * as THREE from 'three';

/**
 * Real-World Photographed PBR Texture Loader (Poly Haven CC0 + Composited Architectural Sets).
 * Loads true 1024x1024 photographed diffuse, OpenGL normal, and roughness maps for
 * asphalt roads, concrete sidewalks, and 5 authentic San Francisco architectural styles.
 */
export class CityTextures {
  constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = maxAnisotropy;
    this._loader = new THREE.TextureLoader();
    this._cache = new Map();
  }

  _loadTex(url, srgb = true, repX = 1, repY = 1) {
    const key = `${url}_${repX}_${repY}`;
    if (this._cache.has(key)) return this._cache.get(key);
    const tex = this._loader.load(url);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repX, repY);
    tex.anisotropy = this.maxAnisotropy;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    this._cache.set(key, tex);
    return tex;
  }

  getAsphaltRoadPBR() {
    return {
      map: this._loadTex('./assets/textures/road_major_diff.jpg', true, 1, 1),
      normalMap: this._loadTex('./assets/textures/asphalt_nor.jpg', false, 1, 1),
      roughnessMap: this._loadTex('./assets/textures/asphalt_rough.jpg', false, 1, 1),
    };
  }

  getMinorRoadPBR() {
    return {
      map: this._loadTex('./assets/textures/road_minor_diff.jpg', true, 1, 1),
      normalMap: this._loadTex('./assets/textures/asphalt_nor.jpg', false, 1, 1),
      roughnessMap: this._loadTex('./assets/textures/asphalt_rough.jpg', false, 1, 1),
    };
  }

  getServiceRoadPBR() {
    return {
      map: this._loadTex('./assets/textures/asphalt_diff.jpg', true, 1, 1),
      normalMap: this._loadTex('./assets/textures/asphalt_nor.jpg', false, 1, 1),
      roughnessMap: this._loadTex('./assets/textures/asphalt_rough.jpg', false, 1, 1),
    };
  }

  getSidewalkPBR() {
    return {
      map: this._loadTex('./assets/textures/concrete_diff.jpg', true, 14, 14),
      normalMap: this._loadTex('./assets/textures/concrete_nor.jpg', false, 14, 14),
      roughnessMap: this._loadTex('./assets/textures/concrete_rough.jpg', false, 14, 14),
    };
  }

  getSidewalk() {
    return this.getSidewalkPBR().map;
  }

  getFacadePBR(style) {
    const mapNames = {
      skyscraper: 'facade_skyscraper',
      midGlass: 'facade_mid',
      beauxArts: 'facade_beaux',
      brickCommercial: 'facade_brick',
      sfVictorian: 'facade_victorian',
    };
    const prefix = mapNames[style] || 'facade_mid';
    return {
      map: this._loadTex(`./assets/textures/${prefix}_diff.jpg`, true, 1, 1),
      normalMap: this._loadTex(`./assets/textures/${prefix}_nor.jpg`, false, 1, 1),
      roughnessMap: this._loadTex(`./assets/textures/${prefix}_rough.jpg`, false, 1, 1),
    };
  }
}
