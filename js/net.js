// Shared constants and helpers for the TV (host) and the phones.

// Every room is a PeerJS peer whose id is PREFIX + the 4-letter code.
export const PREFIX = 'fogueo-v1-';

// No I/O so a code is easy to read off the TV and type by hand.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export const MAX_PLAYERS = 12;

export const COLORS = ['#ff4d4d', '#3fa7ff', '#ffd23f', '#3ddc84', '#b46bff', '#ff8c42',
  '#00d1c1', '#ff6fb5', '#c0ff3f', '#8fa3ff', '#ffb38a', '#e0e0e0'];

// What each part of the body is worth, and how much life it takes.
export const ZONES = {
  head: { pts: 30, dmg: 50, label: '¡CABEZA!' },
  body: { pts: 10, dmg: 25, label: 'Cuerpo' },
  limb: { pts: 5, dmg: 10, label: 'Rozado' },
};

export const MAX_HP = 100;
export const KILL_BONUS = 50;
export const RESPAWN_MS = 6000;

// Clothes colour signature: x/y = chroma on the hue circle, z = brightness.
// Brightness counts less because the light changes from one room corner to another.
export function sigDist(a, b) {
  if (!a || !b) return Infinity;
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.55);
}
// Two signatures closer than this are "the same shirt".
export const SIG_MATCH = 0.2;

export const sigCss = s => {
  if (!s) return '#555';
  const h = (Math.atan2(s.y, s.x) * 180 / Math.PI + 360) % 360;
  const c = Math.min(1, Math.hypot(s.x, s.y) * 1.6);
  return `hsl(${h.toFixed(0)} ${(c * 100).toFixed(0)}% ${(s.z * 60 + 8).toFixed(0)}%)`;
};

export function randomCode() {
  let s = '';
  for (let i = 0; i < 4; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export function send(conn, msg) {
  if (conn && conn.open) {
    try { conn.send(msg); } catch (e) { console.warn('send failed', e); }
  }
}

export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
