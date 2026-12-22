// Phone: camera + person detection + shooting. Talks to the TV over PeerJS (WebRTC).

import { PREFIX, ZONES, MAX_HP, send, esc, sigCss } from './net.js';
import { unlockAudio, sfx, buzz } from './audio.js';
import { createDetector, aimAt, poseShape, torsoSig, meanSig } from './detector.js';

const $ = s => document.querySelector(s);
const params = new URLSearchParams(location.search);
const SOLO = params.has('solo');
const SOLO_SECONDS = 60;
const MAG = 10;            // rounds per magazine
const RELOAD_MS = 1300;
const FIRE_MS = 220;       // minimum time between shots

const video = $('#cam');
const ov = $('#ov');
const octx = ov.getContext('2d');

let detector = null;
let poses = [];
let aim = null;            // what the crosshair is on right now
let lastVideoTime = -1;
let showSkel = localStorage.getItem('fg-skel') !== '0';

// Game state on this phone.
let phase = SOLO ? 'count' : 'lobby';
let endsAt = 0;
let score = 0, shots = 0, hits = 0, heads = 0;
let ammo = MAG;
let reloading = false;
let lastShot = 0;
let myColor = '#ffd23f';
let hp = MAX_HP;
let deadUntil = 0;

// Clothes colour, taken from a selfie before playing.
let mySig = null;
let calibrating = false;
let calSamples = [];
const CAL_FRAMES = 18;

// Network.
let peer = null, conn = null;
let joinCode = '', myName = '';
let pid = sessionStorage.getItem('fg-pid') || Math.random().toString(36).slice(2, 10);
sessionStorage.setItem('fg-pid', pid);
let retries = 0;
let kicked = false;

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('hidden', s.id !== id);
}

// ---- Join ----------------------------------------------------------------

function initJoin() {
  if (SOLO) { show('sSafe'); return; }
  $('#code').value = (params.get('c') || localStorage.getItem('fg-code') || '').toUpperCase();
  $('#name').value = localStorage.getItem('fg-name') || '';
  show('sJoin');
  $('#joinForm').addEventListener('submit', e => {
    e.preventDefault();
    joinCode = $('#code').value.trim().toUpperCase();
    myName = $('#name').value.trim().slice(0, 12);
    if (joinCode.length !== 4 || !myName) return;
    localStorage.setItem('fg-code', joinCode);
    localStorage.setItem('fg-name', myName);
    unlockAudio();
    show('sSafe');
  });
}

function connect() {
  if (typeof Peer === 'undefined') { netMsg('No se pudo cargar la conexión. Revisa internet.'); return; }
  if (peer) { try { peer.destroy(); } catch (e) { /* ignore */ } }
  peer = new Peer({ debug: 1 });
  peer.on('open', () => {
    conn = peer.connect(PREFIX + joinCode, { reliable: true, serialization: 'json' });
    conn.on('open', () => {
      retries = 0;
      send(conn, { t: 'hello', name: myName, pid, sig: mySig });
    });
    conn.on('data', onData);
    conn.on('close', lostConnection);
  });
  peer.on('error', e => {
    console.warn('peer error', e);
    if (e.type === 'peer-unavailable') netMsg(`No existe la sala ${joinCode}. ¿Está abierta la tele?`);
    lostConnection();
  });
}

function lostConnection() {
  if (kicked || SOLO) return;
  if (retries++ < 15) {
    netMsg('Reconectando con la tele…');
    setTimeout(connect, 2000);
  } else {
    netMsg('Se perdió la conexión con la tele. Recarga la página.');
  }
}

function netMsg(text) {
  if (!$('#hud').classList.contains('hidden')) banner(text);
  else $('#camErr').textContent = text;
}

