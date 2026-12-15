import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/**
 * Core 3D Engine: owns WebGLRenderer, Scene, PerspectiveCamera, adaptive DPR,
 * physically-calibrated subtle camera bloom post-processing (with auto-FPS safeguard),
 * and main update loop.
 */
export class Engine {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      60,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      2400
    );

    const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const maxDpr = isTouch ? 1.5 : 2.0;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    // Photorealistic subtle camera halation (bloom only on >0.92 specular/LED highlights)
    this._composer = null;
    this._usePost = !isTouch; // Enabled by default on desktop; mobile prioritizes 60 FPS
    this._lowFpsTimer = 0;
    if (this._usePost) {
      try {
        const w = Math.max(container.clientWidth, 1);
        const h = Math.max(container.clientHeight, 1);
        const composer = new EffectComposer(this.renderer);
        composer.addPass(new RenderPass(this.scene, this.camera));
        const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.22, 0.35, 0.92);
        composer.addPass(bloom);
        composer.addPass(new OutputPass());
        this._composer = composer;
      } catch {
        this._composer = null;
        this._usePost = false;
      }
    }

    this._updatables = [];
    this._running = false;
    this._lastTime = 0;
    this._rafId = 0;
    this.fps = 60;

    this._onResize = () => {
      const w = this.container.clientWidth;
      const h = Math.max(this.container.clientHeight, 1);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      if (this._composer) this._composer.setSize(w, h);
    };
    window.addEventListener('resize', this._onResize);
  }

  addUpdatable(fn) {
    this._updatables.push(fn);
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();

    const tick = (now) => {
      if (!this._running) return;
      this._rafId = requestAnimationFrame(tick);

      const rawDt = (now - this._lastTime) / 1000;
      this._lastTime = now;
      const dt = Math.min(rawDt, 0.05);

      if (rawDt > 0) {
        this.fps = this.fps * 0.9 + (1 / rawDt) * 0.1;
      }

      // Automatic FPS safeguard: bypass post-processing if GPU drops below 28 FPS
      if (this._usePost && this.fps < 28) {
        this._lowFpsTimer += dt;
        if (this._lowFpsTimer > 2.5) {
          this._usePost = false;
        }
      } else {
        this._lowFpsTimer = 0;
      }

      for (const update of this._updatables) {
        update(dt);
      }

      if (this._usePost && this._composer) {
        this._composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }
    };

    this._rafId = requestAnimationFrame(tick);
  }

  stop() {
    this._running = false;
    cancelAnimationFrame(this._rafId);
  }

  dispose() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}
