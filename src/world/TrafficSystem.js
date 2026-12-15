import * as THREE from 'three';

/**
 * Living 1:1 San Francisco AI Street Traffic:
 * Drives realistic PBR sedans, SUVs, and SF Muni buses smoothly along real streamed
 * OpenFreeMap road segments in right-hand traffic lanes, yielding automatically near the player.
 */
export class TrafficSystem {
  constructor(root, contactShadowTex) {
    this.root = new THREE.Group();
    this.root.name = 'AmbientTraffic';
    root.add(this.root);

    this.tileSegments = new Map();
    this.allSegments = [];
    this.agents = [];
    this.maxAgents = 16;

    this._initSharedAssets(contactShadowTex);
  }

  _initSharedAssets(contactShadowTex) {
    const palette = [
      0xd8dce2, // Pearl Silver
      0x1e242c, // Obsidian Black
      0x293b52, // Deep Metallic Blue
      0x7c1f24, // Crimson Red
      0x4f5864, // Graphite Grey
      0xe6e3dc, // Warm White
      0x344a3c, // Forest Metallic
    ];

    this.paintMats = palette.map(
      (hex) =>
        new THREE.MeshPhysicalMaterial({
          color: hex,
          roughness: 0.24,
          metalness: 0.55,
          clearcoat: 0.9,
          clearcoatRoughness: 0.12,
        })
    );
    this.muniWhite = new THREE.MeshPhysicalMaterial({ color: 0xe8eaee, roughness: 0.35, metalness: 0.2, clearcoat: 0.5 });
    this.muniRed = new THREE.MeshPhysicalMaterial({ color: 0xc8232c, roughness: 0.32, metalness: 0.25, clearcoat: 0.6 });
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x101822,
      roughness: 0.08,
      metalness: 0.25,
      envMapIntensity: 1.5,
    });
    this.tireMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.88 });
    this.headlightMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e6,
      emissive: 0xfff0cc,
      emissiveIntensity: 1.8,
    });
    this.taillightMat = new THREE.MeshStandardMaterial({
      color: 0xff2222,
      emissive: 0xef233c,
      emissiveIntensity: 1.6,
    });
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });

    this.wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12);
    this.wheelGeo.rotateZ(Math.PI / 2);
  }

  registerTileSegments(key, segs) {
    this.tileSegments.set(key, segs);
    this._rebuildSegmentPool();
  }

  unregisterTileSegments(key) {
    this.tileSegments.delete(key);
    this._rebuildSegmentPool();
  }

  _rebuildSegmentPool() {
    this.allSegments = [];
    for (const segs of this.tileSegments.values()) {
      for (const s of segs) this.allSegments.push(s);
    }
  }

  _buildVehicleMesh(type, paintIdx) {
    const g = new THREE.Group();

    if (type === 'bus') {
      // Classic San Francisco Muni Transit Bus (10.5m)
      const lower = new THREE.Mesh(new THREE.BoxGeometry(2.55, 1.35, 10.4), this.muniWhite);
      lower.position.y = 1.05;
      lower.castShadow = true;
      lower.receiveShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.36, 10.42), this.muniRed);
      stripe.position.y = 1.15;
      const upper = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.25, 10.2), this.glassMat);
      upper.position.y = 2.3;
      const roof = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.25, 10.1), this.muniWhite);
      roof.position.y = 3.02;
      g.add(lower, stripe, upper, roof);

      for (const [wx, wz] of [[-1.22, 3.2], [1.22, 3.2], [-1.22, -3.1], [1.22, -3.1]]) {
        const w = new THREE.Mesh(this.wheelGeo, this.tireMat);
        w.scale.set(1.2, 1.35, 1.35);
        w.position.set(wx, 0.45, wz);
        g.add(w);
      }

      const hl = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 0.08), this.headlightMat);
      hl.position.set(0, 0.85, 5.22);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 0.08), this.taillightMat);
      tl.position.set(0, 0.95, -5.22);
      g.add(hl, tl);

      const sh = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 11.8), this.shadowMat);
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.025;
      g.add(sh);
      return g;
    }

    const isSuv = type === 'suv';
    const paint = this.paintMats[paintIdx % this.paintMats.length];
    const len = isSuv ? 4.75 : 4.55;
    const wid = isSuv ? 1.94 : 1.84;
    const bodyH = isSuv ? 0.78 : 0.62;
    const cabH = isSuv ? 0.66 : 0.52;
    const cabLen = isSuv ? 2.85 : 2.25;

    const body = new THREE.Mesh(new THREE.BoxGeometry(wid, bodyH, len), paint);
    body.position.y = 0.34 + bodyH * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.86, cabH, cabLen), this.glassMat);
    cabin.position.set(0, 0.34 + bodyH + cabH * 0.46, isSuv ? -0.25 : -0.15);
    cabin.castShadow = true;

    const roof = new THREE.Mesh(new THREE.BoxGeometry(wid * 0.82, 0.07, cabLen * 0.82), paint);
    roof.position.set(0, 0.34 + bodyH + cabH * 0.94, isSuv ? -0.25 : -0.15);

    g.add(body, cabin, roof);

    const wz = len * 0.31;
    const wx = wid * 0.47;
    for (const [x, z] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) {
      const w = new THREE.Mesh(this.wheelGeo, this.tireMat);
      w.position.set(x, 0.34, z);
      g.add(w);
    }

    // Dual headlights + dual taillights
    for (const sx of [-wid * 0.34, wid * 0.34]) {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.08), this.headlightMat);
      hl.position.set(sx, 0.68, len * 0.502);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.08), this.taillightMat);
      tl.position.set(sx, 0.72, -len * 0.502);
      g.add(hl, tl);
    }

    const sh = new THREE.Mesh(new THREE.PlaneGeometry(wid + 1.0, len + 1.1), this.shadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.025;
    g.add(sh);

    return g;
  }

  _spawnAgent(playerPos, idx) {
    // Pick a road segment within 40m..240m of player
    const candidates = [];
    for (const seg of this.allSegments) {
      const mx = (seg.x0 + seg.x1) * 0.5;
      const mz = (seg.z0 + seg.z1) * 0.5;
      const d = Math.hypot(mx - playerPos.x, mz - playerPos.z);
      if (d > 38 && d < 240 && seg.len > 28) {
        candidates.push(seg);
      }
    }
    if (!candidates.length) return null;
    const seg = candidates[Math.floor(Math.random() * candidates.length)];
    const dir = Math.random() < 0.5 ? 1 : -1;
    const type = idx % 7 === 0 ? 'bus' : idx % 3 === 0 ? 'suv' : 'sedan';
    const mesh = this._buildVehicleMesh(type, idx + Math.floor(Math.random() * 10));
    this.root.add(mesh);

    return {
      mesh,
      seg,
      dir,
      t: Math.random(),
      speed: type === 'bus' ? 7.8 : 9.5 + Math.random() * 4.5,
      curSpeed: 8.0,
    };
  }

  update(dt, playerPos, playerVehicles = []) {
    if (!this.allSegments.length) return;

    // Gradually populate up to maxAgents
    if (this.agents.length < this.maxAgents) {
      const a = this._spawnAgent(playerPos, this.agents.length);
      if (a) this.agents.push(a);
    }

    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      const seg = a.seg;

      // Compute current world position in right-hand lane
      const u = a.dir === 1 ? a.t : 1 - a.t;
      const laneOffset = Math.min(3.1, seg.halfW * 0.48) * a.dir;
      const px = seg.x0 + seg.dx * u + seg.nx * laneOffset;
      const pz = seg.z0 + seg.dz * u + seg.nz * laneOffset;

      // Despawn & recycle if too far from player
      const distPlayer = Math.hypot(px - playerPos.x, pz - playerPos.z);
      if (distPlayer > 285) {
        this.root.remove(a.mesh);
        this.agents.splice(i, 1);
        continue;
      }

      // Yield cleanly when near player or player's Tesla
      let targetSpeed = a.speed;
      if (distPlayer < 14) {
        targetSpeed = 0;
      } else if (distPlayer < 24) {
        targetSpeed = a.speed * 0.35;
      } else {
        for (const v of playerVehicles) {
          if (Math.hypot(px - v.position.x, pz - v.position.z) < 11) {
            targetSpeed = 0;
            break;
          }
        }
      }

      a.curSpeed += (targetSpeed - a.curSpeed) * Math.min(1, dt * 4.5);
      a.t += (a.curSpeed * dt) / seg.len;

      if (a.t >= 1.0) {
        // Wrap or recycle smoothly
        a.t = 0;
        a.dir = -a.dir;
      }

      const yaw = Math.atan2(seg.ux * a.dir, seg.uz * a.dir);
      a.mesh.position.set(px, 0, pz);
      a.mesh.rotation.y = yaw;
    }
  }
}
