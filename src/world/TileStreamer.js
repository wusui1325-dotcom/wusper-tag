import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const EARTH_RADIUS = 6378137;
const ORIGIN_CIRCUM = Math.PI * EARTH_RADIUS;

/**
 * Dynamic 1:1 OpenStreetMap Vector Tile Streamer (OpenFreeMap Planet, Zoom 14).
 * Streams real 1:1 buildings (with real heights), roads, street names, parks, and water
 * seamlessly around the player across the ENTIRE San Francisco metropolis and beyond,
 * disposing distant tiles automatically for constant mobile/tablet memory usage.
 */
export class TileStreamer {
  constructor(root, collision, textures, options = {}) {
    this.root = root;
    this.collision = collision;
    this.textures = textures;

    // Origin anchor: Downtown San Francisco (Market St / Financial District)
    this.originLat = options.originLat ?? 37.7918;
    this.originLon = options.originLon ?? -122.3982;
    this.zoom = 14;
    this.loadRadius = 1;    // 3x3 Z14 tiles (~5.8 km x 5.8 km live around player!)
    this.unloadRadius = 2;  // Keep 1 extra ring cached before GPU disposal

    this._cosLat = Math.cos((this.originLat * Math.PI) / 180);
    const [omx, omy] = this._latLonToMerc(this.originLat, this.originLon);
    this._originMercX = omx;
    this._originMercY = omy;

    this._tileTemplate = null;
    this._tileTemplatePromise = this._resolveTileTemplate();

    this.loadedTiles = new Map();  // key -> { tx, ty, group, minimapCanvas, bounds, streetLabels }
    this.loadingKeys = new Set();
    this._lastCenterKey = '';

    this._initSharedMaterials();
  }

