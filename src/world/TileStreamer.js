import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const EARTH_RADIUS = 6378137;
const ORIGIN_CIRCUM = Math.PI * EARTH_RADIUS;

/**
 * Dynamic 1:1 Photorealistic San Francisco Tile Streamer:
 * - Real 1:1 Esri World Imagery aerial orthophoto ground & rooftop textures (4x4 Z16 stitched per Z14 tile)
 * - Real photographed PBR asphalt roads, concrete curbs/sidewalks, and 5 SF architectural facade sets
 * - 3D raised granite curbs, traffic signal poles, curved-arm SF streetlamps, multi-cluster trees & rooftop HVAC
 */
export class TileStreamer {
  constructor(root, collision, textures, options = {}) {
    this.root = root;
    this.collision = collision;
    this.textures = textures;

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

    const makeFacadeMat = (style, roughness, metalness, normalStrength, envIntensity) => {
      const pbr = this.textures.getFacadePBR(style);
      return new THREE.MeshStandardMaterial({
        map: pbr.map,
        normalMap: pbr.normalMap,
        normalScale: new THREE.Vector2(normalStrength, normalStrength),
        roughnessMap: pbr.roughnessMap,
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
      water: new THREE.MeshStandardMaterial({
        color: 0x0d4f78,
        roughness: 0.10,
        metalness: 0.48,
        envMapIntensity: 1.5,
        transparent: true,
        opacity: 0.88,
      }),
      majorRoad: new THREE.MeshStandardMaterial({
        map: majorPBR.map,
        normalMap: majorPBR.normalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughnessMap: majorPBR.roughnessMap,
        roughness: 0.95,
        metalness: 0.05,
        envMapIntensity: 0.75,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      minorRoad: new THREE.MeshStandardMaterial({
        map: minorPBR.map,
        normalMap: minorPBR.normalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: minorPBR.roughnessMap,
        roughness: 0.96,
        metalness: 0.04,
        envMapIntensity: 0.7,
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
      // Paired photographed PBR architectural materials (roughnessMap drives glass=0.07 vs stone/brick=0.85)
      skyscraper: makeFacadeMat('skyscraper', 1.0, 0.52, 0.9, 1.55),
      midGlass: makeFacadeMat('midGlass', 1.0, 0.32, 0.95, 1.3),
      beauxArts: makeFacadeMat('beauxArts', 1.0, 0.08, 1.15, 0.9),
      brickCommercial: makeFacadeMat('brickCommercial', 1.0, 0.06, 1.2, 0.85),
      sfVictorian: makeFacadeMat('sfVictorian', 1.0, 0.06, 1.05, 0.85),
      lampPole: new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.38, metalness: 0.78 }),
      lampBulb: new THREE.MeshStandardMaterial({ color: 0xfff5d6, emissive: 0xffe4a0, emissiveIntensity: 0.65 }),
      signalBox: new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.45, metalness: 0.6 }),
      signalLens: new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 1.4 }),
      treeTrunk: new THREE.MeshStandardMaterial({ color: 0x4a3728, roughness: 0.95 }),
      treeCanopy: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 }),
      roofHvac: new THREE.MeshStandardMaterial({ color: 0x7c8694, roughness: 0.62, metalness: 0.38 }),
    };

    // Multi-part authentic curved-arm San Francisco streetlamp
    const baseGeo = new THREE.CylinderGeometry(0.18, 0.24, 0.95, 8);
    baseGeo.translate(0, 0.475, 0);
    const shaftGeo = new THREE.CylinderGeometry(0.085, 0.145, 6.8, 8);
    shaftGeo.translate(0, 4.3, 0);
    const armGeo = new THREE.CylinderGeometry(0.055, 0.07, 1.9, 6);
    armGeo.rotateZ(-Math.PI * 0.42);
    armGeo.translate(0.92, 7.62, 0);
    const poleMerged = mergeGeometries([baseGeo, shaftGeo, armGeo].map((g) => (g.index ? g.toNonIndexed() : g)), false);
    baseGeo.dispose();
    shaftGeo.dispose();
    armGeo.dispose();

    const lampHeadGeo = new THREE.BoxGeometry(0.88, 0.14, 0.36);
    lampHeadGeo.translate(1.85, 7.82, 0);

    // Multi-part 3D Traffic Signal Pole + Mast Arm + Housing
    const sigPost = new THREE.CylinderGeometry(0.11, 0.16, 6.6, 8);
    sigPost.translate(0, 3.3, 0);
    const sigMast = new THREE.CylinderGeometry(0.075, 0.1, 4.6, 6);
    sigMast.rotateZ(-Math.PI / 2);
    sigMast.translate(2.3, 6.25, 0);
    const sigHead1 = new THREE.BoxGeometry(0.36, 1.15, 0.34);
    sigHead1.translate(3.8, 5.7, 0);
    const sigHead2 = new THREE.BoxGeometry(0.36, 1.15, 0.34);
    sigHead2.translate(1.8, 5.7, 0);
    const signalPoleMerged = mergeGeometries(
      [sigPost, sigMast, sigHead1, sigHead2].map((g) => (g.index ? g.toNonIndexed() : g)),
      false
    );
    sigPost.dispose();
    sigMast.dispose();
    sigHead1.dispose();
    sigHead2.dispose();

    const sigLens1 = new THREE.BoxGeometry(0.24, 0.24, 0.38);
    sigLens1.translate(3.8, 5.38, 0);
    const sigLens2 = new THREE.BoxGeometry(0.24, 0.24, 0.38);
    sigLens2.translate(1.8, 5.38, 0);
    const signalLensMerged = mergeGeometries(
      [sigLens1, sigLens2].map((g) => (g.index ? g.toNonIndexed() : g)),
      false
    );
    sigLens1.dispose();
    sigLens2.dispose();

    // Organic multi-cluster tree canopy (5 irregular foliage puffs merged)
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
      return g.index ? g.toNonIndexed() : g;
    });
    const canopyMerged = mergeGeometries(canopyParts, false);
    canopyParts.forEach((g) => g.dispose());

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 3.4, 7);
    trunkGeo.translate(0, 1.7, 0);

    const hvacGeo = new THREE.BoxGeometry(3.2, 1.8, 2.4);
    hvacGeo.translate(0, 0.9, 0);

    this._propGeos = {
      pole: poleMerged,
      lampHead: lampHeadGeo,
      signalPole: signalPoleMerged,
      signalLens: signalLensMerged,
      trunk: trunkGeo,
      canopy: canopyMerged,
      hvac: hvacGeo,
    };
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

  /**
   * Streams 4x4 Esri World Imagery Z16 orthophoto tiles (1024x1024 px real aerial photography)
   * and binds them seamlessly to both the tile ground slab and every building rooftop.
   */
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
    // Per-tile materials receiving the real 1:1 Esri aerial orthophoto texture + real concrete micro-normal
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

    // 1. Water layer (reflective SF Bay water over aerial orthophoto)
    this._extractPolygonsLayer(vt.layers.water, toWorld, toMini, mCtx, '#0c3b5e', -0.04, this.mats.water, group);

    // 2. Minimap parks + 3D Park Trees
    const treePositions = [];
    this._extractParksForMinimapAndTrees(vt.layers.park, toWorld, toMini, mCtx, treePositions);
    this._extractParksForMinimapAndTrees(vt.layers.landcover, toWorld, toMini, mCtx, treePositions, (p) => p.class === 'grass' || p.class === 'wood');

    // 3. Real 1:1 PBR Roads + 3D Raised Curbs + Curved-Arm Streetlamps + Traffic Signals + Street Trees
    const lampTransforms = [];
    const signalTransforms = [];
    this._extractRoadsLayer(vt.layers.transportation, toWorld, toMini, mCtx, group, lampTransforms, signalTransforms, treePositions);

    // 4. Real 1:1 Buildings (Photographed PBR Facades + Real Aerial Satellite Rooftops + HVAC props)
    const hvacPositions = [];
    const tilePolygons = this._extractBuildingsLayer(
      vt.layers.building,
      bounds,
      toWorld,
      toMini,
      mCtx,
      group,
      roofMat,
      hvacPositions
    );
    this.collision.setTilePolygons(key, tilePolygons);

    // 5. Instanced 3D Urban Scene Props (streetlights, traffic signals, organic trees, rooftop HVAC)
    this._buildInstancedProps(group, lampTransforms, signalTransforms, treePositions, hvacPositions);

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

  /**
   * Builds 3D raised granite sidewalk curbs along both sides of a major avenue segment
   * (trimmed back at intersections so cross-streets stay clean).
   */
  _buildCurbSegments(pts, halfW, y) {
    const curbGeos = [];
    const curbW = 0.36;
    const curbH = 0.16;
    const trim = 6.0;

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

  _extractRoadsLayer(layer, toWorld, toMini, mCtx, group, lampTransforms, signalTransforms, treePositions) {
    if (!layer) return;
    const ext = layer.extent;

    const buckets = { major: [], minor: [], service: [], curbs: [] };
    const signalGrid = new Set();
    const SPEC = {
      motorway:  { w: 17.5, y:  0.000, bucket: 'major',   miniCol: '#4b5c75', miniW: 3.0, lamps: true,  curbs: true,  signals: false },
      trunk:     { w: 16.0, y: -0.001, bucket: 'major',   miniCol: '#4b5c75', miniW: 2.8, lamps: true,  curbs: true,  signals: true  },
      primary:   { w: 14.5, y: -0.002, bucket: 'major',   miniCol: '#46566d', miniW: 2.6, lamps: true,  curbs: true,  signals: true  },
      secondary: { w: 13.0, y: -0.004, bucket: 'major',   miniCol: '#3f4d61', miniW: 2.4, lamps: true,  curbs: true,  signals: true  },
      busway:    { w: 12.5, y: -0.006, bucket: 'major',   miniCol: '#43536a', miniW: 2.2, lamps: true,  curbs: false, signals: false },
      tertiary:  { w: 10.5, y: -0.010, bucket: 'minor',   miniCol: '#354357', miniW: 1.9, lamps: false, curbs: false, signals: false },
      minor:     { w:  8.5, y: -0.015, bucket: 'minor',   miniCol: '#2b3647', miniW: 1.5, lamps: false, curbs: false, signals: false },
      pier:      { w:  9.5, y: -0.018, bucket: 'service', miniCol: '#384659', miniW: 1.6, lamps: false, curbs: false, signals: false },
      service:   { w:  5.2, y: -0.025, bucket: 'service', miniCol: '#242e3d', miniW: 1.0, lamps: false, curbs: false, signals: false },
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

        // 3D Raised Granite Curbs along major avenues
        if (spec.curbs && buckets.curbs.length < 400) {
          const cg = this._buildCurbSegments(worldPts, halfW, y);
          for (const g of cg) buckets.curbs.push(g);
        }

        // Place realistic curved-arm SF streetlamps & boulevard trees along major avenue curbs
        if (spec.lamps && lampTransforms.length < 180) {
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

            // Traffic signal pole near major intersection start
            if (spec.signals && signalTransforms.length < 48 && segLen > 24) {
              const sx = x0 + ux * 6.5 + nx * (halfW + 0.9);
              const sz = z0 + uz * 6.5 + nz * (halfW + 0.9);
              const gKey = `${Math.round(sx / 34)}_${Math.round(sz / 34)}`;
              if (!signalGrid.has(gKey)) {
                signalGrid.add(gKey);
                signalTransforms.push({ x: sx, z: sz, yaw: yaw + Math.PI });
              }
            }

            let t = 38 - distSinceLamp;
            while (t < segLen && lampTransforms.length < 180) {
              const px = x0 + ux * t + nx * (halfW + 0.95);
              const pz = z0 + uz * t + nz * (halfW + 0.95);
              lampTransforms.push({ x: px, z: pz, yaw: yaw + Math.PI });

              // Occasional boulevard street tree on opposite sidewalk
              if (treePositions.length < 280 && (lampTransforms.length % 2 === 0)) {
                treePositions.push({
                  x: x0 + ux * t - nx * (halfW + 2.4),
                  z: z0 + uz * t - nz * (halfW + 2.4),
                  s: 0.72 + ((lampTransforms.length * 13) % 7) * 0.04,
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
    };

    for (const bKey of ['service', 'minor', 'major', 'curbs']) {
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

  _extractBuildingsLayer(layer, bounds, toWorld, toMini, mCtx, group, roofMat, hvacPositions) {
    const tilePolygons = [];
    if (!layer) return tilePolygons;
    const ext = layer.extent;

    const wallBuckets = {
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
      const extrudeH = Math.max(2.5, h - baseOffset);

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

      // 1. Extruded facade walls
      let geo;
      try {
        geo = new THREE.ExtrudeGeometry(shape, { depth: extrudeH, bevelEnabled: false, steps: 1 });
      } catch {
        continue;
      }
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, baseOffset, 0);

      // Realistic architectural story height (~3.2m per floor across 1024px facade tile)
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, uv.getX(k) / 16, uv.getY(k) / 22);
      }

      const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
      // Realistic per-building subtle architectural tint + street-level ambient occlusion
      const posAttr = nonIndexed.attributes.position;
      const colors = new Float32Array(posAttr.count * 3);
      const tints = [
        [1.00, 1.00, 1.00], [0.96, 0.94, 0.91], [0.91, 0.94, 0.98],
        [0.98, 0.94, 0.88], [0.90, 0.91, 0.93], [0.97, 0.92, 0.89],
      ];
      const tint = tints[Math.abs(Math.floor(cxRaw * 11 + cyRaw * 17)) % tints.length];
      for (let k = 0; k < posAttr.count; k++) {
        const py = posAttr.getY(k);
        const ao = Math.min(1.0, 0.74 + (Math.max(0, py) / 12.0) * 0.26);
        colors[k * 3] = tint[0] * ao;
        colors[k * 3 + 1] = tint[1] * ao;
        colors[k * 3 + 2] = tint[2] * ao;
      }
      nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      if (geo.index) geo.dispose();

      // Authentic SF architectural style distribution by height & deterministic footprint hash
      const hash = Math.abs(Math.floor(cxRaw * 7 + cyRaw * 13)) % 10;
      if (h >= 68) {
        wallBuckets.skyscraper.push(nonIndexed);
      } else if (h >= 34) {
        (hash < 6 ? wallBuckets.midGlass : wallBuckets.beauxArts).push(nonIndexed);
      } else if (h >= 16) {
        (hash < 5 ? wallBuckets.beauxArts : wallBuckets.brickCommercial).push(nonIndexed);
      } else {
        (hash < 6 ? wallBuckets.sfVictorian : wallBuckets.brickCommercial).push(nonIndexed);
      }

      // 2. Real 1:1 Satellite Aerial Rooftop cap (exact orthophoto UV mapping!)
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

      // 3. Rooftop mechanical penthouse / HVAC unit for mid & high-rise silhouettes
      if (h >= 18 && (maxX - minX) > 10 && (maxZ - minZ) > 10 && hvacPositions.length < 180) {
        hvacPositions.push({
          x: (minX + maxX) * 0.5,
          y: h,
          z: (minZ + maxZ) * 0.5,
          sx: Math.min(2.2, (maxX - minX) * 0.14),
          sy: h >= 50 ? 2.1 : 1.1,
          sz: Math.min(2.2, (maxZ - minZ) * 0.14),
        });
      }
    }

    for (const styleKey of ['skyscraper', 'midGlass', 'beauxArts', 'brickCommercial', 'sfVictorian']) {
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

  _buildInstancedProps(group, lampTransforms, signalTransforms, treePositions, hvacPositions) {
    const dummy = new THREE.Object3D();

    if (lampTransforms.length > 0) {
      const poles = new THREE.InstancedMesh(this._propGeos.pole, this.mats.lampPole, lampTransforms.length);
      const heads = new THREE.InstancedMesh(this._propGeos.lampHead, this.mats.lampBulb, lampTransforms.length);
      poles.castShadow = true;
      for (let i = 0; i < lampTransforms.length; i++) {
        const l = lampTransforms[i];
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

    if (signalTransforms.length > 0) {
      const sigPoles = new THREE.InstancedMesh(this._propGeos.signalPole, this.mats.signalBox, signalTransforms.length);
      const sigLenses = new THREE.InstancedMesh(this._propGeos.signalLens, this.mats.signalLens, signalTransforms.length);
      sigPoles.castShadow = true;
      for (let i = 0; i < signalTransforms.length; i++) {
        const s = signalTransforms[i];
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

    if (treePositions.length > 0) {
      const trunks = new THREE.InstancedMesh(this._propGeos.trunk, this.mats.treeTrunk, treePositions.length);
      const canopies = new THREE.InstancedMesh(this._propGeos.canopy, this.mats.treeCanopy, treePositions.length);
      canopies.castShadow = true;
      canopies.receiveShadow = true;
      const leafPalette = [0x2d5a34, 0x376a3b, 0x264e2c, 0x3e713e, 0x315f35];
      const tmpColor = new THREE.Color();
      for (let i = 0; i < treePositions.length; i++) {
        const t = treePositions[i];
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

    if (hvacPositions.length > 0) {
      const hvacs = new THREE.InstancedMesh(this._propGeos.hvac, this.mats.roofHvac, hvacPositions.length);
      hvacs.castShadow = true;
      hvacs.receiveShadow = true;
      for (let i = 0; i < hvacPositions.length; i++) {
        const h = hvacPositions[i];
        dummy.position.set(h.x, h.y, h.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(h.sx, h.sy, h.sz);
        dummy.updateMatrix();
        hvacs.setMatrixAt(i, dummy.matrix);
      }
      hvacs.instanceMatrix.needsUpdate = true;
      group.add(hvacs);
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
