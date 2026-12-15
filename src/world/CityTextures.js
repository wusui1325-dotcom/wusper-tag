import * as THREE from 'three';

/**
 * Photorealistic PBR texture synthesizer (per-pixel ImageData asphalt & realistic
 * San Francisco architectural glass, limestone, brick, and Victorian facades with
 * paired bump + roughness maps for physically-based sky reflections).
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

  /** Per-pixel photographic sunlit asphalt base (zero blocky dots!) */
  _fillAsphaltNoise(ctx, bctx, w, h, baseR, baseG, baseB) {
    const img = ctx.createImageData(w, h);
    const bimg = bctx.createImageData(w, h);
    const d = img.data;
    const bd = bimg.data;
    let s = 1337;
    for (let i = 0; i < w * h; i++) {
      s = (s * 1664525 + 1013904223) | 0;
      const n1 = ((s >>> 24) & 0xff) / 255;
      const n2 = ((s >>> 16) & 0xff) / 255;
      // Subtle mineral speckle
      const grain = (n1 - 0.5) * 18 + (n2 > 0.96 ? 16 : 0);
      const idx = i * 4;
      d[idx] = Math.max(0, Math.min(255, baseR + grain));
      d[idx + 1] = Math.max(0, Math.min(255, baseG + grain));
      d[idx + 2] = Math.max(0, Math.min(255, baseB + grain));
      d[idx + 3] = 255;

      const bv = Math.max(0, Math.min(255, 128 + (n1 - 0.5) * 90));
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bv;
      bd[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    bctx.putImageData(bimg, 0, 0);
  }

  getAsphaltRoadPBR() {
    if (this._cache.has('major_pbr')) return this._cache.get('major_pbr');

    const w = 512, h = 512;
    const c = this._makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const b = this._makeCanvas(w, h);
    const bctx = b.getContext('2d');

    this._fillAsphaltNoise(ctx, bctx, w, h, 52, 55, 60);

    // Realistic tire wear darkening along lane centers
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0.0, 'rgba(20,22,26,0.28)');
    grad.addColorStop(0.18, 'rgba(18,20,24,0.22)');
    grad.addColorStop(0.32, 'rgba(0,0,0,0.0)');
    grad.addColorStop(0.5, 'rgba(16,18,22,0.14)');
    grad.addColorStop(0.68, 'rgba(0,0,0,0.0)');
    grad.addColorStop(0.82, 'rgba(18,20,24,0.22)');
    grad.addColorStop(1.0, 'rgba(20,22,26,0.28)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Crisp curb shoulder lines
    ctx.fillStyle = 'rgba(232, 236, 240, 0.72)';
    ctx.fillRect(14, 0, 6, h);
    ctx.fillRect(492, 0, 6, h);

    // California double yellow center line
    ctx.fillStyle = '#cf951e';
    ctx.fillRect(248, 0, 5, h);
    ctx.fillRect(259, 0, 5, h);

    // Dashed white lane dividers
    ctx.fillStyle = 'rgba(228, 232, 238, 0.68)';
    for (let y = 24; y < h; y += 116) {
      ctx.fillRect(132, y, 4, 42);
      ctx.fillRect(376, y, 4, 42);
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

    this._fillAsphaltNoise(ctx, bctx, w, h, 58, 61, 66);

    ctx.fillStyle = 'rgba(220, 224, 230, 0.45)';
    ctx.fillRect(12, 0, 5, h);
    ctx.fillRect(495, 0, 5, h);

    ctx.fillStyle = 'rgba(208, 150, 30, 0.75)';
    for (let y = 28; y < h; y += 128) {
      ctx.fillRect(253, y, 5, 44);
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
    const b = this._makeCanvas(256, 256);
    this._fillAsphaltNoise(c.getContext('2d'), b.getContext('2d'), 256, 256, 66, 69, 74);
    const tex = this._wrap(c, 1, 1, true);
    this._cache.set('service_road', tex);
    return tex;
  }

  getSidewalk() {
    if (this._cache.has('sidewalk')) return this._cache.get('sidewalk');
    const c = this._makeCanvas(256, 256);
    const b = this._makeCanvas(256, 256);
    this._fillAsphaltNoise(c.getContext('2d'), b.getContext('2d'), 256, 256, 152, 154, 156);
    const ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(65, 68, 72, 0.35)';
    ctx.lineWidth = 2;
    for (let g = 0; g <= 256; g += 64) {
      ctx.beginPath(); ctx.moveTo(g, 0); ctx.lineTo(g, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, g); ctx.lineTo(256, g); ctx.stroke();
    }
    const tex = this._wrap(c, 16, 16, true);
    this._cache.set('sidewalk', tex);
    return tex;
  }

  /**
   * Realistic muted-palette architectural PBR facades (NO cartoon neon blue windows!).
   * Glass relies on low roughness + real physical Sky envMap reflections.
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

    let seed = style.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 19);
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    bctx.fillStyle = '#c8c8c8';
    bctx.fillRect(0, 0, w, h);
    rctx.fillStyle = '#dcdcdc';
    rctx.fillRect(0, 0, w, h);

    if (style === 'skyscraper') {
      // Realistic architectural steel-silver & smoked-glass curtain wall (relies on Sky reflection!)
      ctx.fillStyle = '#3c454e';
      ctx.fillRect(0, 0, w, h);
      rctx.fillStyle = '#2a2a2a';
      rctx.fillRect(0, 0, w, h);

      const cols = 10, rows = 20;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        // Horizontal architectural spandrel & slab
        ctx.fillStyle = '#535d67';
        ctx.fillRect(0, row * ch, w, 10);
        ctx.fillStyle = '#2b323a';
        ctx.fillRect(0, row * ch + 10, w, 3);
        bctx.fillStyle = '#ffffff';
        bctx.fillRect(0, row * ch, w, 10);
        rctx.fillStyle = '#787878';
        rctx.fillRect(0, row * ch, w, 10);

        for (let col = 0; col < cols; col++) {
          const x = col * cw + 3;
          const y = row * ch + 13;
          const pw = cw - 6;
          const ph = ch - 15;

          // Subtle real smoked-glass interior tone (dark slate/grey-teal, zero cartoon neon)
          const v = Math.floor(42 + rand() * 28);
          const grad = ctx.createLinearGradient(x, y, x, y + ph);
          grad.addColorStop(0, `rgb(${v + 18},${v + 24},${v + 30})`);
          grad.addColorStop(1, `rgb(${v - 4},${v + 2},${v + 8})`);
          ctx.fillStyle = grad;
          ctx.fillRect(x, y, pw, ph);

          // Realistic partial interior roller shades
          if (rand() > 0.52) {
            const shadeH = ph * (0.25 + rand() * 0.45);
            ctx.fillStyle = 'rgba(195, 200, 205, 0.18)';
            ctx.fillRect(x + 1, y + 1, pw - 2, shadeH);
          }

          bctx.fillStyle = '#323232';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#121212'; // Mirror-glossy glass reflects real Sky!
          rctx.fillRect(x, y, pw, ph);
        }
      }
      // Fine anodized aluminum vertical mullions
      ctx.fillStyle = '#6f7882';
      bctx.fillStyle = '#f2f2f2';
      for (let col = 0; col <= cols; col++) {
        ctx.fillRect(col * cw - 1.5, 0, 3, h);
        bctx.fillRect(col * cw - 1.5, 0, 3, h);
      }
    } else if (style === 'midGlass') {
      // Precast architectural concrete & recessed dark tinted office glazing
      ctx.fillStyle = '#a8aaad';
      ctx.fillRect(0, 0, w, h);

      const cols = 8, rows = 16;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        ctx.fillStyle = '#b9bbbe';
        ctx.fillRect(0, row * ch, w, 16);
        ctx.fillStyle = 'rgba(25, 28, 32, 0.25)';
        ctx.fillRect(0, row * ch + 16, w, 3);
        bctx.fillStyle = '#ffffff';
        bctx.fillRect(0, row * ch, w, 16);

        for (let col = 0; col < cols; col++) {
          const x = col * cw + 4;
          const y = row * ch + 19;
          const pw = cw - 8;
          const ph = ch - 21;
          const v = Math.floor(38 + rand() * 24);
          ctx.fillStyle = `rgb(${v + 8},${v + 14},${v + 18})`;
          ctx.fillRect(x, y, pw, ph);
          if (rand() > 0.55) {
            ctx.fillStyle = 'rgba(210, 212, 206, 0.16)';
            ctx.fillRect(x + 1, y + 1, pw - 2, ph * 0.45);
          }
          bctx.fillStyle = '#2e2e2e';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#181818';
          rctx.fillRect(x, y, pw, ph);
        }
      }
    } else if (style === 'beauxArts') {
      // Historic San Francisco limestone & granite masonry (Financial District / Market St)
      ctx.fillStyle = '#ccc4b6';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(72, 66, 58, 0.18)';
      ctx.lineWidth = 1.5;
      for (let y = 0; y < h; y += 28) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }

      const cols = 6, rows = 12;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        ctx.fillStyle = '#ded8cc';
        ctx.fillRect(0, row * ch, w, 8);
        ctx.fillStyle = 'rgba(40, 36, 30, 0.24)';
        ctx.fillRect(0, row * ch + 8, w, 4);
        bctx.fillStyle = '#ffffff';
        bctx.fillRect(0, row * ch, w, 9);

        for (let col = 0; col < cols; col++) {
          const x = col * cw + 14;
          const y = row * ch + 17;
          const pw = cw - 28;
          const ph = ch - 28;
          ctx.fillStyle = '#a89f90';
          ctx.fillRect(x - 4, y - 4, pw + 8, ph + 8);
          const v = Math.floor(38 + rand() * 20);
          ctx.fillStyle = `rgb(${v},${v + 4},${v + 8})`;
          ctx.fillRect(x, y, pw, ph);
          ctx.fillStyle = '#d8d2c6';
          ctx.fillRect(x + pw * 0.5 - 1.5, y, 3, ph);
          ctx.fillRect(x, y + ph * 0.45, pw, 3);

          bctx.fillStyle = '#282828';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#222222';
          rctx.fillRect(x, y, pw, ph);
        }
      }
    } else if (style === 'brickCommercial') {
      // Weathered SF terracotta brick commercial facade
      ctx.fillStyle = '#865343';
      ctx.fillRect(0, 0, w, h);

      for (let y = 0; y < h; y += 14) {
        const offset = ((y / 14) % 2) * 18;
        for (let x = -18; x < w; x += 36) {
          const sh = Math.floor(rand() * 20) - 10;
          ctx.fillStyle = `rgb(${132 + sh},${82 + Math.floor(sh * 0.6)},${66 + Math.floor(sh * 0.5)})`;
          ctx.fillRect(x + offset + 1, y + 1, 34, 12);
        }
      }

      const cols = 6, rows = 11;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          const x = col * cw + 13;
          const y = row * ch + 16;
          const pw = cw - 26;
          const ph = ch - 30;
          ctx.fillStyle = '#c8c0b4';
          ctx.fillRect(x - 3, y - 6, pw + 6, 6);
          ctx.fillRect(x - 3, y + ph, pw + 6, 6);
          bctx.fillStyle = '#ffffff';
          bctx.fillRect(x - 3, y - 6, pw + 6, 6);
          bctx.fillRect(x - 3, y + ph, pw + 6, 6);

          const v = Math.floor(36 + rand() * 18);
          ctx.fillStyle = `rgb(${v},${v + 4},${v + 8})`;
          ctx.fillRect(x, y, pw, ph);
          ctx.fillStyle = '#cfc9be';
          ctx.fillRect(x + pw * 0.5 - 1.5, y, 3, ph);
          ctx.fillRect(x, y + ph * 0.5, pw, 3);

          bctx.fillStyle = '#282828';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#202020';
          rctx.fillRect(x, y, pw, ph);
        }
      }
    } else {
      // Neutral SF Victorian / stucco residential base (tinted per-building via vertexColors!)
      ctx.fillStyle = '#dcd7ce';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(70, 66, 60, 0.16)';
      ctx.lineWidth = 1;
      for (let y = 0; y < h; y += 12) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
      const cols = 5, rows = 9;
      const cw = w / cols, ch = h / rows;
      for (let row = 0; row < rows; row++) {
        ctx.fillStyle = '#ece8e0';
        ctx.fillRect(0, row * ch, w, 8);
        bctx.fillStyle = '#f5f5f5';
        bctx.fillRect(0, row * ch, w, 8);
        for (let col = 0; col < cols; col++) {
          const x = col * cw + 16;
          const y = row * ch + 18;
          const pw = cw - 32;
          const ph = ch - 32;
          ctx.fillStyle = '#f2efe9';
          ctx.fillRect(x - 5, y - 5, pw + 10, ph + 10);
          ctx.fillStyle = '#2d353e';
          ctx.fillRect(x, y, pw, ph);
          ctx.fillStyle = '#f2efe9';
          ctx.fillRect(x + pw * 0.5 - 1.5, y, 3, ph);
          ctx.fillRect(x, y + ph * 0.48, pw, 3);

          bctx.fillStyle = '#2a2a2a';
          bctx.fillRect(x, y, pw, ph);
          rctx.fillStyle = '#222222';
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
