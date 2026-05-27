/* bots.js — Optimized AI with distance throttling + sleep mode */
'use strict';

var BOT_COUNT = 10;
var BOT_NAMES = ['Shadow','Viper','Ghost','Phoenix','Storm','Blaze','Raven','Cobra','Wolf','Hawk','Frost','Thunder','Blade','Raptor','Fury','Titan','Reaper','Ninja','Sniper','Tank'];

// Shared geos
var _botBodyGeo = null, _botHeadGeo = null, _botHeadMat = null;
var _botColors = [0x556644,0x665544,0x445566,0x554455,0x446644,0x664455,0x556655,0x555544,0x445555,0x554466];
// Reusable temp vectors (avoid GC)
var _tmpV1 = null, _tmpV2 = null;

function _ensureBotGeos() {
  if (!_botBodyGeo) {
    _botBodyGeo = new THREE.CylinderGeometry(0.4, 0.35, 1.6, 5);
    _botHeadGeo = new THREE.SphereGeometry(0.25, 5, 5);
    _botHeadMat = new THREE.MeshLambertMaterial({ color: 0xddbb88 });
    _tmpV1 = new THREE.Vector3();
    _tmpV2 = new THREE.Vector3();
  }
}

function Bot(scene, id, mapSize) {
  _ensureBotGeos();
  this.id = id;
  this.name = BOT_NAMES[id % BOT_NAMES.length];
  this.alive = true;
  this.health = 100;
  this.maxHealth = 100;
  this.armor = Math.random() > 0.6 ? 30 + Math.random() * 30 : 0;
  this.state = 'roam';
  this.stateTimer = 0;
  this.weapon = WEAPONS[Math.floor(Math.random() * 5)];
  this.lastShot = 0;
  this.target = null;
  this.speed = 0.15 + Math.random() * 0.1;
  this.accuracy = 0.3 + Math.random() * 0.4;
  this.roamTarget = new THREE.Vector3();
  this.mapSize = mapSize;
  this.knocked = false;
  this.knockTimer = 0;
  this.knockDuration = 180;
  // Distance throttle
  this._updateSkip = 0;
  this._sleeping = false;

  var mat = new THREE.MeshLambertMaterial({ color: _botColors[id % _botColors.length] });
  this.mesh = new THREE.Group();
  this.bodyMesh = new THREE.Mesh(_botBodyGeo, mat);
  this.bodyMesh.position.y = 0.8;
  this.mesh.add(this.bodyMesh);
  this.headMesh = new THREE.Mesh(_botHeadGeo, _botHeadMat);
  this.headMesh.position.y = 1.85;
  this.mesh.add(this.headMesh);
  this.headY = 1.85;

  var angle = Math.random() * Math.PI * 2;
  var dist = 80 + Math.random() * (mapSize * 0.4);
  this.mesh.position.set(Math.cos(angle) * dist, 0, Math.sin(angle) * dist);
  this.pickNewRoamTarget();
  scene.add(this.mesh);
}

Bot.prototype.pickNewRoamTarget = function() {
  var range = this.mapSize * 0.35;
  this.roamTarget.set((Math.random()-0.5)*range*2, 0, (Math.random()-0.5)*range*2);
};

