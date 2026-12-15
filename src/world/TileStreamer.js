import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const EARTH_RADIUS = 6378137;
const ORIGIN_CIRCUM = Math.PI * EARTH_RADIUS;

/**
 * Dynamic 1:1 Photorealistic San Francisco Tile Streamer:
 * - Real 1:1 Esri World Imagery aerial orthophoto ground & rooftop textures (4x4 Z16 stitched per Z14 tile)
 * - Real photographed PBR asphalt roads, concrete curbs, weathered zebra crosswalks,
 *   ground-floor commercial storefronts, and 5 weathered SF architectural facade sets
 * - 3D raised granite curbs, traffic signal poles, curved-arm SF streetlamps, red fire hydrants,
 *   Muni glass bus shelters, multi-cluster trees, rooftop HVAC units & skyscraper spires
 * - Feeds real OpenFreeMap road segments into TrafficSystem for living street traffic
 */
export class TileStreamer {
  constructor(root, collision, textures, options = {}) {
    this.root = root;
    this.collision = collision;
    this.textures = textures;
    this.traffic = options.traffic || null;
    this.pedestrians = options.pedestrians || null;

    this.originLat = options.originLat ?? 37.7918;
    this.originLon = options.originLon ?? -122.3982;
    this.zoom = 14;
    this.loadRadius = 1;    // 3x3 Z14 tiles (~5.8 km x 5.8 km live)
    this.unloadRadius = 2;

    this._cosLat = Math.cos((this.originLat * Math.PI) / 180);
    const [omx, omy] = this._latLonToMerc(this.originLat, this.originLon);
    this._originMercX = omx;
    this._originMercY = omy;

    this._tileTemplate = null;
    this._tileTemplatePromise = this._resolveTileTemplate();

    this.loadedTiles = new Map();
    this.loadingKeys = new Set();
    this._lastCenterKey = '';

    this._initSharedMaterialsAndProps();
  }

