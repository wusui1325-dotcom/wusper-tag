import * as THREE from 'three';

/**
 * Real-World Photographed PBR Texture Loader (Poly Haven CC0 + Composited Architectural Sets).
 * Loads true 1024x1024 photographed diffuse, OpenGL normal, roughness, and paired window
 * emissive maps for asphalt roads, elevated concrete sidewalks, weathered crosswalks,
 * ground-floor storefronts, and 5 authentic San Francisco architectural styles.
 */
export class CityTextures {
  constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = maxAnisotropy;
    this._loader = new THREE.TextureLoader();
    this._cache = new Map();
  }

  _loadTex(url, srgb = true, repX = 1, repY = 1, clamp = false) {
    const key = `${url}_${repX}_${repY}_${clamp}`;
    if (this._cache.has(key)) return this._cache.get(key);
    const tex = this._loader.load(url);
    tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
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

  getSidewalkSlabPBR() {
    return {
      map: this._loadTex('./assets/textures/concrete_diff.jpg', true, 1, 1),
      normalMap: this._loadTex('./assets/textures/concrete_nor.jpg', false, 1, 1),
      roughnessMap: this._loadTex('./assets/textures/concrete_rough.jpg', false, 1, 1),
    };
  }

  getSidewalk() {
    return this.getSidewalkPBR().map;
  }

  getCrosswalkTex() {
    return this._loadTex('./assets/textures/crosswalk_diff.png', true, 1, 1, true);
  }

  getStorefrontPBR() {
    return {
      map: this._loadTex('./assets/textures/facade_storefront_diff.jpg', true, 1, 1),
      normalMap: this._loadTex('./assets/textures/facade_storefront_nor.jpg', false, 1, 1),
      roughnessMap: this._loadTex('./assets/textures/facade_storefront_rough.jpg', false, 1, 1),
      emissiveMap: this._loadTex('./assets/textures/facade_storefront_emissive.jpg', true, 1, 1),
    };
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
      emissiveMap: this._loadTex(`./assets/textures/${prefix}_emissive.jpg`, true, 1, 1),
    };
  }

  getContactShadowTex() {
    if (this._cache.has('__contact_ao')) return this._cache.get('__contact_ao');
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 10, 64, 64, 60);
    g.addColorStop(0.0, 'rgba(0,0,0,0.72)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.38)');
    g.addColorStop(1.0, 'rgba(0,0,0,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    this._cache.set('__contact_ao', tex);
    return tex;
  }
}