Bot.prototype.update = function(playerPos, otherBots, zoneCenter, zoneRadius, now, getTerrainHeight, frameNum) {
  if (!this.alive) return;

  // Distance-based throttle
  var pos = this.mesh.position;
  var dx = pos.x - playerPos.x, dz = pos.z - playerPos.z;
  var distSq = dx * dx + dz * dz;

  // Sleep mode: >200m away — skip everything
  if (distSq > 40000) {
    this._sleeping = true;
    return;
  }
  this._sleeping = false;

  // Throttle: >100m away — update every 3rd frame, >150m every 8th
  if (distSq > 22500 && (frameNum % 8) !== (this.id % 8)) return;
  if (distSq > 10000 && (frameNum % 3) !== (this.id % 3)) return;

  // Knocked state
  if (this.knocked) {
    this.knockTimer++;
    this.bodyMesh.rotation.x = Math.PI * 0.4;
    this.headMesh.position.y = 0.5;
    this.bodyMesh.position.y = 0.3;
    pos.x += Math.sin(now * 0.001 + this.id) * 0.02;
    pos.z += Math.cos(now * 0.001 + this.id) * 0.02;
    if (getTerrainHeight) pos.y = getTerrainHeight(pos.x, pos.z);
    if (this.knockTimer >= this.knockDuration) { this.alive = false; this.mesh.visible = false; }
    return;
  }

  if (getTerrainHeight) pos.y = getTerrainHeight(pos.x, pos.z);

  // Zone flee check
  _tmpV1.set(pos.x - zoneCenter.x, 0, pos.z - zoneCenter.z);
  var distToZone = _tmpV1.length();
  if (distToZone > zoneRadius * 0.85) this.state = 'flee';

  this.stateTimer++;
  var distToPlayer = Math.sqrt(distSq);

  if (this.state !== 'flee') {
    if (distToPlayer < 60) {
      this.state = distToPlayer < 35 ? 'engage' : 'approach';
      this.target = playerPos;
    } else {
      var closest = null, closestDist = 50;
      for (var bi = 0; bi < otherBots.length; bi++) {
        var b = otherBots[bi];
        if (b === this || !b.alive || b.knocked || b._sleeping) continue;
        _tmpV2.subVectors(b.mesh.position, pos);
        var bd = _tmpV2.length();
        if (bd < closestDist) { closestDist = bd; closest = b; }
      }
      if (closest) {
        this.state = closestDist < 30 ? 'engage' : 'approach';
        this.target = closest.mesh.position;
      } else if (this.stateTimer > 300) {
        this.state = 'roam';
        this.pickNewRoamTarget();
        this.stateTimer = 0;
      }
    }
  }

  // Execute movement
  switch (this.state) {
    case 'roam':
      _tmpV1.subVectors(this.roamTarget, pos).normalize();
      pos.x += _tmpV1.x * this.speed * 0.5;
      pos.z += _tmpV1.z * this.speed * 0.5;
      _tmpV1.subVectors(this.roamTarget, pos);
      if (_tmpV1.lengthSq() < 25) this.pickNewRoamTarget();
      break;
    case 'approach':
      if (this.target) {
        _tmpV1.subVectors(this.target, pos).normalize();
        pos.x += _tmpV1.x * this.speed;
        pos.z += _tmpV1.z * this.speed;
      }
      break;
    case 'engage':
      if (this.target) {
        _tmpV1.subVectors(this.target, pos).normalize();
        this.mesh.lookAt(this.target.x, pos.y, this.target.z);
        // Strafe
        var strafe = Math.sin(now * 0.003 + this.id) * 0.07;
        pos.x += (-_tmpV1.z) * strafe;
        pos.z += _tmpV1.x * strafe;
        // Cover behavior: if low health, move away
        if (this.health < 40) {
          pos.x -= _tmpV1.x * this.speed * 0.5;
          pos.z -= _tmpV1.z * this.speed * 0.5;
        }
      }
      break;
    case 'flee':
      _tmpV1.subVectors(zoneCenter, pos).normalize();
      pos.x += _tmpV1.x * this.speed * 1.2;
      pos.z += _tmpV1.z * this.speed * 1.2;
      if (distToZone < zoneRadius * 0.6) { this.state = 'roam'; this.pickNewRoamTarget(); }
      break;
  }

  var limit = this.mapSize * 0.48;
  pos.x = Math.max(-limit, Math.min(limit, pos.x));
  pos.z = Math.max(-limit, Math.min(limit, pos.z));
};

Bot.prototype.canShoot = function(now) {
  if (this.knocked || this.state !== 'engage' || !this.target) return false;
  if (now - this.lastShot < this.weapon.fireRate * 3) return false;
  var dist = this.mesh.position.distanceTo(this.target);
  if (dist > this.weapon.range) return false;
  var hitChance = this.accuracy * Math.max(0.1, 1 - dist / this.weapon.range);
  if (Math.random() > hitChance) return false;
  this.lastShot = now;
  return true;
};

Bot.prototype.takeDamage = function(amount) {
  if (!this.alive) return { killed: false, knocked: false };
  var dmg = amount;
  if (this.armor > 0) { var ab = Math.min(this.armor, dmg * 0.5); this.armor -= ab; dmg -= ab; }
  this.health -= dmg;
  if (this.health <= 0) {
    this.health = 0;
    if (!this.knocked) {
      this.knocked = true; this.knockTimer = 0;
      playSound('knock');
      return { killed: false, knocked: true };
    } else {
      this.alive = false; this.mesh.visible = false;
      return { killed: true, knocked: false };
    }
  }
  return { killed: false, knocked: false };
};
