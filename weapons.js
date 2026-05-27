/* weapons.js — Optimized weapons, audio pool, bullet pool, particles */
'use strict';

var WEAPONS = [
  { name:'AKM', damage:36, fireRate:100, recoilX:0.012, recoilY:0.03, magSize:30, reloadTime:2200, range:400, auto:true, sound:'ak', spread:0.025, tier:2 },
  { name:'M416', damage:31, fireRate:85, recoilX:0.008, recoilY:0.022, magSize:30, reloadTime:2000, range:400, auto:true, sound:'ar', spread:0.018, tier:2 },
  { name:'AWM', damage:120, fireRate:1800, recoilX:0.005, recoilY:0.06, magSize:5, reloadTime:3500, range:800, auto:false, sound:'sniper', spread:0.003, tier:3 },
  { name:'UMP45', damage:25, fireRate:70, recoilX:0.006, recoilY:0.016, magSize:25, reloadTime:1800, range:300, auto:true, sound:'smg', spread:0.022, tier:1 },
  { name:'DEAGLE', damage:62, fireRate:400, recoilX:0.02, recoilY:0.045, magSize:7, reloadTime:2000, range:250, auto:false, sound:'pistol', spread:0.015, tier:1 },
  { name:'S12K', damage:18, fireRate:300, recoilX:0.03, recoilY:0.05, magSize:5, reloadTime:2500, range:80, auto:false, sound:'shotgun', spread:0.08, pellets:8, tier:2 },
  { name:'FRAG', damage:100, fireRate:1000, recoilX:0, recoilY:0, magSize:1, reloadTime:0, range:30, auto:false, sound:'grenade', spread:0, isGrenade:true, tier:0 }
];

/* ===== BULLET with object pool ===== */
var _bulletGeo = null, _bulletMat = null;
var _bulletPool = [];

function _getBulletMesh() {
  if (_bulletPool.length > 0) {
    var m = _bulletPool.pop();
    m.visible = true;
    return m;
  }
  if (!_bulletGeo) {
    _bulletGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.2, 3);
    _bulletGeo.rotateX(Math.PI / 2);
    _bulletMat = new THREE.MeshBasicMaterial({ color: 0xffcc44, transparent: true, opacity: 0.6 });
  }
  return new THREE.Mesh(_bulletGeo, _bulletMat);
}

function Bullet(origin, direction, weapon, ownerId) {
  this.pos = origin.clone();
  this.dir = direction.clone().normalize();
  this.speed = 3.5;
  this.life = weapon.range / this.speed;
  this.age = 0;
  this.damage = weapon.damage;
  this.ownerId = ownerId;
  this.headMult = 2.5;
  this.mesh = _getBulletMesh();
  this.mesh.position.copy(this.pos);
  this.mesh.lookAt(this.pos.clone().add(this.dir));
}
Bullet.prototype.update = function() {
  this.pos.addScaledVector(this.dir, this.speed);
  this.mesh.position.copy(this.pos);
  this.age++;
  return this.age < this.life && this.pos.y > -1;
};
Bullet.prototype.recycle = function() {
  this.mesh.visible = false;
  _bulletPool.push(this.mesh);
};

/* ===== GRENADE ===== */
var _grenadeGeo = null, _grenadeMat = null;
function Grenade(origin, direction) {
  this.pos = origin.clone();
  this.vel = direction.clone().normalize().multiplyScalar(0.6);
  this.vel.y = 0.35;
  this.life = 180;
  this.age = 0;
  this.blastRadius = 15;
  this.damage = 100;
  if (!_grenadeGeo) { _grenadeGeo = new THREE.SphereGeometry(0.15, 5, 5); _grenadeMat = new THREE.MeshLambertMaterial({ color: 0x444444 }); }
  this.mesh = new THREE.Mesh(_grenadeGeo, _grenadeMat);
  this.mesh.position.copy(this.pos);
}
Grenade.prototype.update = function() {
  this.vel.y -= 0.012;
  this.pos.add(this.vel);
  if (this.pos.y < 0.15) { this.pos.y = 0.15; this.vel.y *= -0.3; this.vel.x *= 0.9; this.vel.z *= 0.9; }
  this.mesh.position.copy(this.pos);
  this.age++;
  return this.age < this.life;
};

