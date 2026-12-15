/**
 * DeviceManager detects desktop / mobile / tablet profiles and orientation,
 * applying data attributes on documentElement for independent CSS layouts.
 */
export class DeviceManager {
  constructor(events) {
    this.events = events;
    this.override = 'auto'; // 'auto' | 'mobile' | 'tablet' | 'desktop'
    this.profile = 'desktop';
    this.orientation = 'landscape';

    this._update = this._update.bind(this);
    window.addEventListener('resize', this._update);
    window.addEventListener('orientationchange', this._update);
    this._update();
  }

  setOverride(mode) {
    this.override = mode;
    this._update();
  }

  _detectAutoProfile() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const minSide = Math.min(w, h);
    const maxSide = Math.max(w, h);
    const hasTouch =
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0 ||
      window.matchMedia('(pointer: coarse)').matches;

    if (!hasTouch) {
      return 'desktop';
    }
    // Tablet: touch-capable with larger short edge (e.g. iPad, Android tablets >= 600px)
    if (minSide >= 600 && maxSide >= 800) {
      return 'tablet';
    }
    return 'mobile';
  }

  _update() {
    const prevProfile = this.profile;
    const prevOrientation = this.orientation;

    this.profile = this.override === 'auto' ? this._detectAutoProfile() : this.override;
    this.orientation = window.innerWidth >= window.innerHeight ? 'landscape' : 'portrait';

    const root = document.documentElement;
    root.dataset.device = this.profile;
    root.dataset.orientation = this.orientation;

    if (prevProfile !== this.profile || prevOrientation !== this.orientation) {
      this.events?.emit('device:changed', {
        profile: this.profile,
        orientation: this.orientation,
      });
    }
  }

  isTouchLayout() {
    return this.profile === 'mobile' || this.profile === 'tablet';
  }

  dispose() {
    window.removeEventListener('resize', this._update);
    window.removeEventListener('orientationchange', this._update);
  }
}
