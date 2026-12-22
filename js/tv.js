// TV / laptop: opens the room, shows the QR, keeps the official score and the kill feed.

import { PREFIX, MAX_PLAYERS, COLORS, ZONES, MAX_HP, KILL_BONUS, RESPAWN_MS, SIG_MATCH, sigDist, sigCss, randomCode, send, esc } from './net.js';
import { unlockAudio, sfx } from './audio.js';

const $ = s => document.querySelector(s);
const COUNT_MS = 5000;

let peer = null;
let code = '';
const players = [];     // { pid, name, color, sig, conn, online, score, shots, hits, heads, kills, deaths, hp, deadUntil, lastHit }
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
    if (now - p.lastHit < 150 || p.deadUntil) return; // faster than the gun, or shooting while down
    const victim = matchVictim(p, cleanSig(msg.sig));
    if (victim && victim.deadUntil) return; // already down: no points for kicking them
    p.lastHit = now;
    p.hits++;
    if (msg.zone === 'head') p.heads++;
    const z = ZONES[msg.zone];
    p.score += z.pts;
    if (victim) {
      victim.hp = Math.max(0, victim.hp - z.dmg);
      if (victim.hp <= 0) {
        victim.deaths++;
        victim.deadUntil = now + RESPAWN_MS;
        p.kills++;
        p.score += KILL_BONUS;
        send(victim.conn, { t: 'dead', by: p.name, color: p.color, left: RESPAWN_MS });
        send(p.conn, { t: 'kill', name: victim.name, color: victim.color, bonus: KILL_BONUS });
        sfx('kill');
      } else {
        send(victim.conn, { t: 'hurt', by: p.name, color: p.color, zone: msg.zone, hp: victim.hp });
        send(p.conn, { t: 'tagged', name: victim.name, color: victim.color, zone: msg.zone });
      }
    }
    feed(p, msg.zone, victim);
    if (msg.zone === 'head') sfx('head'); else sfx('hit');
    renderBoard();
    sendRanks();
  }
}

function cleanSig(sig) {
  if (!sig || ![sig.x, sig.y, sig.z].every(Number.isFinite)) return null;
  return { x: sig.x, y: sig.y, z: sig.z };
}

// Who was hit: the player whose clothes look most like the chest in the shooter's camera.
function matchVictim(shooter, sig) {
  if (!sig) return null;
  let best = null, bestD = SIG_MATCH;
  for (const q of players) {
    if (q === shooter || !q.sig || !q.online) continue;
    const d = sigDist(q.sig, sig);
    if (d < bestD) { bestD = d; best = q; }
  }
  return best;
}

// Players whose clothes are too alike to tell apart.
function lookalike(p) {
  return players.find(q => q !== p && q.sig && p.sig && sigDist(q.sig, p.sig) < SIG_MATCH);
}

function hello(conn, msg) {
  const name = String(msg.name || 'Jugador').slice(0, 12);
  let p = players.find(x => x.pid === msg.pid);
  if (p) {
    if (p.conn && p.conn !== conn) { try { p.conn.close(); } catch (e) { /* ignore */ } }
    p.conn = conn; p.online = true; p.name = name;
    if (msg.sig) p.sig = cleanSig(msg.sig);
  } else {
    if (players.length >= MAX_PLAYERS) { send(conn, { t: 'full' }); return; }
    const used = new Set(players.map(x => x.color));
    p = {
      pid: msg.pid, name, conn, online: true,
      color: COLORS.find(c => !used.has(c)) || COLORS[players.length % COLORS.length],
      sig: cleanSig(msg.sig),
      score: 0, shots: 0, hits: 0, heads: 0, kills: 0, deaths: 0, hp: MAX_HP, deadUntil: 0, lastHit: 0,
    };
    players.push(p);
    sfx('join');
  }
  const now = performance.now();
  send(conn, {
    t: 'welcome', color: p.color, score: p.score, hp: p.hp, phase, left: Math.max(0, endsAt - now),
    deadLeft: p.deadUntil ? Math.max(0, p.deadUntil - now) : 0,
  });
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
  $('#players').innerHTML = players.map((p, i) => {
    const twin = lookalike(p);
    return `
    <li data-i="${i}" class="${p.online ? '' : 'off'}">
      <span class="dot" style="background:${p.color}"></span>
      <span class="pl-name">${esc(p.name)}
        ${!p.online ? '<small>desconectado</small>'
          : !p.sig ? '<small class="warn">sin foto de ropa: no se le puede dar</small>'
          : twin ? `<small class="warn">⚠️ ropa parecida a ${esc(twin.name)}</small>` : ''}
      </span>
      <span class="shirt" title="Color de su ropa" style="background:${sigCss(p.sig)}"></span>
    </li>`;
  }).join('') || '<li class="empty">Nadie todavía…</li>';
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
  players.forEach(p => {
    Object.assign(p, { score: 0, shots: 0, hits: 0, heads: 0, kills: 0, deaths: 0, hp: MAX_HP, deadUntil: 0, lastHit: 0 });
  });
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
    let changed = false;
    for (const p of players) {
      if (p.deadUntil && now >= p.deadUntil) {
        p.deadUntil = 0;
        p.hp = MAX_HP;
        send(p.conn, { t: 'alive' });
        changed = true;
      }
    }
    if (changed) renderBoard();
    if (left <= 0) endMatch();
  }
  requestAnimationFrame(tick);
}

