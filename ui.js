/* ui.js — Optimized UI: no blur, throttled updates, splash, install */
'use strict';

var UI = {
  settings: { sensitivity: 8, graphics: 'low', fpsLimit: 60, volume: 80 },
  killStreak: 0, killStreakTimer: 0,
  _minimapFrame: 0,
  _fpsHistory: [],
  _autoQualityTimer: 0,

  init: function(callbacks) {
    var self = this;
    // Mode nav
    document.querySelectorAll('.nav-btn[data-mode]').forEach(function(btn) {
      btn.addEventListener('click', function() {
        document.querySelectorAll('.nav-btn[data-mode]').forEach(function(b) { b.classList.remove('active'); });
        btn.classList.add('active');
        document.getElementById('mode-desc').textContent = btn.dataset.mode === 'tdm' ? '5v5 Team Deathmatch. First to 40 kills wins.' : '50 players drop onto an island. Last one standing wins.';
      });
    });
    document.querySelectorAll('.mode-opt').forEach(function(btn) {
      btn.addEventListener('click', function() { document.querySelectorAll('.mode-opt').forEach(function(b) { b.classList.remove('active'); }); btn.classList.add('active'); });
    });
    document.getElementById('start-btn').addEventListener('click', function() { if (callbacks.onStart) callbacks.onStart(); });
    document.getElementById('back-lobby-btn').addEventListener('click', function() { if (callbacks.onBackToLobby) callbacks.onBackToLobby(); });
    document.getElementById('settings-btn').addEventListener('click', function() { document.getElementById('settings-modal').style.display = 'flex'; });
    document.getElementById('settings-close').addEventListener('click', function() { document.getElementById('settings-modal').style.display = 'none'; });

    // Low GFX button
    var lowBtn = document.getElementById('low-gfx-btn');
    lowBtn.addEventListener('click', function() { self.settings.graphics = 'low'; lowBtn.textContent = 'LOW GFX \u2713'; lowBtn.classList.add('active'); if (callbacks.onGraphicsChange) callbacks.onGraphicsChange('low'); });

    // Sliders
    var sensSlider = document.getElementById('sensitivity-slider'), sensVal = document.getElementById('sensitivity-val');
    sensSlider.addEventListener('input', function() { self.settings.sensitivity = parseInt(sensSlider.value); sensVal.textContent = sensSlider.value; });
    document.getElementById('graphics-select').addEventListener('change', function(e) { self.settings.graphics = e.target.value; if (callbacks.onGraphicsChange) callbacks.onGraphicsChange(e.target.value); });
    document.getElementById('fps-select').addEventListener('change', function(e) { self.settings.fpsLimit = parseInt(e.target.value); });
    var volSlider = document.getElementById('volume-slider'), volVal = document.getElementById('volume-val');
    volSlider.addEventListener('input', function() { self.settings.volume = parseInt(volSlider.value); volVal.textContent = volSlider.value; masterVolume = self.settings.volume / 100; });

    // Toggle buttons
    document.getElementById('gyro-toggle').addEventListener('click', function() {
      gyroEnabled = !gyroEnabled;
      this.textContent = gyroEnabled ? 'ON' : 'OFF';
      this.classList.toggle('on', gyroEnabled);
      if (gyroEnabled && callbacks.onGyroEnable) callbacks.onGyroEnable();
    });
    document.getElementById('vibration-toggle').addEventListener('click', function() {
      vibrationEnabled = !vibrationEnabled;
      this.textContent = vibrationEnabled ? 'ON' : 'OFF';
      this.classList.toggle('on', vibrationEnabled);
    });
    document.getElementById('battery-toggle').addEventListener('click', function() {
      var isOn = this.classList.toggle('on');
      this.textContent = isOn ? 'ON' : 'OFF';
      if (callbacks.onBatterySaver) callbacks.onBatterySaver(isOn);
    });

    // Lobby particles (lightweight)
    this.initLobbyParticles();
  },

  initLobbyParticles: function() {
    var canvas = document.getElementById('lobby-particles');
    if (!canvas) return;
    var ctx = canvas.getContext('2d');
    var pts = [], w, h;
    function resize() { w = canvas.width = window.innerWidth; h = canvas.height = window.innerHeight; }
    resize(); window.addEventListener('resize', resize);
    for (var i = 0; i < 25; i++) pts.push({ x: Math.random()*9999%w, y: Math.random()*h, vx: (Math.random()-0.5)*0.25, vy: -Math.random()*0.4-0.08, s: Math.random()*1.5+0.4, a: Math.random()*0.2+0.05 });
    var anim = function() {
      if (!document.getElementById('lobby') || document.getElementById('lobby').style.display === 'none') { requestAnimationFrame(anim); return; }
      ctx.clearRect(0, 0, w, h);
      for (var i = 0; i < pts.length; i++) {
        var p = pts[i]; p.x += p.vx; p.y += p.vy;
        if (p.y < -5) { p.y = h + 5; p.x = Math.random() * w; }
        ctx.beginPath(); ctx.arc(p.x, p.y, p.s, 0, 6.28);
        ctx.fillStyle = 'rgba(255,140,0,' + p.a + ')'; ctx.fill();
      }
      requestAnimationFrame(anim);
    };
    anim();
  },

  // Splash screen — auto-dismiss after 1.5s
  initSplash: function(onDone) {
    var splash = document.getElementById('splash');
    if (!splash) { onDone(); return; }
    setTimeout(function() {
      splash.classList.add('fade');
      setTimeout(function() { splash.style.display = 'none'; onDone(); }, 600);
    }, 1200);
  },

  showLoading: function(callback) {
    var screen = document.getElementById('loading-screen');
    screen.style.display = 'flex';
    document.getElementById('lobby').style.display = 'none';
    var fill = document.getElementById('loading-bar-fill');
    var text = document.getElementById('loading-text');
    var tips = ['Stay in the zone to survive','Aim for the head for bonus damage','Pick up armor for protection','High ground = tactical advantage','Listen for footsteps'];
    document.getElementById('loading-tip').textContent = 'TIP: ' + tips[Math.floor(Math.random()*tips.length)];
    var progress = 0;
    var msgs = ['Loading terrain...','Placing buildings...','Spawning loot...','Deploying bots...','Ready!'];
    // Fast loading with timeout protection
    var maxTime = 4000, startT = Date.now();
    var iv = setInterval(function() {
      progress += 12 + Math.random() * 15;
      var elapsed = Date.now() - startT;
      if (progress > 100 || elapsed > maxTime) progress = 100;
      fill.style.width = progress + '%';
      text.textContent = msgs[Math.min(Math.floor(progress/25), msgs.length-1)];
      if (progress >= 100) { clearInterval(iv); setTimeout(function() { screen.style.display = 'none'; if (callback) callback(); }, 250); }
    }, 100);
  },

  showLobby: function() { document.getElementById('lobby').style.display = 'flex'; document.getElementById('hud').style.display = 'none'; document.getElementById('game-over').style.display = 'none'; },
  showHUD: function() { document.getElementById('lobby').style.display = 'none'; document.getElementById('hud').style.display = 'block'; document.getElementById('game-over').style.display = 'none'; this.killStreak = 0; },
  showGameOver: function(won, stats) {
    document.getElementById('hud').style.display = 'none';
    document.getElementById('game-over').style.display = 'flex';
    document.getElementById('result-title').textContent = won ? 'WINNER WINNER!' : 'ELIMINATED';
    document.getElementById('result-title').style.color = won ? '#ff8c00' : '#ff4444';
    document.getElementById('stat-placement').textContent = '#' + stats.placement;
    document.getElementById('stat-kills').textContent = stats.kills;
    document.getElementById('stat-damage').textContent = Math.round(stats.damage);
    var m = Math.floor(stats.time/60), s = Math.floor(stats.time%60);
    document.getElementById('stat-time').textContent = m + ':' + String(s).padStart(2,'0');
  },

  updateHealth: function(hp) {
    var pct = Math.max(0, hp);
    var fill = document.getElementById('health-fill');
    fill.style.width = pct + '%';
    fill.className = pct < 25 ? 'low' : pct < 50 ? 'mid' : '';
    document.getElementById('health-text').textContent = Math.round(pct);
  },
  updateArmor: function(a) { document.getElementById('armor-fill').style.width = Math.max(0,a) + '%'; },
  updateAmmo: function(cur, res) {
    document.getElementById('ammo-current').textContent = cur;
    document.getElementById('ammo-reserve').textContent = res;
    var ad = document.getElementById('ammo-display');
    if (cur <= 5) ad.classList.add('low'); else ad.classList.remove('low');
    // Mag visual
    var mv = document.getElementById('mag-visual');
    if (mv && mv.style) mv.style.setProperty('--mag-pct', (cur / 30 * 100) + '%');
  },
  updateWeaponSlots: function(weapons, idx) {
    document.getElementById('slot1').textContent = weapons[0] ? weapons[0].name : '-';
    document.getElementById('slot2').textContent = weapons[1] ? weapons[1].name : '-';
    document.getElementById('weapon-name').textContent = weapons[idx] ? weapons[idx].name : '-';
    document.querySelectorAll('.weapon-slot').forEach(function(s,i) { s.classList.toggle('active', i===idx); });
  },
  updateAlive: function(c) { document.getElementById('alive-num').textContent = c; },
  updateKills: function(c) { document.getElementById('kill-num').textContent = c; },
  updateZoneTimer: function(t) { document.getElementById('zone-timer').textContent = t; },
  updateFPS: function(f) { document.getElementById('fps-counter').textContent = 'FPS: ' + f; },

  addKillFeed: function(killer, victim, isHeadshot) {
    var feed = document.getElementById('kill-feed');
    var e = document.createElement('div'); e.className = 'kill-entry';
    e.innerHTML = '<span style="color:#aaa">' + killer + '</span> <span class="skull">💀</span> <span style="color:#ff8c00">' + victim + '</span>' + (isHeadshot ? '<span class="headshot-badge">HS</span>' : '');
    feed.appendChild(e);
    if (feed.children.length > 4) feed.removeChild(feed.firstChild);
    setTimeout(function() { if (e.parentNode) e.remove(); }, 3500);
  },

  showHitMarker: function() { var h = document.getElementById('hit-marker'); h.style.display = 'block'; setTimeout(function() { h.style.display = 'none'; }, 120); },
  showDamageVignette: function() { var d = document.getElementById('damage-vignette'); d.style.display = 'block'; d.style.animation = 'none'; void d.offsetWidth; d.style.animation = 'vignetteOut .4s forwards'; setTimeout(function() { d.style.display = 'none'; }, 400); },
  showPickupHint: function(show, text) { var el = document.getElementById('pickup-hint'); el.style.display = show ? 'block' : 'none'; if (text) el.textContent = text; },

  showKillBanner: function(name) {
    var b = document.getElementById('kill-banner');
    b.textContent = 'YOU ELIMINATED ' + name;
    b.style.display = 'block'; b.style.animation = 'none'; void b.offsetWidth; b.style.animation = 'bannerSlide .8s ease-out forwards';
    setTimeout(function() { b.style.display = 'none'; }, 900);
  },
  showHeadshot: function() {
    var h = document.getElementById('headshot-popup'); h.style.display = 'block'; h.style.animation = 'none'; void h.offsetWidth; h.style.animation = 'hsPopup .7s ease-out forwards';
    setTimeout(function() { h.style.display = 'none'; }, 750);
  },
  showKillFlash: function() {
    var f = document.getElementById('kill-flash'); f.style.display = 'block'; f.style.animation = 'none'; void f.offsetWidth; f.style.animation = 'killFlashOut .3s forwards';
    setTimeout(function() { f.style.display = 'none'; }, 300);
  },
  showKillStreak: function(count) {
    var labels = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 4: 'QUAD KILL' };
    var text = labels[Math.min(count, 4)] || 'MULTI KILL x' + count;
    var el = document.getElementById('kill-streak'); el.textContent = text; el.style.display = 'block'; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = 'streakPop .6s ease-out forwards';
    setTimeout(function() { el.style.display = 'none'; }, 700);
  },

  showDamageDirection: function(angle) {
    var el = document.getElementById('damage-direction');
    el.style.display = 'block'; el.style.transform = 'translate(-50%,-50%) rotate(' + angle + 'rad)';
    setTimeout(function() { el.style.display = 'none'; }, 600);
  },
  showZoneWarning: function(show) { document.getElementById('zone-warning').style.display = show ? 'block' : 'none'; },

  updateEnemyHealth: function(show, name, hpPct) {
    var el = document.getElementById('enemy-health');
    if (!show) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    document.getElementById('enemy-name').textContent = name;
    document.getElementById('enemy-hp-fill').style.width = Math.max(0, hpPct) + '%';
  },

  updateCrosshair: function(isMoving, onEnemy) {
    var ch = document.getElementById('crosshair');
    if (isMoving) ch.classList.add('spread'); else ch.classList.remove('spread');
    if (onEnemy) ch.classList.add('enemy'); else ch.classList.remove('enemy');
  },

  // Throttled minimap: only draw every 10 frames
  drawMinimap: function(playerPos, playerYaw, bots, buildings, roads, zoneCenter, zoneRadius, mapSize, forceRedraw) {
    this._minimapFrame++;
    if (!forceRedraw && this._minimapFrame % 10 !== 0) return;
    var canvas = document.getElementById('minimap-canvas');
    var ctx = canvas.getContext('2d');
    var w = canvas.width, h = canvas.height;
    var scale = w / (mapSize * 1.1);
    var cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);

    // Buildings as rects
    ctx.fillStyle = 'rgba(120,120,120,0.3)';
    for (var i = 0; i < buildings.length; i++) {
      var b = buildings[i];
      var bx = cx + b.mesh.position.x * scale, by = cy + b.mesh.position.z * scale;
      ctx.fillRect(bx - b.w * scale * 0.5, by - b.d * scale * 0.5, b.w * scale, b.d * scale);
    }

    // Roads
    ctx.strokeStyle = 'rgba(100,100,80,0.25)';
    ctx.lineWidth = 1;
    for (var i = 0; i < roads.length; i++) {
      var r = roads[i]; ctx.beginPath(); ctx.moveTo(cx + r.x1 * scale, cy + r.z1 * scale); ctx.lineTo(cx + r.x2 * scale, cy + r.z2 * scale); ctx.stroke();
    }

    // Zone
    ctx.beginPath(); ctx.arc(cx + zoneCenter.x * scale, cy + zoneCenter.z * scale, zoneRadius * scale, 0, 6.28);
    ctx.strokeStyle = 'rgba(100,150,255,0.4)'; ctx.lineWidth = 1.5; ctx.stroke();

    // Bots
    ctx.fillStyle = '#ff4444';
    for (var i = 0; i < bots.length; i++) {
      var bot = bots[i]; if (!bot.alive) continue;
      var dx = bot.mesh.position.x - playerPos.x, dz = bot.mesh.position.z - playerPos.z;
      if (dx*dx + dz*dz > 6400) continue; // only show <80m
      ctx.beginPath(); ctx.arc(cx + bot.mesh.position.x * scale, cy + bot.mesh.position.z * scale, 2, 0, 6.28); ctx.fill();
    }

    // Player
    ctx.save();
    ctx.translate(cx + playerPos.x * scale, cy + playerPos.z * scale);
    ctx.rotate(-playerYaw + Math.PI);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0,-4); ctx.lineTo(-3,3); ctx.lineTo(3,3); ctx.closePath(); ctx.fill();
    ctx.restore();

    // Compass directions
    var nEl = document.querySelector('.compass-n');
    if (nEl) {
      var dirs = ['N','E','S','W'];
      var els = ['.compass-n','.compass-e','.compass-s','.compass-w'];
      // Static compass, just show letters
    }
  },

  // Dynamic quality: monitor FPS and auto-adjust
  checkAutoQuality: function(fps, applyGraphics) {
    this._fpsHistory.push(fps);
    if (this._fpsHistory.length > 5) this._fpsHistory.shift();
    this._autoQualityTimer++;
    if (this._autoQualityTimer < 300) return; // check every 5 seconds
    this._autoQualityTimer = 0;
    var avg = 0;
    for (var i = 0; i < this._fpsHistory.length; i++) avg += this._fpsHistory[i];
    avg /= this._fpsHistory.length;
    if (avg < 35 && this.settings.graphics !== 'ultralow') {
      this.settings.graphics = 'ultralow';
      applyGraphics('ultralow');
      document.getElementById('graphics-select').value = 'ultralow';
    } else if (avg < 45 && this.settings.graphics !== 'low' && this.settings.graphics !== 'ultralow') {
      this.settings.graphics = 'low';
      applyGraphics('low');
      document.getElementById('graphics-select').value = 'low';
    }
  }
};
