import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export const CRAFTS = [
  { id: 'vesper', name: 'Vesper', klass: 'Interceptor' },
  { id: 'prism', name: 'Prism', klass: 'Construct' },
  { id: 'aurora', name: 'Aurora', klass: 'Survey disc' },
];

const HOME = new THREE.Vector3(0, 1.32, 0);

function damp(current, target, lambda, dt) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function deadzone(v, zone) {
  if (Math.abs(v) < zone) return 0;
  return v - Math.sign(v) * zone;
}

function soften(v) {
  const a = Math.min(1, Math.abs(v));
  return Math.sign(v) * a * a;
}

function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 8, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function spriteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function hullMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x1a2330,
    metalness: 0.9,
    roughness: 0.32,
  });
}

function trimMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0xc9d4e2,
    metalness: 0.78,
    roughness: 0.22,
  });
}

function darkMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x0c1118,
    metalness: 0.55,
    roughness: 0.48,
  });
}

function glowMaterial(color = 0x3ee0c5, intensity = 2.4) {
  return new THREE.MeshStandardMaterial({
    color: 0x062821,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.35,
    metalness: 0.15,
  });
}

function glassMaterial() {
  return new THREE.MeshStandardMaterial({
    color: 0x163840,
    emissive: 0x1c555c,
    emissiveIntensity: 0.55,
    metalness: 0.08,
    roughness: 0.06,
    transparent: true,
    opacity: 0.78,
  });
}

function flameMaterial() {
  return new THREE.MeshBasicMaterial({
    color: 0xbffff6,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
}

function makeWingGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0.32, 0.95);
  shape.lineTo(2.25, -0.05);
  shape.lineTo(1.95, -0.42);
  shape.lineTo(0.72, -0.85);
  shape.lineTo(0.28, -0.2);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.025);
  geo.rotateX(Math.PI / 2);
  return geo;
}

function makeVesper() {
  const root = new THREE.Group();
  const hullMat = hullMaterial();
  const trimMat = trimMaterial();
  const darkMat = darkMaterial();
  const glowMat = glowMaterial();
  const glassMat = glassMaterial();
  const flameMat = flameMaterial();

  const profile = [
    [0.0, 2.45],
    [0.04, 2.25],
    [0.14, 1.9],
    [0.26, 1.45],
    [0.4, 0.9],
    [0.5, 0.25],
    [0.48, -0.35],
    [0.4, -0.95],
    [0.34, -1.5],
    [0.28, -1.95],
    [0.14, -2.25],
    [0.0, -2.42],
  ].map(([r, y]) => new THREE.Vector2(r, y));

  const hullPivot = new THREE.Group();
  hullPivot.rotation.x = Math.PI / 2;
  const hull = new THREE.Mesh(new THREE.LatheGeometry(profile, 32), hullMat);
  hullPivot.add(hull);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.03, 8, 28), trimMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.15;
  hullPivot.add(collar);
  root.add(hullPivot);

  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.32, 28, 18), glassMat);
  cockpit.scale.set(0.86, 0.62, 1.25);
  cockpit.position.set(0, 0.36, 0.72);
  root.add(cockpit);

  const canopyFrame = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.018, 8, 24), trimMat);
  canopyFrame.scale.set(0.9, 0.62, 1.15);
  canopyFrame.position.set(0, 0.4, 0.78);
  canopyFrame.rotation.x = Math.PI / 2.4;
  root.add(canopyFrame);

  const wingGeo = makeWingGeometry();
  const wingMat = hullMat.clone();
  wingMat.side = THREE.DoubleSide;
  const wingL = new THREE.Mesh(wingGeo, wingMat);
  wingL.position.set(0, -0.02, -0.05);
  const wingR = new THREE.Mesh(wingGeo.clone().scale(-1, 1, 1), wingMat);
  wingR.geometry.computeVertexNormals();
  wingR.position.set(0, -0.02, -0.05);
  root.add(wingL, wingR);

  const canardGeo = new THREE.BoxGeometry(0.62, 0.035, 0.2);
  const canardL = new THREE.Mesh(canardGeo, trimMat);
  canardL.position.set(0.48, 0.05, 1.2);
  canardL.rotation.y = -0.45;
  const canardR = canardL.clone();
  canardR.position.x = -0.48;
  canardR.rotation.y = 0.45;
  root.add(canardL, canardR);

  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.95, 0.12);
  finShape.lineTo(0.42, 0.78);
  finShape.lineTo(-0.05, 0.18);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.045, bevelEnabled: false });
  finGeo.translate(0, 0, -0.022);
  finGeo.rotateY(-Math.PI / 2);
  const fin = new THREE.Mesh(finGeo, hullMat);
  fin.position.set(0, 0.18, -1.25);
  root.add(fin);

  const flames = [];
  const lights = [];
  [-0.42, 0.42].forEach((x) => {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.95, 18), darkMat);
    nacelle.rotation.x = -Math.PI / 2;
    nacelle.position.set(x, -0.06, -1.55);
    const nozzle = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.028, 8, 18), trimMat);
    nozzle.position.set(x, -0.06, -2.02);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.55, 16), flameMat);
    flame.rotation.x = -Math.PI / 2;
    flame.position.set(x, -0.06, -2.28);
    const light = new THREE.PointLight(0x7ef6e6, 6, 4.5, 2);
    light.position.set(x, -0.06, -2.15);
    root.add(nacelle, nozzle, flame, light);
    flames.push(flame);
    lights.push(light);
  });

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.02, 2.5), glowMat);
  stripe.position.set(0, 0.5, 0.05);
  root.add(stripe);

  const port = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 12, 12),
    glowMaterial(0xff3355, 3)
  );
  port.position.set(-2.2, 0.02, -0.15);
  const starboard = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 12, 12),
    glowMaterial(0x37f08a, 3)
  );
  starboard.position.set(2.05, 0.02, -0.28);
  root.add(port, starboard);

  root.userData.tick = (t, throttle) => {
    const flicker = 0.75 + throttle * 0.8 + Math.sin(t * 22) * 0.08;
    flames.forEach((flame, i) => {
      const s = Math.max(0.35, flicker + Math.sin(t * 17 + i) * 0.1);
      flame.scale.set(1, s, 1);
    });
    lights.forEach((light) => {
      light.intensity = 4 + throttle * 10 + Math.sin(t * 20) * 0.6;
    });
    const blink = 0.35 + Math.max(0, Math.sin(t * 3.2)) * 2.4;
    port.material.emissiveIntensity = blink;
    starboard.material.emissiveIntensity = 0.35 + Math.max(0, Math.sin(t * 3.2 + 1.4)) * 2.4;
  };

  return root;
}

