/* game.js — Ultra-optimized main engine */
'use strict';

// === CONSTANTS ===
var MAP_SIZE = 500;
var TREE_COUNT = 50;
var BUILDING_COUNT = 20;
var LOOT_COUNT = 80;
var JUMP_FORCE = 0.28;
var GRAVITY = 0.012;

// === STATE ===
var scene, camera, renderer, gunModel, particles;
var player, camYaw = 0, camPitch = 0;
var velocityY = 0, onGround = true;
var gameState = 'lobby';
var playerHealth = 100, playerArmor = 0;
var playerWeapons = [null, null];
var activeWeapon = 0;
var ammoInMag = 0, ammoReserve = 0;
var isReloading = false, reloadTimer = 0;
var lastShotTime = 0;
var kills = 0, totalDamage = 0, matchStartTime = 0;
var isSprinting = false, isCrouching = false, isProne = false;
var isScoped = false;
var sensitivity = 0.003;
var lastMouseX = 0, lastMouseY = 0;

// Slide
var isSliding = false, slideTimer = 0;

// Screen shake
var shakeIntensity = 0;

// Zone
var zoneCenter, zoneRadius, zoneTargetRadius, zonePhase = 0, zoneTimer = 0;
var ZONE_PHASES = [
  { radius: MAP_SIZE*0.35, delay:1800, shrinkTime:600, damage:1 },
  { radius: MAP_SIZE*0.25, delay:1200, shrinkTime:480, damage:2 },
  { radius: MAP_SIZE*0.16, delay:900, shrinkTime:360, damage:3 },
  { radius: MAP_SIZE*0.08, delay:600, shrinkTime:240, damage:5 },
  { radius: MAP_SIZE*0.03, delay:300, shrinkTime:180, damage:8 },
  { radius: 0, delay:180, shrinkTime:120, damage:15 }
];

// Collections
var bots = [], bullets = [], grenades = [], lootBoxes = [], buildings = [], roads = [];
var zoneMesh = null;

// Input
var keys = {};
var mouseDown = false;

// FPS
var frameCount = 0, fpsTime = 0, currentFPS = 0;
var lastFrameTime = 0;
var _fixedAccum = 0, FIXED_DT = 1000/60;

// Drop
var parachuteDeployed = false;
var parachuteMesh = null;

// Battery saver
var batterySaver = false;

// Quality presets
var qualityPreset = 'low';
var _terrainSegs = 50;

// Airdrop
var airdropTimer = 3600, airdrops = [];

// Reusable vectors (avoid GC)
var _tv1 = new THREE.Vector3(), _tv2 = new THREE.Vector3(), _tv3 = new THREE.Vector3();
// Shared geos
var _lootGeo = null, _explosionGeo = null, _explosionMat = null;