  _initSharedMaterials() {
    this.mats = {
      ground: new THREE.MeshStandardMaterial({
        map: this.textures.getSidewalk(),
        color: 0x8f9aa8,
        roughness: 0.94,
      }),
      water: new THREE.MeshStandardMaterial({
        color: 0x0e5484,
        roughness: 0.2,
        metalness: 0.35,
      }),
      park: new THREE.MeshStandardMaterial({
        map: this.textures.getGrass(),
        roughness: 0.95,
      }),
      majorRoad: new THREE.MeshStandardMaterial({
        map: this.textures.getAsphaltRoad(1, 1),
        roughness: 0.88,
      }),
      minorRoad: new THREE.MeshStandardMaterial({
        color: 0x262c36,
        roughness: 0.9,
      }),
      skyscraper: new THREE.MeshStandardMaterial({
        map: this.textures.getFacade('glass', 0),
        roughness: 0.25,
        metalness: 0.48,
      }),
      midGlass: new THREE.MeshStandardMaterial({
        map: this.textures.getFacade('glass', 2),
        roughness: 0.36,
        metalness: 0.32,
      }),
      commercial: new THREE.MeshStandardMaterial({
        map: this.textures.getFacade('commercial', 0),
        roughness: 0.78,
        metalness: 0.08,
      }),
      lowRise: new THREE.MeshStandardMaterial({
        map: this.textures.getFacade('residential', 1),
        roughness: 0.85,
        metalness: 0.04,
      }),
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
      // Fallback to known snapshot if TileJSON fetch fails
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

  /** Converts real GPS (lat, lon) to 1:1 world meters (x, z). */
  latLonToWorld(lat, lon) {
    const [mx, my] = this._latLonToMerc(lat, lon);
    return {
      x: (mx - this._originMercX) * this._cosLat,
      z: -(my - this._originMercY) * this._cosLat,
    };
  }

  /** Converts 1:1 world meters (x, z) to Z14 tile indices (tx, ty). */
  worldToTile(x, z) {
    const mx = this._originMercX + x / this._cosLat;
    const my = this._originMercY - z / this._cosLat;
    const n = 1 << this.zoom;
    const tx = Math.floor(((mx + ORIGIN_CIRCUM) / (2 * ORIGIN_CIRCUM)) * n);
    const ty = Math.floor(((ORIGIN_CIRCUM - my) / (2 * ORIGIN_CIRCUM)) * n);
    return { tx, ty };
  }

  /** Returns exact 1:1 world-meter bounding box of tile (tx, ty). */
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

  /** Called every frame with player/vehicle position to stream nearby 1:1 tiles. */
  update(worldPos) {
    const { tx, ty } = this.worldToTile(worldPos.x, worldPos.z);
    const centerKey = `${tx}_${ty}`;
    if (centerKey === this._lastCenterKey) return;
    this._lastCenterKey = centerKey;

    // 1. Request tiles within loadRadius (center tile first for instant visuals)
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

    // 2. Unload & dispose distant tiles beyond unloadRadius
    for (const [key, entry] of this.loadedTiles.entries()) {
      if (Math.abs(entry.tx - tx) > this.unloadRadius || Math.abs(entry.ty - ty) > this.unloadRadius) {
        this._unloadTile(key);
      }
    }
  }

  async _loadTile(tx, ty, key) {
    this.loadingKeys.add(key);
    try {
      const tmpl = this._tileTemplate || (await this._tileTemplatePromise);
      const url = tmpl
        .replace('{z}', String(this.zoom))
        .replace('{x}', String(tx))
        .replace('{y}', String(ty));

      const resp = await fetch(url);
      if (!resp.ok) {
        this.loadingKeys.delete(key);
        return;
      }
      const buf = await resp.arrayBuffer();
      const vt = new VectorTile(new Pbf(buf));
      this._buildTileMeshes(tx, ty, key, vt);
    } catch {
      // Silently ignore transient network error; tile can retry on next center move
    } finally {
      this.loadingKeys.delete(key);
    }
  }

  _buildTileMeshes(tx, ty, key, vt) {
    const bounds = this.getTileBounds(tx, ty);
    const group = new THREE.Group();
    group.name = `Tile_${key}`;

    // Base urban ground slab for this tile
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(bounds.sizeX + 0.6, bounds.sizeZ + 0.6),
      this.mats.ground
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(
      (bounds.minX + bounds.maxX) * 0.5,
      -0.02,
      (bounds.minZ + bounds.maxZ) * 0.5
    );
    groundMesh.receiveShadow = true;
    group.add(groundMesh);

    // Offscreen 256x256 minimap canvas for this tile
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

    // 1. Water layer (San Francisco Bay, Pacific Ocean, lakes)
    this._extractPolygonsLayer(vt.layers.water, bounds, toWorld, toMini, mCtx, '#0c3b5e', 0.02, this.mats.water, group);

    // 2. Parks & Green Landcover
    this._extractPolygonsLayer(vt.layers.park, bounds, toWorld, toMini, mCtx, '#245432', 0.03, this.mats.park, group);
    this._extractPolygonsLayer(vt.layers.landcover, bounds, toWorld, toMini, mCtx, '#295d38', 0.028, this.mats.park, group, (p) => p.class === 'grass' || p.class === 'wood');

    // 3. Real 1:1 Roads (transportation)
    this._extractRoadsLayer(vt.layers.transportation, toWorld, toMini, mCtx, group);

    // 4. Real 1:1 Extruded Buildings + Collision Polygons
    const tilePolygons = this._extractBuildingsLayer(vt.layers.building, toWorld, toMini, mCtx, group);
    this.collision.setTilePolygons(key, tilePolygons);

    // 5. Real Street Names (transportation_name)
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
    this.loadedTiles.set(key, {
      tx,
      ty,
      group,
      minimapCanvas: mCanvas,
      bounds,
      streetLabels,
    });
  }

  _extractPolygonsLayer(layer, _bounds, toWorld, toMini, mCtx, miniColor, yHeight, material, group, filterFn = null) {
    if (!layer) return;
    const ext = layer.extent;
    const geos = [];
    mCtx.fillStyle = miniColor;

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3) continue; // Polygon only
      if (filterFn && !filterFn(f.properties)) continue;
      const rings = f.loadGeometry();
      if (!rings.length) continue;

      // Outer ring (first ring)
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
        // Ignore degenerate OSM polygons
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

  _extractRoadsLayer(layer, toWorld, toMini, mCtx, group) {
    if (!layer) return;
    const ext = layer.extent;
    const majorGeos = [];
    const minorGeos = [];

    const WIDTHS = {
      motorway: 17, trunk: 16, primary: 15, secondary: 13,
      tertiary: 11, minor: 9, service: 5.5,
    };

    mCtx.lineCap = 'round';
    mCtx.lineJoin = 'round';

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 2) continue; // LineString
      const cls = f.properties.class;
      if (!WIDTHS[cls]) continue;
      if (f.properties.brunnel === 'tunnel') continue;

      const halfW = WIDTHS[cls] * 0.5;
      const isMajor = cls === 'motorway' || cls === 'trunk' || cls === 'primary' || cls === 'secondary';
      const y = isMajor ? 0.07 : 0.05;
      const lines = f.loadGeometry();

      mCtx.strokeStyle = isMajor ? '#3f4d61' : '#2b3647';
      mCtx.lineWidth = isMajor ? 2.6 : 1.4;

      for (const line of lines) {
        if (line.length < 2) continue;
        const positions = [];
        const uvs = [];
        const indices = [];
        let accum = 0;

        mCtx.beginPath();
        for (let j = 0; j < line.length; j++) {
          const [mx, my] = toMini(line[j].x, line[j].y, ext);
          if (j === 0) mCtx.moveTo(mx, my);
          else mCtx.lineTo(mx, my);
        }
        mCtx.stroke();

        for (let j = 0; j < line.length - 1; j++) {
          const [x0, z0] = toWorld(line[j].x, line[j].y, ext);
          const [x1, z1] = toWorld(line[j + 1].x, line[j + 1].y, ext);
          const dx = x1 - x0;
          const dz = z1 - z0;
          const len = Math.hypot(dx, dz);
          if (len < 0.25) continue;

          const nx = -dz / len;
          const nz = dx / len;
          const ex = (dx / len) * (halfW * 0.3);
          const ez = (dz / len) * (halfW * 0.3);

          const base = positions.length / 3;
          positions.push(
            x0 - ex - nx * halfW, y, z0 - ez - nz * halfW,
            x0 - ex + nx * halfW, y, z0 - ez + nz * halfW,
            x1 + ex - nx * halfW, y, z1 + ez - nz * halfW,
            x1 + ex + nx * halfW, y, z1 + ez + nz * halfW
          );

          const v0 = accum / 20;
          accum += len;
          const v1 = accum / 20;
          uvs.push(0, v0, 1, v0, 0, v1, 1, v1);
          indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }

        if (!positions.length) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        geo.computeVertexNormals();

        if (isMajor) majorGeos.push(geo);
        else minorGeos.push(geo);
      }
    }

    if (majorGeos.length) {
      const merged = mergeGeometries(majorGeos, false);
      if (merged) {
        const m = new THREE.Mesh(merged, this.mats.majorRoad);
        m.receiveShadow = true;
        group.add(m);
      }
      majorGeos.forEach((g) => g.dispose());
    }
    if (minorGeos.length) {
      const merged = mergeGeometries(minorGeos, false);
      if (merged) {
        const m = new THREE.Mesh(merged, this.mats.minorRoad);
        m.receiveShadow = true;
        group.add(m);
      }
      minorGeos.forEach((g) => g.dispose());
    }
  }

