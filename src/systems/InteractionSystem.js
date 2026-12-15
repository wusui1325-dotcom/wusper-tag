/**
 * InteractionSystem manages Character <-> Vehicle proximity checks and
 * ON_FOOT <-> DRIVING state transitions.
 */
export class InteractionSystem {
  constructor(player, vehicles, events) {
    this.player = player;
    this.vehicles = vehicles;
    this.events = events;
    this.nearbyVehicle = null;
  }

  getActiveTarget() {
    return this.player.inVehicle ?? this.player;
  }

  getMode() {
    return this.player.inVehicle ? 'DRIVING' : 'ON_FOOT';
  }

  update(input) {
    const interactPressed = input.wasPressed('KeyF') || input.wasPressed('KeyE');

    if (this.player.inVehicle) {
      this.nearbyVehicle = null;
      if (interactPressed) {
        this._exitVehicle();
      }
      return;
    }

    // Find closest vehicle within interaction radius
    let closest = null;
    let bestDist = Infinity;
    for (const v of this.vehicles) {
      const dist = this.player.position.distanceTo(v.position);
      if (dist <= v.interactRadius && dist < bestDist) {
        bestDist = dist;
        closest = v;
      }
    }
    this.nearbyVehicle = closest;

    if (interactPressed && this.nearbyVehicle) {
      this._enterVehicle(this.nearbyVehicle);
    }
  }

  _enterVehicle(vehicle) {
    this.player.inVehicle = vehicle;
    this.player.setVisible(false);
    vehicle.driver = this.player;
    this.events.emit('mode:changed', { mode: 'DRIVING', vehicle });
  }

  _exitVehicle() {
    const vehicle = this.player.inVehicle;
    if (!vehicle) return;
    const exitPos = vehicle.getExitWorldPosition();
    vehicle.driver = null;
    this.player.inVehicle = null;
    this.player.position.set(exitPos.x, 0, exitPos.z);
    this.player.velocity.set(0, 0, 0);
    this.player.setVisible(true);
    this.events.emit('mode:changed', { mode: 'ON_FOOT', vehicle: null });
  }
}