// === TERRAIN ===
function getTerrainHeight(x, z) {
  return Math.sin(x * 0.008) * 3 + Math.cos(z * 0.01) * 2 + Math.sin((x + z) * 0.005) * 4;
}
function getTerrainType(x, z) {
  var h = getTerrainHeight(x, z);
  if (h < -1) return 'water';
  if (h < 1) return 'dirt';
  return 'grass';
}
function createTerrain() {
  var size = MAP_SIZE, seg = _terrainSegs;
  var geo = new THREE.PlaneGeometry(size * 2, size * 2, seg, seg);
  geo.rotateX(-Math.PI / 2);
  var verts = geo.attributes.position;
  // Vertex colors for terrain variation
  var colors = new Float32Array(verts.count * 3);
  for (var i = 0; i < verts.count; i++) {
    var x = verts.getX(i), z = verts.getZ(i);
    var h = getTerrainHeight(x, z);
    verts.setY(i, h);
    // Color variation
    var r, g, b;
    if (h < -1) { r = 0.14; g = 0.22; b = 0.12; } // dark wet
    else if (h < 2) { r = 0.2 + Math.random()*0.05; g = 0.32 + Math.random()*0.05; b = 0.14; } // grass
    else { r = 0.3; g = 0.35; b = 0.2; } // dry
    colors[i*3] = r; colors[i*3+1] = g; colors[i*3+2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  var mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (qualityPreset === 'ultralow') mat.flatShading = true;
  scene.add(new THREE.Mesh(geo, mat));

  // Water
  var wg = new THREE.PlaneGeometry(size * 3, size * 3);
  wg.rotateX(-Math.PI / 2);
  var wm = new THREE.MeshLambertMaterial({ color: 0x2255aa, transparent: true, opacity: 0.55 });
  var water = new THREE.Mesh(wg, wm);
  water.position.y = -2;
  scene.add(water);
}

// === BUILDINGS ===
var _windowGeo = null, _windowMat = null, _doorGeo = null, _doorMat = null;
function createBuildings() {
  if (!_windowGeo) {
    _windowGeo = new THREE.PlaneGeometry(1.2, 1.5);
    _windowMat = new THREE.MeshLambertMaterial({ color: 0x112233, side: THREE.DoubleSide });
    _doorGeo = new THREE.PlaneGeometry(1.2, 2.4);
    _doorMat = new THREE.MeshLambertMaterial({ color: 0x332211, side: THREE.DoubleSide });
  }
  var types = [
    { w:12, h:8, d:10, color:0x888888, roof:'flat' },
    { w:8, h:15, d:8, color:0x999999, roof:'flat' },
    { w:7, h:5, d:6, color:0xaa9977, roof:'pitched' },
    { w:6, h:4, d:5, color:0xbb9966, roof:'pitched' },
    { w:20, h:5, d:12, color:0x777777, roof:'flat' },
    { w:10, h:3, d:8, color:0x667766, roof:'flat' },
    { w:5, h:6, d:5, color:0x888877, roof:'flat' },
  ];
  for (var i = 0; i < BUILDING_COUNT; i++) {
    var t = types[i % types.length];
    var geo = new THREE.BoxGeometry(t.w, t.h, t.d);
    var mat = new THREE.MeshLambertMaterial({ color: t.color });
    var mesh = new THREE.Mesh(geo, mat);
    var angle = (i / BUILDING_COUNT) * Math.PI * 2 + Math.random() * 0.5;
    var dist = 30 + Math.random() * MAP_SIZE * 0.35;
    mesh.position.set(Math.cos(angle) * dist, t.h / 2, Math.sin(angle) * dist);
    mesh.position.y += getTerrainHeight(mesh.position.x, mesh.position.z);
    mesh.rotation.y = Math.random() * Math.PI;
    scene.add(mesh);
    buildings.push({ mesh: mesh, w: t.w, d: t.d, h: t.h, type: t });

    // Windows (only on medium+ quality)
    if (qualityPreset !== 'ultralow') {
      var windowCount = Math.floor(t.w / 3);
      for (var wi = 0; wi < windowCount; wi++) {
        var win = new THREE.Mesh(_windowGeo, _windowMat);
        win.position.set(mesh.position.x + (wi - windowCount/2 + 0.5) * 2.5, mesh.position.y + t.h * 0.15, mesh.position.z + t.d/2 + 0.05);
        win.rotation.y = mesh.rotation.y;
        scene.add(win);
      }
    }

    // Door
    var door = new THREE.Mesh(_doorGeo, _doorMat);
    door.position.set(mesh.position.x, mesh.position.y - t.h/2 + 1.2, mesh.position.z + t.d/2 + 0.05);
    door.rotation.y = mesh.rotation.y;
    scene.add(door);

    // Roof for pitched types
    if (t.roof === 'pitched' && qualityPreset !== 'ultralow') {
      var roofGeo = new THREE.ConeGeometry(Math.max(t.w, t.d) * 0.6, 3, 4);
      var roofMat = new THREE.MeshLambertMaterial({ color: 0x884422 });
      var roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.set(mesh.position.x, mesh.position.y + t.h/2 + 1.5, mesh.position.z);
      roof.rotation.y = Math.PI / 4 + mesh.rotation.y;
      scene.add(roof);
    }
  }

  // Roads between nearby buildings
  for (var a = 0; a < buildings.length; a++) {
    for (var b = a + 1; b < buildings.length; b++) {
      var dx = buildings[a].mesh.position.x - buildings[b].mesh.position.x;
      var dz = buildings[a].mesh.position.z - buildings[b].mesh.position.z;
      if (dx*dx + dz*dz < 10000) { // <100m
        var rg = new THREE.PlaneGeometry(3, Math.sqrt(dx*dx+dz*dz));
        rg.rotateX(-Math.PI/2);
        var rm = new THREE.MeshLambertMaterial({ color: 0x555544 });
        var road = new THREE.Mesh(rg, rm);
        road.position.set((buildings[a].mesh.position.x + buildings[b].mesh.position.x)/2, 0.05, (buildings[a].mesh.position.z + buildings[b].mesh.position.z)/2);
        road.lookAt(buildings[b].mesh.position.x, 0.05, buildings[b].mesh.position.z);
        road.rotateX(-Math.PI/2);
        scene.add(road);
        roads.push({ x1: buildings[a].mesh.position.x, z1: buildings[a].mesh.position.z, x2: buildings[b].mesh.position.x, z2: buildings[b].mesh.position.z });
      }
    }
  }

  // Fences around some buildings
  if (qualityPreset !== 'ultralow') {
    var fenceGeo = new THREE.BoxGeometry(0.15, 1.5, 8);
    var fenceMat = new THREE.MeshLambertMaterial({ color: 0x998877 });
    for (var i = 0; i < buildings.length; i += 3) {
      var bp = buildings[i].mesh.position;
      var f1 = new THREE.Mesh(fenceGeo, fenceMat);
      f1.position.set(bp.x + buildings[i].w * 0.7, bp.y - buildings[i].h/2 + 0.75, bp.z);
      scene.add(f1);
      var f2 = new THREE.Mesh(fenceGeo, fenceMat);
      f2.position.set(bp.x - buildings[i].w * 0.7, bp.y - buildings[i].h/2 + 0.75, bp.z);
      scene.add(f2);
    }
  }
}

// === TREES (InstancedMesh) ===
var treeInstances = null;
function createTrees() {
  // Use InstancedMesh for all tree trunks + leaves
  var trunkGeo = new THREE.CylinderGeometry(0.2, 0.3, 3, 4);
  var trunkMat = new THREE.MeshLambertMaterial({ color: 0x664422 });
  var trunkIM = new THREE.InstancedMesh(trunkGeo, trunkMat, TREE_COUNT);

  var leafGeo1 = new THREE.ConeGeometry(2, 4, 4); // pine
  var leafGeo2 = new THREE.SphereGeometry(2.2, 4, 4); // oak
  var leafMat = new THREE.MeshLambertMaterial({ color: 0x225511 });
  var leafMat2 = new THREE.MeshLambertMaterial({ color: 0x2d6b1a });
  var leafIM1 = new THREE.InstancedMesh(leafGeo1, leafMat, TREE_COUNT);
  var leafIM2 = new THREE.InstancedMesh(leafGeo2, leafMat2, TREE_COUNT);
  var pineCt = 0, oakCt = 0;

  var dummy = new THREE.Object3D();
  for (var i = 0; i < TREE_COUNT; i++) {
    var x = (Math.random() - 0.5) * MAP_SIZE * 0.9;
    var z = (Math.random() - 0.5) * MAP_SIZE * 0.9;
    var y = getTerrainHeight(x, z);
    var s = 0.8 + Math.random() * 0.5;

    // Trunk
    dummy.position.set(x, y + 1.5 * s, z);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trunkIM.setMatrixAt(i, dummy.matrix);

    if (i % 3 === 0) {
      // Oak
      dummy.position.set(x, y + 4.5 * s, z);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      leafIM2.setMatrixAt(oakCt, dummy.matrix);
      oakCt++;
    } else {
      // Pine
      dummy.position.set(x, y + 5 * s, z);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      leafIM1.setMatrixAt(pineCt, dummy.matrix);
      pineCt++;
    }
  }
  trunkIM.instanceMatrix.needsUpdate = true;
  leafIM1.count = pineCt; leafIM1.instanceMatrix.needsUpdate = true;
  leafIM2.count = oakCt; leafIM2.instanceMatrix.needsUpdate = true;
  scene.add(trunkIM); scene.add(leafIM1); scene.add(leafIM2);
  treeInstances = { trunk: trunkIM, leaf1: leafIM1, leaf2: leafIM2 };
}

// === SKY DOME + CLOUDS ===
function createSky() {
  var skyGeo = new THREE.SphereGeometry(MAP_SIZE * 1.5, 12, 8);
  var skyColors = new Float32Array(skyGeo.attributes.position.count * 3);
  for (var i = 0; i < skyGeo.attributes.position.count; i++) {
    var y = skyGeo.attributes.position.getY(i);
    var t = Math.max(0, y / (MAP_SIZE * 1.5));
    skyColors[i*3] = 0.55 - t * 0.2;
    skyColors[i*3+1] = 0.7 - t * 0.1;
    skyColors[i*3+2] = 0.85 + t * 0.1;
  }
  skyGeo.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
  var skyMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide });
  scene.add(new THREE.Mesh(skyGeo, skyMat));

  // Clouds (only medium+)
  if (qualityPreset === 'medium' || qualityPreset === 'high') {
    var cloudGeo = new THREE.PlaneGeometry(40, 20);
    var cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, side: THREE.DoubleSide });
    for (var i = 0; i < 6; i++) {
      var cloud = new THREE.Mesh(cloudGeo, cloudMat);
      cloud.position.set((Math.random()-0.5)*MAP_SIZE, 120 + Math.random()*30, (Math.random()-0.5)*MAP_SIZE);
      cloud.rotation.x = -Math.PI / 2;
      cloud.rotation.z = Math.random() * Math.PI;
      scene.add(cloud);
    }
  }
}

