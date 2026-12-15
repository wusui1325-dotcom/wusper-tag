import * as THREE from 'three';

/**
 * Procedural CanvasTexture generator for urban surfaces, building facades,
 * signage, and parks. Keeps the city rich with zero external asset dependencies.
 */
export class CityTextures {
  constructor(maxAnisotropy = 4) {
    this.maxAnisotropy = maxAnisotropy;
    this._cache = new Map();
  }

  _makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  _wrap(canvas, repeatX = 1, repeatY = 1, srgb = true) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = this.maxAnisotropy;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  getAsphaltRoad(repeatX = 1, repeatY = 1) {
    const key = `road_${repeatX}_${repeatY}`;
    if (this._cache.has(key)) return this._cache.get(key);

    const c = this._makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    // Weathered dark asphalt base
    ctx.fillStyle = '#1f242c';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle aggregate grain
    for (let i = 0; i < 6000; i++) {
      const x = (i * 73) % 512;
      const y = ((i * 199) + Math.floor(i / 512) * 37) % 512;
      const v = 26 + (i % 18);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Subtle tire wear tracks
    ctx.fillStyle = 'rgba(10, 12, 16, 0.28)';
    ctx.fillRect(105, 0, 68, 512);
    ctx.fillRect(339, 0, 68, 512);

    // Outer white shoulder lines
    ctx.fillStyle = 'rgba(235, 240, 248, 0.72)';
    ctx.fillRect(20, 0, 8, 512);
    ctx.fillRect(484, 0, 8, 512);

    // Double yellow center line
    ctx.fillStyle = '#eab308';
    ctx.fillRect(246, 0, 7, 512);
    ctx.fillRect(259, 0, 7, 512);

    // Dashed lane dividers
    ctx.fillStyle = 'rgba(226, 232, 240, 0.75)';
    for (let y = 20; y < 512; y += 96) {
      ctx.fillRect(136, y, 6, 46);
      ctx.fillRect(370, y, 6, 46);
    }

    const tex = this._wrap(c, repeatX, repeatY);
    this._cache.set(key, tex);
    return tex;
  }

  getMinorRoad(repeatX = 1, repeatY = 1) {
    const key = `minor_road_${repeatX}_${repeatY}`;
    if (this._cache.has(key)) return this._cache.get(key);

    const c = this._makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#252b35';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 4500; i++) {
      const x = (i * 89) % 512;
      const y = ((i * 173) + Math.floor(i / 512) * 29) % 512;
      const v = 32 + (i % 16);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Subtle outer curb edge lines
    ctx.fillStyle = 'rgba(226, 232, 240, 0.52)';
    ctx.fillRect(18, 0, 7, 512);
    ctx.fillRect(487, 0, 7, 512);

    // Dashed yellow center line (2-lane street)
    ctx.fillStyle = 'rgba(234, 179, 8, 0.85)';
    for (let y = 24; y < 512; y += 110) {
      ctx.fillRect(252, y, 8, 52);
    }

    const tex = this._wrap(c, repeatX, repeatY);
    this._cache.set(key, tex);
    return tex;
  }

  getServiceRoad(repeatX = 1, repeatY = 1) {
    const key = `service_road_${repeatX}_${repeatY}`;
    if (this._cache.has(key)) return this._cache.get(key);

    const c = this._makeCanvas(256, 256);
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#333b48';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 2400; i++) {
      const x = (i * 61) % 256;
      const y = (i * 149) % 256;
      const v = 44 + (i % 18);
      ctx.fillStyle = `rgb(${v},${v + 4},${v + 8})`;
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = this._wrap(c, repeatX, repeatY);
    this._cache.set(key, tex);
    return tex;
  }

  getIntersection() {
    if (this._cache.has('intersection')) return this._cache.get('intersection');

    const c = this._makeCanvas(512, 512);
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#1e232b';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 4000; i++) {
      const x = (i * 97) % 512;
      const y = (i * 151) % 512;
      const v = 25 + (i % 16);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Zebra crosswalks on all 4 sides
    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    for (let s = 54; s < 458; s += 38) {
      ctx.fillRect(s, 14, 20, 56);
      ctx.fillRect(s, 442, 20, 56);
      ctx.fillRect(14, s, 56, 20);
      ctx.fillRect(442, s, 56, 20);
    }

    const tex = this._wrap(c, 1, 1);
    this._cache.set('intersection', tex);
    return tex;
  }

  getSidewalk() {
    if (this._cache.has('sidewalk')) return this._cache.get('sidewalk');

    const c = this._makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#8b95a5';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 2500; i++) {
      const x = (i * 53) % 256;
      const y = (i * 131) % 256;
      const v = 128 + (i % 22);
      ctx.fillStyle = `rgb(${v},${v + 6},${v + 12})`;
      ctx.fillRect(x, y, 2, 2);
    }

    ctx.strokeStyle = 'rgba(40, 48, 60, 0.38)';
    ctx.lineWidth = 2;
    for (let g = 0; g <= 256; g += 64) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(256, g);
      ctx.stroke();
    }