/* ===== GUN MODEL (first-person) ===== */
function GunModel(camera) {
  this.camera = camera;
  this.group = new THREE.Group();
  var bodyMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
  var barrelMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
  var gripMat = new THREE.MeshLambertMaterial({ color: 0x443322 });
  this.body = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.45), bodyMat);
  this.body.position.set(0, -0.02, -0.15);
  this.group.add(this.body);
  this.barrel = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.3), barrelMat);
  this.barrel.position.set(0, 0.01, -0.4);
  this.group.add(this.barrel);
  this.grip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.05), gripMat);
  this.grip.position.set(0, -0.09, -0.05);
  this.grip.rotation.x = 0.2;
  this.group.add(this.grip);
  this.mag = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 0.035), new THREE.MeshLambertMaterial({ color: 0x444444 }));
  this.mag.position.set(0, -0.09, -0.15);
  this.group.add(this.mag);
  this.stock = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, 0.13), new THREE.MeshLambertMaterial({ color: 0x553322 }));
  this.stock.position.set(0, -0.01, 0.13);
  this.group.add(this.stock);
  this.restPos = new THREE.Vector3(0.2, -0.17, -0.33);
  this.adsPos = new THREE.Vector3(0, -0.12, -0.3);
  this.group.position.copy(this.restPos);
  camera.add(this.group);
  this.recoilOff = 0;
  this.swayX = 0; this.swayY = 0;
  this.bobPhase = 0;
  this.isADS = false;
  this.reloading = false; this.reloadPhase = 0;
  this._targetPos = new THREE.Vector3();
}
GunModel.prototype.triggerRecoil = function() { this.recoilOff = 0.035; };
GunModel.prototype.startReload = function() { this.reloading = true; this.reloadPhase = 0; };
GunModel.prototype.stopReload = function() { this.reloading = false; this.reloadPhase = 0; this.mag.position.set(0, -0.09, -0.15); };
GunModel.prototype.update = function(isMoving, isSprinting, mx, my) {
  if (this.recoilOff > 0.001) this.recoilOff *= 0.85; else this.recoilOff = 0;
  this.swayX += (mx * 0.0004 - this.swayX) * 0.08;
  this.swayY += (my * 0.0004 - this.swayY) * 0.08;
  this.swayX = Math.max(-0.015, Math.min(0.015, this.swayX));
  this.swayY = Math.max(-0.012, Math.min(0.012, this.swayY));
  var bobX = 0, bobY = 0;
  if (isMoving) {
    this.bobPhase += isSprinting ? 0.14 : 0.09;
    bobX = Math.sin(this.bobPhase) * 0.004;
    bobY = Math.abs(Math.cos(this.bobPhase)) * 0.003;
  } else {
    this.bobPhase += 0.015;
    bobX = Math.sin(this.bobPhase * 0.4) * 0.0008;
    bobY = Math.cos(this.bobPhase * 0.25) * 0.0008;
  }
  this._targetPos.copy(this.isADS ? this.adsPos : this.restPos);
  this.group.position.lerp(this._targetPos, 0.12);
  this.group.position.z -= this.recoilOff;
  this.group.position.x += this.swayX + bobX;
  this.group.position.y += this.swayY + bobY;
  if (this.reloading) {
    this.reloadPhase += 0.03;
    if (this.reloadPhase < 1) this.mag.position.y = -0.09 - this.reloadPhase * 0.13;
    else if (this.reloadPhase < 2) this.mag.position.y = -0.22 + (this.reloadPhase - 1) * 0.13;
    else this.stopReload();
  }
  this.swayX *= 0.94; this.swayY *= 0.94;
};
GunModel.prototype.setVisible = function(v) { this.group.visible = v; };

/* ===== PARTICLE SYSTEM (pooled, max 25) ===== */
var MAX_PARTICLES = 25;
var _particleGeo = null, _particleMats = {};
function _getParticleMat(color) {
  if (!_particleMats[color]) _particleMats[color] = new THREE.MeshBasicMaterial({ color: color, transparent: true, opacity: 0.7 });
  return _particleMats[color];
}

function ParticleSystem(scene) {
  this.scene = scene;
  this.particles = [];
  if (!_particleGeo) _particleGeo = new THREE.SphereGeometry(0.08, 3, 3);
}
ParticleSystem.prototype.emit = function(pos, color, count, speed, life) {
  var toEmit = Math.min(count, MAX_PARTICLES - this.particles.length);
  var mat = _getParticleMat(color);
  for (var i = 0; i < toEmit; i++) {
    var mesh = new THREE.Mesh(_particleGeo, mat);
    mesh.position.copy(pos);
    var vel = new THREE.Vector3((Math.random()-0.5)*speed, Math.random()*speed*0.7, (Math.random()-0.5)*speed);
    this.scene.add(mesh);
    this.particles.push({ mesh: mesh, vel: vel, life: life || 40, age: 0 });
  }
};
ParticleSystem.prototype.update = function() {
  for (var i = this.particles.length - 1; i >= 0; i--) {
    var p = this.particles[i];
    p.age++;
    p.vel.y -= 0.004;
    p.mesh.position.add(p.vel);
    p.mesh.material.opacity = Math.max(0, 0.7 * (1 - p.age / p.life));
    if (p.age >= p.life) {
      this.scene.remove(p.mesh);
      this.particles.splice(i, 1);
    }
  }
};
ParticleSystem.prototype.clear = function() {
  for (var i = 0; i < this.particles.length; i++) this.scene.remove(this.particles[i].mesh);
  this.particles.length = 0;
};