// === LOOT ===
function createLootBoxes() {
  if (!_lootGeo) _lootGeo = new THREE.BoxGeometry(0.7, 0.7, 0.7);
  for (var i = 0; i < LOOT_COUNT; i++) {
    var rng = Math.random();
    var color, lootType, lootData, tier;
    if (rng < 0.45) {
      var w = WEAPONS[Math.floor(Math.random() * 6)];
      color = w.tier === 3 ? 0xff4444 : w.tier === 2 ? 0xffaa00 : 0xaaaaaa;
      lootType = 'weapon'; lootData = w; tier = w.tier;
    } else if (rng < 0.65) {
      color = 0x44ff44; lootType = 'health'; lootData = 25; tier = 0;
    } else if (rng < 0.82) {
      color = 0x4488ff; lootType = 'armor'; lootData = 30; tier = 0;
    } else {
      color = 0xffff44; lootType = 'ammo'; lootData = 30; tier = 0;
    }
    var mat = new THREE.MeshLambertMaterial({ color: color, emissive: color, emissiveIntensity: 0.2 });
    var mesh = new THREE.Mesh(_lootGeo, mat);
    var x = (Math.random() - 0.5) * MAP_SIZE * 0.8;
    var z = (Math.random() - 0.5) * MAP_SIZE * 0.8;
    mesh.position.set(x, getTerrainHeight(x, z) + 0.8, z);
    scene.add(mesh);

    // Loot beam for tier 3
    var beam = null;
    if (tier === 3 && qualityPreset !== 'ultralow') {
      var bg = new THREE.CylinderGeometry(0.1, 0.1, 15, 3);
      var bm = new THREE.MeshBasicMaterial({ color: 0xff4444, transparent: true, opacity: 0.15 });
      beam = new THREE.Mesh(bg, bm);
      beam.position.set(x, getTerrainHeight(x, z) + 8, z);
      scene.add(beam);
    }
    lootBoxes.push({ mesh: mesh, type: lootType, data: lootData, collected: false, tier: tier, beam: beam, baseY: mesh.position.y });
  }
}

// === ZONE VISUAL ===
function createZoneVisual() {
  var segs = isMobile ? 24 : 48;
  var geo = new THREE.RingGeometry(zoneRadius - 1, zoneRadius + 1, segs);
  geo.rotateX(-Math.PI / 2);
  var mat = new THREE.MeshBasicMaterial({ color: 0x4488ff, transparent: true, opacity: 0.2, side: THREE.DoubleSide });
  zoneMesh = new THREE.Mesh(geo, mat);
  zoneMesh.position.y = 5;
  scene.add(zoneMesh);
}
function updateZoneVisual() {
  if (zoneMesh) { zoneMesh.geometry.dispose(); scene.remove(zoneMesh); }
  var segs = isMobile ? 24 : 48;
  var geo = new THREE.RingGeometry(Math.max(0, zoneRadius - 1), zoneRadius + 1, segs);
  geo.rotateX(-Math.PI / 2);
  var mat = new THREE.MeshBasicMaterial({ color: 0x4488ff, transparent: true, opacity: 0.18, side: THREE.DoubleSide });
  zoneMesh = new THREE.Mesh(geo, mat);
  zoneMesh.position.set(zoneCenter.x, 5, zoneCenter.z);
  scene.add(zoneMesh);
}

// === PARACHUTE ===
function createParachute() {
  var geo = new THREE.ConeGeometry(3, 2, 6);
  var mat = new THREE.MeshLambertMaterial({ color: 0xff8800, transparent: true, opacity: 0.7 });
  parachuteMesh = new THREE.Mesh(geo, mat);
  parachuteMesh.rotation.x = Math.PI;
  parachuteMesh.visible = false;
  scene.add(parachuteMesh);
}

// === GRAPHICS QUALITY ===
function applyGraphics(level) {
  qualityPreset = level;
  if (!renderer) return;
  switch (level) {
    case 'ultralow':
      renderer.shadowMap.enabled = false;
      renderer.setPixelRatio(0.4);
      if (scene.fog) scene.fog = null;
      break;
    case 'low':
      renderer.shadowMap.enabled = false;
      renderer.setPixelRatio(0.6);
      scene.fog = new THREE.FogExp2(0x87CEEB, 0.0005);
      break;
    case 'medium':
      renderer.shadowMap.enabled = false;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.2));
      scene.fog = new THREE.FogExp2(0x87CEEB, 0.0012);
      break;
    case 'high':
      renderer.shadowMap.enabled = !isMobile;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      scene.fog = new THREE.FogExp2(0x87CEEB, 0.0015);
      break;
  }
}

