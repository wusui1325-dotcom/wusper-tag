/**
 * Chunk-indexed 1:1 Exact 2D Polygon CollisionSystem for dynamically streamed cities.
 * Stores polygons per tile key so loading/unloading tiles is O(1) and collision
 * remains fast across an unbounded 1:1 open-world city.
 */
export class CollisionSystem {
  constructor() {
    this.tileBuckets = new Map(); // tileKey -> Array<{ pts, minX, maxX, minZ, maxZ }>
  }

  setTilePolygons(tileKey, polygons) {
    this.tileBuckets.set(tileKey, polygons);
  }

  removeTilePolygons(tileKey) {
    this.tileBuckets.delete(tileKey);
  }

  _pointInPolygon(px, pz, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], zi = pts[i][1];
      const xj = pts[j][0], zj = pts[j][1];
      const intersect = (zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  resolveCircle(position, radius) {
    let hit = false;
    const rSq = radius * radius;

    for (const polygons of this.tileBuckets.values()) {
      for (const poly of polygons) {
        if (
          position.x + radius < poly.minX ||
          position.x - radius > poly.maxX ||
          position.z + radius < poly.minZ ||
          position.z - radius > poly.maxZ
        ) {
          continue;
        }

        const pts = poly.pts;
        const n = pts.length;
        let bestDistSq = Infinity;
        let bestCX = 0;
        let bestCZ = 0;

        for (let i = 0; i < n; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % n];
          const abx = b[0] - a[0];
          const abz = b[1] - a[1];
          const lenSq = abx * abx + abz * abz;
          let t = 0;
          if (lenSq > 1e-6) {
            t = ((position.x - a[0]) * abx + (position.z - a[1]) * abz) / lenSq;
            t = Math.max(0, Math.min(1, t));
          }
          const cx = a[0] + abx * t;
          const cz = a[1] + abz * t;
          const dx = position.x - cx;
          const dz = position.z - cz;
          const dSq = dx * dx + dz * dz;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestCX = cx;
            bestCZ = cz;
          }
        }

        const inside = this._pointInPolygon(position.x, position.z, pts);
        if (inside || bestDistSq < rSq) {
          hit = true;
          const dx = position.x - bestCX;
          const dz = position.z - bestCZ;
          const dist = Math.sqrt(bestDistSq);
          if (dist > 1e-5) {
            if (inside) {
              position.x = bestCX - (dx / dist) * radius;
              position.z = bestCZ - (dz / dist) * radius;
            } else {
              const push = radius - dist;
              position.x += (dx / dist) * push;
              position.z += (dz / dist) * push;
            }
          } else {
            position.x += radius;
          }
        }
      }
    }

    return hit;
  }
}