function ranked() {
  return [...players].sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths);
}

function sendRanks() {
  const r = ranked();
  r.forEach((p, i) => send(p.conn, { t: 'me', score: p.score, rank: i + 1, n: r.length }));
}

function renderBoard() {
  const r = ranked();
  const top = Math.max(1, ...r.map(p => p.score));
  $('#board').innerHTML = r.map((p, i) => `
    <li style="--c:${p.color}" class="${p.online ? '' : 'off'} ${p.deadUntil ? 'down' : ''}">
      <span class="pos">${i + 1}</span>
      <span class="nm">${p.deadUntil ? '💀 ' : ''}${esc(p.name)}
        <span class="life"><i style="width:${(p.hp / MAX_HP) * 100}%"></i></span></span>
      <span class="bar"><i style="width:${(p.score / top) * 100}%"></i></span>
      <span class="kd" title="Eliminaciones / caídas">☠️ ${p.kills} · 💀 ${p.deaths}</span>
      <b class="pts">${p.score}</b>
    </li>`).join('');
}

function feed(p, zone, victim) {
  const li = document.createElement('li');
  const killed = victim && victim.deadUntil;
  li.className = killed ? 'kill' : zone;
  const who = q => `<span class="dot" style="background:${q.color}"></span><b>${esc(q.name)}</b>`;
  const pts = ZONES[zone].pts + (killed ? KILL_BONUS : 0);
  const verb = killed ? '☠️ elimina a' : zone === 'head' ? '💥 da en la cabeza a' : zone === 'body' ? '🎯 da a' : '✳️ roza a';
  li.innerHTML = victim
    ? `${who(p)} ${verb} ${who(victim)} <span class="plus">+${pts}</span>`
    : `${who(p)} ${zone === 'head' ? '💥 ¡a la cabeza!' : zone === 'body' ? '🎯 acierta' : '✳️ roza a alguien'}
      <span class="plus">+${pts}</span>`;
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
  const killer = best(p => p.kills, p => p.kills > 0);
  if (killer) out.push({ p: killer, t: `☠️ Más eliminaciones: ${killer.name} (${killer.kills})` });
  const survivor = best(p => -p.deaths, p => p.shots > 0);
  if (survivor && players.length > 1) out.push({ p: survivor, t: `🛡️ Superviviente: ${survivor.name} (${survivor.deaths} caídas)` });
  const trigger = best(p => p.shots, p => p.shots > 0);
  if (trigger) out.push({ p: trigger, t: `🔫 Gatillo fácil: ${trigger.name} (${trigger.shots} disparos)` });
  return out;
}

function endMatch() {
  phase = 'end';
  sfx('end');
  players.forEach(p => { p.deadUntil = 0; p.hp = MAX_HP; });
  const r = ranked();
  const aw = awards();
  r.forEach((p, i) => send(p.conn, {
    t: 'end', rank: i + 1, n: r.length, score: p.score, shots: p.shots, hits: p.hits, heads: p.heads,
    kills: p.kills, deaths: p.deaths,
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