// === DETECT DEVICE CAPABILITY ===
function detectCapability() {
  try {
    var c = document.createElement('canvas');
    var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
    if (gl) {
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      var gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
      gpu = gpu.toLowerCase();
      if (gpu.indexOf('mali-4') >= 0 || gpu.indexOf('adreno 3') >= 0 || gpu.indexOf('powervr') >= 0) return 'ultralow';
      if (gpu.indexOf('mali-g5') >= 0 || gpu.indexOf('adreno 5') >= 0 || gpu.indexOf('mali-t') >= 0) return 'low';
      if (gpu.indexOf('mali-g7') >= 0 || gpu.indexOf('adreno 6') >= 0) return 'medium';
    }
  } catch(e) {}
  var mem = navigator.deviceMemory || 4;
  if (mem <= 2) return 'ultralow';
  if (mem <= 3) return 'low';
  if (mem <= 4) return 'medium';
  return 'high';
}

// === INIT ===
function init() {
  detectMobile();

  // Auto-detect quality
  var autoQ = isMobile ? detectCapability() : 'medium';
  qualityPreset = autoQ;
  _terrainSegs = autoQ === 'ultralow' ? 30 : autoQ === 'low' ? 50 : autoQ === 'medium' ? 70 : 80;

  // Scene
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x87CEEB);

  // Camera
  camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 800);

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false, depth: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(0.6);
  renderer.shadowMap.enabled = false;
  renderer.sortObjects = false;
  renderer.info.autoReset = false;
  document.body.appendChild(renderer.domElement);

  // Apply quality
  applyGraphics(qualityPreset);
  document.getElementById('graphics-select').value = qualityPreset;
  document.getElementById('quality-info').textContent = 'Auto-detected: ' + qualityPreset.toUpperCase();

  // Lighting
  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  var sun = new THREE.DirectionalLight(0xffeedd, 0.75);
  sun.position.set(100, 150, 80);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x88bbff, 0x445522, 0.25));

  // Player
  player = new THREE.Group();
  player.position.set(0, 200, 0);
  scene.add(player);

  // Zone init
  zoneCenter = new THREE.Vector3(0, 0, 0);
  zoneRadius = MAP_SIZE * 0.48;
  zoneTargetRadius = MAP_SIZE * 0.48;

  // Gun model
  gunModel = new GunModel(camera);
  scene.add(camera);

  // Particles
  particles = new ParticleSystem(scene);

  // Build world
  createSky();
  createTerrain();
  createBuildings();
  createTrees();
  createLootBoxes();
  createZoneVisual();
  createParachute();

  // Bots
  for (var i = 0; i < BOT_COUNT; i++) bots.push(new Bot(scene, i, MAP_SIZE));

  // Input
  setupInput();

  // UI
  UI.init({
    onStart: function() { UI.showLoading(startMatch); },
    onBackToLobby: backToLobby,
    onGraphicsChange: applyGraphics,
    onGyroEnable: function() { initGyroscope(function(dx, dy) { camYaw -= dx * 0.01; camPitch = Math.max(-1, Math.min(1, camPitch - dy * 0.01)); }); },
    onBatterySaver: function(on) { batterySaver = on; if (on) { UI.settings.fpsLimit = 30; applyGraphics('ultralow'); } else { UI.settings.fpsLimit = 60; applyGraphics('low'); } }
  });

  // Mobile controls
  initMobileControls({
    onLook: function(dx, dy) { var s = UI.settings.sensitivity * 0.0006; camYaw -= dx * s; camPitch = Math.max(-1.0, Math.min(1.0, camPitch - dy * s)); },
    onShoot: shoot,
    onAim: function(aiming) { isScoped = aiming; gunModel.isADS = aiming; document.getElementById('scope-overlay').style.display = aiming ? 'block' : 'none'; camera.fov = aiming ? 40 : 75; camera.updateProjectionMatrix(); },
    onJump: function() { if (gameState === 'dropping') parachuteDeployed = true; else if (onGround) { velocityY = JUMP_FORCE; onGround = false; } },
    onReload: startReload,
    onCrouch: toggleCrouch,
    onProne: toggleProne,
    onPickup: tryPickup,
    onGrenade: throwGrenade,
    onSlide: startSlide,
    onSwitchWeapon: function(s) { if (playerWeapons[s]) switchWeapon(s); }
  });

  // Auto low-gfx on mobile
  if (isMobile) {
    document.getElementById('low-gfx-btn').textContent = 'LOW GFX \u2713';
    // Fullscreen on start
    document.getElementById('start-btn').addEventListener('touchstart', function() {
      try {
        if (document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(function(){});
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function(){});
      } catch(e) {}
    }, { once: false });
  }

  // Resize
  window.addEventListener('resize', function() { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });

  // Start loop
  lastFrameTime = performance.now();
  animate(lastFrameTime);
}

// === MATCH START ===
function startMatch() {
  gameState = 'dropping';
  playerHealth = 100; playerArmor = 0;
  kills = 0; totalDamage = 0; matchStartTime = Date.now();
  player.position.set((Math.random()-0.5)*100, 200, (Math.random()-0.5)*100);
  parachuteDeployed = false;
  camYaw = 0; camPitch = 0;
  isReloading = false; isCrouching = false; isProne = false; isScoped = false; isSliding = false;

  zonePhase = 0; zoneTimer = ZONE_PHASES[0].delay;
  zoneRadius = MAP_SIZE * 0.48; zoneTargetRadius = MAP_SIZE * 0.48;
  zoneCenter.set((Math.random()-0.5)*40, 0, (Math.random()-0.5)*40);

  for (var i = 0; i < bots.length; i++) scene.remove(bots[i].mesh);
  bots = [];
  for (var i = 0; i < BOT_COUNT; i++) bots.push(new Bot(scene, i, MAP_SIZE));

  for (var i = 0; i < bullets.length; i++) { bullets[i].recycle(); scene.remove(bullets[i].mesh); }
  bullets = [];
  for (var i = 0; i < grenades.length; i++) scene.remove(grenades[i].mesh);
  grenades = [];
  particles.clear();
  airdropTimer = 2400;

  playerWeapons = [{ ...WEAPONS[4] }, null]; // DEAGLE
  activeWeapon = 0;
  ammoInMag = playerWeapons[0].magSize;
  ammoReserve = 30;

  gunModel.setVisible(true);
  gunModel.stopReload();

  UI.showHUD();
  UI.updateHealth(playerHealth); UI.updateArmor(playerArmor);
  UI.updateAmmo(ammoInMag, ammoReserve);
  UI.updateWeaponSlots(playerWeapons, activeWeapon);
  UI.updateAlive(BOT_COUNT + 1); UI.updateKills(0);
}

