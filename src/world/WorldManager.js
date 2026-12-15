import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CityTextures } from './CityTextures.js';
import { TileStreamer } from './TileStreamer.js';
import { buildSfLandmarks } from './SfLandmarks.js';

/**
 * Open-world 1:1 Dynamically Streamed City Manager:
 * - Streams real 1:1 San Francisco Z14 vector tiles + Esri satellite orthophotos
 * - Anchors iconic 1:1 San Francisco landmarks at exact GPS coordinates
 * - Provides PBR PMREM environment map for clearcoat/metallic vehicles & AAA characters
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

    this._setupEnvironment(renderer);
    this._setupAtmosphereAndSky();
    this._setupLights();
  }

  _setupEnvironment(renderer) {
    if (!renderer) return;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.72;
    pmrem.dispose();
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

  _setupAtmosphereAndSky() {
    this.scene.background = new THREE.Color(0x9bc4e2);
    this.scene.fog = new THREE.Fog(0xb8d8ec, 380, 1450);

    const skyGeo = new THREE.SphereGeometry(1800, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x1d5fa3) },
        horizonColor: { value: new THREE.Color(0xdbeafe) },
        bottomColor: { value: new THREE.Color(0x0c4a6e) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(horizonColor, bottomColor, clamp(-h * 3.0, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);
  }

  _setupLights() {
    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x334155, 0.95);
    this.scene.add(hemi);

    this.sunOffset = new THREE.Vector3(140, 220, 110);
    this.sun = new THREE.DirectionalLight(0xfff5e4, 1.8);
    this.sun.position.copy(this.sunOffset);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 560;
    const d = 150;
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

    if (this.skyDome) {
      this.skyDome.position.set(focusPosition.x, 0, focusPosition.z);
    }
    if (this.sun) {
      const sx = Math.round(focusPosition.x / 2) * 2;
      const sz = Math.round(focusPosition.z / 2) * 2;
      this.sun.target.position.set(sx, 0, sz);
      this.sun.position.set(sx + this.sunOffset.x, this.sunOffset.y, sz + this.sunOffset.z);
    }
  }
}