  _initSharedMaterialsAndProps() {
    const majorPBR = this.textures.getAsphaltRoadPBR();
    const minorPBR = this.textures.getMinorRoadPBR();
    const servicePBR = this.textures.getServiceRoadPBR();
    const sidewalkPBR = this.textures.getSidewalkPBR();
    const storefrontPBR = this.textures.getStorefrontPBR();

    const makeFacadeMat = (style, roughness, metalness, normalStrength, envIntensity) => {
      const pbr = this.textures.getFacadePBR(style);
      return new THREE.MeshStandardMaterial({
        map: pbr.map,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(normalStrength, normalStrength),
        roughnessMap: pbr.roughnessMap,
        emissiveMap: pbr.emissiveMap,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.08,
        roughness,
        metalness,
        envMapIntensity: envIntensity,
        vertexColors: true,
      });
    };

    this.mats = {
      groundFallback: new THREE.MeshStandardMaterial({
        map: sidewalkPBR.map,
        normalMap: sidewalkPBR.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: sidewalkPBR.roughnessMap,
        roughness: 0.95,
      }),
      curb: new THREE.MeshStandardMaterial({
        map: sidewalkPBR.map,
        normalMap: sidewalkPBR.normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: sidewalkPBR.roughnessMap,
        color: 0xc8ccd2,
        roughness: 0.88,
        metalness: 0.04,
      }),
      crosswalk: new THREE.MeshStandardMaterial({
        map: this.textures.getCrosswalkTex(),
        transparent: true,
        roughness: 0.92,
        metalness: 0.02,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
      water: new THREE.MeshStandardMaterial({
        color: 0x0d4f78,
        roughness: 0.10,
        metalness: 0.48,
        envMapIntensity: 1.55,
        transparent: true,
        opacity: 0.88,
      }),
      majorRoad: new THREE.MeshStandardMaterial({
        map: majorPBR.map,
        normalMap: majorPBR.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: majorPBR.roughnessMap,
        roughness: 0.95,
        metalness: 0.05,
        envMapIntensity: 0.78,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      minorRoad: new THREE.MeshStandardMaterial({
        map: minorPBR.map,
        normalMap: minorPBR.normalMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: minorPBR.roughnessMap,
        roughness: 0.96,
        metalness: 0.04,
        envMapIntensity: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      serviceRoad: new THREE.MeshStandardMaterial({
        map: servicePBR.map,
        normalMap: servicePBR.normalMap,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughnessMap: servicePBR.roughnessMap,
        roughness: 0.98,
        metalness: 0.03,
      }),
      sidewalkSlab: new THREE.MeshStandardMaterial({
        map: this.textures.getSidewalkSlabPBR().map,
        normalMap: this.textures.getSidewalkSlabPBR().normalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: this.textures.getSidewalkSlabPBR().roughnessMap,
        color: 0xd0d4da,
        roughness: 0.9,
        metalness: 0.02,
      }),
      parkedBody: new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.55,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
      }),
      parkedGlass: new THREE.MeshPhysicalMaterial({
        color: 0x101822,
        roughness: 0.08,
        metalness: 0.25,
        envMapIntensity: 1.5,
      }),
      storefront: new THREE.MeshStandardMaterial({
        map: storefrontPBR.map,
        normalMap: storefrontPBR.normalMap,
        normalScale: new THREE.Vector2(0.9, 0.9),
        roughnessMap: storefrontPBR.roughnessMap,
        emissiveMap: storefrontPBR.emissiveMap,
        emissive: new THREE.Color(0xfff0d4),
        emissiveIntensity: 0.22,
        roughness: 1.0,
        metalness: 0.25,
        envMapIntensity: 1.65,
        vertexColors: true,
      }),
      skyscraper: makeFacadeMat('skyscraper', 1.0, 0.54, 0.95, 1.65),
      midGlass: makeFacadeMat('midGlass', 1.0, 0.34, 0.95, 1.35),
      beauxArts: makeFacadeMat('beauxArts', 1.0, 0.08, 1.15, 0.92),
      brickCommercial: makeFacadeMat('brickCommercial', 1.0, 0.06, 1.22, 0.88),
      sfVictorian: makeFacadeMat('sfVictorian', 1.0, 0.06, 1.05, 0.88),
      lampPole: new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.36, metalness: 0.8 }),
      lampBulb: new THREE.MeshStandardMaterial({ color: 0xfff5d6, emissive: 0xffe4a0, emissiveIntensity: 0.9 }),
      signalBox: new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.45, metalness: 0.62 }),
      signalLens: new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 1.8 }),
      hydrant: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.38, metalness: 0.45 }),
      shelterFrame: new THREE.MeshStandardMaterial({ color: 0x303742, roughness: 0.35, metalness: 0.78 }),
      shelterGlass: new THREE.MeshPhysicalMaterial({
        color: 0xbfe0f5,
        roughness: 0.08,
        metalness: 0.1,
        transparent: true,
        opacity: 0.42,
        envMapIntensity: 1.5,
      }),
      treeTrunk: new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.95 }),
      treeCanopy: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 }),
      roofHvac: new THREE.MeshStandardMaterial({ color: 0x7c8694, roughness: 0.62, metalness: 0.38 }),
      spire: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.32, metalness: 0.82 }),
    };

    const nonIdx = (g) => (g.index ? g.toNonIndexed() : g);

    // 1. Multi-part curved-arm San Francisco streetlamp
    const baseGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.95, 8);
    baseGeo.translate(0, 0.475, 0);
    const shaftGeo = new THREE.CylinderGeometry(0.085, 0.145, 6.8, 8);
    shaftGeo.translate(0, 4.3, 0);
    const armGeo = new THREE.CylinderGeometry(0.055, 0.07, 1.9, 6);
    armGeo.rotateZ(-Math.PI * 0.42);
    armGeo.translate(0.92, 7.62, 0);
    const poleMerged = mergeGeometries([baseGeo, shaftGeo, armGeo].map(nonIdx), false);
    baseGeo.dispose(); shaftGeo.dispose(); armGeo.dispose();

    const lampHeadGeo = new THREE.BoxGeometry(0.88, 0.14, 0.36);
    lampHeadGeo.translate(1.85, 7.82, 0);

    // 2. Multi-part 3D Traffic Signal Pole + Mast Arm + Dual Heads
    const sigPost = new THREE.CylinderGeometry(0.11, 0.16, 6.6, 8);
    sigPost.translate(0, 3.3, 0);
    const sigMast = new THREE.CylinderGeometry(0.075, 0.1, 4.6, 6);
    sigMast.rotateZ(-Math.PI / 2);
    sigMast.translate(2.3, 6.25, 0);
    const sigHead1 = new THREE.BoxGeometry(0.36, 1.15, 0.34);
    sigHead1.translate(3.8, 5.7, 0);
    const sigHead2 = new THREE.BoxGeometry(0.36, 1.15, 0.34);
    sigHead2.translate(1.8, 5.7, 0);
    const signalPoleMerged = mergeGeometries([sigPost, sigMast, sigHead1, sigHead2].map(nonIdx), false);
    sigPost.dispose(); sigMast.dispose(); sigHead1.dispose(); sigHead2.dispose();

    const sigLens1 = new THREE.BoxGeometry(0.24, 0.24, 0.38);
    sigLens1.translate(3.8, 5.38, 0);
    const sigLens2 = new THREE.BoxGeometry(0.24, 0.24, 0.38);
    sigLens2.translate(1.8, 5.38, 0);
    const signalLensMerged = mergeGeometries([sigLens1, sigLens2].map(nonIdx), false);
    sigLens1.dispose(); sigLens2.dispose();

    // 3. Classic San Francisco Fire Hydrant (red barrel + dome cap + side nozzles)
    const hyBody = new THREE.CylinderGeometry(0.14, 0.17, 0.72, 8);
    hyBody.translate(0, 0.36, 0);
    const hyCap = new THREE.SphereGeometry(0.15, 8, 6);
    hyCap.translate(0, 0.74, 0);
    const hyNoz = new THREE.CylinderGeometry(0.065, 0.065, 0.42, 6);
    hyNoz.rotateZ(Math.PI / 2);
    hyNoz.translate(0, 0.54, 0);
    const hydrantMerged = mergeGeometries([hyBody, hyCap, hyNoz].map(nonIdx), false);
    hyBody.dispose(); hyCap.dispose(); hyNoz.dispose();

    // 4. SF Muni Glass-and-Steel Transit Shelter
    const shRoof = new THREE.BoxGeometry(1.65, 0.12, 3.8);
    shRoof.translate(0, 2.55, 0);
    const shP1 = new THREE.CylinderGeometry(0.06, 0.06, 2.55, 6);
    shP1.translate(-0.7, 1.275, -1.75);
    const shP2 = new THREE.CylinderGeometry(0.06, 0.06, 2.55, 6);
    shP2.translate(-0.7, 1.275, 1.75);
    const shBench = new THREE.BoxGeometry(0.45, 0.08, 2.4);
    shBench.translate(-0.35, 0.52, 0);
    const shelterFrameMerged = mergeGeometries([shRoof, shP1, shP2, shBench].map(nonIdx), false);
    shRoof.dispose(); shP1.dispose(); shP2.dispose(); shBench.dispose();

    const shBackGlass = new THREE.BoxGeometry(0.06, 2.1, 3.4);
    shBackGlass.translate(-0.7, 1.35, 0);
    const shSideGlass = new THREE.BoxGeometry(1.35, 2.1, 0.06);
    shSideGlass.translate(-0.02, 1.35, 1.75);
    const shelterGlassMerged = mergeGeometries([shBackGlass, shSideGlass].map(nonIdx), false);
    shBackGlass.dispose(); shSideGlass.dispose();

    // 5. Organic multi-cluster tree canopy
    const canopyParts = [
      [0, 4.5, 0, 1.95],
      [1.15, 4.0, 0.65, 1.45],
      [-1.1, 4.1, 0.55, 1.5],
      [0.35, 3.9, -1.15, 1.5],
      [-0.45, 5.4, -0.2, 1.35],
    ].map(([cx, cy, cz, r]) => {
      const g = new THREE.IcosahedronGeometry(r, 1);
      g.scale(1.05, 0.85, 1.0);
      g.translate(cx, cy, cz);
      return nonIdx(g);
    });
    const canopyMerged = mergeGeometries(canopyParts, false);
    canopyParts.forEach((g) => g.dispose());

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 3.4, 7);
    trunkGeo.translate(0, 1.7, 0);

    const hvacGeo = new THREE.BoxGeometry(3.2, 1.8, 2.4);
    hvacGeo.translate(0, 0.9, 0);

    const spireGeo = new THREE.CylinderGeometry(0.06, 0.32, 22, 6);
    spireGeo.translate(0, 11, 0);

    const crosswalkGeo = new THREE.PlaneGeometry(1, 3.8);
    crosswalkGeo.rotateX(-Math.PI / 2);

    // Instanced parallel-parked roadside sedan geometry (body + cabin)
    const pkBody = new THREE.BoxGeometry(1.82, 0.64, 4.45);
    pkBody.translate(0, 0.58, 0);
    const pkCabin = new THREE.BoxGeometry(1.56, 0.52, 2.2);
    pkCabin.translate(0, 1.14, -0.14);

    this._propGeos = {
      parkedBody: nonIdx(pkBody),
      parkedGlass: nonIdx(pkCabin),
      pole: poleMerged,
      lampHead: lampHeadGeo,
      signalPole: signalPoleMerged,
      signalLens: signalLensMerged,
      hydrant: hydrantMerged,
      shelterFrame: shelterFrameMerged,
      shelterGlass: shelterGlassMerged,
      trunk: trunkGeo,
      canopy: canopyMerged,
      hvac: hvacGeo,
      spire: spireGeo,
      crosswalk: crosswalkGeo,
    };
  }

  setNightFactor(nightFactor) {
    const nf = Math.max(0, Math.min(1, nightFactor));
    const winGlow = 0.06 + nf * 1.28;
    for (const k of ['skyscraper', 'midGlass', 'beauxArts', 'brickCommercial', 'sfVictorian']) {
      if (this.mats[k]) this.mats[k].emissiveIntensity = winGlow;
    }
    if (this.mats.storefront) this.mats.storefront.emissiveIntensity = 0.22 + nf * 1.45;
    if (this.mats.lampBulb) this.mats.lampBulb.emissiveIntensity = 0.55 + nf * 3.2;
    if (this.mats.signalLens) this.mats.signalLens.emissiveIntensity = 1.4 + nf * 1.6;
  }

  async _resolveTileTemplate() {
    try {
      const r = await fetch('https://tiles.openfreemap.org/planet');
      if (r.ok) {
        const tj = await r.json();
        if (tj.tiles && tj.tiles[0]) {
          this._tileTemplate = tj.tiles[0];
          return this._tileTemplate;
        }
      }
    } catch {
      // Fallback snapshot
    }
    this._tileTemplate = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf';
    return this._tileTemplate;
  }

  _latLonToMerc(lat, lon) {
    const mx = (lon * ORIGIN_CIRCUM) / 180;
    const rad = (lat * Math.PI) / 180;
    const my = Math.log(Math.tan(Math.PI / 4 + rad / 2)) * EARTH_RADIUS;
    return [mx, my];
  }

  latLonToWorld(lat, lon) {
    const [mx, my] = this._latLonToMerc(lat, lon);
    return {
      x: (mx - this._originMercX) * this._cosLat,
      z: -(my - this._originMercY) * this._cosLat,
    };
  }

  worldToTile(x, z) {
    const mx = this._originMercX + x / this._cosLat;
    const my = this._originMercY - z / this._cosLat;
    const n = 1 << this.zoom;
    const tx = Math.floor(((mx + ORIGIN_CIRCUM) / (2 * ORIGIN_CIRCUM)) * n);
    const ty = Math.floor(((ORIGIN_CIRCUM - my) / (2 * ORIGIN_CIRCUM)) * n);
    return { tx, ty };
  }

  getTileBounds(tx, ty) {
    const n = 1 << this.zoom;
    const tileMercSize = (2 * ORIGIN_CIRCUM) / n;
    const mercMinX = -ORIGIN_CIRCUM + tx * tileMercSize;
    const mercMaxX = mercMinX + tileMercSize;
    const mercMaxY = ORIGIN_CIRCUM - ty * tileMercSize;
    const mercMinY = mercMaxY - tileMercSize;

    const minX = (mercMinX - this._originMercX) * this._cosLat;
    const maxX = (mercMaxX - this._originMercX) * this._cosLat;
    const minZ = -(mercMaxY - this._originMercY) * this._cosLat;
    const maxZ = -(mercMinY - this._originMercY) * this._cosLat;
    return { minX, maxX, minZ, maxZ, sizeX: maxX - minX, sizeZ: maxZ - minZ };
  }

  update(worldPos) {
    const { tx, ty } = this.worldToTile(worldPos.x, worldPos.z);
    const centerKey = `${tx}_${ty}`;
    if (centerKey === this._lastCenterKey) return;
    this._lastCenterKey = centerKey;

    const offsets = [];
    for (let dx = -this.loadRadius; dx <= this.loadRadius; dx++) {
      for (let dz = -this.loadRadius; dz <= this.loadRadius; dz++) {
        offsets.push([dx, dz, dx * dx + dz * dz]);
      }
    }
    offsets.sort((a, b) => a[2] - b[2]);

    for (const [dx, dz] of offsets) {
      const ntx = tx + dx;
      const nty = ty + dz;
      const key = `${ntx}_${nty}`;
      if (!this.loadedTiles.has(key) && !this.loadingKeys.has(key)) {
        this._loadTile(ntx, nty, key);
      }
    }

    for (const [key, entry] of this.loadedTiles.entries()) {
      if (Math.abs(entry.tx - tx) > this.unloadRadius || Math.abs(entry.ty - ty) > this.unloadRadius) {
        this._unloadTile(key);
      }
    }
  }

  _streamSatelliteOrthophoto(tx, ty, key, groundMat, roofMat) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#6f7782';
    ctx.fillRect(0, 0, 1024, 1024);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.textures.maxAnisotropy;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;

    const baseX = tx * 4;
    const baseY = ty * 4;
    let loaded = 0;

    for (let sy = 0; sy < 4; sy++) {
      for (let sx = 0; sx < 4; sx++) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (!this.loadedTiles.has(key)) return;
          ctx.drawImage(img, sx * 256, sy * 256, 256, 256);
          loaded++;
          if (loaded === 1) {
            groundMat.map = tex;
            groundMat.color.setHex(0xffffff);
            groundMat.needsUpdate = true;
            roofMat.map = tex;
            roofMat.color.setHex(0xffffff);
            roofMat.needsUpdate = true;
          }
          tex.needsUpdate = true;
        };
        img.src = `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/16/${baseY + sy}/${baseX + sx}`;
      }
    }

    return tex;
  }

  async _loadTile(tx, ty, key) {
    this.loadingKeys.add(key);
    try {
      const tmpl = this._tileTemplate || (await this._tileTemplatePromise);
      const url = tmpl
        .replace('{z}', String(this.zoom))
        .replace('{x}', String(tx))
        .replace('{y}', String(ty));

      let buf = null;
      if (typeof caches !== 'undefined') {
        try {
          const cache = await caches.open('wusper-tag-tiles-v1');
          const hit = await cache.match(url);
          if (hit && hit.ok) {
            buf = await hit.arrayBuffer();
          } else {
            const resp = await fetch(url);
            if (!resp.ok) {
              this.loadingKeys.delete(key);
              return;
            }
            cache.put(url, resp.clone()).catch(() => {});
            buf = await resp.arrayBuffer();
          }
        } catch {
          buf = null;
        }
      }
      if (!buf) {
        const resp = await fetch(url);
        if (!resp.ok) {
          this.loadingKeys.delete(key);
          return;
        }
        buf = await resp.arrayBuffer();
      }
      const vt = new VectorTile(new Pbf(buf));
      this._buildTileMeshes(tx, ty, key, vt);
    } catch {
      // Retry on next center move
    } finally {
      this.loadingKeys.delete(key);
    }
  }

  _buildTileMeshes(tx, ty, key, vt) {
    const bounds = this.getTileBounds(tx, ty);
    const group = new THREE.Group();
    group.name = `Tile_${key}`;

    const sidewalkPBR = this.textures.getSidewalkPBR();
    const groundMat = new THREE.MeshStandardMaterial({
      map: sidewalkPBR.map,
      normalMap: sidewalkPBR.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      color: 0xc2c8d0,
      roughness: 0.92,
      metalness: 0.02,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x6f7885,
      roughness: 0.86,
      metalness: 0.06,
    });

    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(bounds.sizeX + 0.4, bounds.sizeZ + 0.4),
      groundMat
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(
      (bounds.minX + bounds.maxX) * 0.5,
      -0.06,
      (bounds.minZ + bounds.maxZ) * 0.5
    );
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    const mRes = 256;
    const mCanvas = document.createElement('canvas');
    mCanvas.width = mRes;
    mCanvas.height = mRes;
    const mCtx = mCanvas.getContext('2d');
    mCtx.fillStyle = '#18202c';
    mCtx.fillRect(0, 0, mRes, mRes);

    const toWorld = (px, py, extent) => [
      bounds.minX + (px / extent) * bounds.sizeX,
      bounds.minZ + (py / extent) * bounds.sizeZ,
    ];
    const toMini = (px, py, extent) => [(px / extent) * mRes, (py / extent) * mRes];

    // 1. Water layer
    this._extractPolygonsLayer(vt.layers.water, toWorld, toMini, mCtx, '#0c3b5e', -0.04, this.mats.water, group);

    // 2. Minimap parks + 3D Park Trees
    const treePositions = [];
    this._extractParksForMinimapAndTrees(vt.layers.park, toWorld, toMini, mCtx, treePositions);
    this._extractParksForMinimapAndTrees(vt.layers.landcover, toWorld, toMini, mCtx, treePositions, (p) => p.class === 'grass' || p.class === 'wood');

    // 3. Real 1:1 PBR Roads + Curbs + Crosswalks + Streetlamps + Signals + Hydrants + Bus Shelters + Traffic Lanes
    const propLists = {
      lamps: [],
      signals: [],
      crosswalks: [],
      hydrants: [],
      shelters: [],
      trees: treePositions,
      hvacs: [],
      spires: [],
      parkedCars: [],
    };
    const trafficSegments = [];
    this._extractRoadsLayer(vt.layers.transportation, toWorld, toMini, mCtx, group, propLists, trafficSegments);

    if (this.traffic && trafficSegments.length) {
      this.traffic.registerTileSegments(key, trafficSegments);
    }
    if (this.pedestrians && trafficSegments.length) {
      this.pedestrians.registerTilePaths(key, trafficSegments);
    }

    // 4. Real 1:1 Buildings (Storefront Lobby Bases + Photographed PBR Upper Towers + Aerial Roofs + HVAC + Spires)
    const tilePolygons = this._extractBuildingsLayer(
      vt.layers.building,
      bounds,
      toWorld,
      toMini,
      mCtx,
      group,
      roofMat,
      propLists
    );
    this.collision.setTilePolygons(key, tilePolygons);

    // 5. Instanced 3D Urban Scene Props
    this._buildInstancedProps(group, propLists);

    // 6. Real Street Names
    const streetLabels = [];
    const nameLayer = vt.layers.transportation_name;
    if (nameLayer) {
      const ext = nameLayer.extent;
      for (let i = 0; i < nameLayer.length; i++) {
        const f = nameLayer.feature(i);
        const name = f.properties.name || f.properties['name:en'];
        if (!name) continue;
        const geom = f.loadGeometry();
        for (const line of geom) {
          if (!line.length) continue;
          const mid = line[Math.floor(line.length / 2)];
          const [wx, wz] = toWorld(mid.x, mid.y, ext);
          streetLabels.push({ name, x: wx, z: wz });
        }
      }
    }

    this.root.add(group);
    const satTex = this._streamSatelliteOrthophoto(tx, ty, key, groundMat, roofMat);

    this.loadedTiles.set(key, {
      tx,
      ty,
      group,
      minimapCanvas: mCanvas,
      bounds,
      streetLabels,
      disposables: [groundMat, roofMat, satTex],
    });
  }

  _extractPolygonsLayer(layer, toWorld, toMini, mCtx, miniColor, yHeight, material, group) {
    if (!layer) return;
    const ext = layer.extent;
    const geos = [];
    mCtx.fillStyle = miniColor;

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3) continue;
      const rings = f.loadGeometry();
      const outer = rings[0];
      if (!outer || outer.length < 3) continue;

      const shape = new THREE.Shape();
      mCtx.beginPath();
      for (let j = 0; j < outer.length; j++) {
        const [wx, wz] = toWorld(outer[j].x, outer[j].y, ext);
        const [mx, my] = toMini(outer[j].x, outer[j].y, ext);
        if (j === 0) {
          shape.moveTo(wx, -wz);
          mCtx.moveTo(mx, my);
        } else {
          shape.lineTo(wx, -wz);
          mCtx.lineTo(mx, my);
        }
      }
      shape.closePath();
      mCtx.closePath();
      mCtx.fill();

      try {
        const g = new THREE.ShapeGeometry(shape);
        g.rotateX(-Math.PI / 2);
        g.translate(0, yHeight, 0);
        geos.push(g.index ? g.toNonIndexed() : g);
      } catch {
        // Skip degenerate polygon
      }
    }

    if (geos.length > 0) {
      const merged = mergeGeometries(geos, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, material);
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      geos.forEach((g) => g.dispose());
    }
  }

  _extractParksForMinimapAndTrees(layer, toWorld, toMini, mCtx, treePositions, filterFn = null) {
    if (!layer) return;
    const ext = layer.extent;
    mCtx.fillStyle = '#245432';

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3) continue;
      if (filterFn && !filterFn(f.properties)) continue;
      const rings = f.loadGeometry();
      const outer = rings[0];
      if (!outer || outer.length < 3) continue;

      let sumX = 0, sumZ = 0;
      mCtx.beginPath();
      for (let j = 0; j < outer.length; j++) {
        const [wx, wz] = toWorld(outer[j].x, outer[j].y, ext);
        const [mx, my] = toMini(outer[j].x, outer[j].y, ext);
        sumX += wx;
        sumZ += wz;
        if (j === 0) mCtx.moveTo(mx, my);
        else mCtx.lineTo(mx, my);
      }
      mCtx.closePath();
      mCtx.fill();

      const cx = sumX / outer.length;
      const cz = sumZ / outer.length;
      if (treePositions.length < 220) {
        treePositions.push({ x: cx, z: cz, s: 0.9 + ((i * 17) % 10) * 0.05 });
        for (let j = 0; j < outer.length && treePositions.length < 220; j += 4) {
          const [wx, wz] = toWorld(outer[j].x, outer[j].y, ext);
          treePositions.push({
            x: wx * 0.72 + cx * 0.28,
            z: wz * 0.72 + cz * 0.28,
            s: 0.75 + (((i + j) * 23) % 10) * 0.05,
          });
        }
      }
    }
  }

  _buildRoadRibbon(pts, halfW, y, uvScale = 20) {
    const clean = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const prev = clean[clean.length - 1];
      if (Math.hypot(pts[i][0] - prev[0], pts[i][1] - prev[1]) >= 0.3) {
        clean.push(pts[i]);
      }
    }
    if (clean.length < 2) return null;

    const positions = [];
    const uvs = [];
    const indices = [];
    const segCount = clean.length - 1;
    const dirs = new Array(segCount);
    const norms = new Array(segCount);
    const lens = new Array(segCount);

    for (let i = 0; i < segCount; i++) {
      const dx = clean[i + 1][0] - clean[i][0];
      const dz = clean[i + 1][1] - clean[i][1];
      const len = Math.hypot(dx, dz);
      const ux = dx / len;
      const uz = dz / len;
      dirs[i] = [ux, uz];
      norms[i] = [-uz, ux];
      lens[i] = len;
    }

    let accum = 0;
    for (let i = 0; i < clean.length; i++) {
      const [px, pz] = clean[i];
      if (i > 0) accum += lens[i - 1];
      const v = accum / uvScale;

      let mx, mz, scale = 1;
      if (i === 0) {
        mx = norms[0][0]; mz = norms[0][1];
      } else if (i === clean.length - 1) {
        mx = norms[segCount - 1][0]; mz = norms[segCount - 1][1];
      } else {
        const n0 = norms[i - 1], n1 = norms[i];
        const bx = n0[0] + n1[0], bz = n0[1] + n1[1];
        const blen = Math.hypot(bx, bz);
        if (blen < 0.15) {
          mx = n1[0]; mz = n1[1];
        } else {
          mx = bx / blen; mz = bz / blen;
          const dot = mx * n1[0] + mz * n1[1];
          scale = Math.min(1.65, 1 / Math.max(dot, 0.45));
        }
      }

      const ox = mx * halfW * scale;
      const oz = mz * halfW * scale;
      positions.push(px - ox, y, pz - oz);
      positions.push(px + ox, y, pz + oz);
      uvs.push(0, v, 1, v);
    }

    for (let i = 0; i < segCount; i++) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2);
      indices.push(b + 1, b + 3, b + 2);
    }

    const capSegs = 6;
    const capY = y - 0.0015;
    const addCap = (cx, cz, ux, uz, flip) => {
      const centerIdx = positions.length / 3;
      positions.push(cx, capY, cz);
      uvs.push(0.5, 0.5);
      const baseAngle = Math.atan2(uz, ux) + (flip ? Math.PI : 0);
      for (let s = 0; s <= capSegs; s++) {
        const a = baseAngle - Math.PI * 0.5 + (s / capSegs) * Math.PI;
        positions.push(cx + Math.cos(a) * halfW, capY, cz + Math.sin(a) * halfW);
        uvs.push(0.5, 0.5);
      }
      for (let s = 0; s < capSegs; s++) {
        indices.push(centerIdx, centerIdx + 1 + s + 1, centerIdx + 1 + s);
      }
    };
    addCap(clean[0][0], clean[0][1], dirs[0][0], dirs[0][1], true);
    addCap(clean[clean.length - 1][0], clean[clean.length - 1][1], dirs[segCount - 1][0], dirs[segCount - 1][1], false);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const nonIndexed = geo.toNonIndexed();
    geo.dispose();
    return nonIndexed;
  }

  _buildCurbSegments(pts, halfW, y) {
    const curbGeos = [];
    const curbW = 0.36;
    const curbH = 0.16;
    const trim = 6.5;

    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < trim * 2 + 4) continue;

      const usableLen = len - trim * 2;
      const ux = dx / len;
      const uz = dz / len;
      const nx = -uz;
      const nz = ux;
      const midX = (x0 + x1) * 0.5;
      const midZ = (z0 + z1) * 0.5;
      const yaw = Math.atan2(ux, uz);

      for (const side of [-1, 1]) {
        const g = new THREE.BoxGeometry(curbW, curbH, usableLen);
        g.rotateY(yaw);
        g.translate(
          midX + nx * side * (halfW + curbW * 0.5),
          y + curbH * 0.5 - 0.02,
          midZ + nz * side * (halfW + curbW * 0.5)
        );
        curbGeos.push(g.index ? g.toNonIndexed() : g);
      }
    }
    return curbGeos;
  }

  _buildSidewalkSegments(pts, halfW, y) {
    const geos = [];
    const swW = 3.2;
    const swH = 0.13;
    const trim = 6.8;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const dx = x1 - x0, dz = z1 - z0;
      const len = Math.hypot(dx, dz);
      if (len < trim * 2 + 5) continue;
      const usableLen = len - trim * 2;
      const ux = dx / len, uz = dz / len;
      const nx = -uz, nz = ux;
      const midX = (x0 + x1) * 0.5;
      const midZ = (z0 + z1) * 0.5;
      const yaw = Math.atan2(ux, uz);
      for (const side of [-1, 1]) {
        const g = new THREE.BoxGeometry(swW, swH, usableLen);
        // Scale UVs to true 2.5m concrete slab tiles
        const uv = g.attributes.uv;
        for (let k = 0; k < uv.count; k++) {
          uv.setXY(k, uv.getX(k) * 1.3, uv.getY(k) * (usableLen / 3.2));
        }
        g.rotateY(yaw);
        g.translate(
          midX + nx * side * (halfW + 0.36 + swW * 0.5),
          y + swH * 0.5 - 0.02,
          midZ + nz * side * (halfW + 0.36 + swW * 0.5)
        );
        geos.push(g.index ? g.toNonIndexed() : g);
      }
    }
    return geos;
  }

  _extractRoadsLayer(layer, toWorld, toMini, mCtx, group, props, trafficSegments) {
    if (!layer) return;
    const ext = layer.extent;

    const buckets = { major: [], minor: [], service: [], curbs: [], sidewalks: [] };
    const signalGrid = new Set();
    const SPEC = {
      motorway:  { w: 17.5, y:  0.000, bucket: 'major',   miniCol: '#4b5c75', miniW: 3.0, lamps: true,  curbs: true,  signals: false, traffic: true },
      trunk:     { w: 16.0, y: -0.001, bucket: 'major',   miniCol: '#4b5c75', miniW: 2.8, lamps: true,  curbs: true,  signals: true,  traffic: true },
      primary:   { w: 14.5, y: -0.002, bucket: 'major',   miniCol: '#46566d', miniW: 2.6, lamps: true,  curbs: true,  signals: true,  traffic: true },
      secondary: { w: 13.0, y: -0.004, bucket: 'major',   miniCol: '#3f4d61', miniW: 2.4, lamps: true,  curbs: true,  signals: true,  traffic: true },
      busway:    { w: 12.5, y: -0.006, bucket: 'major',   miniCol: '#43536a', miniW: 2.2, lamps: true,  curbs: false, signals: false, traffic: true },
      tertiary:  { w: 10.5, y: -0.010, bucket: 'minor',   miniCol: '#354357', miniW: 1.9, lamps: false, curbs: false, signals: false, traffic: true },
      minor:     { w:  8.5, y: -0.015, bucket: 'minor',   miniCol: '#2b3647', miniW: 1.5, lamps: false, curbs: false, signals: false, traffic: false },
      pier:      { w:  9.5, y: -0.018, bucket: 'service', miniCol: '#384659', miniW: 1.6, lamps: false, curbs: false, signals: false, traffic: false },
      service:   { w:  5.2, y: -0.025, bucket: 'service', miniCol: '#242e3d', miniW: 1.0, lamps: false, curbs: false, signals: false, traffic: false },
    };

    mCtx.lineCap = 'round';
    mCtx.lineJoin = 'round';

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 2) continue;
      if (f.properties.brunnel === 'tunnel') continue;
      const spec = SPEC[f.properties.class];
      if (!spec) continue;

      const halfW = spec.w * 0.5;
      const y = spec.y + ((i % 7) - 3) * 0.00035;
      const lines = f.loadGeometry();

      mCtx.strokeStyle = spec.miniCol;
      mCtx.lineWidth = spec.miniW;

      for (const line of lines) {
        if (line.length < 2) continue;
        const worldPts = [];
        mCtx.beginPath();
        for (let j = 0; j < line.length; j++) {
          const [wx, wz] = toWorld(line[j].x, line[j].y, ext);
          const [mx, my] = toMini(line[j].x, line[j].y, ext);
          worldPts.push([wx, wz]);
          if (j === 0) mCtx.moveTo(mx, my);
          else mCtx.lineTo(mx, my);
        }
        mCtx.stroke();

        const ribbon = this._buildRoadRibbon(worldPts, halfW, y, spec.bucket === 'major' ? 22 : 16);
        if (ribbon) buckets[spec.bucket].push(ribbon);

        if (spec.curbs && buckets.curbs.length < 400) {
          const cg = this._buildCurbSegments(worldPts, halfW, y);
          for (const g of cg) buckets.curbs.push(g);
          if (buckets.sidewalks.length < 360) {
            const sg = this._buildSidewalkSegments(worldPts, halfW, y);
            for (const g of sg) buckets.sidewalks.push(g);
          }
        }

        // Register real drivable road segments for living AI traffic
        if (spec.traffic && trafficSegments.length < 240) {
          for (let j = 0; j < worldPts.length - 1; j++) {
            const [x0, z0] = worldPts[j];
            const [x1, z1] = worldPts[j + 1];
            const dx = x1 - x0, dz = z1 - z0;
            const len = Math.hypot(dx, dz);
            if (len < 22) continue;
            const ux = dx / len, uz = dz / len;
            trafficSegments.push({
              x0, z0, x1, z1, dx, dz, len, ux, uz,
              nx: -uz, nz: ux, halfW,
            });
          }
        }

        // Place realistic curved-arm streetlamps, traffic signals, zebra crosswalks, fire hydrants, Muni shelters & boulevard trees
        if (spec.lamps && props.lamps.length < 180) {
          let distSinceLamp = 16;
          for (let j = 0; j < worldPts.length - 1; j++) {
            const [x0, z0] = worldPts[j];
            const [x1, z1] = worldPts[j + 1];
            const dx = x1 - x0, dz = z1 - z0;
            const segLen = Math.hypot(dx, dz);
            if (segLen < 1) continue;
            const ux = dx / segLen, uz = dz / segLen;
            const nx = -uz, nz = ux;
            const yaw = Math.atan2(nx, nz);
            const roadYaw = Math.atan2(ux, uz);

            if (spec.signals && props.signals.length < 52 && segLen > 24) {
              const sx = x0 + ux * 6.5 + nx * (halfW + 0.9);
              const sz = z0 + uz * 6.5 + nz * (halfW + 0.9);
              const gKey = `${Math.round(sx / 34)}_${Math.round(sz / 34)}`;
              if (!signalGrid.has(gKey)) {
                signalGrid.add(gKey);
                props.signals.push({ x: sx, z: sz, yaw: yaw + Math.PI });
                // Painted zebra crosswalk + stop bar across the avenue right before intersection
                if (props.crosswalks.length < 64) {
                  props.crosswalks.push({
                    x: x0 + ux * 8.2,
                    z: z0 + uz * 8.2,
                    yaw: roadYaw,
                    w: spec.w * 0.92,
                  });
                }
                // Classic SF red fire hydrant near street corner
                if (props.hydrants.length < 64) {
                  props.hydrants.push({
                    x: x0 + ux * 9.5 - nx * (halfW + 0.8),
                    z: z0 + uz * 9.5 - nz * (halfW + 0.8),
                    yaw,
                  });
                }
              }
            }

            let t = 38 - distSinceLamp;
            while (t < segLen && props.lamps.length < 180) {
              const px = x0 + ux * t + nx * (halfW + 0.95);
              const pz = z0 + uz * t + nz * (halfW + 0.95);
              props.lamps.push({ x: px, z: pz, yaw: yaw + Math.PI });

              // Occasional SF Muni glass bus shelter along major avenues
              if (props.shelters.length < 22 && (props.lamps.length % 7 === 0) && t + 10 < segLen) {
                props.shelters.push({
                  x: x0 + ux * (t + 6) + nx * (halfW + 2.2),
                  z: z0 + uz * (t + 6) + nz * (halfW + 2.2),
                  yaw: roadYaw,
                });
              }

              // Boulevard street tree on opposite sidewalk
              if (props.trees.length < 280 && (props.lamps.length % 2 === 0)) {
                props.trees.push({
                  x: x0 + ux * t - nx * (halfW + 2.4),
                  z: z0 + uz * t - nz * (halfW + 2.4),
                  s: 0.72 + ((props.lamps.length * 13) % 7) * 0.04,
                });
              }
              // Parallel-parked curbside car along wide major avenues
              if (props.parkedCars.length < 44 && halfW >= 6.5 && t > 12 && t + 12 < segLen && (props.lamps.length % 3 === 1)) {
                props.parkedCars.push({
                  x: x0 + ux * (t + 5) - nx * (halfW - 1.15),
                  z: z0 + uz * (t + 5) - nz * (halfW - 1.15),
                  yaw: roadYaw,
                });
              }
              t += 38;
            }
            distSinceLamp = (distSinceLamp + segLen) % 38;
          }
        }
      }
    }

    const matMap = {
      major: this.mats.majorRoad,
      minor: this.mats.minorRoad,
      service: this.mats.serviceRoad,
      curbs: this.mats.curb,
      sidewalks: this.mats.sidewalkSlab,
    };

    for (const bKey of ['service', 'minor', 'major', 'curbs', 'sidewalks']) {
      const list = buckets[bKey];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, matMap[bKey]);
        mesh.receiveShadow = true;
        if (bKey === 'curbs') mesh.castShadow = true;
        group.add(mesh);
      }
      list.forEach((g) => g.dispose());
    }
  }

  _buildExtrudedWall(shape, baseY, height, uvDivX, uvDivY, uvOffsetX, tint, withStreetAO) {
    let geo;
    try {
      geo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, steps: 1 });
    } catch {
      return null;
    }
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, baseY, 0);

    const uv = geo.attributes.uv;
    for (let k = 0; k < uv.count; k++) {
      uv.setXY(k, uv.getX(k) / uvDivX + uvOffsetX, uv.getY(k) / uvDivY);
    }

    const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
    const posAttr = nonIndexed.attributes.position;
    const colors = new Float32Array(posAttr.count * 3);
    for (let k = 0; k < posAttr.count; k++) {
      const py = posAttr.getY(k);
      const ao = withStreetAO ? Math.min(1.0, 0.78 + (Math.max(0, py) / 10.0) * 0.22) : 1.0;
      colors[k * 3] = tint[0] * ao;
      colors[k * 3 + 1] = tint[1] * ao;
      colors[k * 3 + 2] = tint[2] * ao;
    }
    nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (geo.index) geo.dispose();
    return nonIndexed;
  }

  _extractBuildingsLayer(layer, bounds, toWorld, toMini, mCtx, group, roofMat, props) {
    const tilePolygons = [];
    if (!layer) return tilePolygons;
    const ext = layer.extent;

    const wallBuckets = {
      storefront: [],
      skyscraper: [],
      midGlass: [],
      beauxArts: [],
      brickCommercial: [],
      sfVictorian: [],
    };
    const roofGeos = [];

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3) continue;
      const rings = f.loadGeometry();
      const outer = rings[0];
      if (!outer || outer.length < 3) continue;

      let sumX = 0, sumY = 0;
      for (const p of outer) { sumX += p.x; sumY += p.y; }
      const cxRaw = sumX / outer.length;
      const cyRaw = sumY / outer.length;
      if (cxRaw < 0 || cxRaw >= ext || cyRaw < 0 || cyRaw >= ext) continue;

      const h = Number(f.properties.render_height) || 12;
      const minH = Number(f.properties.render_min_height) || 0;
      const baseOffset = minH === 0 ? -0.08 : minH;

      const pts = [];
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const shape = new THREE.Shape();

      mCtx.fillStyle = h >= 100 ? '#60a5fa' : h >= 45 ? '#4f7399' : '#475569';
      mCtx.beginPath();

      for (let j = 0; j < outer.length; j++) {
        const [wx, wz] = toWorld(outer[j].x, outer[j].y, ext);
        const [mx, my] = toMini(outer[j].x, outer[j].y, ext);
        if (j === 0) {
          shape.moveTo(wx, -wz);
          mCtx.moveTo(mx, my);
        } else {
          shape.lineTo(wx, -wz);
          mCtx.lineTo(mx, my);
        }
        if (j < outer.length - 1 || outer[j].x !== outer[0].x || outer[j].y !== outer[0].y) {
          pts.push([wx, wz]);
          if (wx < minX) minX = wx;
          if (wx > maxX) maxX = wx;
          if (wz < minZ) minZ = wz;
          if (wz > maxZ) maxZ = wz;
        }
      }
      shape.closePath();
      mCtx.closePath();
      mCtx.fill();

      if (minH < 4.5 && pts.length >= 3) {
        tilePolygons.push({ pts, minX, maxX, minZ, maxZ });
      }

      const tints = [
        [1.00, 1.00, 1.00], [0.96, 0.94, 0.91], [0.91, 0.94, 0.98],
        [0.98, 0.94, 0.88], [0.90, 0.91, 0.93], [0.97, 0.92, 0.89],
      ];
      const seed = Math.abs(Math.floor(cxRaw * 11 + cyRaw * 17));
      const tint = tints[seed % tints.length];
      const uvOffsetX = ((seed * 37) % 100) / 100;

      // Ground-floor commercial storefront / lobby base on buildings >= 11m tall
      const hasStorefront = minH === 0 && h >= 11.0;
      const lobbyH = 4.6;
      if (hasStorefront) {
        const sfGeo = this._buildExtrudedWall(shape, baseOffset, lobbyH - baseOffset, 12, lobbyH, uvOffsetX, tint, true);
        if (sfGeo) wallBuckets.storefront.push(sfGeo);
      }

      const upperBase = hasStorefront ? lobbyH : baseOffset;
      const upperH = Math.max(2.2, h - upperBase);
      const upperGeo = this._buildExtrudedWall(shape, upperBase, upperH, 18, 21, uvOffsetX, tint, !hasStorefront);
      if (!upperGeo) continue;

      const hash = Math.abs(Math.floor(cxRaw * 7 + cyRaw * 13)) % 10;
      if (h >= 68) {
        wallBuckets.skyscraper.push(upperGeo);
      } else if (h >= 34) {
        (hash < 6 ? wallBuckets.midGlass : wallBuckets.beauxArts).push(upperGeo);
      } else if (h >= 16) {
        (hash < 5 ? wallBuckets.beauxArts : wallBuckets.brickCommercial).push(upperGeo);
      } else {
        (hash < 6 ? wallBuckets.sfVictorian : wallBuckets.brickCommercial).push(upperGeo);
      }

      // Real 1:1 Satellite Aerial Rooftop cap
      try {
        const roofGeo = new THREE.ShapeGeometry(shape);
        roofGeo.rotateX(-Math.PI / 2);
        roofGeo.translate(0, h + 0.03, 0);
        const rPos = roofGeo.attributes.position;
        const rUv = roofGeo.attributes.uv;
        for (let k = 0; k < rPos.count; k++) {
          const rx = rPos.getX(k);
          const rz = rPos.getZ(k);
          const u = (rx - bounds.minX) / bounds.sizeX;
          const v = 1 - (rz - bounds.minZ) / bounds.sizeZ;
          rUv.setXY(k, u, v);
        }
        const rNonIdx = roofGeo.index ? roofGeo.toNonIndexed() : roofGeo;
        if (roofGeo.index) roofGeo.dispose();
        roofGeos.push(rNonIdx);
      } catch {
        // Ignore degenerate roof
      }

      // Rooftop mechanical penthouse / HVAC + skyscraper spire antennas
      if (h >= 18 && (maxX - minX) > 10 && (maxZ - minZ) > 10 && props.hvacs.length < 180) {
        const cx = (minX + maxX) * 0.5;
        const cz = (minZ + maxZ) * 0.5;
        props.hvacs.push({
          x: cx,
          y: h,
          z: cz,
          sx: Math.min(2.2, (maxX - minX) * 0.14),
          sy: h >= 50 ? 2.1 : 1.1,
          sz: Math.min(2.2, (maxZ - minZ) * 0.14),
        });
        if (h >= 85 && props.spires.length < 28) {
          props.spires.push({ x: cx, y: h + 2.0, z: cz, s: 0.8 + (hash % 4) * 0.25 });
        }
      }
    }

    for (const styleKey of ['storefront', 'skyscraper', 'midGlass', 'beauxArts', 'brickCommercial', 'sfVictorian']) {
      const list = wallBuckets[styleKey];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.mats[styleKey]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      list.forEach((g) => g.dispose());
    }

    if (roofGeos.length) {
      const mergedRoof = mergeGeometries(roofGeos, false);
      if (mergedRoof) {
        const roofMesh = new THREE.Mesh(mergedRoof, roofMat);
        roofMesh.receiveShadow = true;
        group.add(roofMesh);
      }
      roofGeos.forEach((g) => g.dispose());
    }

    return tilePolygons;
  }

  _buildInstancedProps(group, p) {
    const dummy = new THREE.Object3D();

    if (p.lamps.length > 0) {
      const poles = new THREE.InstancedMesh(this._propGeos.pole, this.mats.lampPole, p.lamps.length);
      const heads = new THREE.InstancedMesh(this._propGeos.lampHead, this.mats.lampBulb, p.lamps.length);
      poles.castShadow = true;
      for (let i = 0; i < p.lamps.length; i++) {
        const l = p.lamps[i];
        dummy.position.set(l.x, -0.04, l.z);
        dummy.rotation.set(0, l.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poles.setMatrixAt(i, dummy.matrix);
        heads.setMatrixAt(i, dummy.matrix);
      }
      poles.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      group.add(poles, heads);
    }

    if (p.signals.length > 0) {
      const sigPoles = new THREE.InstancedMesh(this._propGeos.signalPole, this.mats.signalBox, p.signals.length);
      const sigLenses = new THREE.InstancedMesh(this._propGeos.signalLens, this.mats.signalLens, p.signals.length);
      sigPoles.castShadow = true;
      for (let i = 0; i < p.signals.length; i++) {
        const s = p.signals[i];
        dummy.position.set(s.x, -0.04, s.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        sigPoles.setMatrixAt(i, dummy.matrix);
        sigLenses.setMatrixAt(i, dummy.matrix);
      }
      sigPoles.instanceMatrix.needsUpdate = true;
      sigLenses.instanceMatrix.needsUpdate = true;
      group.add(sigPoles, sigLenses);
    }

    if (p.crosswalks.length > 0) {
      const cws = new THREE.InstancedMesh(this._propGeos.crosswalk, this.mats.crosswalk, p.crosswalks.length);
      cws.receiveShadow = true;
      for (let i = 0; i < p.crosswalks.length; i++) {
        const c = p.crosswalks[i];
        dummy.position.set(c.x, 0.012, c.z);
        dummy.rotation.set(0, c.yaw, 0);
        dummy.scale.set(c.w, 1, 1);
        dummy.updateMatrix();
        cws.setMatrixAt(i, dummy.matrix);
      }
      cws.instanceMatrix.needsUpdate = true;
      group.add(cws);
    }

    if (p.hydrants.length > 0) {
      const hyds = new THREE.InstancedMesh(this._propGeos.hydrant, this.mats.hydrant, p.hydrants.length);
      hyds.castShadow = true;
      for (let i = 0; i < p.hydrants.length; i++) {
        const h = p.hydrants[i];
        dummy.position.set(h.x, -0.02, h.z);
        dummy.rotation.set(0, h.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        hyds.setMatrixAt(i, dummy.matrix);
      }
      hyds.instanceMatrix.needsUpdate = true;
      group.add(hyds);
    }

    if (p.shelters.length > 0) {
      const frames = new THREE.InstancedMesh(this._propGeos.shelterFrame, this.mats.shelterFrame, p.shelters.length);
      const glass = new THREE.InstancedMesh(this._propGeos.shelterGlass, this.mats.shelterGlass, p.shelters.length);
      frames.castShadow = true;
      for (let i = 0; i < p.shelters.length; i++) {
        const s = p.shelters[i];
        dummy.position.set(s.x, -0.02, s.z);
        dummy.rotation.set(0, s.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        frames.setMatrixAt(i, dummy.matrix);
        glass.setMatrixAt(i, dummy.matrix);
      }
      frames.instanceMatrix.needsUpdate = true;
      glass.instanceMatrix.needsUpdate = true;
      group.add(frames, glass);
    }

    if (p.trees.length > 0) {
      const trunks = new THREE.InstancedMesh(this._propGeos.trunk, this.mats.treeTrunk, p.trees.length);
      const canopies = new THREE.InstancedMesh(this._propGeos.canopy, this.mats.treeCanopy, p.trees.length);
      canopies.castShadow = true;
      canopies.receiveShadow = true;
      const leafPalette = [0x2d5a34, 0x376a3b, 0x264e2c, 0x3e713e, 0x315f35];
      const tmpColor = new THREE.Color();
      for (let i = 0; i < p.trees.length; i++) {
        const t = p.trees[i];
        dummy.position.set(t.x, -0.04, t.z);
        dummy.rotation.set(0, (i * 1.7) % (Math.PI * 2), 0);
        dummy.scale.set(t.s, t.s * 1.05, t.s);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        canopies.setMatrixAt(i, dummy.matrix);
        tmpColor.setHex(leafPalette[i % leafPalette.length]);
        canopies.setColorAt(i, tmpColor);
      }
      trunks.instanceMatrix.needsUpdate = true;
      canopies.instanceMatrix.needsUpdate = true;
      if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
      group.add(trunks, canopies);
    }

    if (p.hvacs.length > 0) {
      const hvacs = new THREE.InstancedMesh(this._propGeos.hvac, this.mats.roofHvac, p.hvacs.length);
      hvacs.castShadow = true;
      hvacs.receiveShadow = true;
      for (let i = 0; i < p.hvacs.length; i++) {
        const h = p.hvacs[i];
        dummy.position.set(h.x, h.y, h.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(h.sx, h.sy, h.sz);
        dummy.updateMatrix();
        hvacs.setMatrixAt(i, dummy.matrix);
      }
      hvacs.instanceMatrix.needsUpdate = true;
      group.add(hvacs);
    }

    if (p.parkedCars.length > 0) {
      const bodies = new THREE.InstancedMesh(this._propGeos.parkedBody, this.mats.parkedBody, p.parkedCars.length);
      const cabins = new THREE.InstancedMesh(this._propGeos.parkedGlass, this.mats.parkedGlass, p.parkedCars.length);
      bodies.castShadow = true;
      bodies.receiveShadow = true;
      const carPalette = [0xd8dce2, 0x1e242c, 0x2c3e55, 0x6b2226, 0x4b5563, 0xe8e5de, 0x2f463a];
      const tmpCol = new THREE.Color();
      for (let i = 0; i < p.parkedCars.length; i++) {
        const c = p.parkedCars[i];
        dummy.position.set(c.x, 0, c.z);
        dummy.rotation.set(0, c.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        bodies.setMatrixAt(i, dummy.matrix);
        cabins.setMatrixAt(i, dummy.matrix);
        tmpCol.setHex(carPalette[i % carPalette.length]);
        bodies.setColorAt(i, tmpCol);
      }
      bodies.instanceMatrix.needsUpdate = true;
      cabins.instanceMatrix.needsUpdate = true;
      if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
      group.add(bodies, cabins);
    }

    if (p.spires.length > 0) {
      const spires = new THREE.InstancedMesh(this._propGeos.spire, this.mats.spire, p.spires.length);
      for (let i = 0; i < p.spires.length; i++) {
        const s = p.spires[i];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, s.s, 1);
        dummy.updateMatrix();
        spires.setMatrixAt(i, dummy.matrix);
      }
      spires.instanceMatrix.needsUpdate = true;
      group.add(spires);
    }
  }

  _unloadTile(key) {
    const entry = this.loadedTiles.get(key);
    if (!entry) return;
    entry.group.traverse((obj) => {
      if (obj.isMesh && obj.geometry && !obj.isInstancedMesh) {
        obj.geometry.dispose();
      }
    });
    if (entry.disposables) {
      for (const d of entry.disposables) {
        if (d && typeof d.dispose === 'function') d.dispose();
      }
    }
    this.root.remove(entry.group);
    this.collision.removeTilePolygons(key);
    if (this.traffic) this.traffic.unregisterTileSegments(key);
    if (this.pedestrians) this.pedestrians.unregisterTilePaths(key);
    this.loadedTiles.delete(key);
  }

  getNearestStreetName(x, z) {
    let best = 'San Francisco';
    let bestDistSq = 180 * 180;
    for (const tile of this.loadedTiles.values()) {
      for (const lbl of tile.streetLabels) {
        const dx = x - lbl.x;
        const dz = z - lbl.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          best = lbl.name;
        }
      }
    }
    return best;
  }
}