function backToLobby() {
  gameState = 'lobby';
  UI.showLobby();
  gunModel.setVisible(false);
  for (var i = 0; i < bullets.length; i++) { bullets[i].recycle(); scene.remove(bullets[i].mesh); }
  bullets = [];
  for (var i = 0; i < grenades.length; i++) scene.remove(grenades[i].mesh);
  grenades = [];
  particles.clear();
  if (parachuteMesh) parachuteMesh.visible = false;
}

// === INPUT ===
function setupInput() {
  document.addEventListener('keydown', function(e) { keys[e.code] = true; });
  document.addEventListener('keyup', function(e) { keys[e.code] = false; if (e.code === 'ShiftLeft') isSprinting = false; });

  document.addEventListener('mousedown', function(e) {
    if (e.button === 0) mouseDown = true;
    if (e.button === 2) { isScoped = true; gunModel.isADS = true; document.getElementById('scope-overlay').style.display = 'block'; camera.fov = 40; camera.updateProjectionMatrix(); }
    if (!isMobile && (gameState === 'playing' || gameState === 'dropping')) renderer.domElement.requestPointerLock();
  });
  document.addEventListener('mouseup', function(e) {
    if (e.button === 0) mouseDown = false;
    if (e.button === 2) { isScoped = false; gunModel.isADS = false; document.getElementById('scope-overlay').style.display = 'none'; camera.fov = 75; camera.updateProjectionMatrix(); }
  });
  document.addEventListener('mousemove', function(e) {
    if (document.pointerLockElement || isMobile) {
      lastMouseX = e.movementX || 0; lastMouseY = e.movementY || 0;
      camYaw -= e.movementX * sensitivity;
      camPitch = Math.max(-1.2, Math.min(1.0, camPitch - e.movementY * sensitivity));
    }
  });
  document.addEventListener('contextmenu', function(e) { e.preventDefault(); });
}

// === WEAPON ACTIONS ===
function switchWeapon(slot) {
  if (!playerWeapons[slot] || slot === activeWeapon) return;
  activeWeapon = slot;
  ammoInMag = playerWeapons[slot].magSize;
  isReloading = false;
  gunModel.stopReload();
  UI.updateWeaponSlots(playerWeapons, activeWeapon);
  UI.updateAmmo(ammoInMag, ammoReserve);
}

function startReload() {
  var wep = playerWeapons[activeWeapon];
  if (!wep || isReloading || ammoInMag >= wep.magSize || ammoReserve <= 0) return;
  isReloading = true; reloadTimer = wep.reloadTime;
  playSound('reload');
  gunModel.startReload();
}

function toggleCrouch() { isCrouching = !isCrouching; isProne = false; isSliding = false; }
function toggleProne() { isProne = !isProne; isCrouching = false; isSliding = false; }

function startSlide() {
  if (!isSprinting && !mobileSprinting) return;
  isSliding = true; slideTimer = 30; // ~0.5s
  isCrouching = true; isProne = false;
}

function shoot() {
  var wep = playerWeapons[activeWeapon];
  if (!wep || isReloading || ammoInMag <= 0) return;
  var now = Date.now();
  if (now - lastShotTime < wep.fireRate) return;
  lastShotTime = now;
  ammoInMag--;
  UI.updateAmmo(ammoInMag, ammoReserve);
  playSound(wep.sound, 0.3);
  vibrate(20);

  var camDir = _tv1.set(0, 0, -1).applyQuaternion(camera.quaternion);
  createMuzzleFlash(scene, camera.position.clone(), camDir);
  gunModel.triggerRecoil();

  camPitch += wep.recoilY * (0.5 + Math.random() * 0.5);
  camYaw += (Math.random() - 0.5) * wep.recoilX;

  if (wep.isGrenade) { throwGrenade(); return; }

  var pellets = wep.pellets || 1;
  for (var p = 0; p < pellets; p++) {
    var dir = camDir.clone();
    dir.x += (Math.random()-0.5) * wep.spread;
    dir.y += (Math.random()-0.5) * wep.spread * 0.6;
    dir.normalize();
    dir = getAimAssistDir(camera, player.position, bots, dir);
    var bullet = new Bullet(camera.position.clone(), dir, wep, 'player');
    bullets.push(bullet);
    scene.add(bullet.mesh);
  }
  if (ammoInMag <= 0 && ammoReserve > 0) startReload();
}

function throwGrenade() {
  var camDir = _tv1.set(0, 0, -1).applyQuaternion(camera.quaternion);
  var g = new Grenade(camera.position.clone(), camDir);
  grenades.push(g); scene.add(g.mesh);
}

function tryPickup() {
  var pos = player.position;
  var closest = null, closestDist = 5;
  for (var i = 0; i < lootBoxes.length; i++) {
    var l = lootBoxes[i]; if (l.collected) continue;
    var d = pos.distanceTo(l.mesh.position);
    if (d < closestDist) { closestDist = d; closest = l; }
  }
  if (!closest) return;
  closest.collected = true; scene.remove(closest.mesh);
  if (closest.beam) scene.remove(closest.beam);
  playSound('pickup'); vibrate(15);

  if (closest.type === 'weapon') {
    if (!playerWeapons[0]) { playerWeapons[0] = { ...closest.data }; activeWeapon = 0; }
    else if (!playerWeapons[1]) { playerWeapons[1] = { ...closest.data }; }
    else { playerWeapons[activeWeapon] = { ...closest.data }; }
    ammoInMag = closest.data.magSize;
    ammoReserve = closest.data.magSize * 3;
    UI.updateWeaponSlots(playerWeapons, activeWeapon);
  } else if (closest.type === 'health') { playerHealth = Math.min(100, playerHealth + closest.data); UI.updateHealth(playerHealth); }
  else if (closest.type === 'armor') { playerArmor = Math.min(100, playerArmor + closest.data); UI.updateArmor(playerArmor); }
  else if (closest.type === 'ammo') { ammoReserve += closest.data; }
  UI.updateAmmo(ammoInMag, ammoReserve);
}

// === AIRDROP ===
function spawnAirdrop() {
  var geo = new THREE.BoxGeometry(2, 1.5, 2);
  var mat = new THREE.MeshLambertMaterial({ color: 0xff4444, emissive: 0xff2222, emissiveIntensity: 0.25 });
  var mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(zoneCenter.x + (Math.random()-0.5)*zoneRadius, 100, zoneCenter.z + (Math.random()-0.5)*zoneRadius);
  scene.add(mesh); airdrops.push({ mesh: mesh, falling: true, opened: false });
}

