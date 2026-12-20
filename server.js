'use strict';
// "Wer hat repostet?" - Mehrspieler-Server ohne Abhaengigkeiten (Node 18+).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = +process.env.PORT || 3000;
const KEY = process.env.SOCIALCRAWL_API_KEY || '';
const BASE = process.env.SOCIALCRAWL_BASE || 'https://www.socialcrawl.dev';
const PER = Math.min(10, Math.max(1, +process.env.REELS_PER_PLAYER || 5));
const MAX_FETCHES_PER_DAY = +process.env.MAX_FETCHES_PER_DAY || 200;
const MAX_PLAYERS = 12;
const PUBLIC = __dirname;
const STATIC = new Set(['index.html', 'app.js', 'style.css']);

const games = new Map();
const cache = new Map(); // handle -> {t, urls}
let fetchDay = new Date().toDateString(), fetchCount = 0;

const rnd = (n, al = 'abcdefghijkmnpqrstuvwxyz23456789') => {
  let s = '';
  for (let i = 0; i < n; i++) s += al[crypto.randomInt(al.length)];
  return s;
};
const shuffle = (a) => {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

function normUrl(s) {
  s = String(s || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  if (!/^(www\.)?instagram\.com$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/(?:[A-Za-z0-9._]+\/)?(reel|reels|p|tv)\/([A-Za-z0-9_-]+)/);
  if (!m) return null;
  return 'https://www.instagram.com/' + (m[1] === 'reels' ? 'reel' : m[1]) + '/' + m[2] + '/';
}
const cleanHandle = (h) => {
  h = String(h || '').trim().replace(/^@/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(h) ? h : '';
};
const okPid = (p) => typeof p === 'string' && /^p[a-z0-9]{10}$/.test(p);
const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

/* ---------- Repost-Abruf (SocialCrawl) ---------- */
function itemUrl(it) {
  const c = [it && it.url, it && it.permalink, it && it.post_url, it && it.link,
    it && it.post && it.post.url, it && it.post && it.post.permalink];
  for (const x of c) { const n = normUrl(x); if (n) return n; }
  const sc = (it && (it.shortcode || it.code || (it.post && (it.post.shortcode || it.post.code)))) || '';
  return /^[A-Za-z0-9_-]{5,}$/.test(sc) ? 'https://www.instagram.com/p/' + sc + '/' : null;
}
async function fetchReposts(handle) {
  const hit = cache.get(handle.toLowerCase());
  if (hit && Date.now() - hit.t < 3600e3) return hit.urls;
  if (!KEY) throw new Error('Auf dem Server ist kein API-Key hinterlegt. Fuege deine Reels manuell hinzu.');
  const day = new Date().toDateString();
  if (day !== fetchDay) { fetchDay = day; fetchCount = 0; }
  if (++fetchCount > MAX_FETCHES_PER_DAY) throw new Error('Tageslimit fuer Abrufe erreicht. Fuege deine Reels manuell hinzu.');
  const u = new URL('/v1/instagram/profile/reposts', BASE);
  u.searchParams.set('handle', handle);
  u.searchParams.set('max_pages', '1');
  const r = await fetch(u, { headers: { 'x-api-key': KEY }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) throw new Error('API-Key ungueltig oder ohne Credits.');
    if (r.status === 402) throw new Error('Keine Credits mehr beim Anbieter.');
    if (r.status === 404) throw new Error('Profil nicht gefunden.');
    throw new Error('Abruf fehlgeschlagen (Status ' + r.status + ').');
  }
  const j = await r.json();
  const items = (j && j.data && j.data.items) || [];
  const urls = [...new Set(items.map(itemUrl).filter(Boolean))];
  if (!urls.length) throw new Error('Keine Reposts gefunden. Ist das Profil oeffentlich und gibt es Reposts?');
  cache.set(handle.toLowerCase(), { t: Date.now(), urls });
  return urls;
}

/* ---------- Spiellogik ---------- */
const bump = (g) => { g.v++; };
const reelsOf = (g, pid) => Object.entries(g.reels).filter(([, r]) => r.owner === pid);

function applyPool(g, pid) {
  const p = g.players[pid];
  for (const [id, r] of reelsOf(g, pid)) if (r.src === 'auto') delete g.reels[id];
  for (const url of shuffle(p.pool || []).slice(0, PER)) g.reels[rnd(8)] = { owner: pid, url, src: 'auto' };
}
function startFetch(g, pid, handle) {
  const p = g.players[pid];
  p.handle = handle; p.status = 'loading'; p.err = '';
  bump(g);
  fetchReposts(handle).then((urls) => {
    if (!g.players[pid]) return;
    p.pool = urls; applyPool(g, pid); p.status = 'ok';
  }).catch((e) => {
    if (!g.players[pid]) return;
    p.status = 'error'; p.err = e.message || 'Fehler';
  }).finally(() => bump(g));
}
function addPlayer(g, pid, name, handle) {
  g.players[pid] = { name, handle: '', status: 'idle', err: '', pool: [] };
  bump(g);
  if (handle) startFetch(g, pid, handle);
}

function result(g, rid) {
  const r = g.reels[rid];
  if (!r) return null;
  const votes = g.votes[rid] || {};
  const right = [], wrong = [], guesses = {};
  for (const [voter, guess] of Object.entries(votes)) {
    if ((voter === r.owner && !g.blind) || !g.players[voter] || !g.players[guess]) continue;
    guesses[voter] = guess;
    (guess === r.owner ? right : wrong).push(voter);
  }
  const noVote = Object.keys(g.players).filter((id) => (g.blind || id !== r.owner) && !(id in guesses));
  const ownerDrinks = !g.blind && g.drink && right.length > 0 && wrong.length === 0;
  return { owner: r.owner, right, wrong, guesses, noVote, ownerDrinks };
}
function board(g) {
  const s = {};
  Object.keys(g.players).forEach((id) => { s[id] = { pts: 0, drinks: 0 }; });
  const n = g.phase === 'end' ? g.order.length : g.phase === 'reveal' ? g.idx + 1 : g.phase === 'voting' ? g.idx : 0;
  for (let i = 0; i < n; i++) {
    const x = result(g, g.order[i]);
    if (!x) continue;
    x.right.forEach((id) => { if (s[id]) s[id].pts++; });
    if (s[x.owner] && !g.blind) s[x.owner].pts += x.wrong.length;
    if (g.drink) {
      x.wrong.forEach((id) => { if (s[id]) s[id].drinks += g.sips; });
      if (x.ownerDrinks && s[x.owner]) s[x.owner].drinks += g.sips;
    }
  }
  return s;
}
function view(g, pid) {
  if (!g.players[pid]) return null;
  const v = {
    code: g.code, phase: g.phase, idx: g.idx, total: g.order.length, drink: g.drink, sips: g.sips,
    host: g.host, you: pid, v: g.v, per: PER, hasKey: !!KEY, blind: !!g.blind,
    players: Object.entries(g.players).map(([id, p]) => ({
      id, name: p.name, handle: p.handle, status: p.status, err: p.err, count: reelsOf(g, id).length
    })),
    board: board(g)
  };
  if (g.phase === 'lobby') {
    v.myReels = reelsOf(g, pid).map(([id, r]) => ({ id, url: r.url, src: r.src }));
    v.totalReels = Object.keys(g.reels).length;
  } else if (g.phase === 'voting' || g.phase === 'reveal') {
    const rid = g.order[g.idx], r = g.reels[rid];
    v.reel = r ? { id: rid, url: r.url, mine: !g.blind && r.owner === pid } : null;
    if (g.phase === 'voting' && r) {
      const elig = Object.keys(g.players).filter((id) => g.blind || id !== r.owner);
      const votes = g.votes[rid] || {};
      v.myVote = votes[pid] || null;
      v.voted = elig.filter((id) => votes[id]).length;
      v.eligible = elig.length;
    }
    if (g.phase === 'reveal') v.result = result(g, rid);
  }
  return v;
}

function act(g, pid, b) {
  const p = g.players[pid];
  const host = g.host === pid;
  const need = (c, m) => { if (!c) throw new Error(m); };
  switch (b.type) {
    case 'settings':
      need(host && g.phase === 'lobby', 'Nur der Host in der Lobby.');
      if (typeof b.drink === 'boolean') g.drink = b.drink;
      if (Number.isInteger(b.sips)) g.sips = Math.min(10, Math.max(1, b.sips));
      break;
    case 'refetch': {
      need(g.phase === 'lobby', 'Nur in der Lobby.');
      const h = cleanHandle(b.handle);
      need(h, 'Bitte einen gueltigen Instagram-Namen eingeben.');
      need(p.status !== 'loading', 'Laedt gerade.');
      startFetch(g, pid, h);
      return;
    }
    case 'addLink': {
      need(g.phase === 'lobby', 'Nur in der Lobby.');
      const u = normUrl(b.url);
      need(u, 'Das ist kein Instagram-Link zu einem Reel oder Beitrag.');
      need(reelsOf(g, pid).length < 8, 'Maximal 8 Reels pro Spieler.');
      need(!Object.values(g.reels).some((r) => r.url === u), 'Dieses Reel wurde schon hinzugefuegt.');
      g.reels[rnd(8)] = { owner: pid, url: u, src: 'manual' };
      break;
    }
    case 'removeReel':
      need(g.phase === 'lobby', 'Nur in der Lobby.');
      need(g.reels[b.id] && g.reels[b.id].owner === pid, 'Nicht dein Reel.');
      delete g.reels[b.id];
      break;
    case 'start':
      need(host && g.phase === 'lobby', 'Nur der Host in der Lobby.');
      need(Object.keys(g.players).length >= 2, 'Mindestens 2 Spieler noetig.');
      need(Object.keys(g.reels).length >= 3, 'Mindestens 3 Reels insgesamt noetig.');
      g.order = shuffle(Object.keys(g.reels)); g.idx = 0; g.votes = {}; g.phase = 'voting';
      g.blind = Object.keys(g.players).length === 2;
      break;
    case 'vote': {
      need(g.phase === 'voting', 'Gerade keine Abstimmung.');
      const rid = g.order[g.idx], r = g.reels[rid];
      need(r && (g.blind || r.owner !== pid), 'Du darfst hier nicht abstimmen.');
      need(g.players[b.guess] && (g.blind || b.guess !== pid), 'Ungueltige Auswahl.');
      (g.votes[rid] = g.votes[rid] || {})[pid] = b.guess;
      break;
    }
    case 'reveal':
      need(host && g.phase === 'voting', 'Nur der Host.');
      g.phase = 'reveal';
      break;
    case 'next':
      need(host && g.phase === 'reveal', 'Nur der Host.');
      if (g.idx + 1 >= g.order.length) g.phase = 'end'; else { g.idx++; g.phase = 'voting'; }
      break;
    case 'reset':
      need(host && g.phase === 'end', 'Nur der Host am Ende.');
      g.phase = 'lobby'; g.idx = 0; g.order = []; g.votes = {};
      for (const [id, r] of Object.entries(g.reels)) if (r.src === 'manual') delete g.reels[id];
      for (const id of Object.keys(g.players)) if (g.players[id].pool.length) applyPool(g, id);
      break;
    case 'leave':
      need(g.phase === 'lobby', 'Nur in der Lobby.');
      for (const [id, r] of Object.entries(g.reels)) if (r.owner === pid) delete g.reels[id];
      delete g.players[pid];
      if (g.host === pid) { const n = Object.keys(g.players)[0]; if (n) g.host = n; else games.delete(g.code); }
      break;
    default:
      throw new Error('Unbekannte Aktion.');
  }
  bump(g);
}

/* ---------- HTTP ---------- */
const hits = new Map();
function limited(ip) {
  const now = Date.now();
  const a = (hits.get(ip) || []).filter((t) => now - t < 60e3);
  a.push(now); hits.set(ip, a);
  return a.length > 300;
}
const send = (res, code, obj) => {
  const s = JSON.stringify(obj);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(s);
};
const readBody = (req) => new Promise((ok, no) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 10000) { no(new Error('zu gross')); req.destroy(); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { no(new Error('Ungueltige Daten')); } });
});
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const ip = req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',')[0].trim() : req.socket.remoteAddress;
  try {
    if (url.pathname.startsWith('/api/')) {
      if (req.method === 'POST' && limited(ip)) return send(res, 429, { error: 'Zu viele Anfragen.' });
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const g = games.get(url.searchParams.get('code'));
        const pid = url.searchParams.get('pid');
        if (!g || !g.players[pid]) return send(res, 404, { error: 'Spiel nicht gefunden.' });
        if (url.searchParams.get('v') === String(g.v)) return send(res, 200, { unchanged: true });
        return send(res, 200, view(g, pid));
      }
      if (req.method !== 'POST') return send(res, 405, { error: 'Methode nicht erlaubt.' });
      const b = await readBody(req);
      if (!okPid(b.pid)) return send(res, 400, { error: 'Ungueltige Spieler-ID.' });
      if (url.pathname === '/api/create') {
        const name = cleanName(b.name);
        if (!name) return send(res, 400, { error: 'Bitte einen Namen eingeben.' });
        if (games.size > 300) return send(res, 503, { error: 'Server voll.' });
        let code; do code = rnd(4); while (games.has(code));
        const g = { code, host: b.pid, phase: 'lobby', idx: 0, order: [], drink: true, sips: 2, players: {}, reels: {}, votes: {}, v: 1, created: Date.now() };
        games.set(code, g);
        addPlayer(g, b.pid, name, cleanHandle(b.handle));
        return send(res, 200, { code });
      }
      if (url.pathname === '/api/join') {
        const g = games.get(String(b.code || '').toLowerCase());
        if (!g) return send(res, 404, { error: 'Kein Spiel mit diesem Code gefunden.' });
        if (!g.players[b.pid]) {
          const name = cleanName(b.name);
          if (!name) return send(res, 400, { error: 'Bitte einen Namen eingeben.' });
          if (g.phase !== 'lobby') return send(res, 400, { error: 'Das Spiel laeuft schon.' });
          if (Object.keys(g.players).length >= MAX_PLAYERS) return send(res, 400, { error: 'Das Spiel ist voll.' });
          addPlayer(g, b.pid, name, cleanHandle(b.handle));
        }
        return send(res, 200, { code: g.code });
      }
      if (url.pathname === '/api/act') {
        const g = games.get(String(b.code || ''));
        if (!g || !g.players[b.pid]) return send(res, 404, { error: 'Spiel nicht gefunden.' });
        try { act(g, b.pid, b); } catch (e) { return send(res, 400, { error: e.message }); }
        return send(res, 200, { ok: true });
      }
      return send(res, 404, { error: 'Unbekannt.' });
    }
    // statische Dateien
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.normalize(path.join(PUBLIC, rel));
    if (path.dirname(file) !== PUBLIC || !STATIC.has(path.basename(file))) { res.writeHead(404); return res.end('Nicht gefunden'); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('Nicht gefunden'); }
      res.writeHead(200, { 'content-type': MIME[path.extname(file)], 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' });
      res.end(data);
    });
  } catch (e) {
    send(res, 400, { error: e.message || 'Fehler' });
  }
});

setInterval(() => {
  const now = Date.now();
  for (const [c, g] of games) if (now - g.created > 8 * 3600e3) games.delete(c);
  for (const [k, a] of hits) if (!a.some((t) => now - t < 60e3)) hits.delete(k);
  for (const [k, c] of cache) if (now - c.t > 3600e3) cache.delete(k);
}, 600e3).unref();

server.listen(PORT, () => {
  console.log('Server laeuft auf Port ' + PORT + (KEY ? '' : ' (OHNE API-Key: nur manuelle Links)'));
});
