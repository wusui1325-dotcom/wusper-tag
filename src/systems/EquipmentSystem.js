import * as THREE from 'three';

export const EQUIPMENT_ITEMS = [
  {
    id: 'unarmed',
    slot: 1,
    label: '徒手',
    icon: '✊',
    angle: -90,
    desc: '徒手格鬥與互動動作',
    actionLabel: '揮拳',
  },
  {
    id: 'flashlight',
    slot: 2,
    label: '手電筒',
    icon: '🔦',
    angle: -18,
    desc: '高流明戰術手電筒，按下使用鍵開關真實 3D 照明光束',
    actionLabel: '開關照明',
  },
  {
    id: 'phone',
    slot: 3,
    label: '城市手機',
    icon: '📱',
    angle: 54,
    desc: '查看即時 GPS 座標或快速開啟舊金山地標傳送',
    actionLabel: '定位 / 傳送',
  },
  {
    id: 'wrench',
    slot: 4,
    label: '維修工具',
    icon: '🔧',
    angle: 126,
    desc: '即時修復並擺正附近車輛，解除卡死狀態',
    actionLabel: '修復車輛',
  },
  {
    id: 'keyfob',
    slot: 5,
    label: '車鑰匙',
    icon: '🔑',
    angle: 198,
    desc: '遠端雙閃車燈並召喚 Tesla Model 3 到目前道路旁',
    actionLabel: '召喚車輛',
  },
];

/**
 * Unified Equipment & Inventory System:
 * Syncs Desktop/Tablet bottom hotbar, Backpack modal, Mobile radial wheel,
 * keyboard shortcuts (1-5, Q), and real 3D world item actions.
 */
export class EquipmentSystem {
  constructor({ player, vehicles, world, events, scene, onOpenSettings }) {
    this.player = player;
    this.vehicles = vehicles;
    this.world = world;
    this.events = events;
    this.scene = scene;
    this.onOpenSettings = onOpenSettings;

    this.items = EQUIPMENT_ITEMS;
    this.activeIndex = 0;
    this.flashlightOn = false;
    this._toastTimer = null;

    this.hotbarEl = document.getElementById('equip-hotbar');
    this.backpackGridEl = document.getElementById('inventory-grid');
    this.backpackEquippedEl = document.getElementById('backpack-equipped');
    this.backpackDescEl = document.getElementById('backpack-desc');
    this.toastEl = document.getElementById('hud-toast');

    this._setupFlashlight();
    this._buildHotbar();
    this._buildBackpackGrid();
    this._bindKeyboard();
    this._bindEvents();
    this.selectIndex(0, true);
  }

  _setupFlashlight() {
    this._spot = new THREE.SpotLight(0xfff7e6, 0, 58, Math.PI / 5.5, 0.45, 1.35);
    this._spot.castShadow = false;
    this._spotTarget = new THREE.Object3D();
    this.scene.add(this._spot);
    this.scene.add(this._spotTarget);
    this._spot.target = this._spotTarget;
  }

