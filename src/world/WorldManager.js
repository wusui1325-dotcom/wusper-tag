import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CityTextures } from './CityTextures.js?v=20261215d';
import { TileStreamer } from './TileStreamer.js?v=20261215d';
import { buildSfLandmarks } from './SfLandmarks.js?v=20261215d';

/**
 * Open-world 1:1 Photorealistic San Francisco City Manager:
 * - Real 32-bit photographed HDRI sky (sf_sky_1k.hdr) for true cloud skybox & physical IBL reflections
 * - Streams 1:1 Esri satellite orthophotos + OpenFreeMap buildings + iconic SF landmarks
 */
export class WorldManager {
  constructor(scene, collision, renderer) {
    this.scene = scene;
    this.collision = collision;
    this.root = new THREE.Group();
    this.root.name = 'WorldRoot';
    this.scene.add(this.root);

    const maxAniso = renderer ? Math.min(renderer.capabilities.getMaxAnisotropy(), 8) : 4;
    this.textures = new CityTextures(maxAniso);
    this.streamer = new TileStreamer(this.root, this.collision, this.textures, {
      originLat: 37.7918,
      originLon: -122.3982,
    });

    buildSfLandmarks(this.root, (lat, lon) => this.latLonToWorld(lat, lon), this.textures);

    this._setupPhysicalSkyAndHDRI(renderer);
    this._setupLights();
  }

  _setupPhysicalSkyAndHDRI(renderer) {
    // Instant physical sky fallback while 1.4 MB real photographed HDRI streams in
    this.sky = new Sky();
    this.sky.scale.setScalar(3000);
    this.scene.add(this.sky);

    const uniforms = this.sky.material.uniforms;
    uniforms.turbidity.value = 3.0;
    uniforms.rayleigh.value = 1.5;
    uniforms.mieCoefficient.value = 0.004;
    uniforms.mieDirectionalG.value = 0.82;

    const phi = THREE.MathUtils.degToRad(90 - 30);
    const theta = THREE.MathUtils.degToRad(138);
    this._sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    uniforms.sunPosition.value.copy(this._sunDir);

    this.scene.fog = new THREE.FogExp2(0xcbdbe8, 0.00052);

    if (renderer) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.9;

      // Load real photographed 32-bit sunlit sky HDRI for true cloud reflections & skybox
      new RGBELoader().load(
        './assets/textures/sf_sky_1k.hdr',
        (hdrTex) => {
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const envRT = pmrem.fromEquirectangular(hdrTex);
          this.scene.background = hdrTex;
          this.scene.backgroundBlurriness = 0.02;
          this.scene.backgroundIntensity = 1.05;
          this.scene.environment = envRT.texture;
          this.scene.environmentIntensity = 1.1;
          if (this.sky) {
            this.scene.remove(this.sky);
            this.sky = null;
          }
          pmrem.dispose();
        },
        undefined,
        () => {
          pmrem.dispose();
        }
      );
    }
  }

  getGroundHeight(_x, _z) {
    return 0;
  }

  latLonToWorld(lat, lon) {
    return this.streamer.latLonToWorld(lat, lon);
  }

  getNearestStreetName(x, z) {
    return this.streamer.getNearestStreetName(x, z);
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x4b5563, 0.72);
    this.scene.add(hemi);

    const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const shadowRes = isTouch ? 1024 : 2048;

    this.sunOffset = this._sunDir.clone().multiplyScalar(240);
    this.sun = new THREE.DirectionalLight(0xfff5e4, 2.1);
    this.sun.position.copy(this.sunOffset);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowRes, shadowRes);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 520;
    const d = isTouch ? 100 : 145;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0005;

    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
  }

  update(_dt, focusPosition) {
    if (!focusPosition) return;
    this.streamer.update(focusPosition);

    if (this.sky) {
      this.sky.position.set(focusPosition.x, 0, focusPosition.z);
    }
    if (this.sun) {
      const sx = Math.round(focusPosition.x / 2) * 2;
      const sz = Math.round(focusPosition.z / 2) * 2;
      this.sun.target.position.set(sx, 0, sz);
      this.sun.position.set(sx + this.sunOffset.x, this.sunOffset.y, sz + this.sunOffset.z);
    }
  }
}