    const tex = this._wrap(c, 8, 8);
    this._cache.set('sidewalk', tex);
    return tex;
  }

  getPlazaTile() {
    if (this._cache.has('plaza')) return this._cache.get('plaza');

    const c = this._makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(0, 0, 256, 256);

    for (let y = 0; y < 256; y += 32) {
      for (let x = 0; x < 256; x += 32) {
        const alt = ((x + y) / 32) % 2 === 0;
        ctx.fillStyle = alt ? '#bfc9d6' : '#aeb9c8';
        ctx.fillRect(x + 1, y + 1, 30, 30);
      }
    }

    const tex = this._wrap(c, 6, 6);
    this._cache.set('plaza', tex);
    return tex;
  }

  getGrass() {
    if (this._cache.has('grass')) return this._cache.get('grass');

    const c = this._makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#3b6b3e';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 4500; i++) {
      const x = (i * 67) % 256;
      const y = (i * 113) % 256;
      const g = 92 + (i % 34);
      ctx.fillStyle = `rgb(${46 + (i % 16)},${g},${48 + (i % 14)})`;
      ctx.fillRect(x, y, 3, 3);
    }

    const tex = this._wrap(c, 8, 8);
    this._cache.set('grass', tex);
    return tex;
  }

  /**
   * Generates architectural facade textures by style:
   * 'glass' | 'commercial' | 'residential' | 'industrial'
   */
  getFacade(style, variant = 0) {
    const key = `facade_${style}_${variant}`;
    if (this._cache.has(key)) return this._cache.get(key);

    const c = this._makeCanvas(256, 512);
    const ctx = c.getContext('2d');

    let seed = (variant + 1) * 9173 + style.length * 131;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    if (style === 'glass') {
      const bases = ['#1e324a', '#1b2b3f', '#243c4f', '#1d2d3d'];
      ctx.fillStyle = bases[variant % bases.length];
      ctx.fillRect(0, 0, 256, 512);

      const cols = 6;
      const rows = 16;
      const cw = 256 / cols;
      const ch = 512 / rows;
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const lit = rand() > 0.72;
          const grad = ctx.createLinearGradient(0, r * ch, 0, (r + 1) * ch);
          if (lit) {
            grad.addColorStop(0, '#93c5fd');
            grad.addColorStop(1, '#3b82f6');
          } else {
            grad.addColorStop(0, '#334e68');
            grad.addColorStop(1, '#1e2f42');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(col * cw + 3, r * ch + 4, cw - 6, ch - 8);
        }
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, r * ch, 256, 4);
      }
    } else if (style === 'commercial') {
      const walls = ['#64748b', '#78716c', '#5c6b7a', '#8c7a6b'];
      ctx.fillStyle = walls[variant % walls.length];
      ctx.fillRect(0, 0, 256, 512);

      const cols = 5;
      const rows = 10;
      const cw = 256 / cols;
      const ch = 512 / rows;
      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
        ctx.fillRect(0, r * ch, 256, 5);
        for (let col = 0; col < cols; col++) {
          const lit = rand() > 0.65;
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(col * cw + 6, r * ch + 10, cw - 12, ch - 18);
          ctx.fillStyle = lit ? '#fde68a' : '#334155';
          ctx.fillRect(col * cw + 9, r * ch + 13, cw - 18, ch - 24);
        }
      }
    } else if (style === 'residential') {
      const walls = ['#a68a72', '#9c8c7c', '#b49a84', '#8f7d6e'];
      ctx.fillStyle = walls[variant % walls.length];
      ctx.fillRect(0, 0, 256, 512);

      const cols = 4;
      const rows = 9;
      const cw = 256 / cols;
      const ch = 512 / rows;
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const lit = rand() > 0.6;
          ctx.fillStyle = '#27303f';
          ctx.fillRect(col * cw + 10, r * ch + 10, cw - 20, ch - 24);
          ctx.fillStyle = lit ? '#fef3c7' : '#475569';
          ctx.fillRect(col * cw + 13, r * ch + 13, cw - 26, ch - 30);
          ctx.fillStyle = '#d6d3d1';
          ctx.fillRect(col * cw + 7, (r + 1) * ch - 13, cw - 14, 5);
        }
      }
    } else {
      ctx.fillStyle = variant % 2 === 0 ? '#4b5563' : '#57534e';
      ctx.fillRect(0, 0, 256, 512);
      for (let x = 0; x < 256; x += 12) {
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x, 0, 4, 512);
      }
      for (let r = 1; r < 5; r++) {
        ctx.fillStyle = '#1f2937';
        ctx.fillRect(0, r * 100, 256, 26);
        ctx.fillStyle = '#64748b';
        for (let x = 10; x < 246; x += 36) {
          ctx.fillRect(x, r * 100 + 4, 24, 18);
        }
      }
    }

    const tex = this._wrap(c, 1, 1);
    this._cache.set(key, tex);
    return tex;
  }
}
