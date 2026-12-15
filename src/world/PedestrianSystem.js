import * as THREE from 'three';

/**
 * Living San Francisco Sidewalk Pedestrians:
 * Spawns lightweight articulated 3D pedestrians strolling naturally along real streamed
 * major-avenue sidewalks with walking gait limb swing and grounded Contact AO shadows.
 */
export class PedestrianSystem {
  constructor(root, contactShadowTex) {
    this.root = new THREE.Group();
    this.root.name = 'SidewalkPedestrians';
    root.add(this.root);

    this.tilePaths = new Map();
    this.allPaths = [];
    this.agents = [];
    this.maxAgents = 24;

    this._initAssets(contactShadowTex);
  }

  _initAssets(contactShadowTex) {
    const jackets = [0x2c3e50, 0x3b4856, 0x7c3a2d, 0x2f4f3e, 0x524b44, 0x1e242c, 0x8b6f4e, 0x3b5998];
    const pants = [0x1f242b, 0x2c3645, 0x3b3832, 0x22262c];
    const skins = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xf5cfa0];

    this.jacketMats = jackets.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.82 }));
    this.pantsMats = pants.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.88 }));
    this.skinMats = skins.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.65 }));
    this.hairMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.9 });
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });

    this.geos = {
      torso: new THREE.BoxGeometry(0.42, 0.58, 0.24),
      head: new THREE.SphereGeometry(0.13, 8, 8),
      limb: new THREE.BoxGeometry(0.13, 0.68, 0.13),
      arm: new THREE.BoxGeometry(0.10, 0.54, 0.10),
      shadow: new THREE.PlaneGeometry(0.85, 0.85),
    };
    this.geos.limb.translate(0, -0.34, 0);
    this.geos.arm.translate(0, -0.25, 0);
    this.geos.shadow.rotateX(-Math.PI / 2);
  }

  registerTilePaths(key, paths) {
    this.tilePaths.set(key, paths);
    this._rebuildPool();
  }

  unregisterTilePaths(key) {
    this.tilePaths.delete(key);
    this._rebuildPool();
  }

  _rebuildPool() {
    this.allPaths = [];
    for (const list of this.tilePaths.values()) {
      for (const p of list) this.allPaths.push(p);
    }
  }

  _createPedestrian(seed) {
    const g = new THREE.Group();
    const jMat = this.jacketMats[seed % this.jacketMats.length];
    const pMat = this.pantsMats[(seed * 3) % this.pantsMats.length];
    const sMat = this.skinMats[(seed * 7) % this.skinMats.length];

    const torso = new THREE.Mesh(this.geos.torso, jMat);
    torso.position.y = 1.12;
    torso.castShadow = true;

    const head = new THREE.Mesh(this.geos.head, sMat);
    head.position.y = 1.56;
    head.castShadow = true;

    const legL = new THREE.Mesh(this.geos.limb, pMat);
    legL.position.set(-0.11, 0.82, 0);
    const legR = new THREE.Mesh(this.geos.limb, pMat);
    legR.position.set(0.11, 0.82, 0);

    const armL = new THREE.Mesh(this.geos.arm, jMat);
    armL.position.set(-0.27, 1.36, 0);
    const armR = new THREE.Mesh(this.geos.arm, jMat);
    armR.position.set(0.27, 1.36, 0);

    const sh = new THREE.Mesh(this.geos.shadow, this.shadowMat);
    sh.position.y = 0.025;

    g.add(torso, head, legL, legR, armL, armR, sh);
    return { group: g, legL, legR, armL, armR };
  }

  _spawnAgent(playerPos, seed) {
    const candidates = [];
    for (const p of this.allPaths) {
      const mx = (p.x0 + p.x1) * 0.5;
      const mz = (p.z0 + p.z1) * 0.5;
      const d = Math.hypot(mx - playerPos.x, mz - playerPos.z);
      if (d > 14 && d < 165 && p.len > 18) {
        candidates.push(p);
      }
    }
    if (!candidates.length) return null;
    const path = candidates[Math.floor(Math.random() * candidates.length)];
    const side = Math.random() < 0.5 ? 1 : -1;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const rig = this._createPedestrian(seed);
    this.root.add(rig.group);

    return {
      rig,
      path,
      side,
      dir,
      t: Math.random(),
      speed: 1.25 + Math.random() * 0.45,
      phase: Math.random() * Math.PI * 2,
      lateralJitter: (Math.random() - 0.5) * 1.1,
    };
  }

  update(dt, playerPos) {
    if (!this.allPaths.length) return;

    if (this.agents.length < this.maxAgents) {
      const a = this._spawnAgent(playerPos, this.agents.length + Math.floor(Math.random() * 99));
      if (a) this.agents.push(a);
    }

    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      const p = a.path;

      a.t += (a.speed * dt) / p.len;
      if (a.t >= 1.0) {
        a.t = 0;
        a.dir = -a.dir;
      }

      const u = a.dir === 1 ? a.t : 1 - a.t;
      const offset = (p.halfW + 1.85 + a.lateralJitter) * a.side;
      const px = p.x0 + p.dx * u + p.nx * offset;
      const pz = p.z0 + p.dz * u + p.nz * offset;

      if (Math.hypot(px - playerPos.x, pz - playerPos.z) > 195) {
        this.root.remove(a.rig.group);
        this.agents.splice(i, 1);
        continue;
      }

      a.phase += dt * a.speed * 5.2;
      const swing = Math.sin(a.phase) * 0.48;
      a.rig.legL.rotation.x = swing;
      a.rig.legR.rotation.x = -swing;
      a.rig.armL.rotation.x = -swing * 0.7;
      a.rig.armR.rotation.x = swing * 0.7;

      a.rig.group.position.set(px, 0.12, pz);
      a.rig.group.rotation.y = Math.atan2(p.ux * a.dir, p.uz * a.dir);
    }
  }
}
