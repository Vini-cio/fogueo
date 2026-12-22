// TV / laptop: opens the room, shows the QR, keeps the official score and the kill feed.

import { PREFIX, MAX_PLAYERS, COLORS, ZONES, randomCode, send, esc } from './net.js';
import { unlockAudio, sfx } from './audio.js';

const $ = s => document.querySelector(s);
const COUNT_MS = 5000;

let peer = null;
let code = '';
const players = [];     // { pid, name, color, conn, score, shots, hits, heads, online, lastHit }
let phase = 'lobby';
let endsAt = 0;

// ---- Room ----------------------------------------------------------------

function openRoom() {
  code = randomCode();
  peer = new Peer(PREFIX + code, { debug: 1 });
  peer.on('open', () => {
    $('#code').textContent = code;
    $('#status').textContent = 'Sala abierta · esperando jugadores';
    const url = new URL('play.html', location.href);
    url.search = `?c=${code}`;
    $('#url').textContent = url.host + url.pathname.replace(/play\.html$/, '');
    const qr = qrcode(0, 'M');
    qr.addData(url.href);
    qr.make();
    $('#qr').innerHTML = qr.createSvgTag({ cellSize: 8, margin: 1, scalable: true });
  });
  peer.on('connection', handleConnection);
  peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* ignore */ } });
  peer.on('error', err => {
    console.warn(err);
    if (err.type === 'unavailable-id') { peer.destroy(); openRoom(); return; }
    if (err.type === 'network' || err.type === 'server-error') $('#status').textContent = 'Sin conexión con el servidor de salas. Revisa internet.';
  });
}

function handleConnection(conn) {
  conn.on('data', msg => onMessage(conn, msg));
  conn.on('close', () => {
    const p = players.find(x => x.conn === conn);
    if (p) { p.online = false; render(); }
  });
}

function onMessage(conn, msg) {
  if (msg.t === 'hello') return hello(conn, msg);
  const p = players.find(x => x.conn === conn);
  if (!p) return;
  if (msg.t === 'shot' && phase === 'play') {
    p.shots++;
  } else if (msg.t === 'hit' && phase === 'play' && ZONES[msg.zone]) {
    const now = performance.now();
    if (now - p.lastHit < 150) return; // faster than the gun can fire
    p.lastHit = now;
    p.hits++;
    if (msg.zone === 'head') p.heads++;
    p.score += ZONES[msg.zone].pts;
    feed(p, msg.zone);
    if (msg.zone === 'head') sfx('head'); else sfx('hit');
    renderBoard();
    sendRanks();
  }
}

function hello(conn, msg) {
  const name = String(msg.name || 'Jugador').slice(0, 12);
  let p = players.find(x => x.pid === msg.pid);
  if (p) {
    if (p.conn && p.conn !== conn) { try { p.conn.close(); } catch (e) { /* ignore */ } }
    p.conn = conn; p.online = true; p.name = name;
  } else {
    if (players.length >= MAX_PLAYERS) { send(conn, { t: 'full' }); return; }
    const used = new Set(players.map(x => x.color));
    p = {
      pid: msg.pid, name, conn, online: true,
      color: COLORS.find(c => !used.has(c)) || COLORS[players.length % COLORS.length],
      score: 0, shots: 0, hits: 0, heads: 0, lastHit: 0,
    };
    players.push(p);
    sfx('join');
  }
  send(conn, { t: 'welcome', color: p.color, score: p.score, phase, left: Math.max(0, endsAt - performance.now()) });
  render();
  if (phase === 'play') sendRanks();
}

function kick(p) {
  send(p.conn, { t: 'kicked' });
  setTimeout(() => { try { p.conn.close(); } catch (e) { /* ignore */ } }, 300);
  players.splice(players.indexOf(p), 1);
  render();
}

function broadcast(msg) { players.forEach(p => send(p.conn, msg)); }

// ---- Lobby ---------------------------------------------------------------

function render() {
  $('#count').textContent = players.length;
  $('#players').innerHTML = players.map((p, i) => `
    <li data-i="${i}" class="${p.online ? '' : 'off'}">
      <span class="dot" style="background:${p.color}"></span>${esc(p.name)}
      ${p.online ? '' : '<small>desconectado</small>'}
    </li>`).join('') || '<li class="empty">Nadie todavía…</li>';
  $('#start').disabled = !players.some(p => p.online);
  if (phase === 'play' || phase === 'count') renderBoard();
}

$('#players').addEventListener('click', e => {
  const li = e.target.closest('li[data-i]');
  if (!li || phase !== 'lobby') return;
  const p = players[+li.dataset.i];
  if (p && confirm(`¿Sacar a ${p.name} de la partida?`)) kick(p);
});

// ---- Match ---------------------------------------------------------------

function startMatch() {
  unlockAudio();
  players.forEach(p => { p.score = 0; p.shots = 0; p.hits = 0; p.heads = 0; p.lastHit = 0; });
  phase = 'count';
  endsAt = performance.now() + COUNT_MS;
  broadcast({ t: 'phase', phase, left: COUNT_MS });
  $('#feed').innerHTML = '';
  showView('game');
  renderBoard();
}

