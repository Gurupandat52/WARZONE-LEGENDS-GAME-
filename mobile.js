/* mobile.js — Optimized touch controls, gyroscope, aim smoothing, vibration */
'use strict';

var isMobile = false;
var joystickInput = { x: 0, y: 0 };
var mobileFireHeld = false;
var mobileSprinting = false;
var mobileAiming = false;
var mobileJoystick = null;
var cameraTouch = null;
var rightThreshold = 0;

// Gyroscope
var gyroEnabled = false;
var gyroYaw = 0, gyroPitch = 0;
var gyroSensitivity = 0.5;

// Aim smoothing
var aimSmoothX = 0, aimSmoothY = 0;
var aimSmoothing = 0.6; // 0=instant, 1=very smooth

// Sliding
var isSliding = false;
var slideTimer = 0;

function detectMobile() {
  isMobile = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  return isMobile;
}

function recalcThreshold() { rightThreshold = window.innerWidth * 0.38; }

function initMobileControls(gameCallbacks) {
  if (!detectMobile()) return;
  document.getElementById('mobile-controls').style.display = 'block';
  recalcThreshold();
  window.addEventListener('resize', recalcThreshold);
  window.addEventListener('orientationchange', function() { setTimeout(recalcThreshold, 300); setTimeout(recalcThreshold, 600); });

  // Joystick
  var zone = document.getElementById('joystick-zone');
  mobileJoystick = nipplejs.create({ zone: zone, mode: 'dynamic', position: { left: '50%', top: '50%' }, color: 'rgba(255,140,0,0.5)', size: 105, restOpacity: 0.4, fadeTime: 80 });
  mobileJoystick.on('move', function(evt, data) {
    joystickInput.x = data.vector.x;
    joystickInput.y = data.vector.y;
    // Auto-sprint when joystick fully pushed
    var mag = Math.sqrt(data.vector.x * data.vector.x + data.vector.y * data.vector.y);
    if (mag > 0.92) mobileSprinting = true;
  });
  mobileJoystick.on('end', function() { joystickInput.x = 0; joystickInput.y = 0; mobileSprinting = false; });

  // Touch camera with ID tracking
  var isOnControl = function(el) {
    if (!el) return false;
    if (el.classList && (el.classList.contains('mobile-btn') || el.classList.contains('wep-sw'))) return true;
    if (el.id === 'joystick-zone' || (el.closest && el.closest('#joystick-zone'))) return true;
    if (el.closest && (el.closest('#left-extra') || el.closest('#top-mobile') || el.closest('#weapon-switch') || el.closest('#right-controls'))) return true;
    return false;
  };

  document.addEventListener('touchstart', function(e) {
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      var el = document.elementFromPoint(t.clientX, t.clientY);
      if (isOnControl(el)) continue;
      if (t.clientX > rightThreshold && cameraTouch === null) {
        cameraTouch = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    }
  }, { passive: true });

  document.addEventListener('touchmove', function(e) {
    if (cameraTouch === null) return;
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      if (t.identifier === cameraTouch.id) {
        var dx = t.clientX - cameraTouch.x;
        var dy = t.clientY - cameraTouch.y;
        // Aim smoothing: accumulate, game loop reads smoothed values
        aimSmoothX += dx;
        aimSmoothY += dy;
        cameraTouch.x = t.clientX;
        cameraTouch.y = t.clientY;
      }
    }
  }, { passive: true });

  document.addEventListener('touchend', function(e) {
    if (!cameraTouch) return;
    for (var i = 0; i < e.changedTouches.length; i++) { if (e.changedTouches[i].identifier === cameraTouch.id) cameraTouch = null; }
  }, { passive: true });
  document.addEventListener('touchcancel', function(e) {
    if (!cameraTouch) return;
    for (var i = 0; i < e.changedTouches.length; i++) { if (e.changedTouches[i].identifier === cameraTouch.id) cameraTouch = null; }
  }, { passive: true });

  // Buttons — all with stopPropagation
  var bind = function(id, onDown, onUp) {
    var el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('touchstart', function(e) { e.preventDefault(); e.stopPropagation(); if (onDown) onDown(); });
    if (onUp) {
      el.addEventListener('touchend', function(e) { e.stopPropagation(); onUp(); });
      el.addEventListener('touchcancel', function(e) { e.stopPropagation(); onUp(); });
    }
  };

  bind('fire-btn', function() { mobileFireHeld = true; if (gameCallbacks.onShoot) gameCallbacks.onShoot(); }, function() { mobileFireHeld = false; });
  bind('aim-btn', function() { mobileAiming = true; if (gameCallbacks.onAim) gameCallbacks.onAim(true); }, function() { mobileAiming = false; if (gameCallbacks.onAim) gameCallbacks.onAim(false); });
  bind('jump-btn', function() { if (gameCallbacks.onJump) gameCallbacks.onJump(); });
  bind('reload-btn', function() { if (gameCallbacks.onReload) gameCallbacks.onReload(); });
  bind('crouch-btn', function() {
    // Slide mechanic: if sprinting + crouch = slide
    if (mobileSprinting && gameCallbacks.onSlide) { gameCallbacks.onSlide(); }
    else if (gameCallbacks.onCrouch) gameCallbacks.onCrouch();
  });
  bind('prone-btn', function() { if (gameCallbacks.onProne) gameCallbacks.onProne(); });
  bind('sprint-btn', function() { mobileSprinting = true; }, function() { mobileSprinting = false; });
  bind('pickup-btn', function() { if (gameCallbacks.onPickup) gameCallbacks.onPickup(); });
  bind('grenade-btn', function() { if (gameCallbacks.onGrenade) gameCallbacks.onGrenade(); });

  // Weapon switch
  document.querySelectorAll('.wep-sw').forEach(function(btn) {
    btn.addEventListener('touchstart', function(e) {
      e.preventDefault(); e.stopPropagation();
      var slot = parseInt(btn.dataset.slot);
      document.querySelectorAll('.wep-sw').forEach(function(b) { b.classList.remove('active'); });
      btn.classList.add('active');
      if (gameCallbacks.onSwitchWeapon) gameCallbacks.onSwitchWeapon(slot);
    });
  });
}