function onData(msg) {
  switch (msg.t) {
    case 'welcome':
      myColor = msg.color;
      $('#me').style.background = myColor;
      document.documentElement.style.setProperty('--me', myColor);
      if (msg.score != null) score = msg.score;
      sfx('join');
      setPhase(msg.phase, msg.left);
      hp = msg.hp ?? MAX_HP;
      if (msg.deadLeft > 0) die(msg.deadBy, msg.deadColor, msg.deadLeft);
      updateHud();
      break;
    case 'hurt':
      hp = msg.hp;
      hurtFx(msg.zone, msg.by, msg.color);
      break;
    case 'dead':
      hurtFx('head', msg.by, msg.color, true);
      die(msg.by, msg.color, msg.left);
      break;
    case 'alive':
      respawn();
      break;
    case 'tagged':
      toast(`🎯 Le diste a <b>${esc(msg.name)}</b>`, msg.color);
      break;
    case 'kill':
      sfx('kill');
      buzz([40, 40, 40, 40, 120]);
      toast(`☠️ Eliminaste a <b>${esc(msg.name)}</b> +${msg.bonus}`, msg.color, 'kill');
      break;
    case 'phase':
      setPhase(msg.phase, msg.left);
      break;
    case 'me':
      score = msg.score;
      $('#rank').textContent = `${msg.rank}º de ${msg.n}`;
      updateHud();
      break;
    case 'end':
      showEnd(msg);
      break;
    case 'full':
      kicked = true;
      netMsg('La sala está llena.');
      break;
    case 'kicked':
      kicked = true;
      banner('La tele te ha sacado de la partida.');
      break;
  }
}

// ---- Phases ----------------------------------------------------------------

let lastBeep = -1;
let lastHeart = 0;
function setPhase(p, left = 0) {
  const prev = phase;
  phase = p;
  endsAt = performance.now() + left;
  lastBeep = -1;
  if (p === 'lobby') {
    banner('Esperando a que la tele empiece · puedes practicar');
    if (prev === 'end') show(null);
  } else if (p === 'count') {
    score = 0; shots = 0; hits = 0; heads = 0;
    ammo = MAG; reloading = false;
    respawn(true);
    show(null);
    updateHud();
  } else if (p === 'play') {
    banner('');
    sfx('go');
    buzz(120);
  }
}

