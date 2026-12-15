import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/**
 * AssetRegistry provides cached GLB/GLTF loading hooks, including lossless
 * parallel multi-part binary reassembly so large intact (>25 MiB) GLB assets
 * load bit-for-bit unmodified from static CDN hosting.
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

  /**
   * Fetches binary chunks in parallel, reassembles the exact bit-for-bit original
   * GLB ArrayBuffer in memory, and parses it with GLTFLoader without any loss.
   */
  async loadChunkedGLB(partUrls, cacheKey = partUrls.join('|')) {
    if (this._cache.has(cacheKey)) {
      return this._cache.get(cacheKey);
    }

    const buffers = await Promise.all(
      partUrls.map(async (url) => {
        const resp = await fetch(url);
        if (!resp.ok) {
          throw new Error(`Failed to fetch model chunk ${url}: HTTP ${resp.status}`);
        }
        return resp.arrayBuffer();
      })
    );

    let totalLen = 0;
    for (const buf of buffers) totalLen += buf.byteLength;

    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const buf of buffers) {
      merged.set(new Uint8Array(buf), offset);
      offset += buf.byteLength;
    }

    const gltf = await this._loader.parseAsync(merged.buffer, '');
    this._cache.set(cacheKey, gltf);
    return gltf;
  }

  clear() {
    this._cache.clear();
  }
}
