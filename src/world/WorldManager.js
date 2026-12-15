import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CityTextures } from './CityTextures.js?v=20261215e';
import { TileStreamer } from './TileStreamer.js?v=20261215e';
import { TrafficSystem } from './TrafficSystem.js?v=20261215e';
import { buildSfLandmarks } from './SfLandmarks.js?v=20261215e';

/**
 * Open-world 1:1 Photorealistic San Francisco City Manager:
 * - Real 32-bit photographed HDRI sky (sf_sky_1k.hdr) for true cloud skybox & physical IBL reflections
 * - Streams 1:1 Esri satellite orthophotos + OpenFreeMap buildings + iconic SF landmarks
 * - Living AI street traffic cruising real SF avenues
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
    this.traffic = new TrafficSystem(this.root, this.textures.getContactShadowTex());
    this.streamer = new TileStreamer(this.root, this.collision, this.textures, {
      originLat: 37.7918,
      originLon: -122.3982,
      traffic: this.traffic,
    });

    buildSfLandmarks(this.root, (lat, lon) => this.latLonToWorld(lat, lon), this.textures);

    this._setupPhysicalSkyAndHDRI(renderer);
    this._setupLights();
  }

  _setupPhysicalSkyAndHDRI(renderer) {
    this.sky = new Sky();
    this.sky.scale.setScalar(3000);
    this.scene.add(this.sky);

    const uniforms = this.sky.material.uniforms;
    uniforms.turbidity.value = 2.8;
    uniforms.rayleigh.value = 1.45;
    uniforms.mieCoefficient.value = 0.004;
    uniforms.mieDirectionalG.value = 0.82;

    const phi = THREE.MathUtils.degToRad(90 - 32);
    const theta = THREE.MathUtils.degToRad(136);
    this._sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta);
    uniforms.sunPosition.value.copy(this._sunDir);

    // Subtle San Francisco coastal atmospheric depth haze
    this.scene.fog = new THREE.FogExp2(0xc9dae9, 0.00044);

    if (renderer) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmrem.compileEquirectangularShader();
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.92;

      new RGBELoader().load(
        './assets/textures/sf_sky_1k.hdr',
        (hdrTex) => {
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const envRT = pmrem.fromEquirectangular(hdrTex);
          this.scene.background = hdrTex;
          this.scene.backgroundBlurriness = 0.015;
          this.scene.backgroundIntensity = 1.06;
          this.scene.environment = envRT.texture;
          this.scene.environmentIntensity = 1.18;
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
    // Cool Pacific sky dome + warm asphalt ground bounce
    const hemi = new THREE.HemisphereLight(0xcbe5ff, 0x4d463e, 0.78);
    this.scene.add(hemi);

    const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const shadowRes = isTouch ? 1024 : 2048;

    this.sunOffset = this._sunDir.clone().multiplyScalar(250);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.45);
    this.sun.position.copy(this.sunOffset);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadowRes, shadowRes);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 540;
    const d = isTouch ? 100 : 150;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.035;

    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
  }

  update(playerPos, dt = 0.016, playerVehicles = []) {
    if (!playerPos) return;
    this.streamer.update(playerPos);
    if (this.traffic) {
      this.traffic.update(dt, playerPos, playerVehicles);
    }
    if (this.sun) {
      this.sun.position.set(
        playerPos.x + this.sunOffset.x,
        this.sunOffset.y,
        playerPos.z + this.sunOffset.z
      );
      this.sun.target.position.set(playerPos.x, 0, playerPos.z);
      this.sun.target.updateMatrixWorld();
    }
  }
}
