/**
 * Lightweight 2D XZ AABB / Circle collision system for open-world buildings and boundaries.
 */
export class CollisionSystem {
  constructor(worldHalfSize = 240) {
    this.worldHalfSize = worldHalfSize;
    this.staticBoxes = []; // { minX, maxX, minZ, maxZ }
  }

  addBox(centerX, centerZ, width, depth) {
    this.staticBoxes.push({
      minX: centerX - width * 0.5,
      maxX: centerX + width * 0.5,
      minZ: centerZ - depth * 0.5,
      maxZ: centerZ + depth * 0.5,
    });
  }

  /**
   * Resolves a circle (x, z, radius) against world bounds and static AABB boxes.
   * Mutates position.x / position.z and returns whether a collision occurred.
   */
  resolveCircle(position, radius) {
    let hit = false;
    const limit = this.worldHalfSize - radius;
    if (position.x < -limit) {
      position.x = -limit;
      hit = true;
    } else if (position.x > limit) {
      position.x = limit;
      hit = true;
    }
    if (position.z < -limit) {
      position.z = -limit;
      hit = true;
    } else if (position.z > limit) {
      position.z = limit;
      hit = true;
    }

    for (const box of this.staticBoxes) {
      const closestX = Math.max(box.minX, Math.min(position.x, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(position.z, box.maxZ));
      const dx = position.x - closestX;
      const dz = position.z - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < radius * radius) {
        hit = true;
        const dist = Math.sqrt(distSq);
        if (dist > 1e-5) {
          const push = radius - dist;
          position.x += (dx / dist) * push;
          position.z += (dz / dist) * push;
        } else {
          // Inside box: push along shallowest axis
          const left = position.x - box.minX;
          const right = box.maxX - position.x;
          const top = position.z - box.minZ;
          const bottom = box.maxZ - position.z;
          const minPen = Math.min(left, right, top, bottom);
          if (minPen === left) position.x = box.minX - radius;
          else if (minPen === right) position.x = box.maxX + radius;
          else if (minPen === top) position.z = box.minZ - radius;
          else position.z = box.maxZ + radius;
        }
      }
    }

    return hit;
  }
}