// Read + clear smoothed aim input each frame
function consumeAimInput(sensitivity) {
  var outX = aimSmoothX * sensitivity;
  var outY = aimSmoothY * sensitivity;
  aimSmoothX *= (1 - aimSmoothing) * 0.3; // decay leftover
  aimSmoothY *= (1 - aimSmoothing) * 0.3;
  if (Math.abs(aimSmoothX) < 0.1) aimSmoothX = 0;
  if (Math.abs(aimSmoothY) < 0.1) aimSmoothY = 0;
  return { x: outX, y: outY };
}

function updateMobileMovement(player, camYaw, isSprinting) {
  if (!isMobile || (joystickInput.x === 0 && joystickInput.y === 0)) return false;
  var speed = (isSprinting || mobileSprinting) ? 0.35 : 0.22;
  if (isSliding) speed = 0.5;
  var fx = Math.sin(camYaw), fz = Math.cos(camYaw);
  var rx = Math.cos(camYaw), rz = -Math.sin(camYaw);
  player.position.x += (fx * -joystickInput.y + rx * joystickInput.x) * speed;
  player.position.z += (fz * -joystickInput.y + rz * joystickInput.x) * speed;
  return true;
}

// Gyroscope
function initGyroscope(onLook) {
  if (!window.DeviceOrientationEvent) return;
  var reqPerm = DeviceOrientationEvent.requestPermission;
  if (reqPerm) {
    reqPerm().then(function(s) { if (s === 'granted') _bindGyro(onLook); }).catch(function() {});
  } else {
    _bindGyro(onLook);
  }
}
function _bindGyro(onLook) {
  var lastAlpha = null, lastBeta = null;
  window.addEventListener('deviceorientation', function(e) {
    if (!gyroEnabled || e.alpha === null) return;
    if (lastAlpha === null) { lastAlpha = e.alpha; lastBeta = e.beta; return; }
    var da = e.alpha - lastAlpha;
    var db = e.beta - lastBeta;
    if (da > 180) da -= 360; if (da < -180) da += 360;
    if (Math.abs(da) < 0.01 && Math.abs(db) < 0.01) return;
    onLook(-da * gyroSensitivity, db * gyroSensitivity * 0.6);
    lastAlpha = e.alpha; lastBeta = e.beta;
  }, { passive: true });
}

// Aim assist
function getAimAssistDir(camera, playerPos, bots, baseDir) {
  if (!isMobile) return baseDir;
  var closest = null, closestAngle = 0.25;
  var camDir = baseDir.clone().normalize();
  for (var i = 0; i < bots.length; i++) {
    var bot = bots[i];
    if (!bot.alive || bot.knocked) continue;
    _tmpV1.subVectors(bot.mesh.position, playerPos);
    _tmpV1.y += 1.2;
    var dist = _tmpV1.length();
    if (dist > 80 || dist < 1) continue;
    _tmpV1.normalize();
    var angle = Math.acos(Math.max(-1, Math.min(1, camDir.dot(_tmpV1))));
    if (angle < closestAngle) { closestAngle = angle; closest = _tmpV1.clone(); }
  }
  if (closest) return baseDir.clone().lerp(closest, 0.4).normalize();
  return baseDir;
}
