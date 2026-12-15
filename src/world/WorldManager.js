import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CityTextures } from './CityTextures.js?v=20261215f';
import { TileStreamer } from './TileStreamer.js?v=20261215f';
import { TrafficSystem } from './TrafficSystem.js?v=20261215f';
import { PedestrianSystem } from './PedestrianSystem.js?v=20261215f';
import { buildSfLandmarks } from './SfLandmarks.js?v=20261215f';

/**
 * Open-world 1:1 Photorealistic San Francisco City Manager:
 * - Real 32-bit photographed HDRI sky (sf_sky_1k.hdr) + real-time Time-of-Day lighting
 *   (Morning / Noon / California Golden Hour / Sunset / San Francisco Night Skyline)
 * - Streams 1:1 Esri satellite orthophotos + OpenFreeMap buildings + iconic SF landmarks
 * - Living AI street traffic + sidewalk pedestrians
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
    const contactShadowTex = this.textures.getContactShadowTex();
    this.traffic = new TrafficSystem(this.root, contactShadowTex);
    this.pedestrians = new PedestrianSystem(this.root, contactShadowTex);
    this.streamer = new TileStreamer(this.root, this.collision, this.textures, {
      originLat: 37.7918,
      originLon: -122.3982,
      traffic: this.traffic,
      pedestrians: this.pedestrians,
    });

    buildSfLandmarks(this.root, (lat, lon) => this.latLonToWorld(lat, lon), this.textures);

    this.timeOfDay = 16.2; // Crisp California Golden Late Afternoon (dramatic real-world shadows)
    this._setupPhysicalSkyAndHDRI(renderer);
    this._setupLights();
    this.setTimeOfDay(this.timeOfDay);
  }

  _setupPhysicalSkyAndHDRI(renderer) {
    this.sky = new Sky();
    this.sky.scale.setScalar(3000);
    this.scene.add(this.sky);

    const uniforms = this.sky.material.uniforms;
    uniforms.turbidity.value = 3.0;
    uniforms.rayleigh.value = 1.5;
    uniforms.mieCoefficient.value = 0.004;
    uniforms.mieDirectionalG.value = 0.82;

    this._sunDir = new THREE.Vector3(0.5, 0.5, 0.7).normalize();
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
          this._hdrBg = hdrTex;
          this.scene.background = hdrTex;
          this.scene.backgroundBlurriness = 0.015;
          this.scene.environment = envRT.texture;
          if (this.sky) {
            this.scene.remove(this.sky);
            this.sky = null;
          }
          this.setTimeOfDay(this.timeOfDay);
          pmrem.dispose();
        },
        undefined,
        () => {
          pmrem.dispose();
        }
      );
    }
  }

  _setupLights() {
    this.hemi = new THREE.HemisphereLight(0xcbe5ff, 0x4d463e, 0.78);
    this.scene.add(this.hemi);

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

  /**
   * Real-time physical Time-of-Day atmosphere & city lighting controller (hour: 0..24).
   * Smoothly drives sun arc, color temperature, HDRI sky exposure, fog haze,
   * and automatic dusk/night building window & streetlamp illumination.
   */
  setTimeOfDay(hour) {
    this.timeOfDay = ((Number(hour) % 24) + 24) % 24;
    const h = this.timeOfDay;

    // Solar elevation curve: sunrise ~6:00, solar noon ~13:00, sunset ~19:30
    const sunProgress = (h - 6.0) / 13.5; // 0 at sunrise, 0.5 at noon, 1 at sunset
    const elevDeg = Math.sin(Math.max(0, Math.min(1, sunProgress)) * Math.PI) * 58;
    const isNight = h < 5.7 || h > 19.8;
    const nightFactor = isNight
      ? 1.0
      : h < 7.2
        ? 1.0 - (h - 5.7) / 1.5
        : h > 18.0
          ? Math.min(1.0, (h - 18.0) / 1.8)
          : 0.0;

    // Golden-hour warmth peaks near low sun elevations (6..22 deg)
    const goldenFactor = !isNight && elevDeg < 26 ? Math.sin((1 - elevDeg / 26) * Math.PI * 0.85) : 0;

    const effElev = isNight ? 28 : Math.max(8, elevDeg);
    const azimDeg = isNight ? 210 : 75 + Math.max(0, Math.min(1, sunProgress)) * 165;
    const phi = THREE.MathUtils.degToRad(90 - effElev);
    const theta = THREE.MathUtils.degToRad(azimDeg);
    this._sunDir.setFromSphericalCoords(1, phi, theta);
    this.sunOffset = this._sunDir.clone().multiplyScalar(250);

    if (this.sky) {
      this.sky.material.uniforms.sunPosition.value.copy(this._sunDir);
    }

    // Color temperatures
    const noonSun = new THREE.Color(0xfff5e6);
    const goldSun = new THREE.Color(0xffa95c);
    const moonSun = new THREE.Color(0x7aa2d8);

    const sunCol = noonSun.clone().lerp(goldSun, goldenFactor).lerp(moonSun, nightFactor);
    this.sun.color.copy(sunCol);
    this.sun.intensity = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(2.55, 2.25, goldenFactor),
      0.52,
      nightFactor
    );

    const daySky = new THREE.Color(0xcbe5ff);
    const goldSky = new THREE.Color(0xffcfa3);
    const nightSky = new THREE.Color(0x1b2b48);
    this.hemi.color.copy(daySky.clone().lerp(goldSky, goldenFactor * 0.65).lerp(nightSky, nightFactor));
    this.hemi.groundColor.setHex(nightFactor > 0.5 ? 0x161c26 : 0x4d463e);
    this.hemi.intensity = THREE.MathUtils.lerp(0.78, 0.34, nightFactor);

    const dayFog = new THREE.Color(0xc9dae9);
    const goldFog = new THREE.Color(0xdec2a8);
    const nightFog = new THREE.Color(0x0b1322);
    this.scene.fog.color.copy(dayFog.clone().lerp(goldFog, goldenFactor * 0.8).lerp(nightFog, nightFactor));
    this.scene.fog.density = THREE.MathUtils.lerp(0.00044, 0.00072, nightFactor);

    // Real 32-bit HDRI skybox & IBL reflection exposure
    this.scene.backgroundIntensity = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(1.06, 0.88, goldenFactor),
      0.11,
      nightFactor
    );
    this.scene.environmentIntensity = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(1.18, 1.0, goldenFactor),
      0.24,
      nightFactor
    );

    // Ramp building interior windows & streetlamp bulbs smoothly at dusk/night
    if (this.streamer && this.streamer.setNightFactor) {
      this.streamer.setNightFactor(nightFactor);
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

  update(playerPos, dt = 0.016, playerVehicles = []) {
    if (!playerPos) return;
    this.streamer.update(playerPos);
    if (this.traffic) {
      this.traffic.update(dt, playerPos, playerVehicles);
    }
    if (this.pedestrians) {
      this.pedestrians.update(dt, playerPos);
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