// === UPDATE ===
function update(now, dt) {
  if (gameState === 'lobby' || gameState === 'ended') return;

  resetSoundThrottle();
  updateMuzzleFlash();
  if (shakeIntensity > 0.001) shakeIntensity *= 0.88; else shakeIntensity = 0;

  // === DROPPING ===
  if (gameState === 'dropping') {
    var fallSpeed = parachuteDeployed ? 0.3 : 1.2;
    player.position.y -= fallSpeed;
    if (parachuteMesh) {
      parachuteMesh.visible = parachuteDeployed;
      parachuteMesh.position.set(player.position.x, player.position.y + 5, player.position.z);
    }
    if (isMobile) { player.position.x += joystickInput.x * 0.5; player.position.z += -joystickInput.y * 0.5; }
    if (keys['KeyW']) player.position.z -= 0.4;
    if (keys['KeyS']) player.position.z += 0.4;
    if (keys['KeyA']) player.position.x -= 0.4;
    if (keys['KeyD']) player.position.x += 0.4;
    if (keys['Space'] && !parachuteDeployed) parachuteDeployed = true;
    var gy = getTerrainHeight(player.position.x, player.position.z);
    if (player.position.y <= gy + 1.7) {
      player.position.y = gy + 1.7; gameState = 'playing';
      if (parachuteMesh) parachuteMesh.visible = false;
      particles.emit(player.position, 0xaa9966, 5, 0.15, 25);
      vibrate(40);
    }
    camera.position.copy(player.position);
    camera.rotation.set(camPitch, camYaw, 0, 'YXZ');
    gunModel.update(false, false, 0, 0);
    return;
  }

  // === PLAYING ===
  sensitivity = UI.settings.sensitivity * 0.0005;

  // Mobile aim smoothing
  if (isMobile) {
    var aim = consumeAimInput(UI.settings.sensitivity * 0.0006);
    camYaw -= aim.x; camPitch = Math.max(-1.0, Math.min(1.0, camPitch - aim.y));
  }

  // Keys
  if (keys['KeyR']) { keys['KeyR'] = false; startReload(); }
  if (keys['KeyF']) { keys['KeyF'] = false; tryPickup(); }
  if (keys['KeyG']) { keys['KeyG'] = false; throwGrenade(); }
  if (keys['Digit1']) switchWeapon(0);
  if (keys['Digit2']) switchWeapon(1);
  if (keys['ShiftLeft']) isSprinting = true;
  if (keys['KeyC']) { keys['KeyC'] = false; if (isSprinting) startSlide(); else toggleCrouch(); }
  if (keys['KeyZ']) { keys['KeyZ'] = false; toggleProne(); }

  // Slide timer
  if (isSliding) { slideTimer--; if (slideTimer <= 0) { isSliding = false; } }

  // Movement
  var moveSpeed = isProne ? 0.06 : isSliding ? 0.45 : isCrouching ? 0.1 : isSprinting ? 0.35 : 0.22;
  var fx = Math.sin(camYaw), fz = Math.cos(camYaw);
  var rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
  var isMoving = false;

  if (keys['KeyW']) { player.position.x -= fx * moveSpeed; player.position.z -= fz * moveSpeed; isMoving = true; }
  if (keys['KeyS']) { player.position.x += fx * moveSpeed; player.position.z += fz * moveSpeed; isMoving = true; }
  if (keys['KeyA']) { player.position.x -= rx * moveSpeed; player.position.z -= rz * moveSpeed; isMoving = true; }
  if (keys['KeyD']) { player.position.x += rx * moveSpeed; player.position.z += rz * moveSpeed; isMoving = true; }

  if (updateMobileMovement(player, camYaw, isSprinting)) isMoving = true;

  // Footsteps
  if (isMoving && frameCount % 18 === 0) {
    var ttype = getTerrainType(player.position.x, player.position.z);
    playSound(ttype === 'dirt' ? 'footstep_dirt' : ttype === 'water' ? 'footstep' : 'footstep_concrete');
  }

  // Jump + gravity
  if (keys['Space'] && onGround) { velocityY = JUMP_FORCE; onGround = false; }
  velocityY -= GRAVITY;
  player.position.y += velocityY;
  var groundY = getTerrainHeight(player.position.x, player.position.z);
  var eyeH = isProne ? 0.5 : isCrouching ? 1.0 : 1.7;
  if (player.position.y <= groundY + eyeH) { player.position.y = groundY + eyeH; velocityY = 0; onGround = true; }

  // Clamp
  var limit = MAP_SIZE * 0.49;
  player.position.x = Math.max(-limit, Math.min(limit, player.position.x));
  player.position.z = Math.max(-limit, Math.min(limit, player.position.z));

  // Camera
  camera.position.copy(player.position);
  camera.rotation.set(camPitch, camYaw, 0, 'YXZ');
  // Screen shake
  if (shakeIntensity > 0) {
    camera.position.x += (Math.random()-0.5) * shakeIntensity;
    camera.position.y += (Math.random()-0.5) * shakeIntensity * 0.5;
  }

  // Gun model
  gunModel.update(isMoving, isSprinting, lastMouseX, lastMouseY);
  lastMouseX *= 0.8; lastMouseY *= 0.8;

  // Crosshair
  UI.updateCrosshair(isMoving, false);

  // Auto-fire
  var wep = playerWeapons[activeWeapon];
  if (wep && wep.auto && (mouseDown || mobileFireHeld) && !isReloading && ammoInMag > 0) shoot();

  // Reload
  if (isReloading) {
    reloadTimer -= 16.67;
    if (reloadTimer <= 0) {
      isReloading = false;
      var need = playerWeapons[activeWeapon].magSize - ammoInMag;
      var avail = Math.min(need, ammoReserve);
      ammoInMag += avail; ammoReserve -= avail;
      UI.updateAmmo(ammoInMag, ammoReserve);
      gunModel.stopReload();
    }
  }

  // === BULLETS ===
  for (var i = bullets.length - 1; i >= 0; i--) {
    var b = bullets[i];
    if (!b.update()) { b.recycle(); scene.remove(b.mesh); bullets.splice(i, 1); continue; }
    if (b.ownerId === 'player') {
      for (var bi = 0; bi < bots.length; bi++) {
        var bot = bots[bi]; if (!bot.alive) continue;
        var dist = b.pos.distanceTo(bot.mesh.position);
        if (dist < 1.5) {
          var headDist = Math.abs(b.pos.y - (bot.mesh.position.y + bot.headY));
          var isHS = headDist < 0.4;
          var dmg = isHS ? b.damage * b.headMult : b.damage;
          var result = bot.takeDamage(dmg);
          totalDamage += dmg;
          UI.showHitMarker(); playSound('hit'); vibrate(15);
          particles.emit(b.pos, 0xff2222, 3, 0.12, 20);

          if (result.knocked) {
            UI.addKillFeed('You', bot.name, isHS);
            UI.showKillBanner(bot.name);
            if (isHS) UI.showHeadshot();
            UI.showKillFlash(); playSound('kill'); vibrate([50, 30, 50]);
            kills++;
            UI.updateKills(kills);
            UI.killStreak++; UI.killStreakTimer = 180;
            if (UI.killStreak >= 2) UI.showKillStreak(UI.killStreak);
          }
          if (result.killed) {
            UI.updateAlive(bots.filter(function(x) { return x.alive; }).length + 1);
          }
          b.recycle(); scene.remove(b.mesh); bullets.splice(i, 1); break;
        }
      }
    } else {
      // Bot bullet hitting player
      if (b.pos.distanceTo(player.position) < 1.5) {
        var dmg = b.damage;
        if (playerArmor > 0) { var ab = Math.min(playerArmor, dmg*0.5); playerArmor -= ab; dmg -= ab; UI.updateArmor(playerArmor); }
        playerHealth -= dmg;
        UI.updateHealth(playerHealth); UI.showDamageVignette(); vibrate(50);
        // Damage direction
        var angle = Math.atan2(b.dir.x, b.dir.z) - camYaw;
        UI.showDamageDirection(angle);
        b.recycle(); scene.remove(b.mesh); bullets.splice(i, 1);
        if (playerHealth <= 0) { gameOver(false); return; }
      }
    }
  }

  // === GRENADES ===
  for (var i = grenades.length - 1; i >= 0; i--) {
    var g = grenades[i];
    if (!g.update()) {
      playSound('explode', 0.4, g.pos.distanceTo(player.position));
      shakeIntensity = Math.max(0.05, 0.3 - g.pos.distanceTo(player.position) * 0.005);
      vibrate([100, 30, 100]);
      particles.emit(g.pos, 0xff6600, 6, 0.25, 35);
      for (var bi = 0; bi < bots.length; bi++) {
        var bot = bots[bi]; if (!bot.alive) continue;
        var d = g.pos.distanceTo(bot.mesh.position);
        if (d < g.blastRadius) {
          var gdmg = g.damage * (1 - d / g.blastRadius);
          var result = bot.takeDamage(gdmg); totalDamage += gdmg;
          if (result.knocked) { kills++; UI.updateKills(kills); UI.addKillFeed('You', bot.name, false); UI.showKillBanner(bot.name); }
          if (result.killed) UI.updateAlive(bots.filter(function(x) { return x.alive; }).length + 1);
        }
      }
      var dp = g.pos.distanceTo(player.position);
      if (dp < g.blastRadius) { playerHealth -= g.damage * (1 - dp/g.blastRadius) * 0.5; UI.updateHealth(playerHealth); UI.showDamageVignette(); }
      scene.remove(g.mesh); grenades.splice(i, 1);
    }
  }

  // === BOTS ===
  for (var bi = 0; bi < bots.length; bi++) {
    var bot = bots[bi];
    bot.update(player.position, bots, zoneCenter, zoneRadius, now, getTerrainHeight, frameCount);
    if (bot.canShoot(now)) {
      if (bot.target === player.position) {
        _tv2.subVectors(player.position, bot.mesh.position).normalize();
        _tv2.x += (Math.random()-0.5)*0.08; _tv2.y += (Math.random()-0.5)*0.04;
        var bb = new Bullet(bot.mesh.position.clone().add(new THREE.Vector3(0,1.5,0)), _tv2, bot.weapon, 'bot-'+bot.id);
        bullets.push(bb); scene.add(bb.mesh);
        playSound(bot.weapon.sound, 0.08, bot.mesh.position.distanceTo(player.position));
      } else {
        // Bot vs bot
        for (var oi = 0; oi < bots.length; oi++) {
          var other = bots[oi];
          if (other === bot || !other.alive || other.knocked) continue;
          if (bot.mesh.position.distanceTo(other.mesh.position) < 35) {
            var result = other.takeDamage(bot.weapon.damage * (0.3 + Math.random()*0.4));
            if (result.knocked) { UI.addKillFeed(bot.name, other.name, false); }
            if (result.killed) UI.updateAlive(bots.filter(function(x) { return x.alive; }).length + 1);
            break;
          }
        }
      }
    }
  }

  // === Enemy health bar ===
  var aimDir = _tv3.set(0,0,-1).applyQuaternion(camera.quaternion);
  var showEnemyHP = false;
  for (var bi = 0; bi < bots.length; bi++) {
    var bot = bots[bi]; if (!bot.alive || bot.knocked) continue;
    _tv2.subVectors(bot.mesh.position, player.position);
    var bd = _tv2.length();
    if (bd > 30 || bd < 1) continue;
    _tv2.normalize();
    var ang = Math.acos(Math.max(-1, Math.min(1, aimDir.dot(_tv2))));
    if (ang < 0.1) {
      UI.updateEnemyHealth(true, bot.name, (bot.health / bot.maxHealth) * 100);
      UI.updateCrosshair(isMoving, true);
      showEnemyHP = true; break;
    }
  }
  if (!showEnemyHP) UI.updateEnemyHealth(false);

  // === ZONE ===
  zoneTimer--;
  if (zonePhase < ZONE_PHASES.length) {
    if (zoneTimer <= 0) {
      zoneTargetRadius = ZONE_PHASES[zonePhase].radius;
      zonePhase++;
      if (zonePhase < ZONE_PHASES.length) zoneTimer = ZONE_PHASES[zonePhase].delay;
    }
  }
  if (zoneRadius > zoneTargetRadius) {
    zoneRadius -= (zoneRadius - zoneTargetRadius) * 0.005;
    if (zoneRadius - zoneTargetRadius < 0.5) zoneRadius = zoneTargetRadius;
    if (frameCount % 40 === 0) updateZoneVisual();
  }

  // Zone damage
  var pDistZone = Math.sqrt((player.position.x-zoneCenter.x)*(player.position.x-zoneCenter.x) + (player.position.z-zoneCenter.z)*(player.position.z-zoneCenter.z));
  var outsideZone = pDistZone > zoneRadius && zonePhase > 0;
  UI.showZoneWarning(outsideZone);
  if (outsideZone) {
    playerHealth -= ZONE_PHASES[Math.min(zonePhase-1, ZONE_PHASES.length-1)].damage * 0.05;
    UI.updateHealth(playerHealth);
    if (frameCount % 60 === 0) UI.showDamageVignette();
    if (playerHealth <= 0) { gameOver(false); return; }
  }
  for (var bi = 0; bi < bots.length; bi++) {
    var bot = bots[bi]; if (!bot.alive) continue;
    var bd = Math.sqrt((bot.mesh.position.x-zoneCenter.x)*(bot.mesh.position.x-zoneCenter.x)+(bot.mesh.position.z-zoneCenter.z)*(bot.mesh.position.z-zoneCenter.z));
    if (bd > zoneRadius && zonePhase > 0) {
      bot.takeDamage(ZONE_PHASES[Math.min(zonePhase-1,ZONE_PHASES.length-1)].damage * 0.03);
      if (!bot.alive) { UI.addKillFeed('Zone', bot.name, false); UI.updateAlive(bots.filter(function(x){return x.alive;}).length+1); }
    }
  }

  var timerSec = Math.max(0, Math.ceil(zoneTimer / 60));
  UI.updateZoneTimer('Zone ' + (zonePhase+1) + ' | ' + timerSec + 's');

  // Pickup hint + auto-pickup on mobile
  var nearLoot = false;
  for (var i = 0; i < lootBoxes.length; i++) {
    var l = lootBoxes[i]; if (l.collected) continue;
    var d = player.position.distanceTo(l.mesh.position);
    if (d < 3 && isMobile) { tryPickup(); break; }
    if (d < 5) {
      nearLoot = true;
      var label = l.type === 'weapon' ? l.data.name : l.type.toUpperCase();
      UI.showPickupHint(true, isMobile ? 'Tap \ud83d\udce6 — ' + label : '[F] Pick up ' + label);
      break;
    }
  }
  if (!nearLoot) UI.showPickupHint(false);

  // Loot box bobbing (throttled)
  if (frameCount % 3 === 0) {
    for (var i = 0; i < lootBoxes.length; i++) {
      var l = lootBoxes[i]; if (l.collected) continue;
      l.mesh.rotation.y += 0.03;
      l.mesh.position.y = l.baseY + Math.sin(now * 0.002 + i) * 0.15;
    }
  }

  // Airdrop
  airdropTimer--;
  if (airdropTimer <= 0) { spawnAirdrop(); airdropTimer = 3600; }
  for (var i = 0; i < airdrops.length; i++) {
    var ad = airdrops[i];
    if (ad.falling) {
      ad.mesh.position.y -= 0.3;
      var agy = getTerrainHeight(ad.mesh.position.x, ad.mesh.position.z);
      if (ad.mesh.position.y <= agy + 0.75) { ad.mesh.position.y = agy + 0.75; ad.falling = false; }
    }
    if (!ad.opened && !ad.falling && player.position.distanceTo(ad.mesh.position) < 4) {
      if (keys['KeyF'] || (isMobile && player.position.distanceTo(ad.mesh.position) < 3)) {
        ad.opened = true; ad.mesh.material.color.setHex(0x444444); ad.mesh.material.emissiveIntensity = 0;
        playerWeapons[1] = { ...WEAPONS[2] }; ammoReserve += 20;
        playerHealth = Math.min(100, playerHealth+50); playerArmor = Math.min(100, playerArmor+50);
        UI.updateWeaponSlots(playerWeapons, activeWeapon);
        UI.updateHealth(playerHealth); UI.updateArmor(playerArmor);
        playSound('pickup'); vibrate(30);
      }
    }
  }

  // Particles
  particles.update();

  // Kill streak decay
  if (UI.killStreakTimer > 0) { UI.killStreakTimer--; if (UI.killStreakTimer <= 0) UI.killStreak = 0; }

  // Minimap (throttled in UI)
  UI.drawMinimap(player.position, camYaw, bots, buildings, roads, zoneCenter, zoneRadius, MAP_SIZE);

  // Win check
  if (bots.filter(function(b){return b.alive;}).length === 0) { gameOver(true); }

  frameCount++;
}

