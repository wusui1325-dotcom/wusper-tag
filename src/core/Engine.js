import * as THREE from 'three';

/**
 * Core 3D Engine: owns WebGLRenderer, Scene, PerspectiveCamera, adaptive DPR, and update loop.
 */
export class Engine {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(
      60,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      2000
    );

    const isTouch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const maxDpr = isTouch ? 1.5 : 2.0;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    container.appendChild(this.renderer.domElement);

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

      for (const update of this._updatables) {
        update(dt);
      }

      this.renderer.render(this.scene, this.camera);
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
