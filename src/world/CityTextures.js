import * as THREE from 'three';

/**
 * High-resolution paired PBR (albedo + bump + roughness) texture generator
 * for realistic San Francisco architectural styles and road surfaces.
 */
export class CityTextures {
  constructor(maxAnisotropy = 8) {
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

  /** Realistic multi-lane urban asphalt road with paired bump & roughness maps. */
  getAsphaltRoadPBR() {
    if (this._cache.has('major_pbr')) return this._cache.get('major_pbr');

    const w = 512, h = 512;
    const c = this._makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const b = this._makeCanvas(w, h);
    const bctx = b.getContext('2d');

    ctx.fillStyle = '#252930';
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#7f7f7f';
    bctx.fillRect(0, 0, w, h);

    // Fine realistic asphalt mineral aggregate & micro-cracks
    for (let i = 0; i < 16000; i++) {
      const x = (i * 73 + Math.floor(i / 256) * 19) % w;
      const y = (i * 197 + Math.floor(i / 512) * 41) % h;
      const v = 30 + (i % 24);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      ctx.fillRect(x, y, 2, 2);
      const bv = 100 + (i % 65);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }

    // Subtle oil & tire polishing tracks
    const trackGrad = ctx.createLinearGradient(0, 0, w, 0);
    trackGrad.addColorStop(0.0, 'rgba(0,0,0,0.22)');
    trackGrad.addColorStop(0.18, 'rgba(12,14,18,0.34)');
    trackGrad.addColorStop(0.32, 'rgba(0,0,0,0.06)');
    trackGrad.addColorStop(0.5, 'rgba(10,12,15,0.18)');
    trackGrad.addColorStop(0.68, 'rgba(0,0,0,0.06)');
    trackGrad.addColorStop(0.82, 'rgba(12,14,18,0.34)');
    trackGrad.addColorStop(1.0, 'rgba(0,0,0,0.22)');
    ctx.fillStyle = trackGrad;
    ctx.fillRect(0, 0, w, h);

    // Worn white shoulder stripes
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    ctx.fillRect(16, 0, 7, h);
    ctx.fillRect(489, 0, 7, h);

    // California double yellow center line
    ctx.fillStyle = '#d99b16';
    ctx.fillRect(247, 0, 6, h);
    ctx.fillRect(259, 0, 6, h);

    // Dashed lane dividers
    ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
    for (let y = 18; y < h; y += 104) {
      ctx.fillRect(132, y, 5, 44);
      ctx.fillRect(375, y, 5, 44);
    }

    const res = {
      map: this._wrap(c, 1, 1, true),
      bumpMap: this._wrap(b, 1, 1, false),
    };
    this._cache.set('major_pbr', res);
    return res;
  }

  getMinorRoadPBR() {
    if (this._cache.has('minor_pbr')) return this._cache.get('minor_pbr');

    const w = 512, h = 512;
    const c = this._makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const b = this._makeCanvas(w, h);
    const bctx = b.getContext('2d');

    ctx.fillStyle = '#2b3038';
    ctx.fillRect(0, 0, w, h);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 12000; i++) {
      const x = (i * 89 + Math.floor(i / 256) * 23) % w;
      const y = (i * 173 + Math.floor(i / 512) * 31) % h;
      const v = 36 + (i % 20);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
      const bv = 105 + (i % 55);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }

    ctx.fillStyle = 'rgba(218, 224, 232, 0.45)';
    ctx.fillRect(14, 0, 6, h);
    ctx.fillRect(492, 0, 6, h);

    ctx.fillStyle = 'rgba(217, 155, 22, 0.78)';
    for (let y = 26; y < h; y += 120) {
      ctx.fillRect(253, y, 6, 48);
    }

    const res = {
      map: this._wrap(c, 1, 1, true),
      bumpMap: this._wrap(b, 1, 1, false),
    };
    this._cache.set('minor_pbr', res);
    return res;
  }

