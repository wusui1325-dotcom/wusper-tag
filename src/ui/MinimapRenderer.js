/**
 * Circular GTA-style Dynamic Streaming Minimap Renderer.
 * Composites all currently loaded 1:1 OpenFreeMap Z14 tile canvases seamlessly
 * around the player as they drive across the entire city.
 */
export class MinimapRenderer {
  constructor(canvas, northBadgeEl, streamer) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.northBadgeEl = northBadgeEl;
    this.streamer = streamer;
    this.rotateWithCamera = true;
    this._currentRange = 140;
  }

  update({ position, playerYaw, cameraYaw, isDriving, vehicles }) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = this.canvas.clientWidth || 120;
    const pxSize = Math.round(cssSize * dpr);
    if (this.canvas.width !== pxSize || this.canvas.height !== pxSize) {
      this.canvas.width = pxSize;
      this.canvas.height = pxSize;
    }

    const ctx = this.ctx;
    const r = pxSize * 0.5;
    const targetRange = isDriving ? 240 : 125;
    this._currentRange += (targetRange - this._currentRange) * 0.1;
    const scale = r / this._currentRange;

    ctx.save();
    ctx.clearRect(0, 0, pxSize, pxSize);

    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = '#0c3656';
    ctx.fillRect(0, 0, pxSize, pxSize);

    ctx.translate(r, r);
    const mapRotation = this.rotateWithCamera ? cameraYaw : 0;
    ctx.rotate(mapRotation);

    // Composite all dynamically loaded 1:1 tile canvases
    if (this.streamer) {
      for (const tile of this.streamer.loadedTiles.values()) {
        const b = tile.bounds;
        const sx = (b.minX - position.x) * scale;
        const sz = (b.minZ - position.z) * scale;
        const sw = b.sizeX * scale;
        const sh = b.sizeZ * scale;
        if (sx + sw < -pxSize || sx > pxSize || sz + sh < -pxSize || sz > pxSize) continue;
        ctx.drawImage(tile.minimapCanvas, sx, sz, sw + 0.6, sh + 0.6);
      }
    }

    // Live Vehicles
    for (const v of vehicles) {
      const vx = (v.position.x - position.x) * scale;
      const vz = (v.position.z - position.z) * scale;
      ctx.save();
      ctx.translate(vx, vz);
      ctx.rotate(-v.heading);
      ctx.fillStyle = v.driver ? '#38bdf8' : '#f59e0b';
      ctx.fillRect(-3 * dpr, -5 * dpr, 6 * dpr, 10 * dpr);
      ctx.restore();
    }

    ctx.restore();

    // Center Player Arrow
    ctx.save();
    ctx.translate(r, r);
    const arrowAngle = this.rotateWithCamera ? Math.PI - (playerYaw - cameraYaw) : Math.PI - playerYaw;
    ctx.rotate(arrowAngle);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#0b0d12';
    ctx.lineWidth = 1.6 * dpr;
    ctx.beginPath();
    ctx.moveTo(0, -7 * dpr);
    ctx.lineTo(5 * dpr, 6 * dpr);
    ctx.lineTo(0, 3 * dpr);
    ctx.lineTo(-5 * dpr, 6 * dpr);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (this.northBadgeEl) {
      const northAngle = mapRotation - Math.PI / 2;
      const rimRadius = cssSize * 0.5 - 2;
      const nx = Math.cos(northAngle) * rimRadius;
      const ny = Math.sin(northAngle) * rimRadius;
      this.northBadgeEl.style.transform = `translate(-50%, -50%) translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
    }
  }
}
