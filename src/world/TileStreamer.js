import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';

const EARTH_RADIUS = 6378137;
const ORIGIN_CIRCUM = Math.PI * EARTH_RADIUS;

/**
 * Dynamic 1:1 OpenStreetMap Vector Tile Streamer (OpenFreeMap Planet, Zoom 14).
 * Streams real 1:1 buildings (with real heights), continuous mitered roads (all tiers
 * including busway/pier/walkways with proper +Y winding and anti-Z-fighting elevation),
 * street names, parks, and water seamlessly around the player.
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
    this.loadRadius = 1;    // 3x3 Z14 tiles (~5.8 km x 5.8 km live around player)
    this.unloadRadius = 2;  // Keep 1 extra ring cached before GPU disposal

    this._cosLat = Math.cos((this.originLat * Math.PI) / 180);
    const [omx, omy] = this._latLonToMerc(this.originLat, this.originLon);
    this._originMercX = omx;
    this._originMercY = omy;

    this._tileTemplate = null;
    this._tileTemplatePromise = this._resolveTileTemplate();

    this.loadedTiles = new Map();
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
        roughness: 0.86,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
      minorRoad: new THREE.MeshStandardMaterial({
        map: this.textures.getMinorRoad(1, 1),
        roughness: 0.88,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      serviceRoad: new THREE.MeshStandardMaterial({
        map: this.textures.getServiceRoad(1, 1),
        roughness: 0.92,
      }),
      walkway: new THREE.MeshStandardMaterial({
        color: 0x6b7687,
        roughness: 0.93,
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
      // Ignore transient network error; tile retries on next center move
    } finally {
      this.loadingKeys.delete(key);
    }
  }

  _buildTileMeshes(tx, ty, key, vt) {
    const bounds = this.getTileBounds(tx, ty);
    const group = new THREE.Group();
    group.name = `Tile_${key}`;

    // Base urban ground slab sits at y = -0.10 so roads top out cleanly at y = 0.00
    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(bounds.sizeX + 0.6, bounds.sizeZ + 0.6),
      this.mats.ground
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.set(
      (bounds.minX + bounds.maxX) * 0.5,
      -0.1,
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

    // 1. Water layer (y = -0.08)
    this._extractPolygonsLayer(vt.layers.water, bounds, toWorld, toMini, mCtx, '#0c3b5e', -0.08, this.mats.water, group);

    // 2. Parks & Green Landcover (y = -0.06)
    this._extractPolygonsLayer(vt.layers.park, bounds, toWorld, toMini, mCtx, '#245432', -0.06, this.mats.park, group);
    this._extractPolygonsLayer(vt.layers.landcover, bounds, toWorld, toMini, mCtx, '#295d38', -0.065, this.mats.park, group, (p) => p.class === 'grass' || p.class === 'wood');

    // 3. Real 1:1 Roads & Walkways (y = -0.04 up to 0.00)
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
      if (f.type !== 3) continue;
      if (filterFn && !filterFn(f.properties)) continue;
      const rings = f.loadGeometry();
      if (!rings.length) continue;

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

  /**
   * Builds a continuous miter-joined road ribbon with upward (+Y) facing triangles
   * and round end-caps so intersections meet cleanly with zero back-face culling or gaps.
   */
  _buildRoadRibbon(pts, halfW, y, uvScale = 20) {
    // Filter out consecutive duplicate/micro points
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
      norms[i] = [-uz, ux]; // left normal in XZ such that (L->R) x forward = +Y
      lens[i] = len;
    }

    // Emit continuous vertex pairs (left, right) at each polyline point with clamped miter
    let accum = 0;
    for (let i = 0; i < clean.length; i++) {
      const [px, pz] = clean[i];
      if (i > 0) accum += lens[i - 1];
      const v = accum / uvScale;

      let mx, mz, scale = 1;
      if (i === 0) {
        mx = norms[0][0];
        mz = norms[0][1];
      } else if (i === clean.length - 1) {
        mx = norms[segCount - 1][0];
        mz = norms[segCount - 1][1];
      } else {
        const n0 = norms[i - 1];
        const n1 = norms[i];
        const bx = n0[0] + n1[0];
        const bz = n0[1] + n1[1];
        const blen = Math.hypot(bx, bz);
        if (blen < 0.15) {
          mx = n1[0];
          mz = n1[1];
        } else {
          mx = bx / blen;
          mz = bz / blen;
          const dot = mx * n1[0] + mz * n1[1];
          scale = Math.min(1.65, 1 / Math.max(dot, 0.45));
        }
      }

      const ox = mx * halfW * scale;
      const oz = mz * halfW * scale;
      // Vertex 2*i = -normal side, Vertex 2*i+1 = +normal side
      positions.push(px - ox, y, pz - oz);
      positions.push(px + ox, y, pz + oz);
      uvs.push(0, v, 1, v);
    }

    // Both triangles strictly wound for +Y (upward) face normal!
    for (let i = 0; i < segCount; i++) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2);
      indices.push(b + 1, b + 3, b + 2);
    }

    // Wait: verify winding of (b+1, b+3, b+2):
    // b=(x0-ox,z0-oz), b+1=(x0+ox,z0+oz), b+2=(x1-ox,z1-oz), b+3=(x1+ox,z1+oz)
    // For D=(0,1), N=(-1,0): b=(+w,0), b+1=(-w,0), b+2=(+w,L), b+3=(-w,L).
    // Tri1 (b, b+1, b+2): e1=b+1-b=(-2w,0,0), e2=b+2-b=(0,0,L) -> e1 x e2 = (0, +2wL, 0) [+Y UP]
    // Tri2 (b+1, b+2, b+3): e1=b+2-(b+1)=(+2w,0,L), e2=b+3-(b+1)=(0,0,L) ->
    //   y = e1.z*e2.x - e1.x*e2.z = L*0 - 2w*L = -2wL [-Y DOWN]!
    // Whereas Tri2 (b+1, b+3, b+2): e1=b+3-(b+1)=(0,0,L), e2=b+2-(b+1)=(+2w,0,L) ->
    //   y = e1.z*e2.x - e1.x*e2.z = L*(2w) - 0*L = +2wL [+Y UP]!
    // Wait: let's double check!
    // e1 = (0, 0, L), e2 = (2w, 0, L)
    // (e1 x e2).y = e1.z * e2.x - e1.x * e2.z = L * 2w - 0 = +2wL > 0!
    // YES! Both (b, b+1, b+2) and (b+1, b+3, b+2) are +Y UP!
    // Add semicircular junction caps at start & end (slightly below y to avoid self-Z-fighting)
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
        // Clockwise in XZ (+X right, +Z down) yields +Y normal in right-handed Three.js
        indices.push(centerIdx, centerIdx + 1 + s + 1, centerIdx + 1 + s);
      }
    };
    addCap(clean[0][0], clean[0][1], dirs[0][0], dirs[0][1], true);
    addCap(
      clean[clean.length - 1][0],
      clean[clean.length - 1][1],
      dirs[segCount - 1][0],
      dirs[segCount - 1][1],
      false
    );

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const nonIndexed = geo.toNonIndexed();
    geo.dispose();
    return nonIndexed;
  }

  _extractRoadsLayer(layer, toWorld, toMini, mCtx, group) {
    if (!layer) return;
    const ext = layer.extent;

    const buckets = {
      major: [],
      minor: [],
      service: [],
      walkway: [],
    };

    // Complete OpenFreeMap road hierarchy (including SF Market St busway, piers, pedestrian paths)
    const SPEC = {
      motorway:  { w: 18.0, y:  0.000, bucket: 'major',   miniCol: '#4b5c75', miniW: 3.0 },
      trunk:     { w: 16.5, y: -0.001, bucket: 'major',   miniCol: '#4b5c75', miniW: 2.8 },
      primary:   { w: 15.0, y: -0.002, bucket: 'major',   miniCol: '#46566d', miniW: 2.6 },
      secondary: { w: 13.5, y: -0.004, bucket: 'major',   miniCol: '#3f4d61', miniW: 2.4 },
      busway:    { w: 13.0, y: -0.006, bucket: 'major',   miniCol: '#43536a', miniW: 2.2 },
      tertiary:  { w: 11.0, y: -0.010, bucket: 'minor',   miniCol: '#354357', miniW: 1.9 },
      minor:     { w:  9.0, y: -0.015, bucket: 'minor',   miniCol: '#2b3647', miniW: 1.5 },
      pier:      { w: 10.0, y: -0.018, bucket: 'service', miniCol: '#384659', miniW: 1.6 },
      service:   { w:  5.5, y: -0.025, bucket: 'service', miniCol: '#242e3d', miniW: 1.0 },
      track:     { w:  4.5, y: -0.028, bucket: 'service', miniCol: '#242e3d', miniW: 0.9 },
    };

    mCtx.lineCap = 'round';
    mCtx.lineJoin = 'round';

    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const cls = f.properties.class;
      const sub = f.properties.subclass;
      if (f.properties.brunnel === 'tunnel') continue;

      // Support polygonal bridges / piers / pedestrian plazas in transportation layer
      if (f.type === 3 && (cls === 'pier' || cls === 'bridge' || sub === 'pedestrian')) {
        const rings = f.loadGeometry();
        const outer = rings[0];
        if (outer && outer.length >= 3) {
          const shape = new THREE.Shape();
          for (let j = 0; j < outer.length; j++) {
            const [wx, wz] = toWorld(outer[j].x, outer[j].y, ext);
            if (j === 0) shape.moveTo(wx, -wz);
            else shape.lineTo(wx, -wz);
          }
          shape.closePath();
          try {
            const g = new THREE.ShapeGeometry(shape);
            g.rotateX(-Math.PI / 2);
            g.translate(0, cls === 'pier' ? -0.022 : -0.038, 0);
            const nonIdx = g.index ? g.toNonIndexed() : g;
            if (g.index) g.dispose();
            buckets[cls === 'pier' ? 'service' : 'walkway'].push(nonIdx);
          } catch {
            // Skip degenerate polygon
          }
        }
        continue;
      }

      if (f.type !== 2) continue;

      let spec = SPEC[cls];
      if (!spec && cls === 'path' && (sub === 'pedestrian' || sub === 'footway' || sub === 'cycleway')) {
        spec = { w: 3.2, y: -0.04, bucket: 'walkway', miniCol: '#222b38', miniW: 0.7 };
      }
      if (!spec) continue;

      const halfW = spec.w * 0.5;
      // Tiny deterministic micro-offset prevents Z-fighting when same-tier roads cross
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
      }
    }

    const matMap = {
      major: this.mats.majorRoad,
      minor: this.mats.minorRoad,
      service: this.mats.serviceRoad,
      walkway: this.mats.walkway,
    };

    for (const bKey of ['walkway', 'service', 'minor', 'major']) {
      const list = buckets[bKey];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      if (merged) {
        const mesh = new THREE.Mesh(merged, matMap[bKey]);
        mesh.receiveShadow = true;
        group.add(mesh);
      }
      list.forEach((g) => g.dispose());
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

      let sumX = 0, sumY = 0;
      for (const p of outer) { sumX += p.x; sumY += p.y; }
      const cxRaw = sumX / outer.length;
      const cyRaw = sumY / outer.length;
      if (cxRaw < 0 || cxRaw >= ext || cyRaw < 0 || cyRaw >= ext) continue;

      const h = Number(f.properties.render_height) || 12;
      const minH = Number(f.properties.render_min_height) || 0;
      const baseOffset = minH === 0 ? -0.1 : minH;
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

      let geo;
      try {
        geo = new THREE.ExtrudeGeometry(shape, { depth: extrudeH, bevelEnabled: false, steps: 1 });
      } catch {
        continue;
      }

      geo.rotateX(-Math.PI / 2);
      geo.translate(0, baseOffset, 0);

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