/* ===== MUZZLE FLASH (reused light) ===== */
var _muzzleLight = null;
var _muzzleTimer = 0;
function createMuzzleFlash(scene, pos, dir) {
  if (!_muzzleLight) { _muzzleLight = new THREE.PointLight(0xffaa33, 0, 12); scene.add(_muzzleLight); }
  _muzzleLight.position.copy(pos).addScaledVector(dir, 1.2);
  _muzzleLight.intensity = 2.5;
  _muzzleTimer = 4;
}
function updateMuzzleFlash() {
  if (_muzzleTimer > 0) { _muzzleTimer--; if (_muzzleTimer <= 0 && _muzzleLight) _muzzleLight.intensity = 0; }
}

/* ===== AUDIO — pooled + throttled ===== */
var audioCtx = null;
var masterVolume = 0.8;
var _soundsThisFrame = 0;
var _maxSoundsPerFrame = 3;

function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function resetSoundThrottle() { _soundsThisFrame = 0; }

function playSound(type, vol, dist) {
  if (_soundsThisFrame >= _maxSoundsPerFrame) return;
  _soundsThisFrame++;
  try {
    var ctx = ensureAudio();
    if (ctx.state === 'suspended') ctx.resume();
    var g = ctx.createGain();
    var distFactor = dist ? Math.max(0.05, 1 - dist / 200) : 1;
    g.gain.value = (vol || 0.25) * masterVolume * distFactor;
    g.connect(ctx.destination);

    if (type === 'ak' || type === 'ar' || type === 'smg') {
      var len = type === 'smg' ? 0.06 : 0.07;
      var buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random()*2-1) * Math.pow(1-i/d.length, 2);
      var n = ctx.createBufferSource(); n.buffer = buf;
      var f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = type === 'smg' ? 3000 : 1500;
      n.connect(f); f.connect(g); n.start();
    } else if (type === 'sniper') {
      var buf = ctx.createBuffer(1, ctx.sampleRate * 0.12, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random()*2-1) * Math.pow(1-i/d.length, 3) * 1.3;
      var n = ctx.createBufferSource(); n.buffer = buf; n.connect(g); n.start();
    } else if (type === 'pistol') {
      var o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 200;
      o.connect(g); o.start(); o.stop(ctx.currentTime + 0.05);
    } else if (type === 'shotgun') {
      var buf = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random()*2-1) * Math.pow(1-i/d.length, 1.5);
      var n = ctx.createBufferSource(); n.buffer = buf; n.connect(g); n.start();
    } else if (type === 'hit') {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 800;
      g.gain.value = 0.12 * masterVolume; o.connect(g); o.start(); o.stop(ctx.currentTime + 0.04);
    } else if (type === 'kill') {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 1200;
      g.gain.value = 0.18 * masterVolume; o.connect(g); o.start();
      o.frequency.linearRampToValueAtTime(600, ctx.currentTime + 0.12); o.stop(ctx.currentTime + 0.15);
    } else if (type === 'pickup') {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 500;
      g.gain.value = 0.1 * masterVolume; o.connect(g); o.start();
      o.frequency.linearRampToValueAtTime(900, ctx.currentTime + 0.08); o.stop(ctx.currentTime + 0.1);
    } else if (type === 'explode') {
      var buf = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < d.length; i++) d[i] = (Math.random()*2-1) * Math.pow(1-i/d.length, 1.2) * 1.8;
      var n = ctx.createBufferSource(); n.buffer = buf;
      g.gain.value = 0.5 * masterVolume * distFactor; n.connect(g); n.start();
    } else if (type === 'reload') {
      var o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 300;
      g.gain.value = 0.07 * masterVolume; o.connect(g); o.start();
      o.frequency.setValueAtTime(400, ctx.currentTime + 0.08); o.stop(ctx.currentTime + 0.15);
    } else if (type === 'footstep' || type === 'footstep_dirt' || type === 'footstep_concrete') {
      var buf = ctx.createBuffer(1, ctx.sampleRate * 0.03, ctx.sampleRate);
      var d = buf.getChannelData(0);
      var freq = type === 'footstep_concrete' ? 0.6 : type === 'footstep_dirt' ? 0.2 : 0.3;
      for (var i = 0; i < d.length; i++) d[i] = (Math.random()*2-1) * freq * (1-i/d.length);
      var n = ctx.createBufferSource(); n.buffer = buf;
      g.gain.value = 0.04 * masterVolume; n.connect(g); n.start();
    } else if (type === 'knock') {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 400;
      g.gain.value = 0.1 * masterVolume; o.connect(g); o.start();
      o.frequency.linearRampToValueAtTime(150, ctx.currentTime + 0.2); o.stop(ctx.currentTime + 0.25);
    }
  } catch(e) {}
}

/* ===== VIBRATION ===== */
var vibrationEnabled = true;
function vibrate(pattern) {
  if (vibrationEnabled && navigator.vibrate) {
    try { navigator.vibrate(pattern); } catch(e) {}
  }
}
