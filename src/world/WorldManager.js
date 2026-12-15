import * as THREE from 'three';

/**
 * Open-world environment scaffold: lighting, fog, road grid, and placeholder city blocks.
 * Designed as an expandable base for streaming chunks or custom map meshes.
 */
export class WorldManager {
  constructor(scene, collision) {
    this.scene = scene;
    this.collision = collision;
    this.root = new THREE.Group();
    this.root.name = 'WorldRoot';
    this.scene.add(this.root);

    this._setupAtmosphere();
    this._setupLights();
    this._buildGroundAndRoads();
    this._buildPlaceholderBlocks();
  }

  _setupAtmosphere() {
    this.scene.background = new THREE.Color(0x8db6d8);
    this.scene.fog = new THREE.Fog(0x8db6d8, 120, 380);
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x334155, 0.85);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.6);
    sun.position.set(80, 130, 60);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 360;
    const d = 140;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
  }

  _buildGroundAndRoads() {
    const size = 500;
    const groundGeo = new THREE.PlaneGeometry(size, size);
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x262b33,
      roughness: 0.92,
      metalness: 0.05,
    });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.root.add(ground);

    // Subtle reference grid
    const grid = new THREE.GridHelper(size, 50, 0x3f4a5a, 0x313946);
    grid.position.y = 0.01;
    this.root.add(grid);

    // Cross-city main avenues
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x1b1f26, roughness: 0.9 });
    const laneMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
    const blockSpacing = 64;

    for (let i = -3; i <= 3; i++) {
      const offset = i * blockSpacing;

      const roadX = new THREE.Mesh(new THREE.PlaneGeometry(size, 14), roadMat);
      roadX.rotation.x = -Math.PI / 2;
      roadX.position.set(0, 0.02, offset);
      roadX.receiveShadow = true;
      this.root.add(roadX);

      const roadZ = new THREE.Mesh(new THREE.PlaneGeometry(14, size), roadMat);
      roadZ.rotation.x = -Math.PI / 2;
      roadZ.position.set(offset, 0.025, 0);
      roadZ.receiveShadow = true;
      this.root.add(roadZ);

      // Dashed center lines along avenues
      for (let s = -220; s <= 220; s += 12) {
        if (Math.abs(s % blockSpacing) < 9) continue;
        const dashX = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 0.25), laneMat);
        dashX.rotation.x = -Math.PI / 2;
        dashX.position.set(s, 0.03, offset);
        this.root.add(dashX);

        const dashZ = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 4.5), laneMat);
        dashZ.rotation.x = -Math.PI / 2;
        dashZ.position.set(offset, 0.03, s);
        this.root.add(dashZ);
      }
    }
  }

  _buildPlaceholderBlocks() {
    const blockSpacing = 64;
    const palette = [0x475569, 0x3b4859, 0x526074, 0x334155, 0x5b697c];
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.95 });

    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    for (let gx = -3; gx <= 2; gx++) {
      for (let gz = -3; gz <= 2; gz++) {
        const cx = gx * blockSpacing + blockSpacing * 0.5;
        const cz = gz * blockSpacing + blockSpacing * 0.5;

        // Keep central spawn plaza open
        if (Math.abs(cx) < 40 && Math.abs(cz) < 40) continue;

        // Sidewalk pad
        const pad = new THREE.Mesh(new THREE.BoxGeometry(44, 0.24, 44), sidewalkMat);
        pad.position.set(cx, 0.12, cz);
        pad.receiveShadow = true;
        this.root.add(pad);

        // 1-2 placeholder buildings per city block
        const w = 18 + rand() * 16;
        const d = 18 + rand() * 16;
        const h = 10 + rand() * 34;
        const mat = new THREE.MeshStandardMaterial({
          color: palette[Math.floor(rand() * palette.length)],
          roughness: 0.8,
          metalness: 0.1,
        });

        const building = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        building.position.set(cx, h * 0.5 + 0.24, cz);
        building.castShadow = true;
        building.receiveShadow = true;
        this.root.add(building);

        this.collision.addBox(cx, cz, w, d);
      }
    }
  }
}