let lastSec = -1;
function tick() {
  const now = performance.now();
  const left = Math.max(0, endsAt - now);
  if (phase === 'count') {
    const n = Math.ceil(left / 1000);
    $('#bigCount').classList.remove('hidden');
    $('#bigCount').textContent = n > 0 ? n : '¡YA!';
    if (n !== lastSec && n > 0) { lastSec = n; sfx('beep'); }
    if (left <= 0) {
      phase = 'play';
      const dur = +$('#dur').value * 1000;
      endsAt = now + dur;
      broadcast({ t: 'phase', phase, left: dur });
      sfx('go');
      sendRanks();
      setTimeout(() => $('#bigCount').classList.add('hidden'), 600);
    }
  } else if (phase === 'play') {
    const s = Math.ceil(left / 1000);
    $('#clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('#clock').classList.toggle('hurry', s <= 10);
    if (s <= 5 && s !== lastSec && s > 0) { lastSec = s; sfx('beep'); }
    if (left <= 0) endMatch();
  }
  requestAnimationFrame(tick);
}

function ranked() {
  return [...players].sort((a, b) => b.score - a.score || b.heads - a.heads || a.shots - b.shots);
}

function sendRanks() {
  const r = ranked();
  r.forEach((p, i) => send(p.conn, { t: 'me', score: p.score, rank: i + 1, n: r.length }));
}

function renderBoard() {
  const r = ranked();
  const top = Math.max(1, ...r.map(p => p.score));
  $('#board').innerHTML = r.map((p, i) => `
    <li style="--c:${p.color}" class="${p.online ? '' : 'off'}">
      <span class="pos">${i + 1}</span>
      <span class="nm">${esc(p.name)}</span>
      <span class="bar"><i style="width:${(p.score / top) * 100}%"></i></span>
      <b class="pts">${p.score}</b>
    </li>`).join('');
}

function feed(p, zone) {
  const li = document.createElement('li');
  li.className = zone;
  li.innerHTML = `<span class="dot" style="background:${p.color}"></span><b>${esc(p.name)}</b>
    ${zone === 'head' ? '💥 ¡a la cabeza!' : zone === 'body' ? '🎯 acierta' : '✳️ roza a alguien'}
    <span class="plus">+${ZONES[zone].pts}</span>`;
  $('#feed').prepend(li);
  while ($('#feed').children.length > 8) $('#feed').lastChild.remove();
}

function awards() {
  const out = [];
  const best = (fn, min = () => true) => {
    const c = players.filter(min);
    if (!c.length) return null;
    return c.reduce((a, b) => (fn(b) > fn(a) ? b : a));
  };
  const acc = p => p.hits / p.shots;
  const sharp = best(acc, p => p.shots >= 5 && p.hits > 0);
  if (sharp) out.push({ p: sharp, t: `🎯 Mejor puntería: ${sharp.name} (${Math.round(acc(sharp) * 100)}%)` });
  const head = best(p => p.heads, p => p.heads > 0);
  if (head) out.push({ p: head, t: `💥 Rey de las cabezas: ${head.name} (${head.heads})` });
  const trigger = best(p => p.shots, p => p.shots > 0);
  if (trigger) out.push({ p: trigger, t: `🔫 Gatillo fácil: ${trigger.name} (${trigger.shots} disparos)` });
  return out;
}

function endMatch() {
  phase = 'end';
  sfx('end');
  const r = ranked();
  const aw = awards();
  r.forEach((p, i) => send(p.conn, {
    t: 'end', rank: i + 1, n: r.length, score: p.score, shots: p.shots, hits: p.hits, heads: p.heads,
    awards: aw.filter(a => a.p === p).map(a => a.t),
  }));
  const step = [r[1], r[0], r[2]];
  $('#podium').innerHTML = step.map((p, i) => p ? `
    <div class="step s${[2, 1, 3][i]}" style="--c:${p.color}">
      <div class="who">${esc(p.name)}</div>
      <div class="block"><span>${[2, 1, 3][i]}</span><b>${p.score}</b></div>
    </div>` : '<div class="step empty"></div>').join('');
  $('#awards').innerHTML = aw.map(a => `<p>${esc(a.t)}</p>`).join('');
  $('#rest').innerHTML = r.slice(3).map((p, i) => `<li><span>${i + 4}º</span> ${esc(p.name)} <b>${p.score}</b></li>`).join('');
  showView('results');
}

function toLobby() {
  phase = 'lobby';
  endsAt = 0;
  broadcast({ t: 'phase', phase: 'lobby', left: 0 });
  showView('lobby');
  render();
}

function showView(id) {
  for (const v of ['lobby', 'game', 'results']) $('#' + v).classList.toggle('hidden', v !== id);
}

$('#start').addEventListener('click', startMatch);
$('#stop').addEventListener('click', () => { if (phase === 'play' || phase === 'count') endMatch(); });
$('#again').addEventListener('click', toLobby);
$('#snd').addEventListener('click', () => {
  unlockAudio();
  $('#snd').textContent = '🔊 Sonido activado';
  sfx('join');
});
$('#fs').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
});

if (typeof Peer === 'undefined' || typeof qrcode === 'undefined') {
  $('#status').textContent = 'No se pudieron cargar las librerías. Revisa internet y recarga.';
} else {
  openRoom();
}
requestAnimationFrame(tick);
render();
