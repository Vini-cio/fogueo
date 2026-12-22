// Shared constants and helpers for the TV (host) and the phones.

// Every room is a PeerJS peer whose id is PREFIX + the 4-letter code.
export const PREFIX = 'fogueo-v1-';

// No I/O so a code is easy to read off the TV and type by hand.
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export const MAX_PLAYERS = 12;

export const COLORS = ['#ff4d4d', '#3fa7ff', '#ffd23f', '#3ddc84', '#b46bff', '#ff8c42',
  '#00d1c1', '#ff6fb5', '#c0ff3f', '#8fa3ff', '#ffb38a', '#e0e0e0'];

// What each part of the body is worth.
export const ZONES = {
  head: { pts: 30, label: '¡CABEZA!' },
  body: { pts: 10, label: 'Cuerpo' },
  limb: { pts: 5, label: 'Rozado' },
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