function tick(now) {
  const left = Math.max(0, endsAt - now);
  if (deadUntil) {
    const d = Math.ceil((deadUntil - now) / 1000);
    $('#deadCount').textContent = d > 0 ? `Reapareces en ${d}` : 'Reapareciendo…';
    if (now > deadUntil + 2500) respawn(true); // the TV's message got lost
  }
  if (phase === 'play' && !deadUntil && hp > 0 && hp <= 30 && now - lastHeart > 850) {
    lastHeart = now;
    sfx('heart');
  }
  if (phase === 'count') {
    const n = Math.ceil(left / 1000);
    if (n !== lastBeep && n > 0) { lastBeep = n; sfx('beep'); }
    banner(n > 0 ? `<span class="big">${n}</span>` : '<span class="big">¡YA!</span>');
    if (SOLO && left <= 0) { setPhase('play', SOLO_SECONDS * 1000); }
  }
  if (phase === 'play') {
    const s = Math.ceil(left / 1000);
    $('#timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('#timer').classList.toggle('hurry', s <= 10);
    if (SOLO && left <= 0) {
      phase = 'end';
      showEnd({ score, shots, hits, heads });
    }
  } else if (phase !== 'count') {
    $('#timer').textContent = phase === 'lobby' ? 'PRÁCTICA' : '--:--';
    $('#timer').classList.remove('hurry');
  }
}

function showEnd(r) {
  sfx('end');
  phase = 'end';
  const acc = r.shots ? Math.round((r.hits / r.shots) * 100) : 0;
  respawn(true);
  $('#endTitle').textContent = r.rank ? (r.rank === 1 ? '🏆 ¡Has ganado!' : `Has quedado ${r.rank}º`) : '¡Tiempo!';
  $('#endBody').innerHTML = `
    <div class="end-score">${r.score} <small>pts</small></div>
    <div class="end-stats">
      <div><b>${r.shots}</b>disparos</div>
      <div><b>${r.hits}</b>impactos</div>
      <div><b>${acc}%</b>puntería</div>
      <div><b>${r.heads}</b>cabezas</div>
      ${r.kills != null ? `<div><b>${r.kills}</b>eliminados</div><div><b>${r.deaths}</b>caídas</div>` : ''}
    </div>
    ${(r.awards || []).map(a => `<p class="award">${esc(a)}</p>`).join('')}`;
  $('#againBtn').textContent = SOLO ? '🔁 Otra vez' : 'Seguir';
  show('sEnd');
}

$('#againBtn').addEventListener('click', () => {
  show(null);
  if (SOLO) setPhase('count', 3000);
  else { phase = 'lobby'; banner('Esperando a que la tele empiece · puedes practicar'); }
});

// ---- Camera + detection ---------------------------------------------------

async function openCamera(facing) {
  if (video.srcObject) video.srcObject.getTracks().forEach(t => t.stop());
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  lastVideoTime = -1;
  poses = [];
  const selfie = facing === 'user';
  video.classList.toggle('mirror', selfie);
  ov.classList.toggle('mirror', selfie);
}

async function startCamera() {
  unlockAudio();
  $('#camErr').textContent = '';
  if (!navigator.mediaDevices?.getUserMedia) {
    $('#camErr').textContent = 'Este navegador no deja usar la cámara (hace falta https).';
    return;
  }
  try {
    await openCamera(SOLO ? 'environment' : 'user');
  } catch (e) {
    console.warn(e);
    $('#camErr').textContent = 'No hay permiso para la cámara. Actívalo en los ajustes del navegador y vuelve a intentarlo.';
    return;
  }
  show('sLoad');
  try {
    detector = await createDetector();
  } catch (e) {
    console.error(e);
    $('#loadMsg').textContent = 'No se pudo cargar el detector. Revisa la conexión y recarga.';
    return;
  }
  wakeLock();
  requestAnimationFrame(loop);
  if (SOLO) enterGame();
  else startCalibration();
}

$('#camBtn').addEventListener('click', startCamera);

// ---- Selfie: learn the colour of my clothes --------------------------------

function startCalibration() {
  calibrating = true;
  calSamples = [];
  mySig = null;
  $('#calOk').disabled = true;
  $('#calSwatch').style.background = '#333';
  $('#calState').textContent = 'Buscándote…';
  show('sCal');
}

function calibrateFrame() {
  if (mySig) return;
  // "Me" is the biggest person in the selfie.
  let best = null, bestW = 0;
  for (const lm of poses) {
    const s = poseShape(lm, video.videoWidth, video.videoHeight);
    if (!s) continue;
    const w = Math.hypot(lm[11].x - lm[12].x, lm[11].y - lm[12].y);
    if (w > bestW) { bestW = w; best = lm; }
  }
  if (!best) { $('#calState').textContent = 'Buscándote…'; return; }
  const sig = torsoSig(video, best, video.videoWidth, video.videoHeight);
  if (!sig) return;
  calSamples.push(sig);
  const m = meanSig(calSamples);
  $('#calSwatch').style.background = sigCss(m);
  if (calSamples.length < CAL_FRAMES) {
    $('#calState').textContent = `¡Quieto! ${Math.round((calSamples.length / CAL_FRAMES) * 100)}%`;
  } else {
    mySig = m;
    $('#calState').textContent = 'Este es tu color ✔';
    $('#calOk').disabled = false;
    sfx('join');
    buzz(40);
  }
}

$('#calRedo').addEventListener('click', startCalibration);
$('#calOk').addEventListener('click', enterGame);
$('#calSkip').addEventListener('click', () => { mySig = null; enterGame(); });

async function enterGame() {
  calibrating = false;
  if (!SOLO) {
    show('sLoad');
    $('#loadMsg').textContent = 'Cambiando a la cámara de atrás…';
    try {
      await openCamera('environment');
    } catch (e) {
      $('#loadMsg').textContent = 'No se pudo abrir la cámara de atrás. Recarga la página.';
      return;
    }
  }
  show(null);
  $('#hud').classList.remove('hidden');
  buildAmmo();
  updateHud();
  if (SOLO) {
    $('#rank').textContent = 'Solo';
    setPhase('count', 3000);
  } else {
    $('#hp').classList.remove('hidden');
    banner('Conectando con la tele…');
    connect();
  }
}

function loop(now) {
  if (detector && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    try {
      poses = detector.detect(video);
    } catch (e) {
      console.warn('detect failed', e);
      poses = [];
    }
    if (calibrating) {
      aim = null;
      calibrateFrame();
    } else {
      aim = aimAt(poses, video.videoWidth, video.videoHeight, video.videoWidth / 2, video.videoHeight / 2);
    }
    $('#cross').dataset.on = aim ? aim.zone : '';
    drawOverlay();
  }
  tick(now);
  requestAnimationFrame(loop);
}

// The video fills the screen with object-fit: cover, so map video pixels to screen.
function coverMap() {
  const sw = ov.clientWidth, sh = ov.clientHeight;
  const vw = video.videoWidth, vh = video.videoHeight;
  const k = Math.max(sw / vw, sh / vh);
  return { k, ox: (sw - vw * k) / 2, oy: (sh - vh * k) / 2 };
}

function drawOverlay() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = ov.clientWidth, h = ov.clientHeight;
  if (ov.width !== Math.round(w * dpr) || ov.height !== Math.round(h * dpr)) {
    ov.width = Math.round(w * dpr);
    ov.height = Math.round(h * dpr);
  }
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, ov.width, ov.height);
  if ((!showSkel && !calibrating) || !poses.length) return;
  const { k, ox, oy } = coverMap();
  octx.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
  poses.forEach((lm, i) => {
    const s = poseShape(lm, video.videoWidth, video.videoHeight);
    if (!s) return;
    const hot = aim && aim.index === i;
    octx.lineWidth = 3 / k;
    octx.strokeStyle = hot ? 'rgba(255,60,60,.95)' : 'rgba(255,255,255,.45)';
    octx.fillStyle = hot ? 'rgba(255,60,60,.16)' : 'rgba(255,255,255,.06)';
    octx.beginPath();
    s.torso.forEach(([x, y], j) => (j ? octx.lineTo(x, y) : octx.moveTo(x, y)));
    octx.closePath();
    octx.fill(); octx.stroke();
    octx.beginPath();
    octx.arc(s.head[0], s.head[1], s.head[2], 0, Math.PI * 2);
    octx.fill(); octx.stroke();
    octx.lineCap = 'round';
    octx.lineWidth = s.limbW * 2;
    octx.strokeStyle = hot ? 'rgba(255,60,60,.25)' : 'rgba(255,255,255,.12)';
    for (const [ax, ay, bx, by] of s.limbs) {
      octx.beginPath(); octx.moveTo(ax, ay); octx.lineTo(bx, by); octx.stroke();
    }
  });
}