function makePrism() {
  const root = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.78, 0),
    new THREE.MeshStandardMaterial({
      color: 0x102028,
      emissive: 0x3ee0c5,
      emissiveIntensity: 0.85,
      metalness: 0.25,
      roughness: 0.18,
      flatShading: true,
    })
  );
  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(1.2, 1),
    new THREE.MeshBasicMaterial({
      color: 0x9af3e4,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
    })
  );
  const rings = new THREE.Group();
  for (let i = 0; i < 3; i += 1) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.62 + i * 0.12, 0.012, 8, 96),
      new THREE.MeshBasicMaterial({ color: i === 1 ? 0xe6b15a : 0x3ee0c5 })
    );
    ring.rotation.x = 0.4 + i * 0.55;
    ring.rotation.y = i * 0.35;
    rings.add(ring);
  }
  const shards = [];
  for (let i = 0; i < 4; i += 1) {
    const shard = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshStandardMaterial({
        color: 0xe9fff8,
        emissive: 0x3ee0c5,
        emissiveIntensity: 1.8,
        flatShading: true,
      })
    );
    root.add(shard);
    shards.push(shard);
  }
  const light = new THREE.PointLight(0x3ee0c5, 14, 8, 2);
  root.add(core, shell, rings, light);
  root.userData.tick = (t) => {
    shell.rotation.y = t * 0.18;
    shell.rotation.x = Math.sin(t * 0.3) * 0.2;
    rings.rotation.y = t * 0.1;
    rings.rotation.z = t * 0.05;
    core.rotation.y = -t * 0.12;
    shards.forEach((shard, i) => {
      const a = t * (0.45 + i * 0.08) + i * 1.6;
      const radius = 1.75 + (i % 2) * 0.25;
      shard.position.set(Math.cos(a) * radius, Math.sin(a * 1.4) * 0.42, Math.sin(a) * radius);
      shard.rotation.y = a * 2;
    });
  };
  return root;
}

function makeAurora() {
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1.28, 36, 24), hullMaterial());
  body.scale.y = 0.28;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.42, 28, 16), glassMaterial());
  dome.position.y = 0.28;
  dome.scale.set(1, 0.72, 1);
  const equator = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.05, 12, 80), trimMaterial());
  equator.rotation.x = Math.PI / 2;
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(2.05, 0.014, 8, 96),
    new THREE.MeshBasicMaterial({ color: 0x3ee0c5 })
  );
  halo.rotation.x = Math.PI / 2;
  const under = new THREE.PointLight(0x7eb6ff, 8, 7, 2);
  under.position.y = -0.4;
  root.add(body, dome, equator, halo, under);

  const flames = [];
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.16, 14), darkMaterial());
    pod.position.set(Math.cos(a) * 0.78, -0.2, Math.sin(a) * 0.78);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.32, 12), flameMaterial());
    flame.rotation.x = Math.PI;
    flame.position.set(pod.position.x, -0.42, pod.position.z);
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 10, 10),
      glowMaterial(i % 2 ? 0xe6b15a : 0x3ee0c5, 2.2)
    );
    lamp.position.set(Math.cos(a) * 1.72, 0.02, Math.sin(a) * 1.72);
    root.add(pod, flame, lamp);
    flames.push(flame);
  }

  root.userData.tick = (t, throttle) => {
    halo.rotation.z = t * 0.35;
    equator.rotation.z = -t * 0.08;
    flames.forEach((flame, i) => {
      const s = 0.65 + throttle * 0.9 + Math.sin(t * 16 + i) * 0.12;
      flame.scale.y = Math.max(0.3, s);
    });
  };
  return root;
}

function paintTexture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function stripeTexture(colors) {
  return paintTexture(256, (g, s) => {
    const row = s / colors.length;
    colors.forEach((color, i) => {
      g.fillStyle = color;
      g.fillRect(0, Math.floor(i * row), s, Math.ceil(row) + 1);
    });
    g.globalAlpha = 0.18;
    for (let n = 0; n < 24; n += 1) {
      g.fillStyle = n % 2 ? '#ffffff' : '#1a120c';
      const y = Math.random() * s;
      g.fillRect(Math.random() * s, y, 40 + Math.random() * 120, 1 + Math.random() * 3);
    }
  });
}

function oceanTexture() {
  return paintTexture(512, (g, s) => {
    g.fillStyle = '#12325c';
    g.fillRect(0, 0, s, s);
    const blobs = [
      ['#1c6e86', 9, 70],
      ['#237a5a', 7, 48],
      ['#d7fff1', 2, 18],
    ];
    blobs.forEach(([color, count, radius]) => {
      g.fillStyle = color;
      for (let i = 0; i < count; i += 1) {
        g.beginPath();
        g.ellipse(
          Math.random() * s,
          s * 0.2 + Math.random() * s * 0.6,
          radius * (0.6 + Math.random()),
          radius * (0.35 + Math.random() * 0.4),
          Math.random() * Math.PI,
          0,
          Math.PI * 2
        );
        g.fill();
      }
    });
    g.fillStyle = '#e7fbff';
    g.fillRect(0, 0, s, 26);
    g.fillRect(0, s - 26, s, 26);
  });
}

function cityTexture() {
  return paintTexture(512, (g, s) => {
    g.fillStyle = '#090c12';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i += 1) {
      const x = Math.random() * s;
      const y = s * 0.16 + Math.random() * s * 0.68;
      const bright = Math.random() > 0.82;
      g.globalAlpha = 0.45 + Math.random() * 0.55;
      g.fillStyle = bright ? '#fff1c2' : '#ffb15a';
      const w = bright ? 2 : 1;
      g.fillRect(x, y, w, w);
    }
    g.globalAlpha = 1;
  });
}

