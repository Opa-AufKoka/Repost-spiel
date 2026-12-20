'use strict';
const $ = (id) => document.getElementById(id);
const COLORS = ['#ff5a8a', '#ffb020', '#34d399', '#38bdf8', '#a78bfa', '#fb7185', '#f97316', '#22d3ee'];
let code = null, S = null, pollT = null, busy = false, lastV = 0;

function store(k, v) {
  try {
    if (v === undefined) return localStorage.getItem(k);
    if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
  } catch (e) { return null; }
}
function rnd(n) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < n; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}
let pid = store('wr_pid');
if (!pid || !/^p[a-z0-9]{10}$/.test(pid)) { pid = 'p' + rnd(10); store('wr_pid', pid); }

const colorOf = (id) => { let x = 0; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return COLORS[x % COLORS.length]; };
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    e.append(c && c.nodeType ? c : document.createTextNode(String(c)));
  }
  return e;
}
const fill = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
let msgT;
function toast(t) {
  const m = $('msg'); m.textContent = t; m.classList.remove('hide');
  clearTimeout(msgT); msgT = setTimeout(() => m.classList.add('hide'), 4500);
}
async function post(path, body) {
  const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pid, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Fehler');
  return j;
}
async function act(body) {
  try { await post('/api/act', { code, ...body }); if (body.type !== 'leave') poll(true); }
  catch (e) { toast(e.message); }
}
const nm = (id) => { const p = S && S.players.find((x) => x.id === id); return p ? p.name : '?'; };
const dotOf = (id) => h('span', { class: 'dot', style: 'background:' + colorOf(id) });
const isHost = () => S && S.host === pid;

/* ---------- Start ---------- */
$('name-in').value = store('wr_name') || '';
$('handle-in').value = store('wr_handle') || '';
function checkHome() {
  const ok = $('name-in').value.trim().length > 0;
  $('create-btn').disabled = !ok;
  $('join-btn').disabled = !ok || $('code-in').value.trim().length < 4;
}
$('name-in').addEventListener('input', () => { store('wr_name', $('name-in').value.trim()); checkHome(); });
$('handle-in').addEventListener('input', () => store('wr_handle', $('handle-in').value.trim()));
$('code-in').addEventListener('input', () => { $('code-in').value = $('code-in').value.toLowerCase(); checkHome(); });
$('create-btn').addEventListener('click', async () => {
  $('create-btn').disabled = true;
  try { const j = await post('/api/create', { name: $('name-in').value.trim(), handle: $('handle-in').value.trim() }); enter(j.code); }
  catch (e) { toast(e.message); }
  checkHome();
});
$('join-btn').addEventListener('click', async () => {
  try { const j = await post('/api/join', { code: $('code-in').value.trim(), name: $('name-in').value.trim(), handle: $('handle-in').value.trim() }); enter(j.code); }
  catch (e) { toast(e.message); }
});
$('leave-btn').addEventListener('click', async () => {
  if (S && S.phase === 'lobby') await act({ type: 'leave' });
  leave();
});
$('fetch-btn').addEventListener('click', () => {
  const v = $('handle2-in').value.trim();
  store('wr_handle', v);
  act({ type: 'refetch', handle: v });
});
$('add-btn').addEventListener('click', async () => {
  await act({ type: 'addLink', url: $('link-in').value });
  $('link-in').value = '';
});
$('start-btn').addEventListener('click', () => act({ type: 'start' }));
checkHome();

function enter(c) {
  code = c; store('wr_code', c); S = null; lastV = 0;
  $('home').classList.add('hide'); $('game').classList.remove('hide');
  $('code-chip').textContent = c.toUpperCase();
  $('handle2-in').value = $('handle-in').value.trim() || store('wr_handle') || '';
  poll(true);
}
function leave() {
  clearTimeout(pollT); code = null; S = null; store('wr_code', null);
  $('game').classList.add('hide'); $('home').classList.remove('hide'); checkHome();
}
if (store('wr_code') && $('name-in').value.trim()) {
  fetch('/api/state?code=' + encodeURIComponent(store('wr_code')) + '&pid=' + pid).then((r) => { if (r.ok) enter(store('wr_code')); else store('wr_code', null); }).catch(() => {});
}

/* ---------- Abfrage ---------- */
async function poll(now) {
  clearTimeout(pollT);
  if (!code) return;
  if (busy && !now) { pollT = setTimeout(poll, 1500); return; }
  busy = true;
  try {
    const r = await fetch('/api/state?code=' + encodeURIComponent(code) + '&pid=' + pid + '&v=' + (now ? 0 : lastV));
    if (r.status === 404) { toast('Das Spiel gibt es nicht mehr.'); busy = false; return leave(); }
    if (!code) { busy = false; return; }
    const j = await r.json();
    if (!j.unchanged) { S = j; lastV = j.v; render(); }
  } catch (e) { /* Verbindung kurz weg, weiter versuchen */ }
  busy = false;
  pollT = setTimeout(poll, 1500);
}

