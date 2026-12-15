import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const MODEL_CACHE_NAME = 'wusper-tag-models-v1';

/**
 * AssetRegistry provides cached GLB/GLTF loading with persistent Browser Cache API
 * storage for lossless multi-part GLB chunks so intact >25 MiB models load instantly
 * from local disk cache on repeat visits.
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

  async _fetchChunkCached(url) {
    const canCache = typeof caches !== 'undefined';
    if (canCache) {
      try {
        const cache = await caches.open(MODEL_CACHE_NAME);
        const hit = await cache.match(url);
        if (hit && hit.ok) {
          return hit.arrayBuffer();
        }
        const resp = await fetch(url);
        if (!resp.ok) {
          throw new Error(`Failed to fetch model chunk ${url}: HTTP ${resp.status}`);
        }
        cache.put(url, resp.clone()).catch(() => {});
        return resp.arrayBuffer();
      } catch {
        // Fallback to direct fetch if CacheStorage is unavailable (e.g., private mode)
      }
    }
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`Failed to fetch model chunk ${url}: HTTP ${resp.status}`);
    }
    return resp.arrayBuffer();
  }

  /**
   * Fetches binary chunks in parallel (using persistent local CacheStorage when available),
   * reassembles the exact bit-for-bit original GLB ArrayBuffer, and parses it losslessly.
   */
  async loadChunkedGLB(partUrls, cacheKey = partUrls.join('|')) {
    if (this._cache.has(cacheKey)) {
      return this._cache.get(cacheKey);
    }

    const buffers = await Promise.all(partUrls.map((url) => this._fetchChunkCached(url)));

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

  static async clearPersistentCache() {
    if (typeof caches === 'undefined') return;
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k.startsWith('wusper-tag-')).map((k) => caches.delete(k))
    );
  }

  clear() {
    this._cache.clear();
  }
}