async function wakeLock() {
  try {
    if ('wakeLock' in navigator) {
      let lock = await navigator.wakeLock.request('screen');
      document.addEventListener('visibilitychange', async () => {
        if (document.visibilityState === 'visible' && lock.released) lock = await navigator.wakeLock.request('screen');
      });
    }
  } catch (e) { /* not supported */ }
}

// ---- Shooting ------------------------------------------------------------

function buildAmmo() {
  $('#ammo').innerHTML = Array.from({ length: MAG }, () => '<i></i>').join('');
}

function updateHud() {
  $('#score').textContent = score;
  [...$('#ammo').children].forEach((el, i) => el.classList.toggle('spent', i >= ammo));
  $('#reload').classList.toggle('busy', reloading);
  $('#reload').textContent = reloading ? 'Recargando…' : '⟳ Recargar';
  const pct = Math.max(0, hp) / MAX_HP;
  $('#hpFill').style.width = `${pct * 100}%`;
  $('#hpFill').style.background = pct > 0.5 ? '#3ddc84' : pct > 0.25 ? '#ffb340' : '#ff4040';
  $('#hpText').textContent = Math.max(0, hp);
  $('#lowhp').classList.toggle('on', hp > 0 && hp <= 30 && phase === 'play');
}

// ---- Getting hit -----------------------------------------------------------

function hurtFx(zone, by, color, fatal = false) {
  const h = $('#hurt');
  h.className = 'hurt';
  void h.offsetWidth;
  h.classList.add('on', zone);
  const n = zone === 'head' ? 3 : zone === 'body' ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const s = document.createElement('div');
    s.className = 'splat';
    const edge = Math.random() < 0.5;
    s.style.left = `${edge ? (Math.random() < 0.5 ? 2 : 70) + Math.random() * 20 : 10 + Math.random() * 70}%`;
    s.style.top = `${edge ? 10 + Math.random() * 70 : (Math.random() < 0.5 ? 2 : 70) + Math.random() * 18}%`;
    s.style.setProperty('--r', `${Math.random() * 360}deg`);
    s.style.setProperty('--s', (0.7 + Math.random() * 0.8).toFixed(2));
    $('#splats').appendChild(s);
    setTimeout(() => s.remove(), 1600);
  }
  document.body.classList.remove('hit-shake'); void document.body.offsetWidth; document.body.classList.add('hit-shake');
  if (!fatal) {
    sfx('hurt');
    buzz(zone === 'head' ? [120, 40, 160] : [80, 30, 80]);
    toast(`💥 <b>${esc(by)}</b> te ha dado${zone === 'head' ? ' ¡en la cabeza!' : ''}`, color, 'bad');
  }
  updateHud();
}