function rustTexture() {
  return paintTexture(512, (g, s) => {
    g.fillStyle = '#8a3d22';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 16; i += 1) {
      g.fillStyle = i % 2 ? '#c4683a' : '#5c2414';
      g.beginPath();
      g.ellipse(Math.random() * s, Math.random() * s, 30 + Math.random() * 80, 16 + Math.random() * 36, Math.random() * 2, 0, Math.PI * 2);
      g.fill();
    }
  });
}

function iceTexture() {
  return paintTexture(512, (g, s) => {
    g.fillStyle = '#d5e6f2';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(90, 140, 170, 0.45)';
    g.lineWidth = 2;
    for (let i = 0; i < 18; i += 1) {
      g.beginPath();
      g.moveTo(Math.random() * s, Math.random() * s);
      g.lineTo(Math.random() * s, Math.random() * s);
      g.stroke();
    }
    g.fillStyle = '#f7fbff';
    g.fillRect(0, 0, s, 34);
    g.fillRect(0, s - 34, s, 34);
  });
}

function craterTexture() {
  return paintTexture(512, (g, s) => {
    g.fillStyle = '#9aa3b0';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 46; i += 1) {
      const x = Math.random() * s;
      const y = Math.random() * s;
      const r = 3 + Math.random() * 14;
      g.fillStyle = 'rgba(62, 68, 78, 0.55)';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = 'rgba(214, 220, 228, 0.45)';
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.stroke();
    }
  });
}

function ringTexture(rgba) {
  return paintTexture(128, (g, s) => {
    for (let y = 0; y < s; y += 1) {
      const band = 0.15 + 0.85 * Math.abs(Math.sin(y * 0.45));
      g.fillStyle = rgba.replace('ALPHA', band.toFixed(3));
      g.fillRect(0, y, s, 1);
    }
  });
}

function makeGlow(map, color, size, opacity) {
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map,
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  sprite.scale.set(size, size, 1);
  return sprite;
}

