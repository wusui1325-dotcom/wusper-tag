/**
 * Circular GTA-style live radar minimap renderer.
 * Draws roads, city blocks, vehicles, player heading arrow, and North compass marker.
 */
export class MinimapRenderer {
  constructor(canvas, northBadgeEl, collision) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.northBadgeEl = northBadgeEl;
    this.collision = collision;
    this.rotateWithCamera = true;
    this._currentRange = 68;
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
    const targetRange = isDriving ? 110 : 62;
    this._currentRange += (targetRange - this._currentRange) * 0.1;
    const scale = r / this._currentRange;

    ctx.save();
    ctx.clearRect(0, 0, pxSize, pxSize);

    // Circular clip
    ctx.beginPath();
    ctx.arc(r, r, r, 0, Math.PI * 2);
    ctx.clip();

    // Base radar fill
    ctx.fillStyle = '#121822';
    ctx.fillRect(0, 0, pxSize, pxSize);

    // Transform world into radar space
    ctx.translate(r, r);
    const mapRotation = this.rotateWithCamera ? cameraYaw : 0;
    ctx.rotate(mapRotation);

    // Draw main avenue grid (matching WorldManager blockSpacing = 64)
    const blockSpacing = 64;
    const roadHalf = 7 * scale;
    ctx.fillStyle = '#242e3e';
    for (let i = -3; i <= 3; i++) {
      const worldCoord = i * blockSpacing;
      const sx = (worldCoord - position.x) * scale;
      const sz = (worldCoord - position.z) * scale;
      ctx.fillRect(-pxSize * 2, sz - roadHalf, pxSize * 4, roadHalf * 2);
      ctx.fillRect(sx - roadHalf, -pxSize * 2, roadHalf * 2, pxSize * 4);
    }

    // Draw city blocks from CollisionSystem
    ctx.fillStyle = '#3b4a60';
    for (const box of this.collision.staticBoxes) {
      const bx = (box.minX - position.x) * scale;
      const bz = (box.minZ - position.z) * scale;
      const bw = (box.maxX - box.minX) * scale;
      const bd = (box.maxZ - box.minZ) * scale;
      if (bx + bw < -pxSize || bx > pxSize || bz + bd < -pxSize || bz > pxSize) continue;
      ctx.fillRect(bx, bz, bw, bd);
    }

    // Draw vehicles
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

    // Center player directional arrow (drawn on top, unclipped)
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

    // Position North ('N') badge along the circular rim
    if (this.northBadgeEl) {
      const northAngle = mapRotation - Math.PI / 2;
      const rimRadius = cssSize * 0.5 - 2;
      const nx = Math.cos(northAngle) * rimRadius;
      const ny = Math.sin(northAngle) * rimRadius;
      this.northBadgeEl.style.transform = `translate(-50%, -50%) translate(${nx.toFixed(1)}px, ${ny.toFixed(1)}px)`;
    }
  }
}