function die(by, color, left) {
  hp = 0;
  deadUntil = performance.now() + left;
  reloading = false;
  sfx('dead');
  buzz([300, 100, 300]);
  $('#deadBy').innerHTML = `por <b style="color:${color}">${esc(by)}</b>`;
  $('#dead').classList.remove('hidden');
  document.body.classList.add('is-dead');
  updateHud();
}

function respawn(quiet = false) {
  const wasDead = deadUntil > 0;
  hp = MAX_HP;
  deadUntil = 0;
  ammo = MAG;
  $('#dead').classList.add('hidden');
  document.body.classList.remove('is-dead');
  if (wasDead && !quiet) { sfx('respawn'); buzz(60); }
  updateHud();
}

function toast(html, color = '#fff', kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.style.setProperty('--c', color);
  el.innerHTML = html;
  $('#toasts').prepend(el);
  while ($('#toasts').children.length > 3) $('#toasts').lastChild.remove();
  setTimeout(() => el.remove(), 2600);
}

function reload() {
  if (reloading || ammo === MAG || phase === 'end' || deadUntil) return;
  reloading = true;
  sfx('reload');
  updateHud();
  setTimeout(() => {
    reloading = false;
    ammo = MAG;
    updateHud();
  }, RELOAD_MS);
}

function fire() {
  const now = performance.now();
  if (phase === 'end' || phase === 'count' || deadUntil || now - lastShot < FIRE_MS) return;
  if (reloading) return;
  if (ammo <= 0) { sfx('empty'); reload(); return; }
  lastShot = now;
  ammo--;
  sfx('shot');
  buzz(25);
  recoil();
  const counts = phase === 'play';
  if (counts) { shots++; send(conn, { t: 'shot' }); }
  if (aim) {
    const z = ZONES[aim.zone];
    hitMarker(aim.zone);
    popup(`${counts ? '+' + z.pts + ' ' : ''}${z.label}`, aim.zone);
    if (aim.zone === 'head') { sfx('head'); buzz([30, 40, 60]); } else { sfx('hit'); buzz([30, 30, 30]); }
    if (counts) {
      hits++;
      if (aim.zone === 'head') heads++;
      score += z.pts;
      const sig = torsoSig(video, poses[aim.index], video.videoWidth, video.videoHeight);
      send(conn, { t: 'hit', zone: aim.zone, sig });
    }
  }
  updateHud();
  if (ammo === 0) setTimeout(reload, 250);
}

function recoil() {
  const f = $('#flash');
  f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  const c = $('#cross');
  c.classList.remove('kick'); void c.offsetWidth; c.classList.add('kick');
  document.body.classList.remove('shake'); void document.body.offsetWidth; document.body.classList.add('shake');
}

function hitMarker(zone) {
  const m = $('#hitmark');
  m.className = 'hitmark';
  void m.offsetWidth;
  m.classList.add('on', zone);
}

function popup(text, zone) {
  const el = document.createElement('div');
  el.className = `pop ${zone}`;
  el.textContent = text;
  $('#pops').appendChild(el);
  setTimeout(() => el.remove(), 900);
}

let bannerText = null;
function banner(html) {
  if (html === bannerText) return;
  bannerText = html;
  const b = $('#banner');
  b.innerHTML = html;
  b.classList.toggle('hidden', !html);
}

// Tap anywhere on the camera to fire, or use the big button.
$('#hud').addEventListener('pointerdown', e => {
  if (e.target.closest('#reload, #skel')) return;
  e.preventDefault();
  fire();
});
$('#reload').addEventListener('pointerdown', e => { e.preventDefault(); reload(); });
$('#skel').addEventListener('pointerdown', e => {
  e.preventDefault();
  showSkel = !showSkel;
  localStorage.setItem('fg-skel', showSkel ? '1' : '0');
  $('#skel').classList.toggle('off', !showSkel);
});
$('#skel').classList.toggle('off', !showSkel);
// Keyboard for testing on a laptop: space fires, R reloads.
addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); fire(); }
  if (e.key === 'r' || e.key === 'R') reload();
});

initJoin();