  _extractBuildingsLayer(layer, toWorld, toMini, mCtx, group) {
    const tilePolygons = [];
    if (!layer) return tilePolygons;
    const ext = layer.extent;

    const buckets = { skyscraper: [], midGlass: [], commercial: [], lowRise: [] };

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      if (f.type !== 3) continue;
      const rings = f.loadGeometry();
      const outer = rings[0];
      if (!outer || outer.length < 3) continue;

      // Deduplicate border buildings: only emit if centroid lies inside [0, ext)
      let sumX = 0, sumY = 0;
      for (const p of outer) { sumX += p.x; sumY += p.y; }
      const cxRaw = sumX / outer.length;
      const cyRaw = sumY / outer.length;
      if (cxRaw < 0 || cxRaw >= ext || cyRaw < 0 || cyRaw >= ext) continue;

      const h = Number(f.properties.render_height) || 12;
      const minH = Number(f.properties.render_min_height) || 0;
      const extrudeH = Math.max(2.5, h - minH);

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

      let geo;
      try {
        geo = new THREE.ExtrudeGeometry(shape, { depth: extrudeH, bevelEnabled: false, steps: 1 });
      } catch {
        continue;
      }

      geo.rotateX(-Math.PI / 2);
      geo.translate(0, minH, 0);

      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) {
        uv.setXY(k, uv.getX(k) / 18, uv.getY(k) / 32);
      }

      const nonIndexed = geo.index ? geo.toNonIndexed() : geo;
      if (geo.index) geo.dispose();

      if (h >= 75) buckets.skyscraper.push(nonIndexed);
      else if (h >= 32) buckets.midGlass.push(nonIndexed);
      else if (h >= 15) buckets.commercial.push(nonIndexed);
      else buckets.lowRise.push(nonIndexed);
    }

    for (const key of ['skyscraper', 'midGlass', 'commercial', 'lowRise']) {
      const list = buckets[key];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, this.mats[key]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      list.forEach((g) => g.dispose());
    }

    return tilePolygons;
  }

  _unloadTile(key) {
    const entry = this.loadedTiles.get(key);
    if (!entry) return;
    entry.group.traverse((obj) => {
      if (obj.isMesh && obj.geometry) {
        obj.geometry.dispose();
      }
    });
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