  getServiceRoad() {
    if (this._cache.has('service_road')) return this._cache.get('service_road');
    const c = this._makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#343a44';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4000; i++) {
      const x = (i * 61) % 256;
      const y = (i * 149) % 256;
      const v = 45 + (i % 20);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      ctx.fillRect(x, y, 2, 2);
    }
    const tex = this._wrap(c, 1, 1, true);
    this._cache.set('service_road', tex);
    return tex;
  }

  getSidewalk() {
    if (this._cache.has('sidewalk')) return this._cache.get('sidewalk');
    const c = this._makeCanvas(256, 256);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#9aa2ad';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3000; i++) {
      const x = (i * 53) % 256;
      const y = (i * 131) % 256;
      const v = 140 + (i % 24);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }
    ctx.strokeStyle = 'rgba(40, 48, 60, 0.35)';
    ctx.lineWidth = 2;
    for (let g = 0; g <= 256; g += 64) {
      ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(256, g); ctx.stroke();
    }
    const tex = this._wrap(c, 12, 12, true);
    this._cache.set('sidewalk', tex);
    return tex;
  }

  /**
   * Generates high-res paired PBR architectural facade sets (map + bumpMap + roughnessMap)
   * modeled after authentic San Francisco downtown & neighborhood architecture:
   * 'skyscraper' | 'midGlass' | 'beauxArts' | 'brickCommercial' | 'sfVictorian'
   */
  getFacadePBR(style) {
    const key = `facade_pbr_${style}`;
    if (this._cache.has(key)) return this._cache.get(key);

    const w = 512, h = 1024;
    const c = this._makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const b = this._makeCanvas(w, h);
    const bctx = b.getContext('2d');
    const r = this._makeCanvas(w, h);
    const rctx = r.getContext('2d');

    let seed = style.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7);
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    // Base fill
    bctx.fillStyle = '#c8c8c8';
    bctx.fillRect(0, 0, w, h);
    rctx.fillStyle = '#d8d8d8';
    rctx.fillRect(0, 0, w, h);

    if (style === 'skyscraper') {
      // Salesforce / Financial District blue-silver reflective curtain wall
      ctx.fillStyle = '#253545';
      ctx.fillRect(0, 0, w, h);
      rctx.fillStyle = '#2e2e2e';
      rctx.fillRect(0, 0, w, h);

      const cols = 8, rows = 18;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        // Dark metallic spandrel slab
        ctx.fillStyle = '#1b2633';
        ctx.fillRect(0, row * ch, w, 10);
        bctx.fillStyle = '#ffffff';
        bctx.fillRect(0, row * ch, w, 10);
        rctx.fillStyle = '#707070';
        rctx.fillRect(0, row * ch, w, 10);

        for (let col = 0; col < cols; col++) {
          const x = col * cw + 4;
          const y = row * ch + 11;
          const pw = cw - 8;
          const ph = ch - 13;

          const grad = ctx.createLinearGradient(x, y, x, y + ph);
          const lit = rand();
          if (lit > 0.78) {
            grad.addColorStop(0, '#8db9dc');
            grad.addColorStop(0.5, '#5988b0');
            grad.addColorStop(1, '#365878');
          } else if (lit > 0.35) {
            grad.addColorStop(0, '#4f7696');
            grad.addColorStop(0.55, '#2b4761');
            grad.addColorStop(1, '#1d3145');
          } else {
            grad.addColorStop(0, '#365066');
            grad.addColorStop(1, '#182736');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, pw, ph);

          // Subtle interior blinds
          if (rand() > 0.45) {
            const blindH = ph * (0.2 + rand() * 0.45);
            ctx.fillStyle = 'rgba(215, 228, 242, 0.22)';
            ctx.fillRect(x + 2, y + 2, pw - 4, blindH);
          }

          // Recessed glass in bump, glossy in roughness
          bctx.fillStyle = '#404040';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#1c1c1c';
          rctx.fillRect(x, y, pw, ph);
        }
      }
      // Vertical aluminum mullions
      ctx.fillStyle = '#6c7c8e';
      bctx.fillStyle = '#f2f2f2';
      for (let col = 0; col <= cols; col++) {
        ctx.fillRect(col * cw - 2, 0, 4, h);
        bctx.fillRect(col * cw - 2, 0, 4, h);
      }
    } else if (style === 'midGlass') {
      // Modern SF SoMa / FiDi concrete-frame & tinted glass office
      ctx.fillStyle = '#7e8690';
      ctx.fillRect(0, 0, w, h);

      const cols = 6, rows = 14;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        // Horizontal architectural sunshade concrete band
        ctx.fillStyle = '#9aa1aa';
        ctx.fillRect(0, row * ch, w, 16);
        ctx.fillStyle = 'rgba(20, 26, 34, 0.28)';
        ctx.fillRect(0, row * ch + 16, w, 4);
        bctx.fillStyle = '#ffffff';
        bctx.fillRect(0, row * ch, w, 16);

        for (let col = 0; col < cols; col++) {
          const x = col * cw + 6;
          const y = row * ch + 20;
          const pw = cw - 12;
          const ph = ch - 24;
          const grad = ctx.createLinearGradient(x, y, x, y + ph);
          if (rand() > 0.65) {
            grad.addColorStop(0, '#9cb5c9');
            grad.addColorStop(1, '#4f687c');
          } else {
            grad.addColorStop(0, '#495f70');
            grad.addColorStop(1, '#263542');
          }
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, pw, ph);
          bctx.fillStyle = '#383838';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#242424';
          rctx.fillRect(x, y, pw, ph);
        }
      }
    } else if (style === 'beauxArts') {
      // Historic San Francisco Market St / Union Square limestone & granite
      ctx.fillStyle = '#c8bfb0';
      ctx.fillRect(0, 0, w, h);

      // Subtle stone ashlar courses
      ctx.strokeStyle = 'rgba(70, 62, 52, 0.22)';
      ctx.lineWidth = 2;
      for (let y = 0; y < h; y += 32) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      for (let i = 0; i < 6000; i++) {
        const x = (i * 97) % w;
        const y = (i * 193) % h;
        const v = 180 + (i % 28);
        ctx.fillStyle = `rgba(${v},${v - 8},${v - 20},0.35)`;
        ctx.fillRect(x, y, 3, 2);
      }

      const cols = 5, rows = 11;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        // Stone cornice molding
        ctx.fillStyle = '#dfd8cb';
        ctx.fillRect(0, row * ch, w, 8);
        ctx.fillStyle = 'rgba(45, 38, 30, 0.32)';
        ctx.fillRect(0, row * ch + 8, w, 4);
        bctx.fillStyle = '#ffffff';
        bctx.fillRect(0, row * ch, w, 9);

        for (let col = 0; col < cols; col++) {
          const x = col * cw + 16;
          const y = row * ch + 18;
          const pw = cw - 32;
          const ph = ch - 30;
          // Recessed stone surround
          ctx.fillStyle = '#9f9585';
          ctx.fillRect(x - 4, y - 4, pw + 8, ph + 8);
          // Window glass
          const warm = rand() > 0.68;
          ctx.fillStyle = warm ? '#a59a7d' : '#2d3744';
          ctx.fillRect(x, y, pw, ph);
          // Classic mullion cross
          ctx.fillStyle = '#dad2c4';
          ctx.fillRect(x + pw * 0.5 - 2, y, 4, ph);
          ctx.fillRect(x, y + ph * 0.45, pw, 4);

          bctx.fillStyle = '#303030';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#262626';
          rctx.fillRect(x, y, pw, ph);
        }
      }
    } else if (style === 'brickCommercial') {
      // Authentic SF red-brown terracotta brick commercial building
      ctx.fillStyle = '#8b4e3c';
      ctx.fillRect(0, 0, w, h);

      // Brick courses
      for (let y = 0; y < h; y += 16) {
        const offset = ((y / 16) % 2) * 20;
        for (let x = -20; x < w; x += 40) {
          const shade = Math.floor(rand() * 24) - 12;
          ctx.fillStyle = `rgb(${138 + shade},${76 + Math.floor(shade * 0.5)},${58 + Math.floor(shade * 0.4)})`;
          ctx.fillRect(x + offset + 1, y + 1, 38, 14);
        }
      }

      const cols = 5, rows = 10;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const x = col * cw + 15;
          const y = row * ch + 18;
          const pw = cw - 30;
          const ph = ch - 34;

          // Limestone lintel & sill
          ctx.fillStyle = '#cbc3b6';
          ctx.fillRect(x - 4, y - 7, pw + 8, 7);
          ctx.fillRect(x - 4, y + ph, pw + 8, 7);
          bctx.fillStyle = '#ffffff';
          bctx.fillRect(x - 4, y - 7, pw + 8, 7);
          bctx.fillRect(x - 4, y + ph, pw + 8, 7);

          ctx.fillStyle = rand() > 0.65 ? '#8f846b' : '#26303c';
          ctx.fillRect(x, y, pw, ph);
          ctx.fillStyle = '#d4cec4';
          ctx.fillRect(x + pw * 0.5 - 1.5, y, 3, ph);
          ctx.fillRect(x, y + ph * 0.5, pw, 3);

          bctx.fillStyle = '#2d2d2d';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#252525';
          rctx.fillRect(x, y, pw, ph);
        }
      }
    } else {
      // Classic SF Victorian / Stucco residential townhouse
      ctx.fillStyle = '#d2c8ba';
      ctx.fillRect(0, 0, w, h);

      // Subtle horizontal clapboard siding
      ctx.strokeStyle = 'rgba(85, 78, 68, 0.22)';
      ctx.lineWidth = 1.5;
      for (let y = 0; y < h; y += 14) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }

      const cols = 4, rows = 8;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        ctx.fillStyle = '#ebe6dc';
        ctx.fillRect(0, row * ch, w, 10);
        bctx.fillStyle = '#f5f5f5';
        bctx.fillRect(0, row * ch, w, 10);

        for (let col = 0; col < cols; col++) {
          const x = col * cw + 20;
          const y = row * ch + 22;
          const pw = cw - 40;
          const ph = ch - 38;
          // Crisp white Victorian trim
          ctx.fillStyle = '#f1ede6';
          ctx.fillRect(x - 6, y - 6, pw + 12, ph + 12);
          ctx.fillStyle = rand() > 0.6 ? '#b8a888' : '#2c3947';
          ctx.fillRect(x, y, pw, ph);
          ctx.fillStyle = '#f1ede6';
          ctx.fillRect(x + pw * 0.5 - 2, y, 4, ph);
          ctx.fillRect(x, y + ph * 0.48, pw, 4);

          bctx.fillStyle = '#323232';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#282828';
          rctx.fillRect(x, y, pw, ph);
        }
      }
    }

    const res = {
      map: this._wrap(c, 1, 1, true),
      bumpMap: this._wrap(b, 1, 1, false),
      roughnessMap: this._wrap(r, 1, 1, false),
    };
    this._cache.set(key, res);
    return res;
  }
}
