import * as THREE from 'three';

/**
 * 1:1 GPS-Anchored Iconic San Francisco Architectural Landmarks:
 * - Salesforce Tower (326 m, 37.7897, -122.3969)
 * - Transamerica Pyramid (260 m, 37.7952, -122.4028)
 * - Ferry Building Clock Tower (75 m, 37.7955, -122.3937)
 * - Golden Gate Bridge Art-Deco Towers & Suspension Cables (227 m, 37.8078, -122.4750)
 */
export function buildSfLandmarks(root, latLonToWorld, textures) {
  const group = new THREE.Group();
  group.name = 'SfIconicLandmarks';

  const glassPBR = textures.getFacadePBR('skyscraper');
  const stonePBR = textures.getFacadePBR('beauxArts');

  // 1. Transamerica Pyramid (37.7952, -122.4028 — 260m tall)
  {
    const p = latLonToWorld(37.7952, -122.4028);
    const pyrGroup = new THREE.Group();
    pyrGroup.position.set(p.x, 0, p.z);

    const concreteMat = new THREE.MeshStandardMaterial({
      map: stonePBR.map,
      normalMap: stonePBR.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: stonePBR.roughnessMap,
      color: 0xe6e2da,
      roughness: 0.62,
      metalness: 0.1,
    });
    const spireMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      roughness: 0.25,
      metalness: 0.75,
    });

    // 4-sided tapered pyramid shaft (base ~46m, top ~5m, height 212m)
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 31, 212, 4, 1), concreteMat);
    shaft.rotation.y = Math.PI / 4;
    shaft.position.y = 106;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pyrGroup.add(shaft);

    // Signature east & west elevator/stair wings
    const wingGeo = new THREE.BoxGeometry(8.5, 132, 12.5);
    const wingL = new THREE.Mesh(wingGeo, concreteMat);
    wingL.position.set(-14.5, 92, 0);
    wingL.castShadow = true;
    const wingR = new THREE.Mesh(wingGeo, concreteMat);
    wingR.position.set(14.5, 92, 0);
    wingR.castShadow = true;
    pyrGroup.add(wingL, wingR);

    // 48m aluminum louver crown spire (total 260m)
    const crown = new THREE.Mesh(new THREE.ConeGeometry(4.4, 48, 4), spireMat);
    crown.rotation.y = Math.PI / 4;
    crown.position.y = 212 + 24;
    crown.castShadow = true;
    pyrGroup.add(crown);

    group.add(pyrGroup);
  }

  // 2. Salesforce Tower (37.7897, -122.3969 — 326m tall curved obelisk)
  {
    const p = latLonToWorld(37.7897, -122.3969);
    const sfGroup = new THREE.Group();
    sfGroup.position.set(p.x, 0, p.z);

    const towerMat = new THREE.MeshStandardMaterial({
      map: glassPBR.map,
      normalMap: glassPBR.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      envMapIntensity: 1.6,
      roughnessMap: glassPBR.roughnessMap,
      color: 0xcce0f5,
      roughness: 0.24,
      metalness: 0.62,
    });
    const crownLedMat = new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.5,
    });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(16, 23, 290, 24), towerMat);
    body.position.y = 145;
    body.castShadow = true;
    body.receiveShadow = true;
    sfGroup.add(body);

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(11, 16, 36, 24), crownLedMat);
    crown.position.y = 290 + 18;
    sfGroup.add(crown);

    group.add(sfGroup);
  }

  // 3. Ferry Building Clock Tower (37.7955, -122.3937 — 75m tall Market St terminus)
  {
    const p = latLonToWorld(37.7955, -122.3937);
    const fbGroup = new THREE.Group();
    fbGroup.position.set(p.x, 0, p.z);
    fbGroup.rotation.y = -0.68; // Align with Embarcadero

    const sandstoneMat = new THREE.MeshStandardMaterial({
      map: stonePBR.map,
      normalMap: stonePBR.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      color: 0xd8cfc0,
      roughness: 0.78,
    });
    const clockFaceMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xfef3c7,
      emissiveIntensity: 0.55,
      roughness: 0.4,
    });

    const hall = new THREE.Mesh(new THREE.BoxGeometry(190, 18, 28), sandstoneMat);
    hall.position.y = 9;
    hall.castShadow = true;
    hall.receiveShadow = true;
    fbGroup.add(hall);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(11.5, 62, 11.5), sandstoneMat);
    tower.position.y = 31;
    tower.castShadow = true;
    fbGroup.add(tower);

    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.5, 13, 8), sandstoneMat);
    lantern.position.y = 62 + 6.5;
    fbGroup.add(lantern);

    // 4 iconic illuminated clock faces
    const dialGeo = new THREE.CylinderGeometry(3.4, 3.4, 0.3, 20);
    for (const [dx, dz, rx, rz] of [
      [0, 5.85, Math.PI / 2, 0],
      [0, -5.85, Math.PI / 2, 0],
      [5.85, 0, 0, Math.PI / 2],
      [-5.85, 0, 0, Math.PI / 2],
    ]) {
      const dial = new THREE.Mesh(dialGeo, clockFaceMat);
      dial.position.set(dx, 46, dz);
      dial.rotation.set(rx, 0, rz);
      fbGroup.add(dial);
    }

    group.add(fbGroup);
  }

  // 4. Golden Gate Bridge Art-Deco Towers (International Orange #C0362C, 227m tall)
  {
    const south = latLonToWorld(37.8132, -122.4778);
    const north = latLonToWorld(37.8247, -122.4791);
    const orangeMat = new THREE.MeshStandardMaterial({
      color: 0xc0362c,
      roughness: 0.48,
      metalness: 0.38,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x3b424c,
      roughness: 0.85,
    });

    const buildTower = (pos) => {
      const tg = new THREE.Group();
      tg.position.set(pos.x, 0, pos.z);
      for (const sx of [-13.5, 13.5]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(5.5, 227, 8.5), orangeMat);
        leg.position.set(sx, 113.5, 0);
        leg.castShadow = true;
        tg.add(leg);
      }
      for (const sy of [67, 115, 155, 192, 222]) {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(30, 6.2, 6.2), orangeMat);
        strut.position.set(0, sy, 0);
        tg.add(strut);
      }
      group.add(tg);
    };

    buildTower(south);
    buildTower(north);

    // Bridge road deck span between towers
    const dx = north.x - south.x;
    const dz = north.z - south.z;
    const spanLen = Math.hypot(dx, dz);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(27, 4.5, spanLen + 600), deckMat);
    deck.position.set((south.x + north.x) * 0.5, 67, (south.z + north.z) * 0.5);
    deck.rotation.y = Math.atan2(dx, dz);
    group.add(deck);
  }

  root.add(group);
  return group;
}