function makeSpaceField() {
  const space = new THREE.Group();
  space.visible = false;
  const spaceSpan = 86;
  const spaceCount = 1500;
  const spacePositions = new Float32Array(spaceCount * 3);
  const spaceColors = new Float32Array(spaceCount * 3);
  for (let i = 0; i < spaceCount; i += 1) {
    const band = i % 5 === 0;
    spacePositions[i * 3] = (Math.random() * 2 - 1) * spaceSpan;
    spacePositions[i * 3 + 1] = (Math.random() * 2 - 1) * spaceSpan * (band ? 0.16 : 1);
    spacePositions[i * 3 + 2] = (Math.random() * 2 - 1) * spaceSpan;
    const tint = Math.random();
    if (tint > 0.94) {
      spaceColors[i * 3] = 1;
      spaceColors[i * 3 + 1] = 0.78;
      spaceColors[i * 3 + 2] = 0.48;
    } else if (tint > 0.88) {
      spaceColors[i * 3] = 0.55;
      spaceColors[i * 3 + 1] = 0.74;
      spaceColors[i * 3 + 2] = 1;
    } else if (tint > 0.84) {
      spaceColors[i * 3] = 1;
      spaceColors[i * 3 + 1] = 0.55;
      spaceColors[i * 3 + 2] = 0.75;
    } else {
      spaceColors[i * 3] = 0.9;
      spaceColors[i * 3 + 1] = 0.96;
      spaceColors[i * 3 + 2] = 0.98;
    }
  }
  const spaceGeo = new THREE.BufferGeometry();
  spaceGeo.setAttribute('position', new THREE.BufferAttribute(spacePositions, 3));
  spaceGeo.setAttribute('color', new THREE.BufferAttribute(spaceColors, 3));
  const glowMap = spriteTexture();
  space.add(new THREE.Points(
    spaceGeo,
    new THREE.PointsMaterial({
      map: glowMap,
      size: 0.55,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.95,
    })
  ));

  const spaceBodies = [];
  const place = (object, x, y, z, clearance) => {
    object.position.set(x, y, z);
    object.userData.clearance = clearance;
    space.add(object);
    spaceBodies.push(object);
    return object;
  };

  const sun = new THREE.Group();
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(4.4, 32, 24),
    new THREE.MeshBasicMaterial({ color: 0xfff3c9 })
  );
  sun.add(sunMesh);
  sun.add(makeGlow(glowMap, 0xffb15a, 18, 0.75));
  sun.add(makeGlow(glowMap, 0xfff8e4, 8, 0.9));
  sun.add(new THREE.PointLight(0xffc27a, 2400, 170, 2));
  sun.userData.spinner = sunMesh;
  sun.userData.spin = 0.08;
  place(sun, 46, 14, 30, 32);

  const violet = new THREE.Group();
  const violetMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.3, 28, 20),
    new THREE.MeshBasicMaterial({ color: 0xf2d4ff })
  );
  violet.add(violetMesh);
  violet.add(makeGlow(glowMap, 0xc48bff, 14, 0.7));
  violet.add(makeGlow(glowMap, 0xfff0ff, 6, 0.9));
  violet.add(new THREE.PointLight(0xb48cff, 1400, 130, 2));
  violet.userData.spinner = violetMesh;
  violet.userData.spin = 0.12;
  place(violet, -38, -18, -44, 24);

  const giant = new THREE.Group();
  const giantMesh = new THREE.Mesh(
    new THREE.SphereGeometry(11, 40, 28),
    new THREE.MeshStandardMaterial({
      map: stripeTexture(['#e6b15a', '#f3e2b0', '#c4783a', '#f7f1df', '#a85a32', '#e8c98a']),
      roughness: 0.82,
      metalness: 0.04,
    })
  );
  giant.add(giantMesh);
  giant.add(new THREE.Mesh(
    new THREE.SphereGeometry(11.7, 32, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffc48a,
      transparent: true,
      opacity: 0.16,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  ));
  const giantRing = new THREE.Mesh(
    new THREE.RingGeometry(14.5, 20.5, 96),
    new THREE.MeshBasicMaterial({
      map: ringTexture('rgba(255, 226, 186, ALPHA)'),
      color: 0xffe2c2,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );
  giantRing.rotation.x = Math.PI / 2.35;
  giantRing.rotation.z = 0.4;
  giant.add(giantRing);
  const giantMoon = new THREE.Mesh(
    new THREE.SphereGeometry(1.7, 20, 16),
    new THREE.MeshStandardMaterial({ color: 0xc9c2b4, roughness: 0.9 })
  );
  giant.add(giantMoon);
  giant.userData.spinner = giantMesh;
  giant.userData.spin = 0.18;
  giant.userData.moon = giantMoon;
  giant.userData.orbit = 0.6;
  giant.userData.orbitSpeed = 0.28;
  giant.userData.orbitRadius = 24;
  place(giant, 8, 4, 58, 26);

  const ocean = new THREE.Group();
  const oceanMesh = new THREE.Mesh(
    new THREE.SphereGeometry(6.4, 36, 26),
    new THREE.MeshStandardMaterial({
      map: oceanTexture(),
      roughness: 0.38,
      metalness: 0.18,
      emissive: 0x0c3a44,
      emissiveIntensity: 0.25,
    })
  );
  ocean.add(oceanMesh);
  ocean.add(new THREE.Mesh(
    new THREE.SphereGeometry(6.85, 28, 20),
    new THREE.MeshBasicMaterial({
      color: 0x7ee7ff,
      transparent: true,
      opacity: 0.2,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  ));
  const oceanMoon = new THREE.Mesh(
    new THREE.SphereGeometry(1.15, 18, 14),
    new THREE.MeshStandardMaterial({ map: craterTexture(), roughness: 1, color: 0xd5d8e0 })
  );
  ocean.add(oceanMoon);
  ocean.userData.spinner = oceanMesh;
  ocean.userData.spin = 0.22;
  ocean.userData.moon = oceanMoon;
  ocean.userData.orbit = 2.2;
  ocean.userData.orbitSpeed = 0.45;
  ocean.userData.orbitRadius = 11;
  place(ocean, -34, -8, 36, 18);

  const night = new THREE.Group();
  const nightMesh = new THREE.Mesh(
    new THREE.SphereGeometry(5.4, 36, 26),
    new THREE.MeshStandardMaterial({
      color: 0x141820,
      emissive: 0xffd7a0,
      emissiveMap: cityTexture(),
      emissiveIntensity: 1.35,
      roughness: 1,
      metalness: 0,
    })
  );
  night.add(nightMesh);
  night.add(new THREE.Mesh(
    new THREE.SphereGeometry(5.75, 28, 20),
    new THREE.MeshBasicMaterial({
      color: 0x8eb7ff,
      transparent: true,
      opacity: 0.14,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  ));
  night.userData.spinner = nightMesh;
  night.userData.spin = 0.16;
  place(night, -18, 18, 64, 16);

  const rust = new THREE.Mesh(
    new THREE.SphereGeometry(4.6, 32, 24),
    new THREE.MeshStandardMaterial({
      map: rustTexture(),
      roughness: 0.9,
      metalness: 0.05,
    })
  );
  rust.userData.spinner = rust;
  rust.userData.spin = 0.1;
  place(rust, 22, -26, 18, 14);

  const ice = new THREE.Group();
  const iceMesh = new THREE.Mesh(
    new THREE.SphereGeometry(3.8, 32, 22),
    new THREE.MeshStandardMaterial({
      map: iceTexture(),
      roughness: 0.42,
      metalness: 0.08,
      emissive: 0x9fd0e6,
      emissiveIntensity: 0.12,
    })
  );
  ice.add(iceMesh);
  const iceRing = new THREE.Mesh(
    new THREE.RingGeometry(5.2, 7.4, 80),
    new THREE.MeshBasicMaterial({
      map: ringTexture('rgba(214, 236, 255, ALPHA)'),
      color: 0xe7f6ff,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    })
  );
  iceRing.rotation.x = Math.PI / 2.8;
  ice.add(iceRing);
  ice.userData.spinner = iceMesh;
  ice.userData.spin = 0.24;
  place(ice, -52, 12, -16, 14);

  const ash = new THREE.Mesh(
    new THREE.SphereGeometry(2.5, 28, 20),
    new THREE.MeshStandardMaterial({
      map: craterTexture(),
      color: 0xc5cad3,
      roughness: 1,
    })
  );
  ash.userData.spinner = ash;
  ash.userData.spin = 0.14;
  place(ash, 14, -12, 44, 10);

  [
    [0x3ee0c5, 32, 0.2, 20, 30, -40],
    [0xff6fa8, 28, 0.16, -48, -6, 24],
    [0x7ea2ff, 36, 0.18, 10, -36, -28],
    [0xe6b15a, 26, 0.18, -16, 34, 18],
    [0xc9a0ff, 30, 0.16, 40, 8, -36],
  ].forEach(([color, size, opacity, x, y, z]) => {
    place(makeGlow(glowMap, color, size, opacity), x, y, z, size * 0.7 + 16);
  });

  for (let i = 0; i < 14; i += 1) {
    const angle = (i / 14) * Math.PI * 2;
    const dist = 30 + (i % 4) * 12;
    const color = [0xfff4d2, 0xb9d6ff, 0xffb7d8, 0xffe0a8][i % 4];
    place(
      makeGlow(glowMap, color, 2.2 + (i % 3), 0.85),
      Math.cos(angle) * dist,
      ((i % 5) - 2) * 8,
      Math.sin(angle) * dist,
      8
    );
  }

  return { space, spacePositions, spaceSpan, spaceBodies };
}

function makeEnvironment(scene) {
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(34, 72),
    new THREE.MeshStandardMaterial({ color: 0x07090e, roughness: 1, metalness: 0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0;
  scene.add(floor);

  const grid = new THREE.Mesh(
    new THREE.PlaneGeometry(70, 70, 1, 1),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#3ee0c5') },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vPos = world.xyz;
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        varying vec3 vPos;
        uniform float uTime;
        uniform vec3 uColor;
        void main() {
          vec2 p = vPos.xz;
          float dist = length(p);
          vec2 g1 = abs(fract(p * 0.5) - 0.5) / fwidth(p * 0.5);
          vec2 g2 = abs(fract(p * 0.1) - 0.5) / fwidth(p * 0.1);
          float fine = 1.0 - min(min(g1.x, g1.y), 1.0);
          float major = 1.0 - min(min(g2.x, g2.y), 1.0);
          float fade = smoothstep(30.0, 7.0, dist);
          float pulse = smoothstep(1.15, 0.0, abs(dist - mod(uTime * 2.6, 28.0)));
          float glow = fine * 0.45 + major * 0.9 + pulse * 0.55;
          gl_FragColor = vec4(uColor * (0.25 + glow), clamp(glow, 0.0, 1.0) * fade);
        }
      `,
    })
  );
  grid.rotation.x = -Math.PI / 2;
  grid.position.y = 0.02;
  scene.add(grid);

  const horizon = new THREE.Mesh(
    new THREE.RingGeometry(16.5, 16.58, 128),
    new THREE.MeshBasicMaterial({
      color: 0x3ee0c5,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    })
  );
  horizon.rotation.x = -Math.PI / 2;
  horizon.position.y = 0.03;
  scene.add(horizon);

  const field = makeSpaceField();
  const { space, spacePositions, spaceSpan, spaceBodies } = field;
  scene.add(space);

  const shell = new THREE.Mesh(
    new THREE.IcosahedronGeometry(12, 1),
    new THREE.MeshBasicMaterial({
      color: 0x1c3c44,
      wireframe: true,
      transparent: true,
      opacity: 0.22,
    })
  );
  scene.add(shell);

  const starGeo = new THREE.BufferGeometry();
  const count = 420;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const r = 8 + Math.random() * 22;
    const a = Math.random() * Math.PI * 2;
    const y = Math.random() * 10 + 0.4;
    positions[i * 3] = Math.cos(a) * r;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(a) * r * (0.55 + Math.random());
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const stars = new THREE.Points(
    starGeo,
    new THREE.PointsMaterial({
      map: spriteTexture(),
      color: 0xd7fff6,
      size: 0.08,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      opacity: 0.85,
    })
  );
  scene.add(stars);

  const floaters = [];
  const geometries = [
    new THREE.OctahedronGeometry(0.16),
    new THREE.BoxGeometry(0.18, 0.18, 0.18),
    new THREE.TetrahedronGeometry(0.18),
    new THREE.TorusGeometry(0.14, 0.028, 8, 18),
  ];
  for (let i = 0; i < 7; i += 1) {
    const mesh = new THREE.Mesh(
      geometries[i % geometries.length],
      new THREE.MeshStandardMaterial({
        color: i % 2 ? 0xd5deea : 0x152028,
        emissive: i % 3 === 0 ? 0x3ee0c5 : 0x000000,
        emissiveIntensity: 0.7,
        metalness: 0.8,
        roughness: 0.28,
        flatShading: true,
      })
    );
    scene.add(mesh);
    floaters.push({
      mesh,
      radius: 3.3 + i * 0.55,
      speed: 0.12 + i * 0.025,
      phase: i * 1.15,
      y: 0.9 + (i % 4) * 0.38,
    });
  }

  for (let i = 0; i < 5; i += 1) {
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.08, 7, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: i % 2 ? 0x7eb6ff : 0x3ee0c5,
        transparent: true,
        opacity: 0.07,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const a = (i / 5) * Math.PI * 2;
    beam.position.set(Math.cos(a) * 11, 3.2, Math.sin(a) * 11);
    scene.add(beam);
    floaters.push({ mesh: beam, beam: true, phase: i });
  }

  return {
    grid,
    horizon,
    shell,
    stars,
    floaters,
    space,
    spacePositions,
    spaceSpan,
    spaceBodies,
  };
}

export function mountScene(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080c);
  scene.fog = new THREE.FogExp2(0x07080c, 0.038);
  scene.environmentIntensity = 0.85;

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.16).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 80);
  camera.position.set(4.6, 2.35, 6.6);

  scene.add(new THREE.HemisphereLight(0xb9d0dc, 0x07080c, 0.45));
  const key = new THREE.DirectionalLight(0xf4fbff, 2.6);
  key.position.set(5, 8, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xff4f9a, 1.15);
  rim.position.set(-6, 3, -4);
  scene.add(rim);
  const fill = new THREE.DirectionalLight(0x8eb7ff, 0.55);
  fill.position.set(-3, 5, 7);
  scene.add(fill);

  const env = makeEnvironment(scene);
  const makers = { vesper: makeVesper, prism: makePrism, aurora: makeAurora };
  const crafts = {};
  CRAFTS.forEach((info) => {
    const root = makers[info.id]();
    root.visible = info.id === 'vesper';
    root.position.copy(HOME);
    scene.add(root);
    crafts[info.id] = root;
  });

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.MeshBasicMaterial({
      map: radialTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.8,
    })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  scene.add(shadow);

  const trailCountMax = 56;
  const trailPositions = new Float32Array(trailCountMax * 3);
  const trailColors = new Float32Array(trailCountMax * 3);
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
  trailGeo.setDrawRange(0, 0);
  const trail = new THREE.Line(
    trailGeo,
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9 })
  );
  scene.add(trail);
  let trailCount = 0;

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth * 0.6, window.innerHeight * 0.6),
    0.38,
    0.42,
    0.84
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const stick = { pitch: 0, roll: 0, yaw: 0 };
  const pos = HOME.clone();
  const vel = new THREE.Vector3();
  const rot = { pitch: 0, yaw: 0, roll: 0 };
  const desiredCam = new THREE.Vector3();
  const look = new THREE.Vector3();
  const lookSmoothed = new THREE.Vector3(0, HOME.y, 0);
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const accel = new THREE.Vector3();
  const desiredVel = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const attitude = new THREE.Quaternion();
  const spinEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const spin = new THREE.Quaternion();
  const up = new THREE.Vector3();
  let attitudeLive = false;
  let throttle = 0.42;
  const flyCmd = { pitch: 0, roll: 0, yaw: 0 };

  let craftId = 'vesper';
  let mode = 'attitude';
  let sensitivity = 1;
  let smoothing = 0.35;
  const invert = { pitch: false, roll: false, yaw: false };
  let lastInput = -1e9;
  let authority = 0;
  let resetUntil = 0;
  let running = true;
  let last = performance.now();

  function active() {
    return crafts[craftId];
  }

  function response() {
    return 13 - smoothing * 10;
  }

  function readStick() {
    let p = stick.pitch;
    let r = stick.roll;
    let y = stick.yaw;
    if (invert.pitch) p = -p;
    if (invert.roll) r = -r;
    if (invert.yaw) y = -y;
    return {
      p: deadzone(p, 0.7),
      r: deadzone(r, 0.7),
      y: deadzone(y, 0.7),
    };
  }

  function pushTrail(point, hot) {
    if (!hot) {
      trailCount = Math.max(0, trailCount - 1);
    } else if (trailCount < trailCountMax) {
      trailCount += 1;
    } else {
      trailPositions.copyWithin(0, 3);
      trailColors.copyWithin(0, 3);
    }
    if (trailCount > 0) {
      const i = (trailCount - 1) * 3;
      trailPositions[i] = point.x;
      trailPositions[i + 1] = point.y;
      trailPositions[i + 2] = point.z;
    }
    for (let i = 0; i < trailCount; i += 1) {
      const fade = trailCount <= 1 ? 1 : i / (trailCount - 1);
      trailColors[i * 3] = 0.18 * fade;
      trailColors[i * 3 + 1] = 0.86 * fade;
      trailColors[i * 3 + 2] = 0.78 * fade;
    }
    trailGeo.setDrawRange(0, Math.max(trailCount, 0));
    trailGeo.attributes.position.needsUpdate = true;
    trailGeo.attributes.color.needsUpdate = true;
  }

  function applyPose(root) {
    root.position.copy(pos);
    if (mode === 'freefly' && attitudeLive && performance.now() >= resetUntil) {
      root.quaternion.copy(attitude);
      return;
    }
    euler.set(
      THREE.MathUtils.degToRad(rot.pitch),
      THREE.MathUtils.degToRad(rot.yaw),
      THREE.MathUtils.degToRad(rot.roll),
      'YXZ'
    );
    root.quaternion.setFromEuler(euler);
  }

  function updateMotion(dt, time) {
    const linked = time - lastInput < 0.85;
    const goal = linked ? 1 : 0;
    authority += (goal - authority) * (1 - Math.exp(-dt * (linked ? 3.2 : 1.5)));
    const s = readStick();
    const k = response();
    const resetting = performance.now() < resetUntil;
    const root = active();

    if (resetting) {
      flyCmd.pitch = 0;
      flyCmd.roll = 0;
      flyCmd.yaw = 0;
      rot.pitch = damp(rot.pitch, 0, 7, dt);
      rot.roll = damp(rot.roll, 0, 7, dt);
      rot.yaw = damp(rot.yaw, 0, 7, dt);
      vel.multiplyScalar(Math.exp(-4 * dt));
      pos.x = damp(pos.x, HOME.x, 6, dt);
      pos.y = damp(pos.y, HOME.y, 6, dt);
      pos.z = damp(pos.z, HOME.z, 6, dt);
    } else if (mode === 'attitude') {
      rot.pitch = damp(rot.pitch, -s.p * sensitivity * authority * 1.4, k, dt);
      rot.yaw = damp(rot.yaw, s.y * sensitivity * authority, k, dt);
      rot.roll = damp(rot.roll, -s.r * sensitivity * authority * 1.5, k, dt);
      vel.multiplyScalar(Math.exp(-3 * dt));
      pos.x = damp(pos.x, HOME.x, 3.2, dt);
      pos.y = damp(pos.y, HOME.y, 3.2, dt);
      pos.z = damp(pos.z, HOME.z, 3.2, dt);
    } else if (mode === 'freefly') {
      if (!attitudeLive) {
        euler.set(
          THREE.MathUtils.degToRad(rot.pitch),
          THREE.MathUtils.degToRad(rot.yaw),
          THREE.MathUtils.degToRad(rot.roll),
          'YXZ'
        );
        attitude.setFromEuler(euler);
        attitudeLive = true;
      }
      const pitch = soften(THREE.MathUtils.clamp(deadzone(s.p, 2.8) / 46, -1, 1)) * sensitivity * authority;
      const roll = soften(THREE.MathUtils.clamp(deadzone(s.r, 2.8) / 46, -1, 1)) * sensitivity * authority;
      const yaw = soften(THREE.MathUtils.clamp(deadzone(s.y, 2.8) / 54, -1, 1)) * sensitivity * authority;
      const follow = 1 - Math.exp(-dt * (5.2 - smoothing * 3.2));
      flyCmd.pitch += (pitch - flyCmd.pitch) * follow;
      flyCmd.roll += (roll - flyCmd.roll) * follow;
      flyCmd.yaw += (yaw - flyCmd.yaw) * follow;
      spinEuler.set(
        -flyCmd.pitch * 0.62 * dt,
        (flyCmd.yaw * 0.28 + flyCmd.roll * 0.46) * dt,
        -flyCmd.roll * 0.72 * dt,
        'YXZ'
      );
      spin.setFromEuler(spinEuler);
      attitude.multiply(spin).normalize();
      const speed = THREE.MathUtils.clamp(throttle, 0, 1) * 22 * authority;
      forward.set(0, 0, 1).applyQuaternion(attitude);
      desiredVel.copy(forward).multiplyScalar(speed);
      vel.lerp(desiredVel, 1 - Math.exp(-2.2 * dt));
      pos.addScaledVector(vel, dt);
      spinEuler.setFromQuaternion(attitude, 'YXZ');
      let pitchDeg = THREE.MathUtils.radToDeg(spinEuler.x);
      let yawDeg = THREE.MathUtils.radToDeg(spinEuler.y);
      let rollDeg = THREE.MathUtils.radToDeg(spinEuler.z);
      const calm = 1 - THREE.MathUtils.smoothstep(Math.hypot(flyCmd.pitch, flyCmd.roll, flyCmd.yaw), 0.05, 0.22);
      if (calm > 0) {
        pitchDeg = damp(pitchDeg, 0, 1.15 * calm, dt);
        rollDeg = damp(rollDeg, 0, 1.45 * calm, dt);
        euler.set(
          THREE.MathUtils.degToRad(pitchDeg),
          THREE.MathUtils.degToRad(yawDeg),
          THREE.MathUtils.degToRad(rollDeg),
          'YXZ'
        );
        attitude.setFromEuler(euler);
      }
      rot.pitch = pitchDeg;
      rot.yaw = yawDeg;
      rot.roll = rollDeg;
    } else if (mode === 'pilot') {
      const pitch = THREE.MathUtils.clamp(s.p / 32, -1, 1) * sensitivity * authority;
      const roll = THREE.MathUtils.clamp(s.r / 32, -1, 1) * sensitivity * authority;
      const yaw = THREE.MathUtils.clamp(s.y / 42, -1, 1) * sensitivity * authority;
      rot.pitch = damp(rot.pitch, -pitch * 24, k, dt);
      rot.roll = damp(rot.roll, -roll * 40, k, dt);
      rot.yaw += (roll * 0.9 + yaw * 1.2) * 68 * dt;
      euler.set(
        THREE.MathUtils.degToRad(rot.pitch),
        THREE.MathUtils.degToRad(rot.yaw),
        THREE.MathUtils.degToRad(rot.roll),
        'YXZ'
      );
      root.quaternion.setFromEuler(euler);
      forward.set(0, 0, 1).applyQuaternion(root.quaternion);
      right.set(1, 0, 0).applyQuaternion(root.quaternion);
      accel.copy(forward).multiplyScalar(pitch * 18);
      accel.addScaledVector(right, roll * 4);
      vel.addScaledVector(accel, dt);
      vel.multiplyScalar(Math.exp(-0.9 * dt));
      pos.addScaledVector(vel, dt);
      pos.y = damp(pos.y, THREE.MathUtils.clamp(HOME.y + pitch * 0.55, 0.7, 3.4), 2.2, dt);
      const radial = Math.hypot(pos.x, pos.z);
      if (radial > 11) {
        const scale = 11 / radial;
        pos.x *= scale;
        pos.z *= scale;
        vel.x *= 0.92;
        vel.z *= 0.92;
      }
    } else {
      const pitch = THREE.MathUtils.clamp(s.p / 30, -1, 1) * sensitivity * authority;
      const roll = THREE.MathUtils.clamp(s.r / 30, -1, 1) * sensitivity * authority;
      const yaw = THREE.MathUtils.clamp(s.y / 36, -1, 1) * sensitivity * authority;
      rot.pitch = damp(rot.pitch, -pitch * 14, k, dt);
      rot.roll = damp(rot.roll, -roll * 16, k, dt);
      rot.yaw += yaw * 75 * dt;
      desiredVel.set(roll * 4.2, pitch * 3.1, 0);
      vel.lerp(desiredVel, 1 - Math.exp(-3.4 * dt));
      pos.addScaledVector(vel, dt);
      pos.y = THREE.MathUtils.clamp(pos.y, 0.55, 4.4);
      const radial = Math.hypot(pos.x, pos.z);
      if (radial > 11) {
        pos.x *= 11 / radial;
        pos.z *= 11 / radial;
      }
    }

    applyPose(root);
    if (!resetting && mode !== 'freefly' && vel.length() < 0.35) {
      root.position.y += Math.sin(time * 1.35) * 0.045;
    }
    const speed = vel.length();
    const thrust = mode === 'freefly' ? throttle * authority : mode === 'pilot' ? Math.min(1, speed / 5) : 0.22;
    root.userData.tick?.(time, thrust);
    pushTrail(root.position, (mode === 'pilot' || mode === 'hover' || mode === 'freefly') && speed > 0.2);

    shadow.position.x = root.position.x;
    shadow.position.z = root.position.z;
    const height = Math.max(0, root.position.y - 0.2);
    shadow.material.opacity = THREE.MathUtils.clamp(0.72 - height * 0.18, 0.05, 0.72);
    const spread = 1 + height * 0.35;
    shadow.scale.set(spread, spread, 1);

    if (mode === 'freefly' && attitudeLive && !resetting) {
      forward.set(0, 0, 1).applyQuaternion(attitude);
      up.set(0, 1, 0).applyQuaternion(attitude);
      desiredCam.copy(root.position).addScaledVector(forward, -10.5).addScaledVector(up, 2.6);
      look.copy(root.position).addScaledVector(forward, 16);
    } else if (mode === 'pilot') {
      forward.set(0, 0, 1).applyQuaternion(root.quaternion);
      desiredCam.copy(root.position).addScaledVector(forward, -7.6);
      desiredCam.y += 2.15;
      look.copy(root.position).addScaledVector(forward, 2);
    } else {
      desiredCam.set(4.55 + Math.sin(time * 0.15) * 0.28, root.position.y + 1.05, 6.55);
      look.copy(root.position);
    }
    camera.position.lerp(desiredCam, 1 - Math.exp(-2.1 * dt));
    lookSmoothed.lerp(look, 1 - Math.exp(-3.4 * dt));
    camera.lookAt(lookSmoothed);
    const fovTarget = 38 + Math.min(8, speed * 0.85);
    camera.fov = damp(camera.fov, fovTarget, 3, dt);
    camera.updateProjectionMatrix();
  }

  function animate(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const time = now / 1000;
    env.grid.material.uniforms.uTime.value = time;
    env.shell.rotation.y = time * 0.03;
    env.shell.rotation.x = Math.sin(time * 0.08) * 0.08;
    env.stars.rotation.y = time * 0.008;
    if (mode === 'freefly') wrapSpace(dt);
    env.floaters.forEach((item) => {
      if (item.beam) {
        item.mesh.material.opacity = 0.04 + Math.sin(time * 0.8 + item.phase) * 0.03;
        return;
      }
      const a = time * item.speed + item.phase;
      item.mesh.position.set(
        Math.cos(a) * item.radius,
        item.y + Math.sin(a * 2) * 0.22,
        Math.sin(a) * item.radius
      );
      item.mesh.rotation.y = a;
      item.mesh.rotation.x = a * 0.4;
    });
    updateMotion(dt, time);
    composer.render();
    requestAnimationFrame(animate);
  }

  function captureAttitude() {
    spinEuler.setFromQuaternion(attitude, 'YXZ');
    rot.pitch = THREE.MathUtils.radToDeg(spinEuler.x);
    rot.yaw = THREE.MathUtils.radToDeg(spinEuler.y);
    rot.roll = THREE.MathUtils.radToDeg(spinEuler.z);
  }

  function parkAtHome() {
    pos.copy(HOME);
    vel.set(0, 0, 0);
    camera.position.set(4.55, HOME.y + 1.05, 6.55);
    lookSmoothed.copy(HOME);
  }

  function dressWorld() {
    const space = mode === 'freefly';
    env.grid.visible = !space;
    env.horizon.visible = !space;
    env.shell.visible = !space;
    env.stars.visible = !space;
    shadow.visible = !space;
    env.floaters.forEach((item) => {
      item.mesh.visible = !space;
    });
    env.space.visible = space;
    scene.fog.density = space ? 0.008 : 0.038;
    camera.far = space ? 280 : 80;
    camera.updateProjectionMatrix();
  }

  function wrapAxis(value, origin, span) {
    const size = span * 2;
    let delta = value - origin;
    delta = ((delta + span) % size + size) % size - span;
    return origin + delta;
  }

  function wrapSpace(dt) {
    const span = env.spaceSpan;
    const arr = env.spacePositions;
    for (let i = 0; i < arr.length; i += 3) {
      let x = wrapAxis(arr[i], pos.x, span);
      let y = wrapAxis(arr[i + 1], pos.y, span);
      let z = wrapAxis(arr[i + 2], pos.z, span);
      const dx = x - pos.x;
      const dy = y - pos.y;
      const dz = z - pos.z;
      if (dx * dx + dy * dy + dz * dz < 144) {
        x = pos.x + (Math.random() * 2 - 1) * span;
        y = pos.y + (Math.random() * 2 - 1) * span;
        z = pos.z + (Math.random() * 2 - 1) * span;
      }
      arr[i] = x;
      arr[i + 1] = y;
      arr[i + 2] = z;
    }
    env.space.children[0].geometry.attributes.position.needsUpdate = true;
    env.spaceBodies.forEach((body) => {
      body.position.set(
        wrapAxis(body.position.x, pos.x, span),
        wrapAxis(body.position.y, pos.y, span),
        wrapAxis(body.position.z, pos.z, span)
      );
      right.copy(body.position).sub(pos);
      const scaled = Math.max(body.scale.x, body.scale.y) * 0.55;
      const limit = Math.max(body.userData.clearance || 18, scaled);
      if (right.lengthSq() < limit * limit) {
        if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
        right.setLength(limit + 8);
        body.position.copy(pos).add(right);
      }
      const spin = body.userData.spin || 0;
      if (spin && body.userData.spinner) body.userData.spinner.rotation.y += spin * dt;
      if (body.userData.moon) {
        body.userData.orbit = (body.userData.orbit || 0) + dt * (body.userData.orbitSpeed || 0.3);
        const angle = body.userData.orbit;
        const orbit = body.userData.orbitRadius || 8;
        body.userData.moon.position.set(
          Math.cos(angle) * orbit,
          Math.sin(angle * 0.65) * orbit * 0.22,
          Math.sin(angle) * orbit
        );
      }
    });
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
    if (running) {
      last = performance.now();
      requestAnimationFrame(animate);
    }
  });
  requestAnimationFrame(animate);

  return {
    setInput(next) {
      stick.pitch = Number(next.pitch) || 0;
      stick.roll = Number(next.roll) || 0;
      stick.yaw = Number(next.yaw) || 0;
      if (next.throttle != null && next.throttle !== '') {
        const nextThrottle = Number(next.throttle);
        if (Number.isFinite(nextThrottle)) throttle = THREE.MathUtils.clamp(nextThrottle, 0, 1);
      }
      lastInput = performance.now() / 1000;
    },
    setMode(next) {
      if (next !== 'attitude' && next !== 'pilot' && next !== 'hover' && next !== 'freefly') return;
      const entering = next === 'freefly' && mode !== 'freefly';
      const leaving = mode === 'freefly' && next !== 'freefly';
      if (leaving && attitudeLive) captureAttitude();
      mode = next;
      if (entering) {
        attitudeLive = false;
        flyCmd.pitch = 0;
        flyCmd.roll = 0;
        flyCmd.yaw = 0;
      }
      if (leaving) {
        attitudeLive = false;
        if (pos.distanceTo(HOME) > 24) parkAtHome();
        resetUntil = performance.now() + 1100;
      }
      dressWorld();
    },
    setCraft(id) {
      if (!crafts[id] || id === craftId) return;
      crafts[craftId].visible = false;
      craftId = id;
      const root = crafts[craftId];
      root.visible = true;
      root.position.copy(pos);
      euler.set(
        THREE.MathUtils.degToRad(rot.pitch),
        THREE.MathUtils.degToRad(rot.yaw),
        THREE.MathUtils.degToRad(rot.roll),
        'YXZ'
      );
      root.quaternion.setFromEuler(euler);
    },
    setSensitivity(value) {
      sensitivity = THREE.MathUtils.clamp(value, 0.2, 2.5);
    },
    setSmoothing(value) {
      smoothing = THREE.MathUtils.clamp(value, 0, 1);
    },
    setInvert(next) {
      invert.pitch = Boolean(next.pitch);
      invert.roll = Boolean(next.roll);
      invert.yaw = Boolean(next.yaw);
    },
    reset() {
      if (mode === 'freefly' && attitudeLive) captureAttitude();
      attitudeLive = false;
      vel.set(0, 0, 0);
      if (pos.distanceTo(HOME) > 24) parkAtHome();
      resetUntil = performance.now() + 900;
    },
    getHud() {
      const heading = ((rot.yaw % 360) + 360) % 360;
      return {
        speed: vel.length(),
        alt: pos.y,
        hdg: heading,
        craftId,
        mode,
      };
    },
  };
}