/* ---------- Anzeige ---------- */
function render() {
  if (!S) return;
  const ph = S.phase;
  $('sec-lobby').classList.toggle('hide', ph !== 'lobby');
  $('sec-vote').classList.toggle('hide', ph !== 'voting');
  $('sec-reveal').classList.toggle('hide', ph !== 'reveal');
  $('sec-end').classList.toggle('hide', ph !== 'end');
  $('board').classList.toggle('hide', ph === 'lobby' || ph === 'end');
  syncReel(ph);
  if (ph === 'lobby') renderLobby();
  else {
    renderBoard();
    if (ph === 'voting') renderVote(); else if (ph === 'reveal') renderReveal(); else renderEnd();
  }
}
function statusText(p) {
  if (p.status === 'loading') return ' · lädt …';
  if (p.status === 'error') return ' · Fehler';
  return ' · ' + p.count + ' Reels';
}
function renderLobby() {
  $('pcount').textContent = '(' + S.players.length + ')';
  fill($('plist'), S.players.map((p) => h('div', { class: 'li' },
    h('span', null, dotOf(p.id), ' ' + p.name + (p.id === pid ? ' (du)' : '') + (p.id === S.host ? ' · Host' : '') + statusText(p)),
    p.status === 'error' ? h('span', { class: 'u wrong' }, p.err) : null)));
  const me = S.players.find((p) => p.id === pid);
  $('fetch-btn').disabled = !!me && me.status === 'loading';
  $('fetch-btn').textContent = me && me.status === 'loading' ? 'Lädt …' : 'Laden';
  fill($('mylist'),
    me && me.status === 'error' ? h('div', { class: 'wrong', style: 'margin-bottom:6px' }, me.err) : null,
    S.myReels.map((r) => h('div', { class: 'li' }, h('span', { class: 'u' }, r.url.replace('https://www.instagram.com', '')), h('button', { class: 'x', onclick: () => act({ type: 'removeReel', id: r.id }) }, 'Entfernen'))));
  const st = $('settings');
  if (isHost()) {
    fill(st,
      h('div', { class: 'row', style: 'justify-content:space-between;margin-bottom:10px' }, h('span', null, 'Trinkspiel-Modus'),
        h('button', { class: S.drink ? 'pri' : '', onclick: () => act({ type: 'settings', drink: !S.drink }) }, S.drink ? 'An' : 'Aus')),
      S.drink ? h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', null, 'Schlücke pro Fehler'),
        h('span', { class: 'step' }, h('button', { onclick: () => act({ type: 'settings', sips: S.sips - 1 }) }, '−'), h('b', null, S.sips), h('button', { onclick: () => act({ type: 'settings', sips: S.sips + 1 }) }, '+'))) : null);
  } else {
    fill(st, h('div', null, 'Trinkspiel-Modus: ' + (S.drink ? 'An (' + S.sips + ' Schlücke pro Fehler)' : 'Aus')), h('div', { class: 'mu' }, 'Nur der Host ändert die Einstellungen.'));
  }
  const b = $('start-btn');
  b.classList.toggle('hide', !isHost());
  b.disabled = !(S.players.length >= 2 && S.totalReels >= 3);
  $('start-info').textContent = isHost()
    ? (S.players.length < 2 ? 'Mindestens 2 Spieler nötig.' : S.totalReels < 3 ? 'Mindestens 3 Reels insgesamt nötig.' : S.totalReels + ' Reels bereit.')
    : 'Warte, bis der Host das Spiel startet.';
}
function renderBoard() {
  const ids = S.players.map((p) => p.id).sort((a, b) => S.board[b].pts - S.board[a].pts);
  fill($('board'), h('div', { class: 'mu', style: 'margin-bottom:4px' }, 'Punkte'),
    ids.map((id) => h('div', { class: 'bar' }, dotOf(id), h('span', { class: 'n' }, nm(id)), S.drink ? h('span', { class: 'mu' }, S.board[id].drinks + ' 🍺') : null, h('span', { class: 'p' }, S.board[id].pts))));
}
const REEL_RE = /^https:\/\/www\.instagram\.com\/(reel|p|tv)\/[A-Za-z0-9_-]+\/$/;
// Das Reel steckt in einem festen Feld, das nur neu geladen wird, wenn sich das Reel aendert.
// So startet das Video nicht neu, wenn andere abstimmen.
function syncReel(ph) {
  const box = $('reel-box');
  const r = S && S.reel;
  if ((ph === 'voting' || ph === 'reveal') && r) {
    box.classList.remove('hide');
    if (box.dataset.u === r.url) return;
    box.dataset.u = r.url;
    if (!REEL_RE.test(r.url)) { fill(box, h('div', { class: 'card' }, 'Ungültiger Link')); return; }
    fill(box,
      h('iframe', { src: r.url + 'embed/', allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowfullscreen: '', scrolling: 'no', title: 'Instagram-Reel' }),
      h('a', { class: 'alt', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'Lädt nicht? In Instagram öffnen ↗'));
  } else {
    box.classList.add('hide'); box.dataset.u = ''; box.replaceChildren();
  }
}
function renderVote() {
  const r = S.reel;
  fill($('vote-body'),
    h('div', { class: 'mu', style: 'margin-bottom:6px' }, 'Reel ' + (S.idx + 1) + ' von ' + S.total),
    r && r.mine
      ? h('div', { class: 'card' }, h('b', null, 'Das ist dein Reel.'), h('div', { class: 'mu' }, 'Du darfst nicht abstimmen. Schau, wer dich erwischt.'))
      : h('div', null, h('h2', null, 'Wer hat das repostet?'),
        S.players.filter((p) => S.blind || p.id !== pid).map((p) => h('button', { class: 'opt' + (S.myVote === p.id ? ' sel' : ''), onclick: () => act({ type: 'vote', guess: p.id }) }, dotOf(p.id), p.name + (p.id === pid ? ' (ich)' : '')))),
    h('div', { class: 'mu', style: 'margin:8px 0' }, S.voted + ' von ' + S.eligible + ' haben abgestimmt' + (S.blind ? ' (Zu zweit rät jeder blind, auch bei eigenen Reels)' : '')),
    isHost() ? h('button', { class: 'pri full', onclick: () => act({ type: 'reveal' }) }, 'Auflösen') : h('div', { class: 'mu' }, 'Der Host löst auf, sobald alle fertig sind.'));
}
function renderReveal() {
  const x = S.result;
  if (!x) { fill($('reveal-body'), h('div', { class: 'card' }, 'Reel nicht mehr vorhanden.'), isHost() ? h('button', { class: 'pri full', onclick: () => act({ type: 'next' }) }, 'Weiter') : null); return; }
  const last = S.idx + 1 >= S.total;
  fill($('reveal-body'),
    h('div', { class: 'card' },
      h('div', { class: 'mu' }, 'Repostet hat'),
      h('div', { class: 'big' }, dotOf(x.owner), ' ' + nm(x.owner)),
      x.right.map((id) => h('div', { class: 'right' }, '✓ ' + nm(id) + ' lag richtig (+1)')),
      x.wrong.map((id) => h('div', { class: 'wrong' }, '✗ ' + nm(id) + ' tippte auf ' + nm(x.guesses[id]))),
      x.noVote.map((id) => h('div', { class: 'mu' }, nm(id) + ' hat nicht abgestimmt')),
      x.wrong.length && !S.blind ? h('div', { class: 'mu', style: 'margin-top:6px' }, nm(x.owner) + ' bekommt +' + x.wrong.length + ' für erfolgreiches Täuschen') : null,
      S.drink && x.wrong.length ? h('div', { class: 'drink' }, '🍺 ' + x.wrong.map(nm).join(', ') + ' ' + (x.wrong.length > 1 ? 'trinken ' : 'trinkt ') + S.sips + ' ' + (S.sips > 1 ? 'Schlücke' : 'Schluck')) : null,
      x.ownerDrinks ? h('div', { class: 'drink' }, '🍺 Alle haben richtig geraten: ' + nm(x.owner) + ' trinkt ' + S.sips + ' ' + (S.sips > 1 ? 'Schlücke' : 'Schluck')) : null),
    isHost() ? h('button', { class: 'pri full', onclick: () => act({ type: 'next' }) }, last ? 'Endstand zeigen' : 'Nächstes Reel') : h('div', { class: 'mu' }, 'Warte auf den Host …'));
}
function renderEnd() {
  const ids = S.players.map((p) => p.id).sort((a, b) => S.board[b].pts - S.board[a].pts);
  const medal = ['🥇', '🥈', '🥉'];
  fill($('end-body'),
    h('h1', null, h('span', { class: 'grad' }, 'Endstand')),
    h('div', { class: 'card' }, ids.map((id, i) => h('div', { class: 'bar' }, h('span', null, medal[i] || (i + 1) + '.'), dotOf(id), h('span', { class: 'n' }, nm(id)), S.drink ? h('span', { class: 'mu' }, S.board[id].drinks + ' 🍺') : null, h('span', { class: 'p' }, S.board[id].pts + ' Pkt.')))),
    isHost() ? h('button', { class: 'pri full', onclick: () => act({ type: 'reset' }) }, 'Neue Runde') : h('div', { class: 'mu' }, 'Der Host kann eine neue Runde starten.'));
}