  _buildHotbar() {
    if (!this.hotbarEl) return;
    this.hotbarEl.innerHTML = '';
    this._hotbarButtons = this.items.map((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hotbar-slot';
      btn.dataset.index = String(idx);
      btn.setAttribute('aria-label', `${item.slot} ${item.label}`);
      btn.innerHTML = `
        <span class="hotbar-key">${item.slot}</span>
        <span class="hotbar-icon">${item.icon}</span>
        <span class="hotbar-name">${item.label}</span>
        <span class="hotbar-badge" data-badge="${item.id}"></span>
      `;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.activeIndex === idx) {
          this.useActiveItem();
        } else {
          this.selectIndex(idx);
        }
      });
      this.hotbarEl.appendChild(btn);
      return btn;
    });
  }

  _buildBackpackGrid() {
    if (!this.backpackGridEl) return;
    this.backpackGridEl.innerHTML = '';
    this._backpackSlots = this.items.map((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'inv-slot is-filled';
      btn.innerHTML = `<span>${item.icon}</span><small>${item.label}</small>`;
      btn.addEventListener('click', () => {
        this.selectIndex(idx);
        this.showToast(`已裝備 ${item.icon} ${item.label}`);
      });
      this.backpackGridEl.appendChild(btn);
      return btn;
    });

    // Add 3 expandable empty slots for future framework items
    for (let i = 0; i < 3; i++) {
      const empty = document.createElement('div');
      empty.className = 'inv-slot';
      empty.innerHTML = '<span>—</span><small>擴充槽</small>';
      this.backpackGridEl.appendChild(empty);
    }
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.code >= 'Digit1' && e.code <= 'Digit5') {
        const idx = Number(e.code.slice(5)) - 1;
        this.selectIndex(idx);
      } else if (e.code === 'KeyQ') {
        this.selectIndex((this.activeIndex + 1) % this.items.length);
      }
    });
  }

  _bindEvents() {
    this.events.on('action:attack', () => {
      this.useActiveItem();
    });

    this.events.on('equipment:selectIndex', ({ index }) => {
      this.selectIndex(index);
    });
  }

  getActiveItem() {
    return this.items[this.activeIndex];
  }

  selectIndex(index, silent = false) {
    const safeIdx = ((index % this.items.length) + this.items.length) % this.items.length;
    this.activeIndex = safeIdx;
    const item = this.items[safeIdx];
    this.player.equippedSlot = item.id;

    this._hotbarButtons?.forEach((el, i) => {
      el.classList.toggle('is-active', i === safeIdx);
    });
    this._backpackSlots?.forEach((el, i) => {
      el.classList.toggle('is-equipped', i === safeIdx);
    });

    if (this.backpackEquippedEl) {
      this.backpackEquippedEl.textContent = `${item.icon} ${item.label}`;
    }
    if (this.backpackDescEl) {
      this.backpackDescEl.textContent = item.desc;
    }

    this.events.emit('equipment:changed', { slot: item, index: safeIdx });
    if (!silent) {
      this.showToast(`${item.icon} ${item.label}（${item.actionLabel}）`);
    }
  }

  useActiveItem() {
    const item = this.getActiveItem();
    if (!item) return;

    if (item.id === 'flashlight') {
      this.flashlightOn = !this.flashlightOn;
      this._spot.intensity = this.flashlightOn ? 95 : 0;
      const badge = this.hotbarEl?.querySelector('[data-badge="flashlight"]');
      if (badge) badge.textContent = this.flashlightOn ? 'ON' : '';
      this.showToast(this.flashlightOn ? '🔦 戰術手電筒：已開啟' : '🔦 戰術手電筒：已關閉');
      return;
    }

    if (item.id === 'keyfob') {
      const target = this.vehicles[0];
      if (!target) return;
      if (this.player.inVehicle) {
        this.showToast('🔑 您已在車內');
        return;
      }
      const fwdX = Math.sin(this.player.yaw);
      const fwdZ = Math.cos(this.player.yaw);
      target.position.set(
        this.player.position.x + fwdX * 5.2,
        0,
        this.player.position.z + fwdZ * 5.2
      );
      target.heading = this.player.yaw + Math.PI * 0.5;
      target.resetDynamics();
      target.flashLights(1.2);
      this.showToast('🔑 已召喚 Tesla Model 3 至您前方');
      return;
    }

    if (item.id === 'wrench') {
      let nearest = null;
      let bestDist = 14;
      for (const v of this.vehicles) {
        const d = v.position.distanceTo(this.player.position);
        if (d < bestDist) {
          bestDist = d;
          nearest = v;
        }
      }
      if (!nearest) {
        this.showToast('🔧 附近沒有可維修的車輛');
        return;
      }
      nearest.resetDynamics();
      nearest.position.y = 0;
      nearest.flashLights(0.8);
      this.showToast('🔧 已完成車輛檢修與姿態重置');
      return;
    }

    if (item.id === 'phone') {
      const st = this.world.getNearestStreetName(this.player.position.x, this.player.position.z);
      this.showToast(`📱 目前定位：${st}（開啟設定可快速傳送）`);
      if (this.onOpenSettings) this.onOpenSettings();
      return;
    }
  }

  showToast(message) {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    this.toastEl.classList.add('is-visible');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
      this.toastEl.classList.add('hidden');
    }, 2400);
  }

  update(_dt) {
    if (!this.flashlightOn) return;
    const src = this.player.inVehicle || this.player;
    const yaw = this.player.inVehicle ? this.player.inVehicle.heading : this.player.yaw;
    const height = this.player.inVehicle ? 1.05 : 1.45;
    this._spot.position.set(src.position.x, src.position.y + height, src.position.z);
    this._spotTarget.position.set(
      src.position.x + Math.sin(yaw) * 18,
      src.position.y + 0.35,
      src.position.z + Math.cos(yaw) * 18
    );
  }
}