function gameOver(won) {
  gameState = 'ended';
  var survivalTime = (Date.now() - matchStartTime) / 1000;
  var aliveCount = bots.filter(function(b){return b.alive;}).length;
  UI.showGameOver(won, { placement: won ? 1 : aliveCount+1, kills: kills, damage: totalDamage, time: survivalTime });
  gunModel.setVisible(false);
  if (document.pointerLockElement) document.exitPointerLock();
  vibrate(won ? [100,50,100,50,200] : [200,100,200]);
}

// === ANIMATE ===
function animate(timestamp) {
  requestAnimationFrame(animate);

  // FPS limiting
  var elapsed = timestamp - lastFrameTime;
  var fpsLimit = batterySaver ? 33.33 : (UI.settings.fpsLimit === 30 ? 33.33 : 16.0);
  if (elapsed < fpsLimit) return;
  lastFrameTime = timestamp;

  // FPS counter
  frameCount++;
  if (timestamp - fpsTime > 1000) {
    currentFPS = frameCount;
    frameCount = 0;
    fpsTime = timestamp;
    if (gameState === 'playing' || gameState === 'dropping') {
      UI.updateFPS(currentFPS);
      // Auto quality adjustment
      UI.checkAutoQuality(currentFPS, applyGraphics);
    }
  }

  update(Date.now(), elapsed);
  renderer.info.reset();
  renderer.render(scene, camera);
}

// === BOOT SEQUENCE ===
window.addEventListener('load', function() {
  UI.initSplash(function() {
    document.getElementById('lobby').style.display = 'flex';
    // Defer heavy init
    requestAnimationFrame(function() {
      requestAnimationFrame(function() {
        init();
      });
    });
  });
});
