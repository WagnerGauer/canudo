// Canudo – música e telão para formaturas
// Copyright (C) 2026 Wagner Gauer
// Software livre: GPL-3.0 com termo adicional (seção 7b) que exige manter o crédito
// "Programa criado por Wagner Gauer" visível. Veja LICENSE e TERMO-ADICIONAL.md.
'use strict';
/* Formatura – EEB Carlos Fries
 * Controle das músicas da formatura: cada aluno tem a música de ENTRADA
 * e a música da ENTREGA DO DIPLOMA. */
const { ipcRenderer, webUtils, webFrame } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');

// ====================================================================
// Pastas
// ====================================================================
const DATA_DIR = ipcRenderer.sendSync('get-data-dir');
const SONGS_DIR = path.join(DATA_DIR, 'musicas');
const PHOTOS_DIR = path.join(DATA_DIR, 'fotos');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const DATA_FILE = path.join(DATA_DIR, 'formatura.json');
const SLIDES_DIR = path.join(DATA_DIR, 'telao'); // fotos da tela de espera do telão
const VIDEOS_DIR = path.join(DATA_DIR, 'videos'); // vídeos dos momentos e dos formandos
const AMB_DIR = path.join(DATA_DIR, 'ambiente'); // músicas ambiente (playlists)
for (const d of [SONGS_DIR, PHOTOS_DIR, BACKUP_DIR, SLIDES_DIR, VIDEOS_DIR, AMB_DIR]) fs.mkdirSync(d, { recursive: true });
const VIDEO_EXT = ['mp4', 'm4v', 'webm', 'mov'];

const AUDIO_EXT = ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus', 'webm', 'mp4'];
const IMG_EXT = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];

// Os dois momentos da cerimônia
const SLOTS = ['entrada', 'diploma'];
const SLOT_NAME = { entrada: 'Música de entrada', diploma: 'Música do diploma', moment: 'Música do momento' };
const SLOT_SHORT = { entrada: 'Entrada', diploma: 'Diploma', moment: 'Momento' };
const SLOT_ICON = { entrada: '🚶', diploma: '🎓', moment: '🎵' };
// Crédito: fica em todas as cópias, inclusive as de outras escolas
const CREDIT_NAME = 'Wagner Gauer';
const CREDIT = 'Programa criado por ' + CREDIT_NAME;
const APP_NAME = 'Canudo';
const THEMES = [
  { k: 'noite', name: 'Noite dourada', c: ['#1d2a55', '#f2c46a'] },
  { k: 'vinho', name: 'Vinho e ouro', c: ['#5a1628', '#e9c27a'] },
  { k: 'esmeralda', name: 'Esmeralda', c: ['#0f4a3c', '#e8c872'] },
  { k: 'classico', name: 'Clássico', c: ['#2b2f38', '#e6e9f0'] },
  { k: 'festa', name: 'Festa', c: ['#3b1a63', '#ffb347'] },
  { k: 'escola', name: 'Cores da escola', c: null },
];
const plainName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const PHASE_NAME = { entrada: 'Entrada dos formandos', diploma: 'Entrega dos diplomas' };

// ====================================================================
// Utilidades
// ====================================================================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 8);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dbToGain = (db) => Math.pow(10, db / 20);
const extOf = (p) => path.extname(p).slice(1).toLowerCase();

function fmt(t) {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return m + ':' + s.toFixed(1).padStart(4, '0');
}
function fmtShort(t) {
  if (!isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  return m + ':' + String(Math.floor(t - m * 60)).padStart(2, '0');
}
function parseTime(str) {
  str = String(str).trim().replace(',', '.');
  if (!str) return NaN;
  const parts = str.split(':');
  if (parts.length === 1) return parseFloat(parts[0]);
  if (parts.length === 2) return parseInt(parts[0], 10) * 60 + parseFloat(parts[1]);
  return NaN;
}
const LOWER_WORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'di', 'du', 'von', 'van', 'der']);
function titleCase(s) {
  return s.toLowerCase().split(/\s+/).filter(Boolean)
    .map((w, i) => (i > 0 && LOWER_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}
function slug(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'item';
}
// Deixa legível o nome de arquivos baixados (ex.: "YTSave.to_YouTube_Media_xxx_Coldplay-Paradise-Official-Video_008_256k")
function cleanTitle(s) {
  let t = String(s || '');
  t = t.replace(/^YTSave\.to_YouTube_Media_[A-Za-z0-9_-]{11}_/i, '');
  t = t.replace(/_\d{2,3}_\d+k$/i, '');
  t = t.replace(/[_]+/g, ' ').replace(/(\S)-(?=\S)/g, '$1 ');
  t = t.replace(/[([]?\b(official\s+(music\s+)?video|official\s+audio|official\s+lyric\s+video|lyric\s+video|lyrics?|clipe\s+oficial|v[ií]deo\s+oficial|audio\s+oficial|hd|4k)\b[)\]]?/gi, '');
  return t.replace(/\s{2,}/g, ' ').trim() || String(s || '');
}
function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  $('#toast').appendChild(el);
  setTimeout(() => el.remove(), kind === 'err' ? 6000 : 3000);
}


function newSlot(o) {
  return Object.assign({
    songTitle: '', songArtist: '', file: null, origName: '',
    start: 0, end: 0, startSet: false, volumeDb: 0, normGain: null,
  }, o || {});
}
const SLOT_KEYS = Object.keys(newSlot());

function newItem(o = {}) {
  const it = Object.assign({
    id: uid(), type: 'student', name: '', fullName: '', classId: null,
    photo: null, video: null, tagline: '', absent: false, note: '', hideOnScreen: false,
  }, o);
  // versão 1 guardava a música (de entrada) direto no aluno: passa para songs.entrada
  const legacy = {};
  for (const k of SLOT_KEYS) if (k in it) { legacy[k] = it[k]; delete it[k]; }
  const songs = o.songs || {};
  it.songs = { entrada: newSlot(songs.entrada || legacy), diploma: newSlot(songs.diploma) };
  for (const s of SLOTS) {
    const sl = it.songs[s];
    if (/^YTSave\.to_/i.test(sl.songTitle)) sl.songTitle = cleanTitle(sl.songTitle);
  }
  return it;
}

// Momentos da cerimônia com UMA música para a turma toda (homenagem aos pais, professores…)
const DEFAULT_MOMENTS = [
  { id: 'm-pais', name: 'Homenagem aos pais', icon: '👨‍👩‍👧', phrase: 'Obrigado por tudo', anim: 'coracoes' },
  { id: 'm-professores', name: 'Homenagem aos professores', icon: '🍎', phrase: 'Obrigado por nos ensinarem', anim: 'livros' },
  { id: 'm-amigos', name: 'Homenagem aos amigos', icon: '🤝', phrase: 'Amigos para sempre', anim: 'polaroids' },
  { id: 'm-presente', name: 'Entrega do presente', icon: '🎁', phrase: 'Com carinho', anim: 'presente' },
  { id: 'm-retro', name: 'Retrospectiva da turma', icon: '🎞', phrase: '', anim: 'retro', on: false },
];
function newMoment(o = {}) {
  const m = Object.assign({ id: 'm-' + uid(), name: 'Novo momento', icon: '🎵', on: true, note: '', phrase: '', anim: 'brilhos', showTitle: false, video: null, videoSound: false }, o, { kind: 'moment' });
  m.songs = { moment: newSlot(o.songs && o.songs.moment) };
  return m;
}
const isMoment = (x) => !!(x && x.kind === 'moment');

function newPhaseState(items) {
  return { nowId: null, nextId: items[0] ? items[0].id : null, played: [] };
}

function defaultData() {
  // Programa novo começa com a lista vazia: os alunos entram por "Colar lista de alunos".
  const classes = [];
  const items = [];
  return {
    version: 2,
    event: { title: 'Formatura ' + new Date().getFullYear(), subtitle: '', logo: null },
    settings: { fadeIn: 0.4, fadeOut: 1.5, normalize: true, master: 0.9, maxSeconds: 0, rehearsalSeconds: 6, sinkId: '',
      theme: 'noite', themeBg: '#1d2a55', themeAccent: '#f2c46a', showCredit: true, previewHidden: false,
      countdownMin: 10, countdownText: 'A cerimônia começa em', clicker: false, duckLevel: 0.2, photosMode: 'both' },
    classes,
    items,
    moments: DEFAULT_MOMENTS.map((m) => newMoment(m)),
    show: { phase: 'entrada', entrada: newPhaseState(items), diploma: newPhaseState(items) },
  };
}

// ====================================================================
// Salvar / carregar (com cópias de segurança automáticas)
// ====================================================================
let loadWarning = null;
function loadData() {
  // primeira vez (programa baixado, sem dados): as boas-vindas perguntam o nome da escola
  if (!fs.existsSync(DATA_FILE)) return Object.assign(normalizeData(defaultData()), { newSchool: true });
  try {
    return normalizeData(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  } catch (e) {
    const bad = DATA_FILE + '.com-erro-' + Date.now();
    try { fs.renameSync(DATA_FILE, bad); } catch {}
    loadWarning = 'O arquivo de dados estava danificado. Ele foi guardado como "' + path.basename(bad) +
      '". Use uma cópia da pasta "backups" se precisar recuperar.';
    return normalizeData(defaultData());
  }
}

function normalizeData(d) {
  {
    const def = defaultData();
    d.event = Object.assign(def.event, d.event);
    d.settings = Object.assign(def.settings, d.settings);
    d.items = (d.items || []).map((i) => newItem(i));
    d.classes = d.classes || [];
    d.ambient = Object.assign({ volume: 0.6, crossfade: 4, showOnScreen: false, stopAtCountdown: true, playlists: [] }, d.ambient || {});
    if (!d.ambient.playlists.length) {
      d.ambient.playlists = [
        { id: 'pl-' + uid(), name: 'Chegada dos convidados', shuffle: true, repeat: true, songs: [] },
        { id: 'pl-' + uid(), name: 'Intervalo', shuffle: true, repeat: true, songs: [] },
        { id: 'pl-' + uid(), name: 'Saída e fotos', shuffle: true, repeat: true, songs: [] },
      ];
    }
    d.moments = (d.moments || def.moments).map((m) => {
      const dm = DEFAULT_MOMENTS.find((x) => x.id === m.id) || {};
      const o = Object.assign({}, m);
      if (o.phrase === undefined) o.phrase = dm.phrase || '';
      if (o.anim === undefined) o.anim = dm.anim || 'brilhos';
      return newMoment(o);
    });
    // a retrospectiva chegou depois: entra desligada para quem já tinha a lista
    if (d.moments.length && !d.moments.some((m) => m.id === 'm-retro')) d.moments.push(newMoment(DEFAULT_MOMENTS.find((x) => x.id === 'm-retro')));
    // identifica a escola (para nunca misturar a lista de duas escolas pelo pendrive)
    if (!d.settings.schoolId) d.settings.schoolId = d.event.subtitle ? 'nome:' + plainName(d.event.subtitle) : 'escola-' + uid();
    const sh = d.show || {};
    if (!sh.entrada) {
      // versão 1: só existia a entrada
      d.show = {
        phase: 'entrada',
        entrada: { nowId: sh.nowId || null, nextId: sh.nextId || null, played: sh.played || [] },
        diploma: newPhaseState(d.items),
      };
    } else {
      d.show = {
        phase: SLOTS.includes(sh.phase) ? sh.phase : 'entrada',
        locked: !!sh.locked, // modo cerimônia: se o programa reabrir no meio do evento, volta travado
        entrada: Object.assign(newPhaseState(d.items), sh.entrada),
        diploma: Object.assign(newPhaseState(d.items), sh.diploma),
      };
    }
    d.version = 2;
    return d;
  }
}

function backupOnStart() {
  if (!fs.existsSync(DATA_FILE)) return;
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  try {
    fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, 'formatura-' + stamp + '.json'));
    const all = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.json')).sort();
    for (const f of all.slice(0, Math.max(0, all.length - 30))) fs.unlinkSync(path.join(BACKUP_DIR, f));
  } catch {}
}

backupOnStart();
const D = loadData();

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(D, null, 1));
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    toast('Erro ao salvar: ' + e.message, 'err');
  }
}
window.addEventListener('beforeunload', () => { if (saveTimer) saveNow(); });

// ====================================================================
// Dados – ajudantes
// ====================================================================
const byId = (id) => D.items.find((i) => i.id === id) || D.moments.find((m) => m.id === id);
const idxOf = (id) => D.items.findIndex((i) => i.id === id);
const className = (it) => (D.classes.find((c) => c.id === it.classId) || {}).name || '';
const songLabel = (sl) => [sl.songTitle, sl.songArtist].filter(Boolean).join(' – ');
const SH = () => D.show[D.show.phase]; // estado do momento atual da cerimônia

let missingFiles = new Set();
function scanMissing() {
  missingFiles = new Set();
  for (const it of D.items) for (const s of SLOTS) {
    const f = it.songs[s].file;
    if (f && !fs.existsSync(path.join(SONGS_DIR, f))) missingFiles.add(f);
  }
  for (const m of D.moments) {
    const f = m.songs.moment.file;
    if (f && !fs.existsSync(path.join(SONGS_DIR, f))) missingFiles.add(f);
  }
}
const activeMoments = () => D.moments.filter((m) => m.on);

function status(it, slot) {
  const sl = it.songs[slot];
  if (sl.file && missingFiles.has(sl.file)) return { k: 'none', t: SLOT_SHORT[slot] + ': arquivo não encontrado' };
  if (!sl.file) return sl.songTitle ? { k: 'req', t: SLOT_SHORT[slot] + ': música pedida, falta o arquivo' } : { k: 'none', t: SLOT_SHORT[slot] + ': sem música' };
  if (!sl.startSet) return { k: 'warn', t: SLOT_SHORT[slot] + ': falta marcar o início' };
  return { k: 'ok', t: SLOT_SHORT[slot] + ': pronta' };
}
const fullyReady = (it) => SLOTS.every((s) => status(it, s).k === 'ok');
const playable = (sl) => sl.file && !missingFiles.has(sl.file);

function nextPlayableIdx(fromIdx) {
  for (let i = fromIdx + 1; i < D.items.length; i++) if (!D.items[i].absent) return i;
  return -1;
}
function prevPlayableIdx(fromIdx) {
  for (let i = fromIdx - 1; i >= 0; i--) if (!D.items[i].absent) return i;
  return -1;
}
function fixShowPointers() {
  for (const ph of SLOTS) {
    const s = D.show[ph];
    if (s.nowId && !byId(s.nowId)) s.nowId = null;
    const n = byId(s.nextId);
    if (!n || n.absent) {
      const base = n ? idxOf(n.id) - 1 : (s.nowId ? idxOf(s.nowId) : (s.played.length ? D.items.length : -1));
      const i = nextPlayableIdx(base);
      s.nextId = i >= 0 ? D.items[i].id : null;
    }
    s.played = s.played.filter((id) => byId(id));
  }
}

// ====================================================================
// Motor de áudio (Web Audio): início no momento escolhido, repetição
// a partir desse ponto, fades, normalização de volume e limitador.
// ====================================================================
const Engine = (() => {
  const ctx = new AudioContext({ latencyHint: 'playback' });
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 2;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  master.connect(limiter);
  limiter.connect(ctx.destination);

  const cache = new Map(); // arquivo -> { promise, used }
  let voice = null;

  function load(file) {
    let c = cache.get(file);
    if (!c) {
      const p = fsp.readFile(path.join(SONGS_DIR, file))
        .then((b) => ctx.decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
      c = { promise: p, used: 0 };
      cache.set(file, c);
      p.catch(() => cache.delete(file));
    }
    c.used = performance.now();
    if (cache.size > 10) {
      const active = voice && voice.file;
      const old = [...cache.entries()].filter(([f]) => f !== active).sort((a, b) => a[1].used - b[1].used);
      for (const [f] of old.slice(0, cache.size - 10)) cache.delete(f);
    }
    return c.promise;
  }
  function forget(file) { cache.delete(file); }

  function regionOf(buffer, start, end) {
    const dur = buffer.duration;
    const loopEnd = end && end > start + 0.5 ? Math.min(end, dur) : dur;
    const loopStart = clamp(start || 0, 0, Math.max(0, loopEnd - 0.5));
    return { loopStart, loopEnd };
  }

  function makeVoice(buffer, opt, pos, fadeIn) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const { loopStart, loopEnd } = regionOf(buffer, opt.start, opt.end);
    src.loop = true;
    src.loopStart = loopStart;
    src.loopEnd = loopEnd;
    const g = ctx.createGain();
    src.connect(g);
    g.connect(master);
    const t = ctx.currentTime + 0.02;
    g.gain.setValueAtTime(fadeIn > 0 ? 0.0001 : opt.level, t);
    if (fadeIn > 0) g.gain.linearRampToValueAtTime(opt.level, t + fadeIn);
    pos = clamp(pos, 0, loopEnd - 0.05);
    src.start(t, pos);
    return { src, g, buffer, opt, file: opt.file, loopStart, loopEnd, startedAt: t, startPos: pos, paused: false, stopped: false };
  }

  function fadeStop(v, dur) {
    if (!v || v.stopped || v.paused) return;
    v.stopped = true;
    const t = ctx.currentTime;
    const p = v.g.gain;
    const cur = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(cur, t);
    if (dur > 0) p.linearRampToValueAtTime(0.0001, t + dur);
    else p.setValueAtTime(0, t);
    try { v.src.stop(t + dur + 0.05); } catch {}
    setTimeout(() => { try { v.g.disconnect(); } catch {} }, (dur + 0.4) * 1000);
  }

  function rawPos(v) {
    if (!v) return 0;
    if (v.paused) return v.pausePos;
    let p = v.startPos + Math.max(0, ctx.currentTime - v.startedAt);
    if (p >= v.loopEnd) {
      const L = v.loopEnd - v.loopStart;
      p = v.loopStart + ((p - v.loopEnd) % L);
    }
    return p;
  }
  function elapsed(v) {
    if (!v) return 0;
    if (v.paused) return v.elapsedBefore;
    return v.elapsedBefore + Math.max(0, ctx.currentTime - v.startedAt);
  }

  return {
    ctx,
    load,
    forget,
    regionOf,
    /** opt: { file, start, end, level, source, itemId, slot } */
    play(buffer, opt, { fadeIn = 0.4, fadeOutPrev = 1.5, pos = null } = {}) {
      if (ctx.state === 'suspended') ctx.resume();
      fadeStop(voice, fadeOutPrev);
      voice = makeVoice(buffer, opt, pos == null ? opt.start || 0 : pos, fadeIn);
      voice.elapsedBefore = 0;
      return voice;
    },
    pause() {
      if (!voice || voice.paused || voice.stopped) return;
      const pos = rawPos(voice);
      const el = elapsed(voice);
      fadeStop(voice, 0.25);
      voice = Object.assign({}, voice, { paused: true, stopped: false, pausePos: pos, elapsedBefore: el });
    },
    resume() {
      if (!voice || !voice.paused) return;
      const el = voice.elapsedBefore;
      const nv = makeVoice(voice.buffer, voice.opt, voice.pausePos, 0.3);
      nv.elapsedBefore = el;
      voice = nv;
    },
    stop(fade = 1.5) {
      if (voice && voice.paused) { voice = null; return; }
      fadeStop(voice, fade);
      voice = null;
    },
    seek(pos) {
      if (!voice) return;
      if (voice.paused) { voice.pausePos = pos; return; }
      const el = elapsed(voice);
      fadeStop(voice, 0.05);
      voice = makeVoice(voice.buffer, voice.opt, pos, 0.05);
      voice.elapsedBefore = el;
    },
    setLevel(level) {
      if (!voice) return;
      voice.opt.level = level;
      if (voice.paused) return;
      const t = ctx.currentTime;
      const p = voice.g.gain;
      p.cancelScheduledValues(t);
      p.setValueAtTime(p.value, t);
      p.linearRampToValueAtTime(level, t + 0.15);
    },
    setMaster(v, tc = 0.05) { master.gain.setTargetAtTime(v, ctx.currentTime, tc); },
    out: master,
    async setSink(id) {
      if (typeof ctx.setSinkId !== 'function') return false;
      await ctx.setSinkId(id || '');
      return true;
    },
    state() {
      if (!voice) return { active: false };
      return {
        active: true,
        playing: !voice.paused,
        paused: voice.paused,
        source: voice.opt.source,
        itemId: voice.opt.itemId,
        slot: voice.opt.slot,
        ceremonyPreview: !!voice.opt.ceremonyPreview,
        pos: rawPos(voice),
        elapsed: elapsed(voice),
        loopStart: voice.loopStart,
        loopEnd: voice.loopEnd,
        duration: voice.buffer.duration,
      };
    },
  };
})();

// ====================================================================
// Música ambiente: playlists com transição suave, mais baixa que a cerimônia
// ====================================================================
const Amb = (() => {
  const ctx = Engine.ctx;
  let bus = null;
  let cur = null; // { src, g, buf, song, startedAt, offset }
  let plId = null, order = [], idx = 0, playing = false, crossing = false;
  let nextBuf = null; // { id, promise }
  let resumeAt = null; // { plId, songId, pos, order, idx }
  let lastPlayed = null;
  const listeners = [];
  const changed = () => listeners.forEach((f) => { try { f(); } catch {} });

  function out() {
    if (!bus) { bus = ctx.createGain(); bus.gain.value = D.ambient.volume; bus.connect(Engine.out); }
    return bus;
  }
  const pl = () => D.ambient.playlists.find((p) => p.id === plId);
  const songById = (id) => (pl() ? pl().songs.find((s) => s.id === id) : null);
  function decode(song) {
    return fsp.readFile(path.join(AMB_DIR, song.file)).then((b) => ctx.decodeAudioData(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)));
  }
  function makeOrder(p, avoidFirst) {
    const ids = p.songs.filter((s) => fs.existsSync(path.join(AMB_DIR, s.file))).map((s) => s.id);
    if (!p.shuffle) return ids;
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    if (ids.length > 1 && ids[0] === avoidFirst) ids.push(ids.shift()); // não repete a última que tocou
    return ids;
  }
  function level(song) { return D.settings.normalize ? (song.normGain || 1) : 1; }
  function startVoice(buf, song, offset, fadeIn) {
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level(song), t + Math.max(0.05, fadeIn));
    src.connect(g); g.connect(out());
    src.start(t, Math.max(0, Math.min(offset, buf.duration - 0.1)));
    return { src, g, buf, song, startedAt: t, offset };
  }
  function fadeVoice(v, d) {
    if (!v) return;
    const t = ctx.currentTime;
    const p = v.g.gain;
    p.cancelScheduledValues(t); p.setValueAtTime(p.value, t);
    p.linearRampToValueAtTime(0.0001, t + Math.max(0.05, d));
    try { v.src.stop(t + d + 0.1); } catch {}
    setTimeout(() => { try { v.g.disconnect(); } catch {} }, (d + 0.5) * 1000);
  }
  const posOf = (v) => (v ? v.offset + Math.max(0, ctx.currentTime - v.startedAt) : 0);
  function preloadNext() {
    const id = order[idx + 1] || (pl() && pl().repeat ? null : null);
    if (!id) { nextBuf = null; return; }
    const s = songById(id);
    if (!s) { nextBuf = null; return; }
    nextBuf = { id, promise: decode(s) };
    nextBuf.promise.catch(() => {});
  }
  async function startAt(i, offset, fadeIn) {
    const id = order[i];
    const s = songById(id);
    if (!s) return false;
    let buf;
    try { buf = nextBuf && nextBuf.id === id ? await nextBuf.promise : await decode(s); }
    catch { toast('Não deu para tocar “' + (s.title || s.file) + '”. Pulando.', 'err'); return false; }
    if (!playing) return false;
    const old = cur;
    idx = i;
    cur = startVoice(buf, s, offset, fadeIn);
    lastPlayed = s.id;
    fadeVoice(old, fadeIn);
    crossing = false;
    preloadNext();
    changed();
    return true;
  }
  async function advance(fade) {
    if (!playing || crossing) return;
    crossing = true;
    let i = idx + 1;
    if (i >= order.length) {
      const p = pl();
      if (!p || !p.repeat) { // fim da playlist
        const last = cur; cur = null; playing = false; resumeAt = null; crossing = false;
        fadeVoice(last, 1.5); changed(); return;
      }
      order = makeOrder(p, lastPlayed); i = 0; nextBuf = null;
      if (!order.length) { stop(1); return; }
    }
    for (let tries = 0; tries < order.length; tries++) {
      if (await startAt(i, 0, fade)) return;
      i++;
      if (i >= order.length) break;
    }
    crossing = false;
  }
  // checa o fim da música para fazer a transição suave
  setInterval(() => {
    if (!playing || !cur || crossing) return;
    const left = cur.buf.duration - posOf(cur);
    if (left <= Math.max(0.3, D.ambient.crossfade)) advance(Math.max(0.3, Math.min(D.ambient.crossfade, left)));
  }, 200);

  async function play(id, opts = {}) {
    const p = D.ambient.playlists.find((x) => x.id === id);
    if (!p) return false;
    const fresh = !opts.resume;
    plId = id;
    if (fresh) { order = makeOrder(p, lastPlayed); idx = 0; }
    else { order = opts.resume.order.filter((sid) => p.songs.some((s) => s.id === sid)); idx = Math.max(0, order.indexOf(opts.resume.songId)); }
    if (!order.length) { toast('Esta playlist ainda não tem músicas.', 'err'); return false; }
    if (ctx.state === 'suspended') ctx.resume();
    out().gain.setTargetAtTime(D.ambient.volume, ctx.currentTime, 0.05);
    playing = true; crossing = true; nextBuf = null;
    resumeAt = null;
    const ok = await startAt(idx, fresh ? 0 : opts.resume.pos, fresh ? 2 : 2.5);
    if (!ok) { crossing = false; await advance(1); }
    return true;
  }
  // para guardando o lugar (para "Voltar ao ambiente")
  function hold(fade = 1.5) {
    if (!playing || !cur) return;
    resumeAt = { plId, songId: cur.song.id, pos: posOf(cur), order: order.slice(), idx };
    const v = cur; cur = null; playing = false; crossing = false;
    fadeVoice(v, fade);
    changed();
  }
  function stop(fade = 1.5) {
    const v = cur; cur = null; playing = false; crossing = false; resumeAt = null;
    fadeVoice(v, fade);
    changed();
  }
  function resume() { return resumeAt ? play(resumeAt.plId, { resume: resumeAt }) : false; }
  function skip() { if (playing && cur) advance(1.5); }
  function setVolume(v) { D.ambient.volume = v; out().gain.setTargetAtTime(v, ctx.currentTime, 0.1); }
  function state() {
    const p = pl();
    const nextId = order[idx + 1] || (p && p.repeat && order.length ? null : null);
    return {
      playing, plId, playlist: p ? p.name : '', song: cur ? cur.song : null,
      pos: posOf(cur), duration: cur ? cur.buf.duration : 0,
      next: nextId ? songById(nextId) : null,
      resumeAt: resumeAt ? { playlist: (D.ambient.playlists.find((x) => x.id === resumeAt.plId) || {}).name, song: (D.ambient.playlists.find((x) => x.id === resumeAt.plId) || { songs: [] }).songs.find((s) => s.id === resumeAt.songId) } : null,
    };
  }
  return { play, hold, stop, resume, skip, setVolume, state, onChange: (f) => listeners.push(f), decode };
})();
// qualquer música da cerimônia (ou de teste) tira o ambiente da frente, guardando o lugar
{
  const play0 = Engine.play;
  Engine.play = function (buf, opt, o) {
    if (Amb.state().playing) Amb.hold(opt && opt.source === 'show' ? D.settings.fadeOut : 0.6);
    return play0.call(Engine, buf, opt, o);
  };
}

function computeNormGain(buffer, start) {
  const sr = buffer.sampleRate;
  const s = Math.floor((start || 0) * sr);
  const e = Math.min(buffer.length, s + Math.floor(45 * sr));
  if (e - s < sr) return 1;
  let sum = 0;
  let n = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const d = buffer.getChannelData(ch);
    for (let i = s; i < e; i += 4) { sum += d[i] * d[i]; n++; }
  }
  const rms = Math.sqrt(sum / Math.max(1, n));
  if (rms < 1e-5) return 1;
  const db = 20 * Math.log10(rms);
  return clamp(dbToGain(-16 - db), 0.25, 3);
}

function levelFor(sl) {
  const norm = D.settings.normalize ? (sl.normGain || 1) : 1;
  return norm * dbToGain(sl.volumeDb || 0);
}

async function bufferFor(sl) {
  const buf = await Engine.load(sl.file);
  if (sl.normGain == null) {
    sl.normGain = computeNormGain(buf, sl.start);
    save();
  }
  return buf;
}

function preloadNext() {
  const n = byId(SH().nextId);
  if (!n) return;
  const sl = n.songs[D.show.phase];
  if (playable(sl)) Engine.load(sl.file).catch(() => {});
}

// ====================================================================
// Importar arquivos (músicas e fotos são copiadas para a pasta de dados)
// ====================================================================
async function importSong(it, slot, srcPath) {
  if (!AUDIO_EXT.includes(extOf(srcPath))) {
    toast('Formato não suportado. Use MP3, M4A, WAV, OGG ou FLAC.', 'err');
    return;
  }
  const sl = it.songs[slot];
  const name = (isMoment(it) ? 'momento-' : '') + slug(it.name) + '-' + (slot === 'diploma' ? 'diploma-' : '') + Date.now().toString(36) + '.' + extOf(srcPath);
  const dest = path.join(SONGS_DIR, name);
  await fsp.copyFile(srcPath, dest);
  try {
    await Engine.load(name);
  } catch {
    await fsp.unlink(dest).catch(() => {});
    Engine.forget(name);
    toast('Não foi possível ler esse arquivo de áudio. Tente outro formato (MP3 é o mais seguro).', 'err');
    return;
  }
  Object.assign(sl, {
    file: name, origName: path.basename(srcPath), start: 0, end: 0, startSet: false, normGain: null,
  });
  if (!sl.songTitle) sl.songTitle = cleanTitle(path.basename(srcPath, path.extname(srcPath)));
  missingFiles.delete(name);
  save();
  toast(SLOT_NAME[slot] + ' carregada. Agora toque e marque o momento de início.', 'ok');
  renderAll();
}

async function importPhoto(it, srcPath) {
  if (!IMG_EXT.includes(extOf(srcPath))) { toast('Use uma imagem JPG ou PNG.', 'err'); return; }
  const name = slug(it.name) + '-' + Date.now().toString(36) + '.' + extOf(srcPath);
  await fsp.copyFile(srcPath, path.join(PHOTOS_DIR, name));
  it.photo = name;
  save();
  renderAll();
}

function photoUrl(file) {
  return file ? pathToFileURL(path.join(PHOTOS_DIR, file)).href : null;
}

// ====================================================================
// Estado da interface
// ====================================================================
let currentTab = 'prep';
let selId = D.items[0] ? D.items[0].id : null;
let editSlot = 'entrada'; // qual música está sendo editada
let editorCursor = 0; // posição do cursor na forma de onda (segundos)
const ZOOM_SPANS = [5, 10, 20]; // segundos visíveis na lupa
let zoomSpan = 10;
let zoomFrom = null; // segundo inicial mostrado na lupa (null = centralizar no cursor)
let waveDrag = null; // { kind: 'start' | 'end' | 'cursor', inZoom }
let editorBuffer = null; // AudioBuffer da música aberta no editor
let editorBufferFile = null;
let projectorOpen = false;
let projectorIdle = true;
let goLock = false;
let playToken = 0;
let autoStopped = false;
let rehearsal = false;
let findQuery = ''; // texto da busca na tela da cerimônia
let momentNow = null; // id do momento (música da turma toda) que está no telão agora
let lastStoppedMoment = null; // momento que foi parado com "Parar" (para o "Repetir atual" saber qual era)
const undoStack = []; // fotos do estado antes de cada "chamar", para o botão "Ops, desfazer"

const curSlot = () => { const it = byId(selId); return it ? it.songs[editSlot] : null; };

// ====================================================================
// Abas
// ====================================================================
function setTab(t) {
  if (D.show.locked && t !== 'show') return; // modo cerimônia: só a tela da cerimônia
  currentTab = t;
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  $$('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + t));
  renderAll();
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => { setTab(b.dataset.tab); b.blur(); }));

// ====================================================================
// Topo
// ====================================================================
function renderTop() {
  $('#evTitle').textContent = D.event.title;
  document.title = ([D.event.title, D.event.subtitle].filter(Boolean).join(' – ') || 'Formatura') + ' · Canudo';
  $('#evSub').textContent = D.event.subtitle;
  const people = D.items.filter((i) => !i.absent);
  const cnt = (s) => people.filter((i) => status(i, s).k === 'ok').length;
  const e = cnt('entrada');
  const d = cnt('diploma');
  const pill = $('#readyCount');
  const ms = activeMoments();
  const mOk = ms.filter((m) => status(m, 'moment').k === 'ok').length;
  pill.textContent = `🚶 Entrada ${e}/${people.length}  ·  🎓 Diploma ${d}/${people.length}` + (ms.length ? `  ·  🎵 Momentos ${mOk}/${ms.length}` : '');
  pill.classList.toggle('all-ok', e === people.length && d === people.length && mOk === ms.length && people.length > 0);
  $('#btnProjector').textContent = projectorOpen ? '📽 Fechar telão' : '📽 Abrir telão';
  $('#btnProjector').classList.toggle('on', projectorOpen);
}
$('#btnProjector').addEventListener('click', (e) => {
  e.currentTarget.blur();
  if (projectorOpen) { ipcRenderer.send('projector-close'); projectorOpen = false; }
  else { pushProjector(); ipcRenderer.send('projector-open'); projectorOpen = true; }
  renderTop();
  renderSettings();
});
ipcRenderer.on('projector-closed', () => { projectorOpen = false; renderTop(); renderSettings(); });

// ====================================================================
// PREPARAÇÃO – lista
// ====================================================================
const prepFilter = { q: '', cls: '', st: '' };

function renderClassFilter() {
  const sel = $('#classFilter');
  const v = sel.value;
  sel.innerHTML = '<option value="">Todas as turmas</option>' +
    D.classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('') +
    '<option value="__none">Itens especiais</option>';
  sel.value = v;
}

function matchesFilter(it) {
  const q = prepFilter.q.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (q) {
    const songs = SLOTS.map((s) => songLabel(it.songs[s])).join(' ');
    const hay = (it.name + ' ' + it.fullName + ' ' + songs).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    if (!hay.includes(q)) return false;
  }
  if (prepFilter.cls === '__none' && it.classId) return false;
  if (prepFilter.cls && prepFilter.cls !== '__none' && it.classId !== prepFilter.cls) return false;
  if (prepFilter.st === 'ok' && !fullyReady(it)) return false;
  if (prepFilter.st === 'pending' && fullyReady(it)) return false;
  if (SLOTS.includes(prepFilter.st) && status(it, prepFilter.st).k === 'ok') return false;
  return true;
}

function renderPrepList() {
  const ol = $('#prepList');
  const html = [];
  D.items.forEach((it, i) => {
    if (!matchesFilter(it)) return;
    const dots = SLOTS.map((s) => {
      const st = status(it, s);
      return `<span class="slot-dot" title="${esc(st.t)}"><i class="dot st-${st.k}"></i>${s === 'entrada' ? 'E' : 'D'}</span>`;
    }).join('');
    const sub = className(it) || 'Item especial';
    html.push(`<li class="row ${it.id === selId ? 'sel' : ''} ${it.absent ? 'absent' : ''}" draggable="true" data-id="${it.id}">
      <span class="num">${i + 1}</span>
      <div class="row-main"><div class="row-name">${esc(it.name)}</div><div class="row-sub">${esc(sub)}</div></div>
      <span class="slot-dots">${dots}</span>
      <span class="drag" title="Arraste para reordenar">⋮⋮</span></li>`);
  });
  ol.innerHTML = html.join('') || '<li class="list-foot">Nenhum resultado.</li>';
  renderMomentList();
  const sel = ol.querySelector('.row.sel');
  if (sel) sel.scrollIntoView({ block: 'nearest' });
}

function renderMomentList() {
  const box = $('#momentList');
  if (!box) return;
  box.innerHTML = D.moments.map((m) => {
    const st = status(m, 'moment');
    return `<div class="row mrow ${m.id === selId ? 'sel' : ''} ${m.on ? '' : 'off'}" data-id="${m.id}" draggable="true">
      <span class="m-ico">${esc(m.icon)}</span>
      <div class="row-main"><div class="row-name">${esc(m.name)}</div><div class="row-sub">${m.on ? esc(songLabel(m.songs.moment) || st.t) : 'não vai ter (escondido na cerimônia)'}</div></div>
      ${m.on ? `<i class="dot st-${st.k}" title="${esc(st.t)}"></i>` : ''}<span class="drag" title="Arraste para mudar a ordem">⋮⋮</span></div>`;
  }).join('');
}
$('#momentList').addEventListener('click', (e) => {
  const r = e.target.closest('.mrow');
  if (r) selectItem(r.dataset.id);
});
let momDrag = null;
$('#momentList').addEventListener('dragstart', (e) => {
  const r = e.target.closest('.mrow');
  if (!r) return;
  momDrag = r.dataset.id;
  e.dataTransfer.effectAllowed = 'move';
});
$('#momentList').addEventListener('dragover', (e) => {
  if (!momDrag) return;
  e.preventDefault();
  $$('#momentList .drop-before').forEach((x) => x.classList.remove('drop-before'));
  const r = e.target.closest('.mrow');
  if (r && r.dataset.id !== momDrag) r.classList.add('drop-before');
});
$('#momentList').addEventListener('drop', (e) => {
  if (!momDrag) return;
  e.preventDefault();
  e.stopPropagation();
  const r = e.target.closest('.mrow');
  const id = momDrag;
  momDrag = null;
  const from = D.moments.findIndex((m) => m.id === id);
  let to = r ? D.moments.findIndex((m) => m.id === r.dataset.id) : D.moments.length;
  if (from < 0 || to < 0) return;
  if (from < to) to--;
  if (from === to) { renderMomentList(); return; }
  const [moved] = D.moments.splice(from, 1);
  D.moments.splice(to, 0, moved);
  save();
  renderAll();
});
$('#momentList').addEventListener('dragend', () => { momDrag = null; $$('#momentList .drop-before').forEach((x) => x.classList.remove('drop-before')); });
$('#btnAddMoment').addEventListener('click', (e) => { e.currentTarget.blur(); askNewMoment(); });
$('#momentHead').addEventListener('click', (e) => {
  if (e.target.closest('button')) return;
  Layout.fold(!$('#momentBox').classList.contains('collapsed'));
});

// ====================================================================
// Tamanhos ajustáveis (lembrados neste computador) e zoom
// ====================================================================
const Layout = (() => {
  // guardado num arquivo deste computador (não vai no pendrive): %APPDATA%\canudo\tamanhos.json
  const ROOT = process.env.APPDATA || require('os').homedir();
  const FILE = process.env.FORMATURA_LAYOUT_FILE || path.join(ROOT, 'canudo', 'tamanhos.json');
  const OLD_FILE = process.env.FORMATURA_LAYOUT_FILE ? null : path.join(ROOT, 'formatura-carlos-fries', 'tamanhos.json'); // versão antiga
  const DEF = { prepW: 380, showW: 400, momH: 190, tvH: 0, momFold: false, zoom: 1 };
  const LIM = { prepW: [260, 760], showW: [300, 820], momH: [70, 700], tvH: [90, 520] };
  let L = {};
  try { L = Object.assign({}, DEF, JSON.parse(fs.readFileSync(fs.existsSync(FILE) || !OLD_FILE ? FILE : OLD_FILE, 'utf8'))); } catch { L = Object.assign({}, DEF); }
  const store = () => { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(L)); } catch {} };
  const clampV = (k, v) => Math.round(Math.max(LIM[k][0], Math.min(LIM[k][1], v)));
  function apply() {
    $('.list-pane').style.width = L.prepW + 'px';
    $('.show-list-pane').style.width = L.showW + 'px';
    $('#momentList').style.maxHeight = L.momH + 'px';
    const tb = $('#tvBox');
    tb.style.width = L.tvH ? Math.min(L.tvH * 16 / 9, 2000) + 'px' : '';
    tb.style.maxWidth = '100%';
    $('#momentBox').classList.toggle('collapsed', !!L.momFold);
    webFrame.setZoomFactor(L.zoom || 1);
    requestAnimationFrame(() => { fitPreview(); try { drawWave(); } catch {} });
  }
  function startDrag(sp, e) {
    if (document.body.classList.contains('locked') || e.button !== 0) return;
    e.preventDefault();
    try { sp.setPointerCapture(e.pointerId); } catch {}
    const k = sp.dataset.split;
    const x0 = e.clientX, y0 = e.clientY;
    const v0 = k === 'tvH' ? $('#tvBox').getBoundingClientRect().height : L[k];
    sp.classList.add('dragging');
    document.body.classList.add('resizing');
    document.body.style.cursor = sp.classList.contains('v') ? 'col-resize' : 'row-resize';
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (k === 'prepW') L.prepW = clampV(k, v0 + dx);
      else if (k === 'showW') L.showW = clampV(k, v0 - dx);
      else if (k === 'momH') L.momH = clampV(k, v0 + dy);
      else if (k === 'tvH') L.tvH = clampV(k, v0 + dy);
      apply();
    };
    let done = false;
    const up = () => {
      if (done) return; done = true;
      sp.removeEventListener('pointermove', move); sp.removeEventListener('pointerup', up); sp.removeEventListener('lostpointercapture', up);
      sp.classList.remove('dragging'); document.body.classList.remove('resizing'); document.body.style.cursor = '';
      store();
    };
    sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up); sp.addEventListener('lostpointercapture', up);
  }
  $$('.splitter').forEach((sp) => {
    sp.addEventListener('pointerdown', (e) => startDrag(sp, e));
    sp.addEventListener('dblclick', () => { if (document.body.classList.contains('locked')) return; L[sp.dataset.split] = DEF[sp.dataset.split]; store(); apply(); });
  });
  function setZoom(z) {
    L.zoom = Math.round(Math.max(0.6, Math.min(1.8, z)) * 100) / 100;
    store(); apply();
    toast('Tamanho da tela: ' + Math.round(L.zoom * 100) + '%  (Ctrl 0 volta para 100%)');
    if (currentTab === 'settings') renderSettings();
  }
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || e.altKey) return;
    if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') { e.preventDefault(); e.stopImmediatePropagation(); setZoom((L.zoom || 1) + 0.1); }
    else if (e.key === '-' || e.code === 'NumpadSubtract') { e.preventDefault(); e.stopImmediatePropagation(); setZoom((L.zoom || 1) - 0.1); }
    else if (e.key === '0' || e.code === 'Numpad0') { e.preventDefault(); e.stopImmediatePropagation(); setZoom(1); }
  }, true);
  window.addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); setZoom((L.zoom || 1) + (e.deltaY < 0 ? 0.1 : -0.1)); } }, { passive: false });
  return {
    apply, setZoom, get: () => Object.assign({}, L),
    fold(v) { L.momFold = v; store(); apply(); },
    reset() { const z = L.zoom; L = Object.assign({}, DEF); store(); apply(); if (z !== 1) toast('Tamanhos e zoom voltaram ao original.', 'ok'); },
  };
})();

function askNewMoment() {
  modal(`<h3>➕ Novo momento</h3>
    <p style="color:var(--muted);margin-top:0">Um momento tem <b>uma música para a turma toda</b> (ex.: “Homenagem às mães”, “Jogar o capelo”).</p>
    <label class="field">Nome do momento<input type="text" id="mNewName" placeholder="Ex.: Homenagem às mães"></label>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="mNewOk">Criar</button></div>`);
  const inp = $('#mNewName');
  inp.focus();
  const ok = () => {
    const name = inp.value.trim();
    if (!name) { inp.focus(); return; }
    const m = newMoment({ name, icon: '🎵' });
    D.moments.push(m);
    save();
    closeModal();
    selectItem(m.id);
    renderAll();
    toast('Momento criado. Agora coloque a música e marque o início.', 'ok');
  };
  $('#mNewOk').addEventListener('click', ok);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
}

$('#prepList').addEventListener('click', (e) => {
  const li = e.target.closest('.row');
  if (!li) return;
  selectItem(li.dataset.id);
});

function stopPreviewSilently() {
  const st = Engine.state();
  if (st.active && st.source === 'preview') Engine.stop(0.3);
}

// ao abrir uma música: se o início já foi marcado, o cursor (e a lupa) já começam nele
function resetEditorCursor() {
  const sl = curSlot();
  editorCursor = sl && sl.startSet ? sl.start : 0;
  zoomFrom = null;
}

function selectItem(id) {
  if (id === selId) return;
  stopPreviewSilently();
  selId = id;
  const m = isMoment(byId(id));
  if (m) editSlot = 'moment';
  else if (editSlot === 'moment') editSlot = 'entrada';
  resetEditorCursor();
  renderPrepList();
  renderMomentList();
  renderEditor();
}

function selectSlot(slot) {
  if (slot === editSlot || isMoment(byId(selId))) return;
  stopPreviewSilently();
  editSlot = slot;
  resetEditorCursor();
  renderEditor();
}

// arrastar para reordenar
let dragId = null;
$('#prepList').addEventListener('dragstart', (e) => {
  const li = e.target.closest('.row');
  if (!li) return;
  dragId = li.dataset.id;
  e.dataTransfer.effectAllowed = 'move';
});
// rolagem automática: arrastando perto da borda de cima/baixo, a lista rola sozinha
// (quanto mais perto da borda, mais rápido)
let dragScrollSpeed = 0;
let dragScrollTimer = null;
function dragAutoScroll(clientY) {
  const ol = $('#prepList');
  const r = ol.getBoundingClientRect();
  const zone = 70;
  if (clientY < r.top + zone) dragScrollSpeed = -Math.ceil(((r.top + zone - clientY) / zone) * 28);
  else if (clientY > r.bottom - zone) dragScrollSpeed = Math.ceil(((clientY - (r.bottom - zone)) / zone) * 28);
  else dragScrollSpeed = 0;
  if (dragScrollSpeed && !dragScrollTimer) {
    dragScrollTimer = setInterval(() => {
      if (!dragId || !dragScrollSpeed) { clearInterval(dragScrollTimer); dragScrollTimer = null; return; }
      ol.scrollTop += dragScrollSpeed;
    }, 16);
  }
}
function endDrag() {
  dragId = null;
  dragScrollSpeed = 0;
  $$('#prepList .drop-before, #prepList .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
}
$('#prepList').addEventListener('dragover', (e) => {
  if (!dragId) return;
  e.preventDefault();
  dragAutoScroll(e.clientY);
  $$('#prepList .drop-before, #prepList .drop-after').forEach((x) => x.classList.remove('drop-before', 'drop-after'));
  const li = e.target.closest('.row');
  if (li && li.dataset.id !== dragId) li.classList.add('drop-before');
  else if (!li) { const rows = $$('#prepList .row'); const last = rows[rows.length - 1]; if (last && last.dataset.id !== dragId) last.classList.add('drop-after'); }
});
$('#prepList').addEventListener('drop', (e) => {
  if (!dragId) return;
  e.preventDefault();
  e.stopPropagation();
  const li = e.target.closest('.row');
  const id = dragId;
  endDrag();
  if (li && li.dataset.id === id) return;
  const [moved] = D.items.splice(idxOf(id), 1);
  if (li) D.items.splice(idxOf(li.dataset.id), 0, moved);
  else D.items.push(moved); // soltou no espaço vazio abaixo da lista: vai para o fim
  afterOrderChange();
});
$('#prepList').addEventListener('dragend', endDrag);

function afterOrderChange() {
  for (const ph of SLOTS) {
    const s = D.show[ph];
    if (!s.nowId && s.played.length === 0) {
      const i = nextPlayableIdx(-1);
      s.nextId = i >= 0 ? D.items[i].id : null;
    }
  }
  fixShowPointers();
  save();
  renderAll();
}

$('#search').addEventListener('input', (e) => { prepFilter.q = e.target.value; renderPrepList(); });
$('#classFilter').addEventListener('change', (e) => { prepFilter.cls = e.target.value; renderPrepList(); });
$('#statusFilter').addEventListener('change', (e) => { prepFilter.st = e.target.value; renderPrepList(); });
$('#btnSort').addEventListener('click', () => {
  if (!confirm('Reorganizar a ordem por turma e por nome (A–Z)?\nItens especiais ficam no início.')) return;
  const cOrder = new Map(D.classes.map((c, i) => [c.id, i]));
  D.items.sort((a, b) => {
    const ca = a.classId ? cOrder.get(a.classId) ?? 99 : -1;
    const cb = b.classId ? cOrder.get(b.classId) ?? 99 : -1;
    return ca - cb || a.name.localeCompare(b.name, 'pt-BR');
  });
  afterOrderChange();
});
$('#btnPaste').addEventListener('click', () => openPasteList());
$('#btnAdd').addEventListener('click', () => {
  modal(`<h3>Adicionar à lista</h3>
    <div class="field">Nome (como vai aparecer no telão)<input type="text" id="mName" placeholder="Ex.: Maria Silva ou Entrada dos professores"></div>
    <div class="field" style="margin-top:10px">Turma<select id="mClass">${D.classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}
      <option value="">Nenhuma (item especial: professores, homenagem, etc.)</option></select></div>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="mOk">Adicionar</button></div>`);
  $('#mName').focus();
  const ok = () => {
    const name = $('#mName').value.trim();
    if (!name) return;
    const classId = $('#mClass').value || null;
    const it = newItem({ name, fullName: name.toUpperCase(), classId, type: classId ? 'student' : 'custom' });
    const sel = idxOf(selId);
    D.items.splice(sel >= 0 ? sel + 1 : D.items.length, 0, it);
    selId = it.id;
    closeModal();
    afterOrderChange();
  };
  $('#mOk').addEventListener('click', ok);
  $('#mName').addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
});

// ====================================================================
// PREPARAÇÃO – editor do aluno selecionado
// ====================================================================
function slotTabsHtml(it) {
  return `<div class="slot-tabs">${SLOTS.map((s) => {
    const st = status(it, s);
    return `<button class="slot-tab slot-${s} ${s === editSlot ? 'active' : ''}" data-slot="${s}" title="Tecla ${s === 'entrada' ? 'E' : 'D'}">
      ${SLOT_ICON[s]} ${SLOT_NAME[s]} <i class="dot st-${st.k}" title="${esc(st.t)}"></i></button>`;
  }).join('')}</div>`;
}

function renderEditor() {
  const box = $('#editor');
  const it = byId(selId);
  if (!it && !D.items.length) {
    box.innerHTML = `<div class="empty-editor"><div style="font-size:40px">🎓</div>
      <h2 style="margin:8px 0">${esc(D.event.title)}: a lista está vazia</h2>
      <p>Comece colocando os formandos. Copie os nomes (do Professor Online, de uma planilha ou de um documento) e cole aqui.</p>
      <button class="btn primary" id="eEmptyPaste" style="font-size:17px;padding:12px 20px">📋 Colar lista de alunos</button></div>`;
    $('#eEmptyPaste').addEventListener('click', openPasteList);
    return;
  }
  if (!it) { box.innerHTML = '<div class="empty-editor">Selecione um nome na lista.</div>'; return; }
  const isM = isMoment(it);
  if (isM) editSlot = 'moment';
  else if (editSlot === 'moment') editSlot = 'entrada';
  const sl = it.songs[editSlot];
  const idx = idxOf(it.id);
  const hasFile = playable(sl);
  const other = isM ? newSlot() : it.songs[editSlot === 'entrada' ? 'diploma' : 'entrada'];
  const canCopy = !sl.file && other.file;
  const momentSlotHtml = () => `
    <div class="sec slot-sec slot-${editSlot}">
      ${isM ? '' : slotTabsHtml(it)}
      <div class="slot-explain">${isM ? 'Toca quando você aperta o botão deste momento na tela da cerimônia. Se a música acabar, volta para o início marcado.'
        : editSlot === 'entrada'
        ? 'Toca quando o aluno <b>entra</b> no salão.'
        : 'Toca quando o aluno é chamado para <b>receber o diploma</b>.'}</div>
      <div class="grid2" style="margin-bottom:12px">
        <label class="field">Nome da música<input type="text" id="eSong" value="${esc(sl.songTitle)}" placeholder="Ex.: Evidências"></label>
        <label class="field">Artista<input type="text" id="eArtist" value="${esc(sl.songArtist)}" placeholder="Ex.: Chitãozinho & Xororó"></label>
      </div>
      ${sl.file && missingFiles.has(sl.file) ? `<div class="note" style="margin-bottom:10px">⚠ O arquivo "${esc(sl.origName || sl.file)}" não está mais na pasta de músicas. Carregue de novo.</div>` : ''}
      ${hasFile ? `
        <div class="file-line">🎵 <span class="file-name" title="${esc(sl.origName)}">${esc(sl.origName || sl.file)}</span>
          <button class="btn small" id="eChange">Trocar arquivo</button>
          <button class="btn small danger" id="eRemove">Remover</button></div>
        <div class="wave-wrap"><canvas class="wave" id="eWave"></canvas></div>
        <div class="wave-help">Clique na onda para posicionar · arraste a linha <span class="start-c">verde</span> (início) ou <span class="end-c">vermelha</span> (fim, opcional). Ao chegar no fim, a música volta para o início marcado.</div>
        <div class="zoom-head">
          <span class="zoom-title">🔍 Lupa</span>
          <span class="hint">Detalhe de perto: arraste a linha verde para acertar o início · clique para posicionar · <kbd>←</kbd><kbd>→</kbd> andam 0,1s (com <kbd>Shift</kbd>, 1s)</span>
          <span style="flex:1"></span>
          <span class="hint">Mostrar</span>
          ${ZOOM_SPANS.map((z) => `<button class="btn small zoom-btn ${z === zoomSpan ? 'on' : ''}" data-zoom="${z}">${z}s</button>`).join('')}
        </div>
        <div class="wave-wrap"><canvas class="wave zoom" id="eZoom"></canvas></div>
        <div class="transport">
          <button class="btn primary" id="ePlay">▶ Tocar</button>
          <button class="btn" id="eStopP">⏹</button>
          <span class="clock" id="eClock">0:00.0 / 0:00.0</span>
          <span style="flex:1"></span>
          <button class="btn on" id="eTry" title="Tecla C">${SLOT_ICON[editSlot]} Ouvir como na cerimônia</button>
        </div>
        <div class="mark-row">
          <div class="mark-box"><span class="lbl">INÍCIO</span>
            <button class="btn small" data-nudge="-1">−1s</button><button class="btn small" data-nudge="-0.1">−0,1</button>
            <input type="text" id="eStart" value="${fmt(sl.start)}" class="start-c">
            <button class="btn small" data-nudge="0.1">+0,1</button><button class="btn small" data-nudge="1">+1s</button>
            <button class="btn small primary" id="eMarkStart" title="Tecla I">📍 Marcar aqui</button>
          </div>
          <div class="mark-box"><span class="lbl">FIM</span>
            <input type="text" id="eEnd" value="${sl.end ? fmt(sl.end) : ''}" placeholder="até o fim" class="end-c">
            <button class="btn small" id="eMarkEnd" title="Tecla F">Marcar aqui</button>
            <button class="btn small" id="eClearEnd">Limpar</button>
          </div>
        </div>
        <div class="inline" style="margin-top:12px">
          <span>Volume desta música</span>
          <input type="range" id="eVol" min="-12" max="12" step="1" value="${sl.volumeDb || 0}" style="width:220px">
          <span id="eVolLbl">${(sl.volumeDb > 0 ? '+' : '') + (sl.volumeDb || 0)} dB</span>
          <span class="hint" style="margin-left:8px">${D.settings.normalize ? 'O volume já é equilibrado automaticamente; ajuste só se precisar.' : ''}</span>
        </div>
        <div class="hint" style="margin-top:10px">Atalhos: <kbd>Espaço</kbd> tocar/pausar · <kbd>←</kbd><kbd>→</kbd> andar 0,1s · <kbd>I</kbd> marcar início · <kbd>F</kbd> marcar fim · <kbd>C</kbd> ouvir como na cerimônia · <kbd>E</kbd>/<kbd>D</kbd> música de entrada/diploma · <kbd>↑</kbd><kbd>↓</kbd> aluno anterior/seguinte</div>
      ` : `<div class="drop" id="eDrop">${SLOT_ICON[editSlot]} <b>Arraste aqui o arquivo da ${SLOT_NAME[editSlot].toLowerCase()}</b><br>ou clique para escolher (MP3, M4A, WAV, OGG, FLAC)</div>
        ${canCopy ? `<div class="inline" style="margin-top:10px"><button class="btn small" id="eCopy">↔ Usar a mesma música da ${editSlot === 'entrada' ? 'entrega do diploma' : 'entrada'}</button>
          <span class="hint">Depois você pode marcar outro momento de início.</span></div>` : ''}`}
    </div>`;
  box.innerHTML = isM ? `
    <div class="inline" style="justify-content:space-between">
      <div><h2>${esc(it.icon)} ${esc(it.name)}</h2><div class="full-name">Momento com uma música para a <b>turma toda</b></div></div>
      <div class="inline" style="gap:10px">
        <div class="move-box" title="Ordem dos momentos (é a ordem dos botões na cerimônia)">
          <span class="lbl">ORDEM</span>
          <button class="btn small" id="mUp" title="Subir (Alt+↑)">▲</button>
          <span class="of" id="mPosTxt">${D.moments.indexOf(it) + 1}º de ${D.moments.length}</span>
          <button class="btn small" id="mDown" title="Descer (Alt+↓)">▼</button>
        </div>
        <label class="chk moment-on"><input type="checkbox" id="mOn" ${it.on ? 'checked' : ''}> Vai ter este momento na cerimônia</label>
      </div>
    </div>
    ${it.on ? '' : '<div class="note" style="margin:10px 0">Este momento está <b>desligado</b>: não aparece na tela da cerimônia. Marque a caixa acima para usar.</div>'}
    ${momentSlotHtml()}
    <div class="sec">
      <h3>Como aparece no telão</h3>
      <div class="grid2">
        <label class="field" style="grid-column:1/-1">Animação
          <select id="mAnim">${ANIMS.map(([k, t]) => `<option value="${k}" ${it.anim === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label class="field" style="grid-column:1/-1">Frase no telão (opcional)
          <input type="text" id="mPhrase" value="${esc(it.phrase)}" placeholder="Ex.: Obrigado por tudo"></label>
      </div>
      <label class="chk" style="margin-top:8px"><input type="checkbox" id="mShowTitle" ${it.showTitle ? 'checked' : ''}> Escrever o nome do momento no telão (“${esc(it.name)}”)</label>
      ${it.anim === 'retro' ? `<p class="hint" style="margin-top:6px">A retrospectiva mostra as fotos dos formandos (se houver) ou os nomes subindo como créditos de filme, separados por turma (na ordem das turmas, nomes em ordem alfabética), e termina na tela “Parabéns” com confete.</p>
        <label class="chk" style="margin-top:6px"><input type="checkbox" id="mRetroAll" ${it.retroAll ? 'checked' : ''}> Incluir quem não vai participar da cerimônia
          <span class="hint">(${D.items.filter((i) => i.absent).length} aluno(s) marcados “não vai participar”; sem marcar, eles não aparecem)</span></label>` : ''}
      <div class="photo-row" style="margin-top:12px">
        ${it.video ? `<video class="photo-thumb" src="${esc(videoUrl(it.video))}#t=1" muted preload="metadata"></video>` : '<div class="photo-thumb vid-empty">🎬</div>'}
        <div>
          <div class="inline"><button class="btn small" id="mVideo">${it.video ? 'Trocar vídeo' : '🎬 Usar um vídeo próprio'}</button>
            ${it.video ? '<button class="btn small danger" id="mVideoDel">Remover vídeo</button>' : ''}</div>
          ${it.video ? `<label class="chk" style="margin-top:6px"><input type="checkbox" id="mVideoSound" ${it.videoSound ? 'checked' : ''}> Usar o som do vídeo (em vez de uma música)</label>`
            : '<p class="hint" style="margin:4px 0 0">O vídeo ocupa o telão inteiro no lugar da animação. Use arquivos MP4.</p>'}
        </div>
      </div>
    </div>
    <div class="sec">
      <h3>Nome do momento</h3>
      <div class="grid2">
        <label class="field">Nome (na tela de quem opera)<input type="text" id="mName" value="${esc(it.name)}"></label>
        <label class="field">Observação para quem opera
          <input type="text" id="mNote" value="${esc(it.note)}" placeholder="Ex.: depois do discurso da diretora"></label>
      </div>
      <div class="inline" style="margin-top:12px"><span style="flex:1"></span>
        <button class="btn small danger" id="mDelete">Excluir este momento</button></div>
    </div>` : `
    <div class="inline" style="justify-content:space-between">
      <div><h2>${esc(it.name)}</h2><div class="full-name">${it.fullName && it.fullName !== it.name.toUpperCase() ? esc(it.fullName) + '<br>' : ''}
        ${className(it) ? esc(className(it)) : 'Item especial'}</div></div>
      <div class="move-box" title="Ordem de chamada na cerimônia">
        <span class="lbl">ORDEM</span>
        <button class="btn small" id="eTop" title="Levar para o início da lista (Alt+Home)">⤒ Início</button>
        <button class="btn small" id="eUp" title="Subir uma posição (Alt+↑)">▲</button>
        <input type="number" id="ePos" min="1" max="${D.items.length}" value="${idx + 1}" title="Digite a posição e aperte Enter">
        <span class="of">de ${D.items.length}</span>
        <button class="btn small" id="eDown" title="Descer uma posição (Alt+↓)">▼</button>
        <button class="btn small" id="eBottom" title="Levar para o fim da lista (Alt+End)">⤓ Fim</button>
      </div>
    </div>

    ${momentSlotHtml()}

    <div class="sec">
      <h3>Nome e turma</h3>
      <div class="grid2">
        <label class="field">Nome no telão<input type="text" id="eName" value="${esc(it.name)}"></label>
        <label class="field">Turma<select id="eClass">${D.classes.map((c) => `<option value="${c.id}" ${c.id === it.classId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
          <option value="" ${!it.classId ? 'selected' : ''}>Nenhuma (item especial)</option></select></label>
        <label class="field" style="grid-column:1/-1">Observação para quem opera (aparece na tela da cerimônia)
          <input type="text" id="eNote" value="${esc(it.note)}" placeholder="Ex.: entra com a mãe · pronúncia: Káique"></label>
        <label class="field" style="grid-column:1/-1">Frase embaixo do nome, no telão (opcional)
          <input type="text" id="eTagline" value="${esc(it.tagline)}" placeholder="Ex.: Futura engenheira · Obrigado, mãe!" maxlength="80"></label>
      </div>
      <div class="inline" style="margin-top:12px">
        <label class="chk"><input type="checkbox" id="eAbsent" ${it.absent ? 'checked' : ''}> Não vai participar (pular na cerimônia)</label>
        <span style="flex:1"></span>
        <button class="btn small danger" id="eDelete">Excluir da lista</button>
      </div>
    </div>

    <div class="sec">
      <h3>Foto ou vídeo (opcional)</h3>
      <p class="hint" style="margin-top:-4px">${photosMode() === 'both' ? 'Aparece no telão e para quem opera.' : photosMode() === 'operator'
        ? '⚙ Configurado para aparecer <b>só para quem opera</b> (não vai para o telão).' : '⚙ As fotos estão desligadas em Configurações → Telão.'}</p>
      <div class="photo-row">
        ${it.photo ? `<img class="photo-thumb" src="${photoUrl(it.photo)}">` : '<div class="photo-thumb"></div>'}
        <div class="inline"><button class="btn small" id="ePhoto">${it.photo ? 'Trocar foto' : 'Escolher foto'}</button>
          ${it.photo ? '<button class="btn small danger" id="ePhotoDel">Remover</button>' : ''}
          <span class="hint">Você também pode arrastar a foto para cá.</span></div>
      </div>
      <div class="photo-row" style="margin-top:10px">
        ${it.video ? `<video class="photo-thumb" src="${esc(videoUrl(it.video))}#t=1" muted preload="metadata"></video>` : '<div class="photo-thumb vid-empty">🎬</div>'}
        <div class="inline"><button class="btn small" id="eVideo">${it.video ? 'Trocar vídeo' : 'Escolher vídeo curto'}</button>
          ${it.video ? '<button class="btn small danger" id="eVideoDel">Remover</button>' : ''}
          <span class="hint">Passa sem som, em repetição, enquanto a música toca. Se tiver vídeo, ele aparece no lugar da foto.</span></div>
      </div>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="eHideScreen" ${it.hideOnScreen ? 'checked' : ''}>
        Não mostrar a foto/vídeo deste aluno no telão <span class="hint">(ex.: a família não autorizou o uso da imagem; quem opera continua vendo)</span></label>
      <p class="hint" style="margin-top:8px">Muitos de uma vez? <button class="link" id="eBulk">📁 Importar fotos e vídeos de todos pelo nome do arquivo</button></p>
    </div>`;

  // --- eventos ---
  $$('.slot-tab', box).forEach((b) => b.addEventListener('click', () => { b.blur(); selectSlot(b.dataset.slot); }));
  const bindText = (sel, obj, key, after) => $(sel).addEventListener('input', (e) => { obj[key] = e.target.value; save(); after && after(); });
  bindText('#eSong', sl, 'songTitle', () => { renderPrepListSoon(); renderMomentList(); });
  bindText('#eArtist', sl, 'songArtist', () => { renderPrepListSoon(); renderMomentList(); });
  if (isM) {
    bindText('#mName', it, 'name', () => { renderMomentList(); $('h2', box).textContent = it.icon + ' ' + (it.name || '—'); });
    bindText('#mNote', it, 'note');
    bindText('#mPhrase', it, 'phrase');
    $('#mAnim').addEventListener('change', (e) => { it.anim = e.target.value; save(); renderAll(); });
    $('#mShowTitle').addEventListener('change', (e) => { it.showTitle = e.target.checked; save(); });
    if ($('#mRetroAll')) $('#mRetroAll').addEventListener('change', (e) => { it.retroAll = e.target.checked; save(); });
    $('#mVideo').addEventListener('click', async () => {
      const p = await ipcRenderer.invoke('pick-file', 'video');
      if (!p) return;
      const name = await importVideo(p, it.name);
      if (!name) return;
      if (it.videoSound) it.songs.moment = newSlot(); // o som era do vídeo antigo
      it.video = name; it.videoSound = false;
      save(); renderAll();
    });
    if ($('#mVideoDel')) $('#mVideoDel').addEventListener('click', () => {
      if (it.videoSound) it.songs.moment = newSlot();
      it.video = null; it.videoSound = false; save(); renderAll();
    });
    if ($('#mVideoSound')) $('#mVideoSound').addEventListener('change', (e) => {
      if (e.target.checked) {
        if (playable(it.songs.moment) && !confirm('Trocar a música deste momento pelo som do vídeo?')) { e.target.checked = false; return; }
        it.videoSound = true;
        it.songs.moment = Object.assign(newSlot(), { file: '../videos/' + it.video, origName: it.video, songTitle: 'Som do vídeo', start: 0, startSet: true });
        toast('Pronto: o som vem do vídeo. Dá para escolher o ponto de início na onda, como numa música.', 'ok');
      } else {
        it.videoSound = false;
        it.songs.moment = newSlot();
      }
      save(); renderAll();
    });
    $('#mOn').addEventListener('change', (e) => { it.on = e.target.checked; save(); renderAll(); });
    $('#mUp').addEventListener('click', (e) => { e.currentTarget.blur(); moveSel(-1); });
    $('#mDown').addEventListener('click', (e) => { e.currentTarget.blur(); moveSel(1); });
    $('#mUp').disabled = D.moments.indexOf(it) === 0;
    $('#mDown').disabled = D.moments.indexOf(it) === D.moments.length - 1;
    $('#mDelete').addEventListener('click', () => {
      if (!confirm(`Excluir o momento "${it.name}"?`)) return;
      stopPreviewSilently();
      D.moments.splice(D.moments.indexOf(it), 1);
      selId = (D.items[0] || {}).id || null;
      editSlot = 'entrada';
      save();
      renderAll();
    });
  } else {
  bindText('#eName', it, 'name', () => { renderPrepListSoon(); $('h2', box).textContent = it.name || '—'; });
  bindText('#eNote', it, 'note');
  $('#eClass').addEventListener('change', (e) => { it.classId = e.target.value || null; it.type = it.classId ? 'student' : 'custom'; save(); renderAll(); });
  $('#eAbsent').addEventListener('change', (e) => { it.absent = e.target.checked; fixShowPointers(); save(); renderAll(); });
  $('#eDelete').addEventListener('click', () => {
    if (!confirm(`Excluir "${it.name}" da lista?`)) return;
    const i = idxOf(it.id);
    D.items.splice(i, 1);
    selId = (D.items[i] || D.items[i - 1] || {}).id || null;
    afterOrderChange();
  });
  $('#eUp').addEventListener('click', () => moveSel(-1));
  $('#eDown').addEventListener('click', () => moveSel(1));
  $('#eTop').addEventListener('click', () => moveSelTo(0));
  $('#eBottom').addEventListener('click', () => moveSelTo(D.items.length - 1));
  const posInput = $('#ePos');
  const applyPos = () => {
    const v = parseInt(posInput.value, 10);
    if (!isFinite(v)) { posInput.value = idxOf(it.id) + 1; return; }
    moveSelTo(v - 1);
  };
  posInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); applyPos(); }
    else if (e.key === 'Escape') { posInput.value = idxOf(it.id) + 1; posInput.blur(); }
  });
  posInput.addEventListener('change', applyPos);
  posInput.addEventListener('focus', () => posInput.select());
  const pickPhoto = async () => { const p = await ipcRenderer.invoke('pick-file', 'image'); if (p) importPhoto(it, p); };
  $('#ePhoto').addEventListener('click', pickPhoto);
  if ($('#ePhotoDel')) $('#ePhotoDel').addEventListener('click', () => { it.photo = null; save(); renderAll(); });
  bindText('#eTagline', it, 'tagline');
  if ($('#eHideScreen')) $('#eHideScreen').addEventListener('change', (e) => { it.hideOnScreen = e.target.checked; save(); pushProjector(); renderPrepListSoon(); });
  $('#eVideo').addEventListener('click', async () => {
    const p = await ipcRenderer.invoke('pick-file', 'video');
    if (!p) return;
    const name = await importVideo(p, it.name);
    if (name) { it.video = name; save(); renderAll(); }
  });
  if ($('#eVideoDel')) $('#eVideoDel').addEventListener('click', () => { it.video = null; save(); renderAll(); });
  $('#eBulk').addEventListener('click', () => bulkMedia());
  }

  const slot = editSlot;
  const pickSong = async () => { const p = await ipcRenderer.invoke('pick-file', 'audio'); if (p) importSong(it, slot, p); };

  if (!hasFile) {
    $('#eDrop').addEventListener('click', pickSong);
    if ($('#eCopy')) $('#eCopy').addEventListener('click', () => {
      Object.assign(sl, newSlot({
        songTitle: other.songTitle, songArtist: other.songArtist, file: other.file, origName: other.origName,
        start: other.start, end: other.end, startSet: false, volumeDb: other.volumeDb, normGain: other.normGain,
      }));
      save();
      toast('Mesma música copiada. Marque o momento de início para esta parte.', 'ok');
      renderAll();
    });
    return;
  }
  $('#eChange').addEventListener('click', pickSong);
  $('#eRemove').addEventListener('click', () => {
    if (!confirm(`Remover a ${SLOT_NAME[slot].toLowerCase()}${isM ? '' : ' deste aluno'}?`)) return;
    stopPreview();
    Object.assign(sl, newSlot({ songTitle: sl.songTitle, songArtist: sl.songArtist }));
    save(); renderAll();
  });
  $('#ePlay').addEventListener('click', togglePreview);
  $('#eStopP').addEventListener('click', () => { stopPreview(); });
  $('#eTry').addEventListener('click', tryLikeCeremony);
  $('#eMarkStart').addEventListener('click', markStart);
  $('#eMarkEnd').addEventListener('click', markEnd);
  $('#eClearEnd').addEventListener('click', () => { sl.end = 0; save(); renderEditorValues(); });
  $$('[data-nudge]', box).forEach((b) => b.addEventListener('click', () => {
    setStart(sl, sl.start + parseFloat(b.dataset.nudge));
    tryLikeCeremony();
  }));
  $('#eStart').addEventListener('change', (e) => {
    const v = parseTime(e.target.value);
    if (isFinite(v)) setStart(sl, v); else renderEditorValues();
  });
  $('#eEnd').addEventListener('change', (e) => {
    const v = parseTime(e.target.value);
    sl.end = isFinite(v) && v > sl.start + 1 ? v : 0;
    save(); renderEditorValues();
  });
  $('#eVol').addEventListener('input', (e) => {
    sl.volumeDb = parseInt(e.target.value, 10);
    $('#eVolLbl').textContent = (sl.volumeDb > 0 ? '+' : '') + sl.volumeDb + ' dB';
    const st2 = Engine.state();
    if (st2.active && st2.itemId === it.id && st2.slot === slot) Engine.setLevel(levelFor(sl));
    save();
  });
  $$('[data-zoom]', box).forEach((b) => b.addEventListener('click', () => {
    b.blur();
    zoomSpan = +b.dataset.zoom;
    zoomFrom = null;
    $$('[data-zoom]', box).forEach((x) => x.classList.toggle('on', x === b));
    drawWave();
  }));
  attachWaveMouse($('#eWave'), () => ({ from: 0, span: editorBuffer.duration }));
  attachWaveMouse($('#eZoom'), () => ({ from: zoomFrom || 0, span: zoomSpan }));
  loadEditorBuffer(sl);
}
let prepListTimer = null;
function renderPrepListSoon() { clearTimeout(prepListTimer); prepListTimer = setTimeout(renderPrepList, 300); }

function renderEditorValues() {
  const sl = curSlot();
  if (!sl || !$('#eStart')) return;
  if (document.activeElement !== $('#eStart')) $('#eStart').value = fmt(sl.start);
  if (document.activeElement !== $('#eEnd')) $('#eEnd').value = sl.end ? fmt(sl.end) : '';
  drawWave();
}

function refreshSlotDots() {
  const it = byId(selId);
  if (!it) return;
  $$('#editor .slot-tab').forEach((b) => {
    const st = status(it, b.dataset.slot);
    const dot = b.querySelector('.dot');
    dot.className = 'dot st-' + st.k;
    dot.title = st.t;
  });
}

function setStart(sl, t) {
  const buf = editorBuffer && editorBufferFile === sl.file ? editorBuffer : null;
  const dur = buf ? buf.duration : Infinity;
  sl.start = clamp(Math.round(t * 10) / 10, 0, Math.max(0, dur - 1));
  if (sl.end && sl.end <= sl.start + 1) sl.end = 0;
  sl.startSet = true;
  sl.normGain = buf ? computeNormGain(buf, sl.start) : null; // null = recalcula ao carregar
  editorCursor = sl.start;
  save();
  renderEditorValues();
  refreshSlotDots();
  renderPrepList();
  renderTop();
}

// ---- ordem dos momentos da turma (a mesma ordem aparece na cerimônia e no roteiro) ----
function moveMomentTo(target) {
  const i = D.moments.findIndex((m) => m.id === selId);
  if (i < 0) return;
  const j = clamp(Math.round(target), 0, D.moments.length - 1);
  if (j === i) return;
  const [moved] = D.moments.splice(i, 1);
  D.moments.splice(j, 0, moved);
  save();
  renderAll();
  toast(`${moved.name} agora é o ${j + 1}º momento.`, 'ok');
}

function moveSel(dir) {
  if (isMoment(byId(selId))) { moveMomentTo(D.moments.findIndex((m) => m.id === selId) + dir); return; }
  const i = idxOf(selId);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= D.items.length) return;
  [D.items[i], D.items[j]] = [D.items[j], D.items[i]];
  afterOrderChange();
}

// leva o aluno selecionado direto para uma posição (0 = início da lista)
function moveSelTo(target) {
  if (isMoment(byId(selId))) { moveMomentTo(target === D.items.length - 1 ? D.moments.length - 1 : target); return; }
  const i = idxOf(selId);
  if (i < 0) return;
  const j = clamp(Math.round(target), 0, D.items.length - 1);
  if (j === i) { renderEditor(); return; }
  const [moved] = D.items.splice(i, 1);
  D.items.splice(j, 0, moved);
  afterOrderChange();
  toast(`${moved.name} agora é o nº ${j + 1} da lista.`, 'ok');
}

async function loadEditorBuffer(sl) {
  if (editorBufferFile === sl.file && editorBuffer) { drawWave(); return; }
  editorBuffer = null;
  editorBufferFile = sl.file;
  drawWave();
  try {
    const buf = await Engine.load(sl.file);
    if (editorBufferFile !== sl.file) return;
    editorBuffer = buf;
    if (sl.normGain == null) { sl.normGain = computeNormGain(buf, sl.start); save(); }
    drawWave();
  } catch {
    toast('Não foi possível abrir esta música.', 'err');
  }
}

// forma de onda
const peakCache = new Map();
function peaksFor(file, buffer) {
  if (peakCache.has(file)) return peakCache.get(file);
  const N = 1600;
  const out = new Float32Array(N * 2);
  const d0 = buffer.getChannelData(0);
  const d1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : d0;
  const step = buffer.length / N;
  for (let i = 0; i < N; i++) {
    let mn = 0, mx = 0;
    const a = Math.floor(i * step), b = Math.floor((i + 1) * step);
    for (let j = a; j < b; j += 8) {
      const v = (d0[j] + d1[j]) / 2;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    out[i * 2] = mn; out[i * 2 + 1] = mx;
  }
  peakCache.set(file, out);
  return out;
}

function previewIsHere(st) {
  return st.active && st.itemId === selId && st.slot === editSlot;
}

function drawWave() {
  const canvas = $('#eWave');
  if (!canvas) return;
  const sl = curSlot();
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(10, Math.round(canvas.clientWidth * dpr));
  const H = Math.round(130 * dpr);
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, W, H);
  if (!editorBuffer || editorBufferFile !== sl.file) {
    g.fillStyle = '#8f9ab0';
    g.font = `${14 * dpr}px Segoe UI`;
    g.fillText('Carregando música…', 16 * dpr, H / 2);
    return;
  }
  const dur = editorBuffer.duration;
  const x = (t) => (t / dur) * W;
  const { loopStart, loopEnd } = Engine.regionOf(editorBuffer, sl.start, sl.end);
  const accent = editSlot === 'diploma' ? [167, 139, 250] : [62, 207, 142];
  g.fillStyle = `rgba(${accent.join(',')},0.10)`;
  g.fillRect(x(loopStart), 0, x(loopEnd) - x(loopStart), H);
  const pk = peaksFor(editorBufferFile, editorBuffer);
  const N = pk.length / 2;
  const mid = H / 2;
  for (let px = 0; px < W; px++) {
    const i = Math.floor((px / W) * N);
    const t = (px / W) * dur;
    g.fillStyle = t >= loopStart && t <= loopEnd ? '#6f86b8' : '#3a4561';
    const mn = pk[i * 2], mx = pk[i * 2 + 1];
    g.fillRect(px, mid - mx * mid * 0.95, 1, Math.max(1, (mx - mn) * mid * 0.95));
  }
  g.fillStyle = '#56617a';
  g.font = `${11 * dpr}px Segoe UI`;
  for (let t = 30; t < dur; t += 30) {
    g.fillRect(x(t), H - 8 * dpr, 1, 8 * dpr);
    g.fillText(fmtShort(t), x(t) + 3 * dpr, H - 3 * dpr);
  }
  g.fillStyle = '#3ecf8e';
  g.fillRect(x(loopStart) - dpr, 0, 3 * dpr, H);
  g.beginPath(); g.moveTo(x(loopStart), 0); g.lineTo(x(loopStart) + 10 * dpr, 0); g.lineTo(x(loopStart), 12 * dpr); g.fill();
  if (sl.end) {
    g.fillStyle = '#ff6b6b';
    g.fillRect(x(loopEnd) - dpr, 0, 3 * dpr, H);
  }
  const st = Engine.state();
  const here = previewIsHere(st);
  const pos = here ? st.pos : editorCursor;
  g.fillStyle = here ? '#ffffff' : '#f2b544';
  g.fillRect(x(pos) - dpr / 2, 0, 2 * dpr, H);
  drawZoom(sl, pos);
  const clock = $('#eClock');
  if (clock) clock.textContent = fmt(pos) + ' / ' + fmt(dur);
  const pb = $('#ePlay');
  if (pb) pb.textContent = here && st.playing && st.source === 'preview' && !st.ceremonyPreview ? '⏸ Pausar' : '▶ Tocar';
}

// Lupa: mostra poucos segundos em volta do cursor, para acertar o início com precisão
function updateZoomWindow(pos) {
  const dur = editorBuffer.duration;
  const span = Math.min(zoomSpan, dur);
  if (waveDrag && waveDrag.inZoom) return; // arrastando dentro da lupa: a janela fica parada
  if (zoomFrom == null || pos < zoomFrom + span * 0.1 || pos > zoomFrom + span * 0.9) zoomFrom = pos - span / 2;
  zoomFrom = clamp(zoomFrom, 0, Math.max(0, dur - span));
}

function drawZoom(sl, pos) {
  const canvas = $('#eZoom');
  if (!canvas) return;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(10, Math.round(canvas.clientWidth * dpr));
  const H = Math.round(110 * dpr);
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, W, H);
  if (!editorBuffer || editorBufferFile !== sl.file) return;
  updateZoomWindow(pos);
  const span = Math.min(zoomSpan, editorBuffer.duration);
  const from = zoomFrom;
  const x = (t) => ((t - from) / span) * W;
  const { loopStart, loopEnd } = Engine.regionOf(editorBuffer, sl.start, sl.end);
  const accent = editSlot === 'diploma' ? [167, 139, 250] : [62, 207, 142];
  if (loopEnd > from && loopStart < from + span) {
    g.fillStyle = `rgba(${accent.join(',')},0.10)`;
    g.fillRect(x(loopStart), 0, x(loopEnd) - x(loopStart), H);
  }
  // onda calculada direto das amostras desta janela
  const sr = editorBuffer.sampleRate;
  const d0 = editorBuffer.getChannelData(0);
  const d1 = editorBuffer.numberOfChannels > 1 ? editorBuffer.getChannelData(1) : d0;
  const perPx = (span * sr) / W;
  const stride = Math.max(1, Math.floor(perPx / 64));
  const mid = H / 2;
  for (let px = 0; px < W; px++) {
    const a = Math.floor((from + (px / W) * span) * sr);
    const b = Math.min(d0.length, Math.max(a + 1, Math.floor(a + perPx)));
    let mn = 0, mx = 0;
    for (let j = a; j < b; j += stride) {
      const v = (d0[j] + d1[j]) / 2;
      if (v < mn) mn = v;
      if (v > mx) mx = v;
    }
    const t = from + (px / W) * span;
    g.fillStyle = t >= loopStart && t <= loopEnd ? '#7d95c9' : '#3a4561';
    g.fillRect(px, mid - mx * mid * 0.95, 1, Math.max(1, (mx - mn) * mid * 0.95));
  }
  // régua: traço a cada 0,1s (até 10s de janela), maior a cada 0,5s, número a cada 1s
  const minor = span <= 10 ? 0.1 : 0.5;
  g.font = `${11 * dpr}px Segoe UI`;
  for (let k = Math.ceil(from / minor); k * minor <= from + span; k++) {
    const t = k * minor;
    const whole = Math.abs(t - Math.round(t)) < 1e-6;
    const half = Math.abs(t * 2 - Math.round(t * 2)) < 1e-6;
    const h = (whole ? 12 : half ? 7 : 4) * dpr;
    g.fillStyle = whole ? '#8f9ab0' : '#56617a';
    g.fillRect(x(t), H - h, 1, h);
    if (whole) g.fillText(fmtShort(t), x(t) + 3 * dpr, H - 3 * dpr);
  }
  // marcadores
  const marker = (t, color, label) => {
    if (t < from || t > from + span) return;
    g.fillStyle = color;
    g.fillRect(x(t) - 1.5 * dpr, 0, 3 * dpr, H);
    g.font = `bold ${12 * dpr}px Segoe UI`;
    const w = g.measureText(label).width + 10 * dpr;
    const lx = x(t) + w + 4 * dpr > W ? x(t) - w - 2 * dpr : x(t) + 2 * dpr;
    g.fillRect(lx, 2 * dpr, w, 18 * dpr);
    g.fillStyle = '#10131c';
    g.fillText(label, lx + 5 * dpr, 15 * dpr);
  };
  const st = Engine.state();
  g.fillStyle = previewIsHere(st) ? '#ffffff' : '#f2b544';
  if (pos >= from && pos <= from + span) g.fillRect(x(pos) - dpr / 2, 0, 2 * dpr, H);
  marker(loopStart, '#3ecf8e', 'INÍCIO ' + fmt(sl.start));
  if (sl.end) marker(loopEnd, '#ff6b6b', 'FIM ' + fmt(sl.end));
}

// Clique/arraste numa onda: perto da linha verde/vermelha arrasta o marcador; senão posiciona o cursor
function attachWaveMouse(canvas, view) {
  const timeAt = (e) => {
    const r = canvas.getBoundingClientRect();
    const v = view();
    return v.from + clamp((e.clientX - r.left) / r.width, 0, 1) * v.span;
  };
  const pxDist = (e, t) => {
    const r = canvas.getBoundingClientRect();
    const v = view();
    return Math.abs(r.left + ((t - v.from) / v.span) * r.width - e.clientX);
  };
  const grabbable = (e) => {
    const sl = curSlot();
    if (!editorBuffer || !sl || editorBufferFile !== sl.file) return null;
    const { loopStart, loopEnd } = Engine.regionOf(editorBuffer, sl.start, sl.end);
    if (pxDist(e, loopStart) <= 7) return 'start';
    if (sl.end && pxDist(e, loopEnd) <= 7) return 'end';
    return null;
  };
  const seekTo = (t) => {
    editorCursor = t;
    if (previewIsHere(Engine.state()) && Engine.state().source === 'preview') Engine.seek(t);
  };
  const apply = (e) => {
    const sl = curSlot();
    const t = Math.round(timeAt(e) * 10) / 10;
    if (waveDrag.kind === 'start') {
      const max = sl.end ? sl.end - 1.1 : editorBuffer.duration - 1;
      sl.start = clamp(t, 0, Math.max(0, max));
      editorCursor = sl.start;
      if (document.activeElement !== $('#eStart')) $('#eStart').value = fmt(sl.start);
    } else if (waveDrag.kind === 'end') {
      sl.end = clamp(t, sl.start + 1.1, editorBuffer.duration);
      $('#eEnd').value = fmt(sl.end);
    } else {
      seekTo(timeAt(e));
    }
    drawWave();
  };
  canvas.addEventListener('mousemove', (e) => {
    if (!waveDrag) canvas.style.cursor = grabbable(e) ? 'ew-resize' : 'crosshair';
  });
  canvas.addEventListener('mousedown', (e) => {
    const sl = curSlot();
    if (!editorBuffer || !sl || editorBufferFile !== sl.file || e.button !== 0) return;
    e.preventDefault();
    waveDrag = { kind: grabbable(e) || 'cursor', inZoom: canvas.id === 'eZoom' };
    if (waveDrag.kind === 'start') stopPreview(); // não fica tocando enquanto arrasta o início
    apply(e);
    const move = (ev) => apply(ev);
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      const kind = waveDrag.kind;
      waveDrag = null;
      if (kind === 'start') { setStart(sl, sl.start); tryLikeCeremony(); }
      else if (kind === 'end') { save(); renderEditorValues(); toast('Fim marcado em ' + fmt(sl.end), 'ok'); }
      else drawWave();
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}

// ← → no editor: anda o cursor (ou a música tocando) em passos pequenos
function stepCursor(delta) {
  const sl = curSlot();
  if (!sl || !editorBuffer || editorBufferFile !== sl.file) return;
  const st = Engine.state();
  const here = previewIsHere(st) && st.source === 'preview';
  const t = clamp((here ? st.pos : editorCursor) + delta, 0, editorBuffer.duration - 0.05);
  editorCursor = Math.round(t * 10) / 10;
  if (here) Engine.seek(editorCursor);
  drawWave();
}

function showIsLive() {
  const st = Engine.state();
  return st.active && st.source === 'show';
}

async function startPreview(mode) {
  const it = byId(selId);
  const sl = curSlot();
  if (!it || !playable(sl)) return;
  if (showIsLive()) { toast('A cerimônia está tocando. Pare a música da cerimônia antes de ouvir prévias.', 'err'); return; }
  try {
    const buf = await bufferFor(sl);
    const base = { file: sl.file, level: levelFor(sl), source: 'preview', itemId: it.id, slot: editSlot };
    if (mode === 'ceremony') {
      Engine.play(buf, Object.assign(base, { start: sl.start, end: sl.end, ceremonyPreview: true }),
        { fadeIn: D.settings.fadeIn, fadeOutPrev: 0.2 });
    } else {
      Engine.play(buf, Object.assign(base, { start: 0, end: 0 }), { fadeIn: 0.05, fadeOutPrev: 0.1, pos: editorCursor });
    }
  } catch {
    toast('Não foi possível tocar esta música.', 'err');
  }
}
function togglePreview() {
  const sl = curSlot();
  if (!sl || !sl.file) return;
  const st = Engine.state();
  if (previewIsHere(st) && st.source === 'preview' && !st.ceremonyPreview) {
    if (st.playing) { editorCursor = st.pos; Engine.pause(); } else Engine.resume();
    drawWave();
    return;
  }
  if (previewIsHere(st) && st.source === 'preview' && st.ceremonyPreview) editorCursor = st.pos;
  startPreview('free');
}
function stopPreview() {
  const st = Engine.state();
  if (st.active && st.source === 'preview') Engine.stop(0.15);
  drawWave();
}
function tryLikeCeremony() { startPreview('ceremony'); }
function markStart() {
  const sl = curSlot();
  if (!sl || !editorBuffer || editorBufferFile !== sl.file) return;
  const st = Engine.state();
  setStart(sl, previewIsHere(st) ? st.pos : editorCursor);
  toast('Início marcado em ' + fmt(sl.start), 'ok');
}
function markEnd() {
  const sl = curSlot();
  if (!sl || !editorBuffer || editorBufferFile !== sl.file) return;
  const st = Engine.state();
  const t = previewIsHere(st) ? st.pos : editorCursor;
  if (t <= sl.start + 1) { toast('O fim precisa ser depois do início.', 'err'); return; }
  sl.end = Math.round(t * 10) / 10;
  save();
  renderEditorValues();
  toast('Fim marcado em ' + fmt(sl.end), 'ok');
}

// arrastar arquivos (música ou foto) para o editor
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) {
    e.preventDefault();
    const d = $('#eDrop');
    if (d) d.classList.add('over');
  }
});
document.addEventListener('dragleave', () => { const d = $('#eDrop'); if (d) d.classList.remove('over'); });
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer || !e.dataTransfer.files.length) return;
  e.preventDefault();
  if (currentTab !== 'prep') return;
  const f = e.dataTransfer.files[0];
  const p = webUtils.getPathForFile(f);
  // soltar em cima de um nome da lista: aplica para aquele aluno (na música que está aberta: entrada ou diploma)
  const li = e.target.closest && e.target.closest('#prepList .row, #momentList .mrow');
  const it = li ? byId(li.dataset.id) : byId(selId);
  if (!it || !p) return;
  if (li && it.id !== selId) selectItem(it.id);
  if (IMG_EXT.includes(extOf(p))) importPhoto(it, p);
  else importSong(it, editSlot, p);
});

// ====================================================================
// CERIMÔNIA (dois momentos: entrada e entrega do diploma)
// ====================================================================
function liveChanged() {
  ipcRenderer.send('live', showIsLive());
}

function setPhase(ph) {
  if (!SLOTS.includes(ph) || ph === D.show.phase) return;
  D.show.phase = ph;
  fixShowPointers();
  save();
  preloadNext();
  if (!showIsLive()) { projectorIdle = true; }
  pushProjector();
  renderShow();
  undoStack.length = 0; // desfazer só vale dentro da mesma parte
  toast(PHASE_NAME[ph] + ': a lista agora usa a ' + SLOT_NAME[ph].toLowerCase() + '.', 'ok');
}

// Trocar de parte (entrada ↔ diploma) pede confirmação se a parte atual está em andamento
function requestPhase(ph) {
  if (!SLOTS.includes(ph) || ph === D.show.phase) return;
  const s = SH();
  const people = D.items.filter((i) => !i.absent);
  const left = people.filter((i) => !s.played.includes(i.id)).length;
  const started = s.played.length > 0;
  if (!showIsLive() && (!started || left === 0)) { setPhase(ph); return; }
  const why = [];
  if (showIsLive()) why.push('Tem uma música tocando agora (ela continua até você chamar alguém ou parar).');
  if (started && left > 0) why.push(`A <b>${esc(PHASE_NAME[D.show.phase])}</b> ainda não terminou: faltam <b>${left}</b> aluno(s).`);
  modal(`<h3>Trocar para ${SLOT_ICON[ph]} ${esc(PHASE_NAME[ph])}?</h3>
    ${why.map((w) => `<p>${w}</p>`).join('')}
    <p style="color:var(--muted)">Depois de trocar, cada aluno chamado toca a <b>${esc(SLOT_NAME[ph].toLowerCase())}</b>.
      Nada se perde: dá para voltar para esta parte e continuar de onde parou.</p>
    <div class="btn-row"><button class="btn primary" data-close id="mPhNo">Ficar em ${esc(PHASE_NAME[D.show.phase])}</button>
      <button class="btn" id="mPhOk">Trocar</button></div>`);
  $('#mPhOk').addEventListener('click', () => { closeModal(); setPhase(ph); });
  $('#mPhNo').focus();
}
$$('.phase-btn').forEach((b) => b.addEventListener('click', () => { b.blur(); requestPhase(b.dataset.phase); }));

// ---------------- Ops, desfazer ----------------
function snapshotForUndo() {
  const s = SH();
  const st = Engine.state();
  undoStack.push({
    phase: D.show.phase,
    momentNow,
    nowId: s.nowId,
    nextId: s.nextId,
    played: s.played.slice(),
    projectorIdle,
    audio: st.active && st.source === 'show' ? { itemId: st.itemId, slot: st.slot, pos: st.pos, paused: st.paused } : null,
  });
  if (undoStack.length > 30) undoStack.shift();
  return undoStack[undoStack.length - 1];
}

async function undoLast() {
  const snap = undoStack.pop();
  if (!snap) { toast('Não há nada para desfazer.'); return; }
  if (snap.phase !== D.show.phase) { undoStack.length = 0; toast('Não há nada para desfazer.'); return; }
  const s = SH();
  const wrong = momentNow ? byId(momentNow) : byId(s.nowId);
  const wrongWasMoment = !!momentNow;
  momentNow = snap.momentNow || null;
  lastStoppedMoment = null;
  s.nowId = snap.nowId;
  s.nextId = snap.nextId;
  s.played = snap.played;
  projectorIdle = snap.projectorIdle;
  const token = ++playToken;
  autoStopped = false;
  const back = snap.audio && byId(snap.audio.itemId);
  if (back && playable(back.songs[snap.audio.slot])) {
    // volta a música de quem estava tocando, do ponto em que foi interrompida
    const sl = back.songs[snap.audio.slot];
    try {
      const buf = await bufferFor(sl);
      if (token !== playToken) return;
      Engine.play(buf, { file: sl.file, start: sl.start, end: sl.end, level: levelFor(sl), source: 'show', itemId: back.id, slot: snap.audio.slot },
        { fadeIn: 0.5, fadeOutPrev: 0.5, pos: snap.audio.pos });
      if (snap.audio.paused) Engine.pause();
    } catch { Engine.stop(0.5); }
  } else {
    Engine.stop(0.6);
  }
  save();
  pushProjector();
  liveChanged();
  preloadNext();
  renderShow();
  renderTop();
  const prev = byId(snap.momentNow || snap.nowId);
  if (snap.stopped) {
    // desfez um "Parar": a música volta do ponto em que parou
    const who = snap.audio && byId(snap.audio.itemId);
    toast(who ? `Desfeito: ${who.name} voltou de onde tinha parado.` : 'Desfeito: o telão voltou.', 'ok');
    return;
  }
  toast(`Desfeito: ${wrong ? wrong.name + (wrongWasMoment ? ' parou' : ' volta a ser o próximo') : 'voltamos'}${prev ? ' · ' + prev.name + ' continua' : ''}.`, 'ok');
}
$('#btnUndo').addEventListener('click', (e) => { e.currentTarget.blur(); undoLast(); });

async function playItem(it) {
  const token = ++playToken;
  momentNow = null;
  lastStoppedMoment = null;
  const phase = D.show.phase;
  const s = SH();
  const sl = it.songs[phase];
  const fadeOut = D.settings.fadeOut;
  autoStopped = false;
  s.nowId = it.id;
  projectorFinale = false;
  projectorRoster = false;
  countdownEnd = null;
  if (ducked) setDuck(false);
  if (!s.played.includes(it.id)) s.played.push(it.id);
  const i = nextPlayableIdx(idxOf(it.id));
  s.nextId = i >= 0 ? D.items[i].id : null;
  projectorIdle = false;
  save();
  pushProjector();
  if (playable(sl)) {
    try {
      const buf = await bufferFor(sl);
      if (token !== playToken) return;
      Engine.play(buf, { file: sl.file, start: sl.start, end: sl.end, level: levelFor(sl), source: 'show', itemId: it.id, slot: phase },
        { fadeIn: D.settings.fadeIn, fadeOutPrev: fadeOut });
    } catch {
      if (token !== playToken) return;
      Engine.stop(fadeOut);
      toast(`Erro ao tocar a música de ${it.name}.`, 'err');
    }
  } else {
    Engine.stop(fadeOut);
    toast(`${it.name} não tem ${SLOT_NAME[phase].toLowerCase()}. O nome aparece no telão sem som.`, 'err');
  }
  liveChanged();
  preloadNext();
  renderShow();
  renderTop();
}

function go() {
  if (goLock) return;
  goLock = true;
  setTimeout(() => { goLock = false; }, 450); // evita pular dois alunos com toque duplo
  const btn = $('#btnGo');
  btn.classList.add('flash');
  setTimeout(() => btn.classList.remove('flash'), 150);
  const it = byId(SH().nextId);
  if (!it) { toast('Chegamos ao fim da lista. 🎉'); return; }
  snapshotForUndo();
  playItem(it);
}

function moveNext(dir) {
  const s = SH();
  const cur = byId(s.nextId);
  const base = cur ? idxOf(cur.id) : D.items.length;
  const i = dir > 0 ? nextPlayableIdx(base) : prevPlayableIdx(base);
  if (i < 0) return;
  s.nextId = D.items[i].id;
  save();
  preloadNext();
  renderShow();
}

function togglePause() {
  const st = Engine.state();
  if (!st.active || st.source !== 'show') return;
  if (st.playing) Engine.pause(); else Engine.resume();
  pushProjector(); // o vídeo do telão pausa junto
  renderShow();
}
// byUser: veio do botão "Parar" ou do Esc. Aí dá para desfazer ("Ops, desfazer" volta a música
// do ponto em que parou) e o "Repetir atual" lembra qual momento estava tocando.
function stopShow(byUser) {
  const st = Engine.state();
  if (byUser && ((st.active && st.source === 'show') || momentNow)) snapshotForUndo().stopped = true;
  lastStoppedMoment = momentNow || (byUser ? null : lastStoppedMoment);
  playToken++;
  momentNow = null;
  if (st.active) Engine.stop(st.source === 'show' ? D.settings.fadeOut : 0.2);
  projectorIdle = true;
  pushProjector();
  liveChanged();
  renderShow();
}
function repeatCurrent() {
  if (momentNow && byId(momentNow)) { playMoment(byId(momentNow)); return; }
  if (lastStoppedMoment && byId(lastStoppedMoment)) { snapshotForUndo(); playMoment(byId(lastStoppedMoment)); return; }
  const s = SH();
  const it = byId(s.nowId);
  if (!it) return;
  const keepNext = s.nextId;
  playItem(it).then(() => { s.nextId = keepNext; save(); renderShow(); });
}

// ---------- Momentos (uma música para a turma toda) ----------
function askMoment(m) {
  const sl = m.songs.moment;
  const st = status(m, 'moment');
  modal(`<h3>${esc(m.icon)} ${esc(m.name)}</h3>
    <p>${playable(sl) ? '🎵 ' + esc(songLabel(sl) || sl.origName) + (sl.startSet ? ` <span style="color:var(--muted)">(começa em ${fmtShort(sl.start)})</span>` : '') : '<span style="color:var(--orange)">⚠ ' + esc(st.t) + '. O nome aparece no telão sem som.</span>'}</p>
    ${m.note ? `<p class="note">📝 ${esc(m.note)}</p>` : ''}
    ${showIsLive() ? '<p style="color:var(--muted)">A música que está tocando agora vai sumir suavemente.</p>' : ''}
    <div class="btn-row"><button class="btn" data-close>Cancelar</button>
      <button class="btn primary moment-go" id="mMomGo">▶ TOCAR AGORA</button></div>`);
  $('#mMomGo').addEventListener('click', () => { closeModal(); snapshotForUndo(); playMoment(m); });
  $('#mMomGo').focus();
}

async function playMoment(m) {
  const token = ++playToken;
  lastStoppedMoment = null;
  const sl = m.songs.moment;
  const fadeOut = D.settings.fadeOut;
  autoStopped = false;
  momentNow = m.id;
  projectorIdle = false;
  projectorFinale = false;
  projectorRoster = false;
  countdownEnd = null;
  if (ducked) setDuck(false);
  pushProjector();
  if (playable(sl)) {
    try {
      const buf = await bufferFor(sl);
      if (token !== playToken) return;
      Engine.play(buf, { file: sl.file, start: sl.start, end: sl.end, level: levelFor(sl), source: 'show', itemId: m.id, slot: 'moment' },
        { fadeIn: D.settings.fadeIn, fadeOutPrev: fadeOut });
    } catch {
      if (token !== playToken) return;
      Engine.stop(fadeOut);
      toast(`Erro ao tocar a música de ${m.name}.`, 'err');
    }
  } else {
    Engine.stop(fadeOut);
  }
  liveChanged();
  renderShow();
  renderTop();
}

function renderMomentStrip() {
  const box = $('#momentStrip');
  const ms = activeMoments();
  box.classList.toggle('hidden', !ms.length);
  if (!ms.length) { box.innerHTML = ''; return; }
  const st = Engine.state();
  box.innerHTML = '<span class="ms-lbl">MOMENTOS DA TURMA</span>' + ms.map((m) => {
    const live = st.active && st.source === 'show' && st.itemId === m.id;
    const k = status(m, 'moment').k;
    return `<button class="moment-btn ${live ? 'live' : ''}" data-mid="${m.id}" title="Tocar a música deste momento">
      ${live ? '🔊' : esc(m.icon)} ${esc(m.name)}${k !== 'ok' ? ' <span class="m-warn">⚠</span>' : ''}</button>`;
  }).join('');
}
$('#momentStrip').addEventListener('click', (e) => {
  const b = e.target.closest('.moment-btn');
  if (!b) return;
  b.blur();
  const m = byId(b.dataset.mid);
  if (m) askMoment(m);
});

$('#btnGo').addEventListener('click', (e) => { e.currentTarget.blur(); go(); });
$('#btnPrev').addEventListener('click', (e) => { e.currentTarget.blur(); moveNext(-1); });
$('#btnSkip').addEventListener('click', (e) => { e.currentTarget.blur(); moveNext(1); });
$('#btnPause').addEventListener('click', (e) => { e.currentTarget.blur(); togglePause(); });
$('#btnRepeat').addEventListener('click', (e) => { e.currentTarget.blur(); repeatCurrent(); });
$('#btnStop').addEventListener('click', (e) => { e.currentTarget.blur(); stopShow(true); });
$('#btnIdle').addEventListener('click', (e) => { e.currentTarget.blur(); projectorFinale = false; projectorRoster = false; countdownEnd = null; projectorIdle = !projectorIdle; pushProjector(); renderShow(); });
$('#btnAmbient').addEventListener('click', (e) => { e.currentTarget.blur(); askAmbient(); });
$('#btnCountdown').addEventListener('click', (e) => { e.currentTarget.blur(); if (countdownEnd) { countdownEnd = null; pushProjector(); renderShow(); } else askCountdown(); });
$('#btnDuck').addEventListener('click', (e) => { e.currentTarget.blur(); setDuck(!ducked); });
$('#btnFinale').addEventListener('click', (e) => { e.currentTarget.blur(); projectorFinale = !projectorFinale; projectorRoster = false; countdownEnd = null; pushProjector(); renderShow(); });
// "Telão: Formandos": só muda o telão (a música, se houver, continua); clicar de novo volta à tela de espera.
$('#btnRoster').addEventListener('click', (e) => {
  e.currentTarget.blur();
  projectorRoster = !projectorRoster;
  projectorFinale = false; countdownEnd = null;
  if (!projectorRoster) projectorIdle = true;
  pushProjector(); renderShow();
});

// ---------- música ambiente na cerimônia ----------
const fmtDur = (s) => { s = Math.round(s || 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h${String(m).padStart(2, '0')}` : (m < 10 ? `${m}:${String(s % 60).padStart(2, '0')}` : `${m} min`); };
const plSeconds = (p) => p.songs.reduce((a, s) => a + (s.duration || 0), 0);
const hhmm = (ms) => { const d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
function renderAmbBar() {
  const bar = $('#ambBar');
  if (!bar) return;
  const st = Amb.state();
  if (st.playing && st.song) {
    bar.className = 'amb-bar on';
    bar.innerHTML = `<span class="amb-ic">🎶</span>
      <div class="amb-txt"><b>${esc(st.playlist)}</b> · ♪ ${esc([st.song.title, st.song.artist].filter(Boolean).join(' – '))}
        <span class="hint">${st.next ? '· depois: ' + esc(st.next.title) : ''}</span>
        <div class="amb-prog"><i style="width:${st.duration ? Math.min(100, (st.pos / st.duration) * 100) : 0}%"></i></div></div>
      <label class="amb-vol" title="Volume do ambiente (separado do volume da cerimônia)">🔉<input type="range" id="ambVol" min="0" max="1" step="0.01" value="${D.ambient.volume}"></label>
      <button class="btn small" id="ambSkip" title="Próxima música">⏭</button>
      <button class="btn small" id="ambStop" title="Parar o ambiente (com suavidade)">⏹</button>`;
  } else if (st.resumeAt && st.resumeAt.song) {
    bar.className = 'amb-bar paused';
    bar.innerHTML = `<span class="amb-ic">🎶</span>
      <div class="amb-txt">Ambiente parado em <b>${esc(st.resumeAt.song.title)}</b> <span class="hint">(${esc(st.resumeAt.playlist)})</span></div>
      <button class="btn small primary" id="ambResume">▶ Voltar ao ambiente</button>
      <button class="btn small" id="ambForget" title="Esquecer onde parou">✕</button>`;
  } else {
    bar.className = 'amb-bar hidden';
    bar.innerHTML = '';
    return;
  }
  if ($('#ambVol')) $('#ambVol').addEventListener('input', (e) => { Amb.setVolume(parseFloat(e.target.value)); save(); });
  if ($('#ambSkip')) $('#ambSkip').addEventListener('click', (e) => { e.currentTarget.blur(); Amb.skip(); });
  if ($('#ambStop')) $('#ambStop').addEventListener('click', (e) => { e.currentTarget.blur(); Amb.hold(2.5); });
  if ($('#ambResume')) $('#ambResume').addEventListener('click', (e) => { e.currentTarget.blur(); startAmbient(null, true); });
  if ($('#ambForget')) $('#ambForget').addEventListener('click', (e) => { e.currentTarget.blur(); Amb.stop(0); });
}
function startAmbient(id, resume) {
  const st = Engine.state();
  if (st.active && st.source === 'show') { // a música da cerimônia sai suavemente; o telão vai para a espera
    playToken++; momentNow = null; Engine.stop(D.settings.fadeOut); projectorIdle = true; liveChanged();
  }
  if (resume) Amb.resume(); else Amb.play(id);
  setTimeout(() => { pushProjector(); if (currentTab === 'show') renderShow(); }, 50);
}
function askAmbient() {
  const lists = D.ambient.playlists;
  const now = Date.now();
  modal(`<h3>🎶 Música ambiente</h3>
    <p style="margin-top:0">Para a espera, intervalos e a saída. Toca mais baixo que as músicas da cerimônia e sai sozinha quando você chamar alguém.</p>
    ${countdownEnd ? `<p class="note">⏳ A contagem termina às <b>${hhmm(countdownEnd)}</b>${D.ambient.stopAtCountdown ? ' (o ambiente para sozinho nessa hora)' : ''}.</p>` : ''}
    <div class="amb-pick">${lists.map((p) => {
      const secs = plSeconds(p);
      const enough = countdownEnd && !p.repeat ? (now + secs * 1000 >= countdownEnd ? ' ✓ dura até a contagem acabar' : ' ⚠ acaba antes da contagem') : '';
      return `<button class="amb-pl" data-id="${p.id}" ${p.songs.length ? '' : 'disabled'}>
        <b>${esc(p.name)}</b><span>${p.songs.length} música(s) · ${fmtDur(secs)}${p.songs.length ? (p.repeat ? ' · repete' : ' · toca até ' + hhmm(now + secs * 1000)) : ''}${p.shuffle ? ' · aleatório' : ''}${enough}</span></button>`;
    }).join('')}</div>
    <div class="btn-row"><button class="btn" id="ambEdit">✏ Editar playlists…</button><span style="flex:1"></span><button class="btn" data-close>Fechar</button></div>`);
  $$('.amb-pl').forEach((b) => b.addEventListener('click', () => { closeModal(); startAmbient(b.dataset.id); }));
  $('#ambEdit').addEventListener('click', () => openAmbientEditor());
}
Amb.onChange(() => { if (currentTab === 'show') renderAmbBar(); if (D.ambient.showOnScreen) pushProjector(); });

// ---------- foto (ou vídeo) do formando na tela de quem opera ----------
// fotos/vídeos dos formandos: 'both' = telão e quem opera · 'operator' = só quem opera · 'none' = não usar
const photosMode = () => D.settings.photosMode || 'both';
const onScreenOk = (it) => !!it && photosMode() === 'both' && !it.hideOnScreen;
function opMediaReset() { ['#nowPhoto', '#nextPhoto'].forEach((s) => { if ($(s)) $(s).dataset.key = '~'; }); }
function opMedia(sel, it) {
  if (photosMode() === 'none') it = null;
  const box = $(sel);
  const key = it ? (it.video || '') + '|' + (it.photo || '') : '';
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (it && it.photo) box.innerHTML = `<img src="${esc(photoUrl(it.photo))}" alt="">`;
  else if (it && it.video) box.innerHTML = `<video src="${esc(videoUrl(it.video))}#t=1" muted preload="metadata"></video>`;
  else box.innerHTML = '';
  box.classList.toggle('hidden', !box.innerHTML);
}

// ---------- "Abaixar para falar" ----------
function applyMaster(tc) { Engine.setMaster(D.settings.master * (ducked ? D.settings.duckLevel : 1), tc); }
function setDuck(on) {
  ducked = !!on;
  applyMaster(ducked ? 0.25 : 0.35);
  document.body.classList.toggle('ducked', ducked);
  if (currentTab === 'show') renderShow();
}

// ---------- contagem regressiva no telão ----------
function fmtClock(ms) { const t = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); }
function askCountdown() {
  const s = D.settings;
  modal(`<h3>⏳ Contagem regressiva no telão</h3>
    <p style="margin-top:0">Mostra no telão quanto falta para começar, com as fotos da tela de espera ao fundo. Quando você chamar o primeiro formando (ou um momento), a contagem some sozinha.</p>
    <div class="inline" style="gap:8px;flex-wrap:wrap">${[3, 5, 10, 15, 20].map((n) => `<button class="btn small cd-q" data-min="${n}">${n} min</button>`).join('')}</div>
    <div class="grid2" style="margin-top:12px">
      <label class="field">Minutos<input type="number" id="cdMin" min="1" max="180" step="1" value="${esc(s.countdownMin)}"></label>
      <label class="field">Texto acima do relógio<input type="text" id="cdText" value="${esc(s.countdownText)}"></label>
    </div>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="cdGo">▶ Começar a contagem</button></div>`);
  $$('.cd-q').forEach((b) => b.addEventListener('click', () => { $('#cdMin').value = b.dataset.min; }));
  $('#cdMin').focus(); $('#cdMin').select();
  $('#cdGo').addEventListener('click', () => {
    const min = Math.max(1, Math.min(180, Math.round(parseFloat(String($('#cdMin').value).replace(',', '.')) || 0)));
    if (!min) { $('#cdMin').focus(); return; }
    s.countdownMin = min;
    s.countdownText = $('#cdText').value.trim();
    save();
    countdownEnd = Date.now() + min * 60000;
    projectorFinale = false;
    projectorRoster = false;
    projectorIdle = true;
    closeModal();
    pushProjector();
    renderShow();
    toast(`Contagem de ${min} minutos no telão.`, 'ok');
  });
}
$('#masterVol').addEventListener('input', (e) => {
  D.settings.master = parseFloat(e.target.value);
  applyMaster();
  $('#masterVolLbl').textContent = Math.round(D.settings.master * 100) + '%';
  save();
});
$('#rehearsal').addEventListener('change', (e) => { rehearsal = e.target.checked && !D.show.locked; e.target.blur(); renderShow(); });

// ---------------- Modo cerimônia (trava) ----------------
function applyLock(on) {
  D.show.locked = on;
  document.body.classList.toggle('locked', on);
  ipcRenderer.send('locked', on);
  if (on) {
    rehearsal = false;
    $('#findStudent').value = '';
    findQuery = '';
    currentTab = 'show';
    $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'show'));
    $$('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-show'));
  }
  save();
  renderAll();
}

function askLock() {
  const people = D.items.filter((i) => !i.absent);
  const missing = people.filter((i) => status(i, D.show.phase).k !== 'ok').length;
  const line = (ok, txt) => `<div class="check-line">${ok ? '✅' : '⚠️'} ${txt}</div>`;
  modal(`<h3>🔒 Iniciar modo cerimônia</h3>
    <p style="color:var(--muted);margin-top:0">O programa fica em tela cheia, mostrando só os controles da cerimônia.
      A preparação e as configurações ficam escondidas até você sair deste modo.</p>
    ${line(projectorOpen, projectorOpen ? 'Telão aberto' : 'Telão ainda <b>fechado</b> (você pode abrir depois no botão do topo)')}
    ${line(true, 'Começando em: <b>' + esc(PHASE_NAME[D.show.phase]) + '</b>')}
    ${line(missing === 0, missing === 0 ? 'Todos têm a ' + esc(SLOT_NAME[D.show.phase].toLowerCase()) + ' pronta'
      : `<b>${missing}</b> aluno(s) ainda sem a ${esc(SLOT_NAME[D.show.phase].toLowerCase())} pronta`)}
    ${(() => { const am = activeMoments(); const mm = am.filter((m) => status(m, 'moment').k !== 'ok'); return am.length
      ? line(!mm.length, mm.length ? `Momento(s) sem música pronta: <b>${mm.map((m) => esc(m.name)).join(', ')}</b>` : `Momentos da turma prontos (${am.length})`) : ''; })()}
    ${line(true, 'Modo ensaio será desligado')}
    <p style="color:var(--muted)">Dica: ative o “Não perturbe” do Windows e deixe o notebook na tomada.</p>
    ${hasProgress() ? `<div class="lock-choice">
        <div class="lc-q">Já há chamados salvos: <b>${esc(progressSummary())}</b>. Como você quer começar?</div>
        <button class="lc-btn fresh" id="mLockFresh"><b>🆕 Começar do zero</b><span>Para a cerimônia de verdade ou um ensaio novo: Entrada, primeiro aluno.</span></button>
        <button class="lc-btn" id="mLockGo"><b>▶ Continuar de onde parou</b><span>${esc(progressSummary())}. Use se o programa fechou no meio da cerimônia.</span></button>
      </div>
      <div class="btn-row"><button class="btn" data-close>Cancelar</button></div>`
    : `<div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="mLockOk">🔒 Iniciar</button></div>`}`);
  const go = (fresh) => { closeModal(); if (fresh) resetAll(); applyLock(true); toast(fresh ? 'Modo cerimônia ativado, começando do zero.' : 'Modo cerimônia ativado, continuando de onde parou.', 'ok'); };
  if ($('#mLockOk')) { $('#mLockOk').addEventListener('click', () => go(false)); $('#mLockOk').focus(); }
  if ($('#mLockFresh')) { $('#mLockFresh').addEventListener('click', () => go(true)); $('#mLockGo').addEventListener('click', () => go(false)); }
}

function askUnlock() {
  modal(`<h3>Sair do modo cerimônia?</h3>
    <p>A música que está tocando continua. Você volta a ver a preparação e as configurações.</p>
    <div class="btn-row"><button class="btn primary" data-close id="mUnlockNo">Continuar na cerimônia</button>
      <button class="btn" id="mUnlockOk">Sair do modo cerimônia</button></div>`);
  $('#mUnlockOk').addEventListener('click', () => { closeModal(); applyLock(false); });
  $('#mUnlockNo').focus();
}
$('#btnLock').addEventListener('click', (e) => { e.currentTarget.blur(); askLock(); });
$('#btnWizard').addEventListener('click', (e) => { e.currentTarget.blur(); openWizard(false); });
$('#btnUnlock').addEventListener('click', (e) => { e.currentTarget.blur(); askUnlock(); });
$('#btnResetShow').addEventListener('click', (e) => { e.currentTarget.blur(); askReset(); });

$('#showList').addEventListener('click', (e) => {
  const ab = e.target.closest('.abs-btn');
  const li = e.target.closest('.row');
  if (!li) return;
  const it = byId(li.dataset.id);
  if (ab) {
    it.absent = !it.absent;
    fixShowPointers();
    save();
    renderAll();
    return;
  }
  if (it.absent) return;
  SH().nextId = it.id;
  if (findQuery) clearFind();
  save();
  preloadNext();
  renderShow();
});
// (duplo clique para tocar na hora foi removido: era fácil acionar sem querer.
//  Para tocar alguém fora de ordem: clique no nome e aperte Espaço.)

// ---------------- Encontrar aluno na cerimônia ----------------
const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function findMatches() {
  const q = normTxt(findQuery).trim();
  if (!q) return null;
  return D.items.filter((it) => normTxt(it.name + ' ' + it.fullName).includes(q));
}
function pickFound() {
  const m = findMatches();
  if (!m) return;
  const it = m.find((x) => !x.absent);
  if (!it) {
    toast(m.length ? `${m[0].name} está marcado como ausente. Clique em “voltou” primeiro.` : 'Nenhum aluno encontrado.', 'err');
    return;
  }
  SH().nextId = it.id;
  clearFind();
  save();
  preloadNext();
  renderShow();
  toast(`${it.name} é o próximo. Aperte Espaço para chamar.`, 'ok');
}
function clearFind() {
  findQuery = '';
  const box = $('#findStudent');
  box.value = '';
  box.blur();
}
$('#findStudent').addEventListener('input', (e) => { findQuery = e.target.value; renderShow(); });
$('#findStudent').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); pickFound(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); clearFind(); renderShow(); }
});

function renderShow() {
  if (currentTab !== 'show') return;
  const phase = D.show.phase;
  const s = SH();
  document.body.classList.toggle('phase-diploma', phase === 'diploma');
  $$('.phase-btn').forEach((b) => b.classList.toggle('active', b.dataset.phase === phase));
  const people = D.items.filter((i) => !i.absent);
  for (const ph of SLOTS) {
    const done = people.filter((i) => D.show[ph].played.includes(i.id)).length;
    $('#ph-' + ph).textContent = `${done} de ${people.length} chamados`;
  }

  const now = byId(s.nowId);
  const next = byId(s.nextId);
  const st = Engine.state();
  const live = st.active && st.source === 'show';
  const liveOtherPhase = live && st.slot !== phase;
  const card = $('#nowCard');
  card.classList.toggle('playing', live && st.playing);
  card.classList.toggle('paused', live && st.paused);
  $('#nowState').textContent = live
    ? (st.playing ? 'TOCANDO AGORA' : 'PAUSADO') + (liveOtherPhase ? ' · ' + SLOT_NAME[st.slot].toUpperCase() : '')
    : (now ? 'ÚLTIMO CHAMADO (música parada)' : 'PRONTO PARA COMEÇAR');
  $('#rehearsalTag').classList.toggle('hidden', !rehearsal);
  const shown = liveOtherPhase ? byId(st.itemId) : now;
  $('#nowName').textContent = shown ? shown.name : '—';
  const nowSlot = liveOtherPhase ? st.slot : phase;
  if (isMoment(shown)) $('#nowName').textContent = shown.icon + ' ' + shown.name;
  $('#nowMeta').textContent = shown
    ? [isMoment(shown) ? 'Música para a turma toda' : className(shown), songLabel(shown.songs[nowSlot])].filter(Boolean).join(' · ')
    : 'Aperte o botão (ou a barra de espaço) para chamar o primeiro.';
  $('#nowNote').textContent = shown && shown.note ? '📝 ' + shown.note : '';
  $('#nowNote').classList.toggle('hidden', !(shown && shown.note));
  $('#nextLabel').textContent = phase === 'diploma' ? 'PRÓXIMO A RECEBER O DIPLOMA' : 'PRÓXIMO A ENTRAR';
  $('#nextName').textContent = next ? next.name : 'Fim da lista';
  const nst = next ? status(next, phase) : null;
  $('#nextMeta').innerHTML = next
    ? esc([className(next), songLabel(next.songs[phase])].filter(Boolean).join(' · ')) + (nst.k !== 'ok' ? ` <span style="color:var(--orange)">⚠ ${esc(nst.t)}</span>` : '')
    : '';
  $('#nextNote').textContent = next && next.note ? '📝 ' + next.note : '';
  $('#nextNote').classList.toggle('hidden', !(next && next.note));
  $('#btnGo').disabled = !next;
  $('#goText').textContent = phase === 'diploma' ? 'CHAMAR PARA O DIPLOMA' : 'CHAMAR PRÓXIMO';
  $('#btnPause').textContent = live && st.paused ? '▶ Continuar' : '⏯ Pausar';
  $('#btnIdle').classList.toggle('on', projectorIdle && !projectorFinale && !projectorRoster && !countdownEnd);
  $('#btnFinale').classList.toggle('on', projectorFinale);
  $('#btnRoster').classList.toggle('on', projectorRoster);
  $('#btnCountdown').classList.toggle('on', !!countdownEnd);
  $('#btnCountdown').textContent = countdownEnd ? '⏳ ' + fmtClock(countdownEnd - Date.now()) + ' · parar' : '⏳ Telão: contagem';
  $('#btnDuck').classList.toggle('on', ducked);
  $('#btnDuck').textContent = ducked ? '🎤 Voltar a música (M)' : '🎤 Abaixar para falar (M)';
  $('#duckTag').classList.toggle('hidden', !ducked);
  opMedia('#nowPhoto', shown && !isMoment(shown) ? shown : null);
  renderAmbBar();
  opMedia('#nextPhoto', next);
  $('#tvPrev').classList.toggle('collapsed', !!D.settings.previewHidden);
  $('#tvToggle').textContent = D.settings.previewHidden ? 'mostrar' : 'ocultar';
  fitPreview();
  $('#masterVol').value = D.settings.master;
  $('#masterVolLbl').textContent = Math.round(D.settings.master * 100) + '%';
  $('#rehearsal').checked = rehearsal;

  renderMomentStrip();
  const done = people.filter((i) => s.played.includes(i.id)).length;
  $('#showProgress').textContent = `${SLOT_ICON[phase]} ${phase === 'diploma' ? 'Receberam' : 'Entraram'} ${done} de ${people.length}`;

  // modo cerimônia + desfazer
  document.body.classList.toggle('locked', !!D.show.locked);
  $('#lockPhase').textContent = SLOT_ICON[phase] + ' ' + PHASE_NAME[phase].toUpperCase();
  const lastUndo = undoStack[undoStack.length - 1];
  $('#btnUndo').disabled = !lastUndo;
  $('#btnUndo').title = lastUndo
    ? `Ctrl+Z · desfaz o último “chamar”${byId(lastUndo.nowId) ? ' (volta para ' + byId(lastUndo.nowId).name + ')' : ''}`
    : 'Nada para desfazer ainda';

  const matches = findMatches();
  const visible = matches ? new Set(matches.map((x) => x.id)) : null;
  const firstHit = matches ? (matches.find((x) => !x.absent) || {}).id : null;
  const html = D.items.map((it, i) => {
    if (visible && !visible.has(it.id)) return '';
    const played = s.played.includes(it.id);
    const isNow = it.id === s.nowId;
    const isNext = it.id === s.nextId;
    const icon = isNow && live && st.slot === phase ? '🔊' : isNext ? '➜' : played ? '✓' : '';
    const st2 = status(it, phase);
    return `<li class="row ${played ? 'played' : ''} ${isNow ? 'now' : ''} ${isNext ? 'next' : ''} ${it.absent ? 'absent' : ''} ${it.id === firstHit ? 'match-first' : ''}" data-id="${it.id}">
      <span class="num">${i + 1}</span><span class="st">${icon}</span><i class="dot st-${st2.k}" title="${esc(st2.t)}"></i>
      ${it.photo && photosMode() !== 'none' ? `<img class="row-face" src="${esc(photoUrl(it.photo))}" alt="" loading="lazy">` : ''}
      <div class="row-main"><div class="row-name">${esc(it.name)}${it.hideOnScreen && it.photo && photosMode() === 'both' ? ' <span class="hint" title="Foto não vai para o telão">🚫📺</span>' : ''}</div><div class="row-sub">${esc(className(it) || 'Item especial')}</div></div>
      <button class="abs-btn" title="Marcar/desmarcar ausência">${it.absent ? 'voltou' : 'faltou'}</button></li>`;
  }).join('');
  const ol = $('#showList');
  ol.innerHTML = html || '<li class="find-empty">Nenhum aluno encontrado.</li>';
  $('#showFoot').textContent = matches
    ? 'Enter: o primeiro (em azul) vira o próximo · Esc: limpar a busca'
    : 'Clique num nome para ele ser o próximo';
  const target = matches ? ol.querySelector('.row.match-first') : (ol.querySelector('.row.now') || ol.querySelector('.row.next'));
  if (target) target.scrollIntoView({ block: matches ? 'nearest' : 'center' });
  updateShowClock();
}

function updateShowClock() {
  const st = Engine.state();
  const live = st.active && st.source === 'show';
  if (!live) {
    $('#nowBar').style.width = '0';
    $('#nowTime').textContent = '';
    $('#nowLoop').textContent = '';
    return;
  }
  const max = rehearsal ? D.settings.rehearsalSeconds : D.settings.maxSeconds;
  let frac;
  if (max > 0) frac = st.elapsed / max;
  else frac = (st.pos - st.loopStart) / Math.max(0.1, st.loopEnd - st.loopStart);
  $('#nowBar').style.width = clamp(frac * 100, 0, 100) + '%';
  $('#nowTime').textContent = 'Tocando há ' + fmtShort(st.elapsed) + (max > 0 ? ` (para em ${fmtShort(max)})` : '');
  const loops = st.elapsed > (st.loopEnd - st.loopStart) ? ' · 🔁 repetindo do início marcado' : '';
  $('#nowLoop').textContent = 'Música em ' + fmtShort(st.pos) + loops;
}

// ====================================================================
// Telão
// ====================================================================
let projectorFinale = false; // tela "Parabéns, formandos!" com confete
let projectorRoster = false; // tela "Formandos": todos os nomes, por turma
let countdownEnd = null; // contagem regressiva no telão (hora em ms)
let ducked = false; // "Abaixar para falar"
const ANIMS = [
  ['coracoes', '💗 Corações subindo (pais, mães, família)'],
  ['livros', '📖 Livro abrindo e estrelas (professores)'],
  ['polaroids', '📸 Fotos espalhadas (amigos)'],
  ['presente', '🎁 Presente se abrindo (presente, entrega)'],
  ['brilhos', '✨ O ícone com brilhos'],
  ['bandeira', '🏳 Bandeira do Brasil tremulando (Hino Nacional)'],
  ['retro', '🎞 Retrospectiva: fotos ou nomes de todos, termina em “Parabéns”'],
];
const videoUrl = (f) => (f ? pathToFileURL(path.join(VIDEOS_DIR, f)).href : null);
let lastProjectorPayload = null;
function slideUrls() {
  try {
    return fs.readdirSync(SLIDES_DIR).filter((f) => IMG_EXT.includes(extOf(f))).sort()
      .map((f) => pathToFileURL(path.join(SLIDES_DIR, f)).href);
  } catch { return []; }
}
// Retrospectiva: separados por turma (na ordem das turmas) e, dentro de cada turma, em ordem alfabética.
// Quem "não vai participar" só entra se o momento estiver marcado para incluir.
function retroList(mom) {
  const order = (i) => { const k = D.classes.findIndex((c) => c.id === i.classId); return k < 0 ? D.classes.length : k; };
  return D.items.filter((i) => mom.retroAll || !i.absent)
    .slice().sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
}

// Tela "Formandos": uma coluna por turma (na ordem das turmas), nomes em ordem alfabética.
// Quem "não vai participar" só aparece se a opção estiver marcada nas Configurações.
function rosterGroups() {
  const groups = [];
  for (const i of retroList({ retroAll: !!D.settings.rosterAll })) {
    const cls = className(i);
    const g = groups[groups.length - 1];
    if (g && g.cls === cls) g.names.push(i.name); else groups.push({ cls, names: [i.name] });
  }
  return groups;
}

function pushProjector() {
  const mom = momentNow ? byId(momentNow) : null;
  const now = mom || byId(SH().nowId);
  const phase = mom ? 'moment' : D.show.phase;
  const st = D.settings;
  const payload = {
    title: D.event.title,
    subtitle: D.event.subtitle,
    logo: D.event.logo ? photoUrl(D.event.logo) : null,
    theme: st.theme, themeBg: st.themeBg, themeAccent: st.themeAccent,
    mode: 'idle',
    slides: slideUrls(),
    credit: st.showCredit ? CREDIT : '',
  };
  const y = (String(D.event.title).match(/\d{4}/) || [])[0];
  payload.finaleText = 'Formandos' + (y ? ' ' + y : '') + '!';
  payload.paused = (() => { const es = Engine.state(); return !!(es.active && es.paused && es.source === 'show'); })();
  if (projectorRoster) {
    Object.assign(payload, { mode: 'roster', credit: '', roster: rosterGroups(), rosterTitle: payload.finaleText.replace(/!$/, '') });
  } else if (projectorFinale) {
    Object.assign(payload, { mode: 'finale', credit: '' });
  } else if (countdownEnd && !(now && !projectorIdle)) {
    Object.assign(payload, { mode: 'countdown', endsAt: countdownEnd, countdownText: st.countdownText || '' });
  } else if (now && !projectorIdle) {
    Object.assign(payload, {
      mode: 'person',
      key: phase + ':' + now.id + ':' + playToken,
      top: phase === 'diploma' ? D.event.title + ' · Entrega dos diplomas' : D.event.title,
      phase,
      name: now.name,
      cls: mom ? '' : className(now),
      photo: mom || !onScreenOk(now) ? null : photoUrl(now.photo),
      video: mom ? videoUrl(now.video) : (onScreenOk(now) ? videoUrl(now.video) : null),
      tagline: mom ? '' : now.tagline || '',
      icon: mom ? mom.icon : null,
      phrase: mom ? mom.phrase : null,
      credit: '', // nada de crédito enquanto os alunos são chamados
    });
    if (mom) {
      const sl = mom.songs.moment;
      Object.assign(payload, {
        anim: mom.anim || 'brilhos',
        showTitle: !!mom.showTitle,
        videoSync: !!(mom.video && mom.videoSound),
        videoStart: mom.video && mom.videoSound ? sl.start || 0 : 0,
      });
      if (['polaroids', 'retro'].includes(mom.anim)) {
        const people = D.items.filter((i) => !i.absent);
        payload.pics = people.filter((i) => i.photo && onScreenOk(i)).map((i) => photoUrl(i.photo)).concat(payload.slides).slice(0, 40);
        if (mom.anim === 'retro') payload.retro = retroList(mom).map((i) => ({ name: i.name, cls: className(i), photo: onScreenOk(i) ? photoUrl(i.photo) : null }));
      }
    }
  }
  const as = Amb.state();
  payload.ambient = D.ambient.showOnScreen && as.playing && as.song && payload.mode !== 'person' && payload.mode !== 'finale'
    ? [as.song.title, as.song.artist].filter(Boolean).join(' – ') : '';
  lastProjectorPayload = payload;
  ipcRenderer.send('projector-state', payload);
  postPreview(payload);
}

// prévia do telão na tela da cerimônia
function postPreview(payload) {
  const f = $('#tvFrame');
  if (f && f.contentWindow && payload) f.contentWindow.postMessage({ __telao: true, state: payload }, '*');
}
function fitPreview() {
  const b = $('#tvBox');
  if (b && b.clientWidth) $('#tvFrame').style.transform = `scale(${b.clientWidth / 1280})`;
}
$('#tvFrame').addEventListener('load', () => { fitPreview(); postPreview(lastProjectorPayload); });
window.addEventListener('resize', fitPreview);
$('#tvToggle').addEventListener('click', (e) => {
  e.currentTarget.blur();
  D.settings.previewHidden = !D.settings.previewHidden;
  save();
  renderShow();
});

// ====================================================================
// CONFIGURAÇÕES
// ====================================================================
async function renderSettings() {
  if (currentTab !== 'settings') return;
  const s = D.settings;
  const body = $('#settingsBody');
  body.innerHTML = `
    <div class="sec"><h3>Evento</h3>
      <div class="grid2">
        <label class="field">Título (aparece no telão)<input type="text" id="sTitle" value="${esc(D.event.title)}"></label>
        <label class="field">Subtítulo<input type="text" id="sSub" value="${esc(D.event.subtitle)}"></label>
      </div>
      <div class="photo-row" style="margin-top:12px">
        ${D.event.logo ? `<img class="photo-thumb" style="border-radius:12px;object-fit:contain" src="${photoUrl(D.event.logo)}">` : ''}
        <button class="btn small" id="sLogo">${D.event.logo ? 'Trocar logo' : 'Escolher logo da escola (opcional)'}</button>
        ${D.event.logo ? '<button class="btn small danger" id="sLogoDel">Remover logo</button>' : ''}
      </div>
    </div>

    <div class="sec"><h3>Turmas</h3>
      <p>Nomes das turmas como aparecem no telão e nas listas.</p>
      <div class="grid2">${D.classes.map((c) => `<label class="field">${D.items.filter((i) => i.classId === c.id).length} alunos
        <input type="text" data-class="${c.id}" value="${esc(c.name)}"></label>`).join('')}</div>
    </div>

    <div class="sec"><h3>Som</h3>
      <div class="grid2">
        <label class="field">Entrada suave (segundos)<input type="number" id="sFadeIn" min="0" max="5" step="0.1" value="${s.fadeIn}"></label>
        <label class="field">Saída suave ao trocar de aluno (segundos)<input type="number" id="sFadeOut" min="0" max="8" step="0.1" value="${s.fadeOut}"></label>
        <label class="field">Parar sozinho depois de (segundos, 0 = só quando chamar o próximo)<input type="number" id="sMax" min="0" max="600" step="1" value="${s.maxSeconds}"></label>
        <label class="field">Modo ensaio: segundos por aluno<input type="number" id="sReh" min="2" max="60" step="1" value="${s.rehearsalSeconds}"></label>
        <label class="field" style="grid-column:1/-1">Saída de som<select id="sSink"><option value="">Padrão do Windows</option></select></label>
      </div>
      <label class="chk" style="margin-top:12px"><input type="checkbox" id="sNorm" ${s.normalize ? 'checked' : ''}> Equilibrar o volume das músicas automaticamente (recomendado)</label>
    </div>

    <div class="sec"><h3>Telão (projetor / TV)</h3>
      <p><b>Cores do telão</b></p>
      ${themeCardsHtml(s.theme)}
      ${s.theme === 'escola' ? `<div class="inline" style="margin:8px 0 4px;gap:14px">
        <label class="inline">Cor de fundo <input type="color" id="sThBg" value="${esc(s.themeBg)}"></label>
        <label class="inline">Cor de destaque <input type="color" id="sThAc" value="${esc(s.themeAccent)}"></label></div>` : ''}
      <p style="margin-top:14px"><b>Tela de espera</b> (aparece antes de começar e entre as partes)</p>
      <div class="inline" style="gap:10px;flex-wrap:wrap">
        <span>🖼 Fotos passando ao fundo: <b>${slideUrls().length}</b></span>
        <button class="btn small" id="sSlidesAdd">Escolher fotos…</button>
        ${slideUrls().length ? '<button class="btn small danger" id="sSlidesDel">Remover as fotos</button>' : ''}
      </div>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="sRosterAll" ${s.rosterAll ? 'checked' : ''}> Na tela “📜 Telão: Formandos”, incluir quem não vai participar da cerimônia
        <span class="hint">(${D.items.filter((i) => i.absent).length} aluno(s); sem marcar, eles não aparecem)</span></label>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="sCredit" ${s.showCredit ? 'checked' : ''}> Mostrar “${esc(CREDIT)}” pequeno no canto da tela de espera</label>
      <p style="margin-top:14px"><b>Fotos e vídeos dos formandos</b> (opcional): ${D.items.filter((i) => i.photo).length} com foto, ${D.items.filter((i) => i.video).length} com vídeo${D.items.some((i) => i.hideOnScreen) ? `, ${D.items.filter((i) => i.hideOnScreen).length} sem autorização para o telão` : ''}.</p>
      <div class="photo-modes">
        ${[['both', '📺 No telão e para quem opera', 'A foto (ou o vídeo) aparece no telão com o nome, e também na tela de quem opera.'],
           ['operator', '👀 Só para quem opera', 'O telão mostra só o nome. Quem opera vê o rosto para conferir quem está entrando. As fotos também não entram nos momentos (amigos, retrospectiva).'],
           ['none', '🚫 Não usar fotos', 'Nem no telão, nem para quem opera.']].map(([v, t, d]) =>
          `<label class="pm ${photosMode() === v ? 'on' : ''}"><input type="radio" name="sPhotosMode" value="${v}" ${photosMode() === v ? 'checked' : ''}><b>${t}</b><span>${d}</span></label>`).join('')}
      </div>
      <p class="hint" style="margin-top:4px">Um aluno específico pode ficar fora do telão: no editor dele, marque “Não mostrar a foto/vídeo deste aluno no telão”.</p>
      <div class="btn-row" style="justify-content:flex-start;margin-top:4px"><button class="btn small" id="sBulk">📁 Importar vários pelo nome do arquivo…</button></div>
      <p class="hint" style="margin-top:4px">Na cerimônia: <b>⏳ Telão: contagem</b> (contagem regressiva antes de começar) e <b>🎉 Telão: Parabéns!</b> (confete no fim).</p>
    </div>

    <div class="sec"><h3>🖥 Tela e tamanhos (neste computador)</h3>
      <div class="inline" style="gap:10px;flex-wrap:wrap">
        <label class="field" style="min-width:200px">Tamanho de tudo (zoom)
          <select id="sZoom">${[0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5].map((z) => `<option value="${z}" ${Math.abs((Layout.get().zoom || 1) - z) < 0.01 ? 'selected' : ''}>${Math.round(z * 100)}%${z === 1 ? ' (normal)' : ''}</option>`).join('')}
            ${[0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.5].some((z) => Math.abs((Layout.get().zoom || 1) - z) < 0.01) ? '' : `<option selected value="${Layout.get().zoom}">${Math.round(Layout.get().zoom * 100)}%</option>`}</select></label>
        <button class="btn small" id="sLayoutReset">↺ Voltar tamanhos ao original</button>
      </div>
      <p class="hint">Também dá para usar <b>Ctrl +</b> e <b>Ctrl −</b> (ou Ctrl + rodinha do mouse); <b>Ctrl 0</b> volta ao normal.
        As linhas entre as partes da tela podem ser <b>arrastadas</b> (lista × editor, controles × lista da cerimônia, altura dos momentos e da prévia do telão).
        Duplo clique numa linha volta ao tamanho original. No modo cerimônia, os tamanhos ficam travados.</p>
    </div>

    <div class="sec"><h3>🖱 Passador de slides (controle sem fio)</h3>
      <p>Um passador de slides comum funciona sem instalar nada: <b>▶ avançar</b> chama o próximo, <b>◀ voltar</b> desfaz,
      e o botão de <b>tela preta</b> (se tiver) abaixa a música para falar.</p>
      <label class="chk"><input type="checkbox" id="sClicker" ${s.clicker ? 'checked' : ''}> Vou usar um passador (o botão “apresentar” dele não para a música: para parar com a tecla Esc, aperte duas vezes)</label>
      <div class="clicker-test" id="sClickTest" tabindex="0">Clique aqui e aperte os botões do passador para testar…</div>
      <p style="margin-top:14px">Conecte o projetor como “Estender” (tecla Windows + P → Estender). O telão abre sozinho em tela cheia na segunda tela.
      Se abrir na tela errada, use “Mover para outra tela”.</p>
      <div class="btn-row">
        <button class="btn" id="sProj">${projectorOpen ? 'Fechar telão' : 'Abrir telão'}</button>
        <button class="btn" id="sProjMove" ${projectorOpen ? '' : 'disabled'}>Mover para outra tela</button>
        <button class="btn" id="sProjFull" ${projectorOpen ? '' : 'disabled'}>Tela cheia liga/desliga</button>
        <span class="hint" id="sDisplays"></span>
      </div>
    </div>

    <div class="sec"><h3>Impressos (PDF)</h3>
      <p>As fichas servem para os alunos escreverem as duas músicas (entrada e diploma) e o momento em que cada uma deve começar. O roteiro é para o cerimonial acompanhar a ordem.</p>
      <div class="btn-row">
        <button class="btn" id="sPrintForms">📝 Fichas de escolha das músicas (por turma)</button>
        <button class="btn" id="sPrintOrder">📋 Roteiro da cerimônia</button>
      </div>
    </div>

    <div class="sec"><h3>🎓 Novo ano / formaturas anteriores</h3>
      <p>Quando acabar a formatura deste ano: <b>“Começar nova formatura”</b> guarda tudo deste ano (lista, músicas, início de cada uma e um resumo em PDF)
      e deixa o programa pronto, com a lista vazia, para a próxima turma.</p>
      <div class="btn-row"><button class="btn primary" id="sNewYear">🎓 Começar nova formatura (novo ano)…</button></div>
      <div id="sArchives" style="margin-top:12px"></div>
    </div>

    <div class="sec"><h3>Arquivos e segurança</h3>
      <p><b>Para levar para outro computador:</b> conecte um pendrive e clique em <b>“Criar pendrive para outro computador”</b>.
      No outro computador, é só abrir o pendrive e dar dois cliques em <b>▶ COMECE AQUI</b>.</p>
      <p>O programa também guarda cópias automáticas da lista na pasta “backups”.</p>
      <p style="word-break:break-all">Pasta de dados: <b>${esc(DATA_DIR)}</b></p>
      <div class="btn-row">
        <button class="btn" id="sOpen">📂 Abrir pasta de dados</button>
        <button class="btn primary" id="sFlash">💾 Criar ou atualizar pendrive…</button>
        <button class="btn" id="sBackup" title="Copia só a lista, as músicas e as fotos (sem o programa)">Copiar só os dados (backup)…</button>
        <button class="btn" id="sCheck">🔎 Verificar se está tudo pronto</button>
        <button class="btn" id="sWizard">🧭 Assistente: conferir som, telão e lista</button>
      </div>
      <p style="margin-top:14px"><b>Outra escola quer usar?</b> “Criar pendrive para outra escola” leva só o programa, <b>sem</b> os alunos e as músicas daqui.
      Na primeira vez que abrir, ele pergunta o nome da escola, o ano e as cores.</p>
      <div class="btn-row"><button class="btn" id="sSchoolFlash">🏫 Criar pendrive para outra escola…</button></div>
    </div>

    <div class="sec about"><h3>ℹ Sobre o programa</h3>
      <p><b>🎓 ${APP_NAME}</b>: música e telão para formaturas.</p>
      <p><b>${esc(CREDIT)}</b> · 2026 · versão ${esc(APP_VERSION)}</p>
      <p class="hint">Software livre sob a licença GPL-3.0, com um termo adicional (seção 7b): este crédito deve continuar
        visível nesta seção e no rodapé dos documentos impressos, inclusive em versões modificadas. Usado primeiro na formatura da EEB Carlos Fries.</p>
    </div>`;

  const num = (id, key, min, max) => $(id).addEventListener('change', (e) => {
    const v = parseFloat(e.target.value);
    s[key] = isFinite(v) ? clamp(v, min, max) : s[key];
    e.target.value = s[key];
    save();
  });
  $('#sTitle').addEventListener('input', (e) => { D.event.title = e.target.value; save(); renderTop(); pushProjector(); });
  $('#sSub').addEventListener('input', (e) => { D.event.subtitle = e.target.value; save(); renderTop(); pushProjector(); });
  $('#sLogo').addEventListener('click', async () => {
    const p = await ipcRenderer.invoke('pick-file', 'image');
    if (!p) return;
    const name = 'logo-' + Date.now().toString(36) + '.' + extOf(p);
    await fsp.copyFile(p, path.join(PHOTOS_DIR, name));
    D.event.logo = name; save(); pushProjector(); renderSettings();
  });
  if ($('#sLogoDel')) $('#sLogoDel').addEventListener('click', () => { D.event.logo = null; save(); pushProjector(); renderSettings(); });
  $$('[data-class]', body).forEach((inp) => inp.addEventListener('input', (e) => {
    const c = D.classes.find((x) => x.id === e.target.dataset.class);
    c.name = e.target.value; save(); renderClassFilter();
  }));
  num('#sFadeIn', 'fadeIn', 0, 5);
  num('#sFadeOut', 'fadeOut', 0, 8);
  num('#sMax', 'maxSeconds', 0, 600);
  num('#sReh', 'rehearsalSeconds', 2, 60);
  $('#sNorm').addEventListener('change', (e) => { s.normalize = e.target.checked; save(); });
  $('#sProj').addEventListener('click', () => $('#btnProjector').click());
  $('#sProjMove').addEventListener('click', () => ipcRenderer.send('projector-next-display'));
  $('#sProjFull').addEventListener('click', () => ipcRenderer.send('projector-fullscreen'));
  $('#sPrintForms').addEventListener('click', printForms);
  $('#sPrintOrder').addEventListener('click', printOrder);
  $('#sOpen').addEventListener('click', () => ipcRenderer.invoke('open-path', DATA_DIR));
  $('#sBackup').addEventListener('click', backupAll);
  $('#sFlash').addEventListener('click', () => makeFlash());
  $('#sSchoolFlash').addEventListener('click', () => makeSchoolFlash());
  bindThemeCards(body, (k) => { s.theme = k; save(); pushProjector(); renderSettings(); });
  if ($('#sThBg')) {
    $('#sThBg').addEventListener('input', (e) => { s.themeBg = e.target.value; save(); pushProjector(); });
    $('#sThAc').addEventListener('input', (e) => { s.themeAccent = e.target.value; save(); pushProjector(); });
  }
  $('#sCredit').addEventListener('change', (e) => { s.showCredit = e.target.checked; save(); pushProjector(); });
  $('#sRosterAll').addEventListener('change', (e) => { s.rosterAll = e.target.checked; save(); pushProjector(); });
  $('#sBulk').addEventListener('click', () => bulkMedia());
  $$('input[name=sPhotosMode]').forEach((r) => r.addEventListener('change', () => { s.photosMode = r.value; save(); pushProjector(); opMediaReset(); renderSettings(); }));
  $('#sClicker').addEventListener('change', (e) => { s.clicker = e.target.checked; save(); });
  $('#sZoom').addEventListener('change', (e) => Layout.setZoom(parseFloat(e.target.value)));
  $('#sLayoutReset').addEventListener('click', () => { Layout.reset(); renderSettings(); });
  $('#sClickTest').addEventListener('keydown', (e) => {
    e.preventDefault(); e.stopPropagation();
    const what = { PageDown: '▶ chama o próximo', ' ': '▶ chama o próximo', Enter: '▶ chama o próximo', PageUp: '↶ desfaz', b: '🎤 abaixa a música', B: '🎤 abaixa a música', '.': '🎤 abaixa a música',
      ArrowRight: '→ só escolhe o próximo (não chama)', ArrowLeft: '← só escolhe o próximo', Escape: s.clicker ? 'nada (Esc precisa de 2 toques)' : '⏹ PARA a música!', F5: 'nada' }[e.key] || 'nada';
    e.currentTarget.innerHTML = `Tecla <b>${esc(e.key === ' ' ? 'Espaço' : e.key)}</b> → ${esc(what)}`;
  });
  $('#sSlidesAdd').addEventListener('click', async () => {
    const files = await ipcRenderer.invoke('pick-files');
    if (!files || !files.length) return;
    let n = 0;
    for (const p of files) {
      if (!IMG_EXT.includes(extOf(p))) continue;
      const name = 'foto-' + Date.now().toString(36) + '-' + (n++) + '.' + extOf(p);
      await fsp.copyFile(p, path.join(SLIDES_DIR, name));
    }
    toast(n + ' foto(s) colocada(s) na tela de espera.', 'ok');
    pushProjector(); renderSettings();
  });
  if ($('#sSlidesDel')) $('#sSlidesDel').addEventListener('click', () => {
    if (!confirm('Remover todas as fotos da tela de espera?')) return;
    for (const f of fs.readdirSync(SLIDES_DIR)) { try { fs.unlinkSync(path.join(SLIDES_DIR, f)); } catch {} }
    pushProjector(); renderSettings();
  });
  $('#sNewYear').addEventListener('click', openNewYear);
  renderArchives();
  $('#sWizard').addEventListener('click', () => openWizard(false));
  $('#sCheck').addEventListener('click', checkReady);

  ipcRenderer.invoke('display-count').then((n) => {
    const el = $('#sDisplays');
    if (el) el.textContent = n > 1 ? `${n} telas conectadas` : 'Só 1 tela conectada agora (o telão abre em janela).';
  });
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default');
    const sel = $('#sSink');
    if (!sel) return;
    devs.forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || 'Saída de som ' + (i + 1);
      sel.appendChild(o);
    });
    sel.value = devs.some((d) => d.deviceId === s.sinkId) ? s.sinkId : '';
    sel.addEventListener('change', async (e) => {
      s.sinkId = e.target.value;
      save();
      try { await Engine.setSink(s.sinkId); toast('Saída de som alterada.', 'ok'); }
      catch { toast('Não foi possível usar essa saída de som.', 'err'); }
    });
  } catch {}
}

function checkReady() {
  scanMissing();
  const people = D.items.filter((i) => !i.absent);
  const list = (arr) => arr.length
    ? `<ul style="max-height:110px;overflow:auto;margin:4px 0 10px">${arr.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>`
    : '<p style="color:var(--green);margin:4px 0 10px">Nenhum ✓</p>';
  const block = (slot) => {
    const g = { none: [], req: [], warn: [] };
    for (const it of people) { const k = status(it, slot).k; if (g[k]) g[k].push(it.name); }
    return `<h4 style="margin:14px 0 4px">${SLOT_ICON[slot]} ${SLOT_NAME[slot]}</h4>
      <p style="margin:2px 0"><b>Sem música (${g.none.length})</b></p>${list(g.none)}
      <p style="margin:2px 0"><b>Pedida mas sem arquivo (${g.req.length})</b></p>${list(g.req)}
      <p style="margin:2px 0"><b>Falta marcar o início (${g.warn.length})</b></p>${list(g.warn)}`;
  };
  const mBlock = activeMoments().length ? `<h4 style="margin:14px 0 4px">🎵 Momentos da turma</h4>${list(activeMoments().filter((m) => status(m, 'moment').k !== 'ok').map((m) => m.name + ': ' + status(m, 'moment').t))}` : '';
  modal(`<h3>Verificação</h3><div style="max-height:70vh;overflow:auto">${SLOTS.map(block).join('')}${mBlock}</div>
    <div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
  renderAll();
}

async function backupAll() {
  const dest = await ipcRenderer.invoke('pick-folder');
  if (!dest) return;
  saveNow();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const target = path.join(dest, 'Formatura-copia-' + stamp);
  try {
    await fsp.cp(DATA_DIR, target, { recursive: true });
    toast('Cópia feita em ' + target, 'ok');
  } catch (e) {
    toast('Erro ao copiar: ' + e.message, 'err');
  }
}

const PRINT_CSS = `body{font-family:'Segoe UI',Arial,sans-serif;color:#111;margin:0}
  h1{font-size:20px;margin:0}h2{font-size:16px;margin:4px 0 2px;color:#444;font-weight:600}
  .head{border-bottom:3px solid #c8901a;padding-bottom:8px;margin-bottom:10px}
  p.small{font-size:11.5px;color:#444;margin:6px 0 10px}
  table{width:100%;border-collapse:collapse;font-size:11.5px}
  th,td{border:1px solid #999;padding:5px 6px;text-align:left;vertical-align:top}
  th{background:#f2e3bf}
  th.e{background:#cfeedd} th.d{background:#e3dcfb}
  .credit-foot{margin-top:10px;font-size:9px;color:#999;text-align:right}
  .page{page-break-after:always}.page:last-child{page-break-after:auto}
  td.tall{height:30px}`;

function printForms() {
  const pages = D.classes.map((c) => {
    const rows = D.items.filter((i) => i.classId === c.id).map((it, n) => {
      const e = it.songs.entrada;
      const d = it.songs.diploma;
      return `<tr><td>${n + 1}</td><td>${esc(it.name)}</td>
        <td class="tall">${esc(songLabel(e))}</td><td>${e.startSet ? fmtShort(e.start) : ''}</td>
        <td class="tall">${esc(songLabel(d))}</td><td>${d.startSet ? fmtShort(d.start) : ''}</td><td class="tall">${esc(it.tagline || '')}</td></tr>`;
    }).join('');
    return `<div class="page"><div class="head"><h1>${esc(D.event.title)} – ${esc(D.event.subtitle)}</h1>
      <h2>Escolha das músicas · ${esc(c.name)}</h2></div>
      <p class="small">Cada formando tem <b>duas músicas</b>: uma para a <b>entrada</b> e outra para quando for <b>receber o diploma</b>
      (pode ser a mesma). Escreva o nome da música e do artista e <b>o minuto e segundo em que ela deve começar</b> (ex.: 1:05 = um minuto e cinco segundos).</p>
      <table><tr><th rowspan="2" style="width:3%">Nº</th><th rowspan="2" style="width:20%">Nome</th>
        <th colspan="2" class="e">🚶 Música de entrada</th><th colspan="2" class="d">🎓 Música do diploma</th><th rowspan="2" style="width:15%">Frase no telão<br>(opcional)</th></tr>
        <tr><th class="e">Música – Artista</th><th class="e" style="width:7%">Começar em</th><th class="d">Música – Artista</th><th class="d" style="width:7%">Começar em</th></tr>
        ${rows}</table></div>`;
  }).join('');
  makePdf(pages, 'fichas-escolha-musicas.pdf', true);
}

function orderHtml(data, heading) {
  const cell = (sl) => sl.file ? `${esc(songLabel(sl))} <span style="color:#666">(${fmtShort(sl.start)})</span>` : '<span style="color:#b00">—</span>';
  const cls = (it) => ((data.classes || []).find((c) => c.id === it.classId) || {}).name || 'Item especial';
  const rows = data.items.map((it, n) =>
    `<tr style="${it.absent ? 'color:#999;text-decoration:line-through' : ''}"><td>${n + 1}</td><td><b>${esc(it.name)}</b></td><td>${esc(cls(it))}</td>
      <td>${cell(it.songs.entrada)}</td><td>${cell(it.songs.diploma)}</td><td>${esc(it.note)}</td></tr>`).join('');
  const moms = (data.moments || []).filter((m) => m.on);
  const mTable = moms.length ? `<h2 style="margin-top:14px">Momentos da turma toda</h2>
    <table><tr><th>Momento</th><th>Música (início)</th><th>Observação</th></tr>${moms.map((m) =>
      `<tr><td><b>${esc(m.icon)} ${esc(m.name)}</b></td><td>${cell(m.songs.moment)}</td><td>${esc(m.note || '')}</td></tr>`).join('')}</table>` : '';
  return `<div class="head"><h1>${esc(data.event.title)} – ${esc(data.event.subtitle)}</h1><h2>${esc(heading)}</h2></div>
    <table><tr><th>Nº</th><th>Nome</th><th>Turma</th><th class="e">🚶 Música de entrada (início)</th><th class="d">🎓 Música do diploma (início)</th><th>Observação</th></tr>${rows}</table>${mTable}
    <p class="credit-foot">${esc(CREDIT)}</p>`;
}
function printOrder() {
  makePdf(orderHtml(D, 'Roteiro da cerimônia'), 'roteiro-cerimonia.pdf', true);
}

async function makePdf(bodyHtml, name, landscape) {
  if (!bodyHtml.includes('credit-foot')) bodyHtml += `<p class="credit-foot">${esc(CREDIT)}</p>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${PRINT_CSS}</style></head><body>${bodyHtml}</body></html>`;
  try {
    toast('Gerando PDF…');
    const out = await ipcRenderer.invoke('make-pdf', html, name, !!landscape);
    toast('PDF salvo: ' + path.basename(out), 'ok');
  } catch (e) {
    toast('Erro ao gerar PDF: ' + e.message, 'err');
  }
}

// ====================================================================
// Colar lista de alunos
// ====================================================================
const normName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const HEADER_WORDS = /^(nome|nomes|aluno|alunos|aluno\(a\)|estudante|estudantes|turma|matr[ií]cula|situa[cç][aã]o|n[ºo°]?|#)$/i;

function parseNames(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // várias colunas (copiado de tabela/planilha): fica com a coluna que parece um nome
    const cells = line.split(/\t|;|\s{3,}|\s\|\s/).map((c) => c.trim()).filter(Boolean);
    const clean = (c) => c.replace(/^[\d\s.)\-–—º°ª•*]+/, '').replace(/[\s\d.\-–]+$/, '').replace(/\s+/g, ' ').trim();
    const cands = cells.map(clean).filter((c) => /[a-zà-ÿ]{2,}/i.test(c) && !/\d{3,}/.test(c) && !HEADER_WORDS.test(c));
    if (!cands.length) continue;
    const best = cands.filter((c) => c.split(' ').length >= 2).sort((a, b) => b.length - a.length)[0] || cands.sort((a, b) => b.length - a.length)[0];
    if (best.length < 3 || HEADER_WORDS.test(best)) continue;
    out.push(best);
  }
  return out;
}

function openPasteList(presetClassId) {
  const opts = D.classes.map((c) => `<option value="${c.id}">${esc(c.name)} (${D.items.filter((i) => i.classId === c.id).length} alunos)</option>`).join('');
  modal(`<h3>📋 Colar lista de alunos</h3>
    <label class="field">Turma<select id="pClass">${opts}<option value="__new">➕ Nova turma…</option></select></label>
    <label class="field" id="pNewWrap" style="margin-top:8px">Nome da nova turma<input type="text" id="pNew" placeholder="Ex.: 3ª Série 1 – Integral"></label>
    <label class="field" style="margin-top:8px">Nomes (um por linha). Pode colar direto de uma tabela: números e outras colunas são ignorados.
      <textarea id="pText" rows="10" style="width:100%;resize:vertical" placeholder="MARIA EXEMPLO DA SILVA&#10;JOÃO MODELO SOUZA&#10;…"></textarea></label>
    <div id="pPreview" class="wiz-small" style="min-height:20px"></div>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="pOk" disabled>Adicionar</button></div>`);
  $('#modalBox').classList.add('wide');
  const sel = $('#pClass');
  if (presetClassId && D.classes.some((c) => c.id === presetClassId)) sel.value = presetClassId;
  if (!D.classes.length) sel.value = '__new';
  const sync = () => {
    $('#pNewWrap').classList.toggle('hidden', sel.value !== '__new');
    const names = parseNames($('#pText').value);
    const classId = sel.value === '__new' ? null : sel.value;
    const existing = new Set(D.items.filter((i) => !classId || i.classId === classId).map((i) => normName(i.name)));
    const seen = new Set();
    const fresh = [];
    let dup = 0;
    for (const n of names) {
      const k = normName(n);
      if ((classId && existing.has(k)) || seen.has(k)) { dup++; continue; }
      seen.add(k);
      fresh.push(n);
    }
    sync.fresh = fresh;
    const needNew = sel.value === '__new' && !$('#pNew').value.trim();
    $('#pOk').disabled = !fresh.length || needNew;
    $('#pOk').textContent = fresh.length ? `Adicionar ${fresh.length} aluno(s)` : 'Adicionar';
    $('#pPreview').innerHTML = names.length
      ? `<b>${fresh.length}</b> nome(s): ${fresh.slice(0, 5).map((n) => esc(titleCase(n))).join(', ')}${fresh.length > 5 ? ', …' : ''}`
        + (dup ? ` · ${dup} repetido(s) ignorado(s)` : '') + (needNew ? ' · <span style="color:var(--orange)">digite o nome da turma</span>' : '')
      : '';
  };
  sel.addEventListener('change', sync);
  $('#pText').addEventListener('input', sync);
  $('#pNew').addEventListener('input', sync);
  sync();
  (sel.value === '__new' ? $('#pNew') : $('#pText')).focus();
  $('#pOk').addEventListener('click', () => {
    let classId = sel.value;
    if (classId === '__new') {
      classId = 'c' + uid();
      D.classes.push({ id: classId, name: $('#pNew').value.trim() });
    }
    const added = sync.fresh.map((n) => newItem({ fullName: n.toUpperCase(), name: titleCase(n), classId }));
    D.items.push(...added);
    if (!selId && added[0]) selId = added[0].id;
    closeModal();
    renderClassFilter();
    afterOrderChange();
    toast(`${added.length} aluno(s) adicionados em ${className(added[0])}.`, 'ok');
  });
}

// ====================================================================
// Novo ano: guardar a formatura deste ano e começar outra
// ====================================================================
const ARCHIVE_DIR = path.join(DATA_DIR, 'arquivos');

function dirSize(dir) {
  let t = 0;
  try { for (const f of fs.readdirSync(dir)) { const st = fs.statSync(path.join(dir, f)); if (st.isFile()) t += st.size; } } catch {}
  return t;
}
function uniqueArchiveName(base) {
  const clean = String(base || 'Formatura').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'Formatura';
  let name = clean;
  for (let i = 2; fs.existsSync(path.join(ARCHIVE_DIR, name)); i++) name = `${clean} (${i})`;
  return name;
}
function moveFile(from, to) {
  try { fs.renameSync(from, to); } catch { fs.copyFileSync(from, to); fs.unlinkSync(from); }
}

// Guarda a formatura atual em dados/arquivos/<nome>. keepSongs=false apaga os arquivos de música.
async function archiveCurrent(name, keepSongs) {
  saveNow();
  const dir = path.join(ARCHIVE_DIR, name);
  fs.mkdirSync(path.join(dir, 'musicas'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'fotos'), { recursive: true });
  const snapshot = JSON.parse(JSON.stringify(D));
  snapshot.show.locked = false;
  snapshot.archive = { name, archivedAt: new Date().toISOString(), songsKept: !!keepSongs };
  // PDF de recordação (antes de mexer nos arquivos)
  try { await ipcRenderer.invoke('make-pdf', `<!doctype html><html><head><meta charset="utf-8"><style>${PRINT_CSS}</style></head><body>${orderHtml(snapshot, 'Resumo: alunos e músicas')}</body></html>`, '', true, path.join(dir, `Resumo - ${name}.pdf`)); } catch {}
  for (const f of fs.readdirSync(SONGS_DIR)) {
    const from = path.join(SONGS_DIR, f);
    if (!fs.statSync(from).isFile()) continue;
    if (keepSongs) moveFile(from, path.join(dir, 'musicas', f));
    else fs.unlinkSync(from);
  }
  const studentPhotos = new Set(D.items.map((i) => i.photo).filter(Boolean));
  for (const f of studentPhotos) {
    const from = path.join(PHOTOS_DIR, f);
    if (fs.existsSync(from) && f !== D.event.logo) moveFile(from, path.join(dir, 'fotos', f));
  }
  if (D.event.logo && fs.existsSync(path.join(PHOTOS_DIR, D.event.logo))) fs.copyFileSync(path.join(PHOTOS_DIR, D.event.logo), path.join(dir, 'fotos', D.event.logo));
  // vídeos (dos momentos e dos formandos) vão junto com as músicas
  fs.mkdirSync(path.join(dir, 'videos'), { recursive: true });
  for (const f of fs.readdirSync(VIDEOS_DIR)) {
    const from = path.join(VIDEOS_DIR, f);
    if (!fs.statSync(from).isFile()) continue;
    if (keepSongs) moveFile(from, path.join(dir, 'videos', f));
    else fs.unlinkSync(from);
  }
  fs.writeFileSync(path.join(dir, 'formatura.json'), JSON.stringify(snapshot, null, 1));
  return dir;
}

function resetToEmpty(title, keepClasses) {
  if (Engine.state().active) Engine.stop(0.3);
  playToken++;
  D.items.splice(0, D.items.length);
  if (!keepClasses) D.classes.splice(0, D.classes.length);
  D.event.title = title;
  for (const m of D.moments) { m.songs.moment = newSlot(); m.video = null; m.videoSound = false; }
  momentNow = null;
  D.show = { phase: 'entrada', locked: false, entrada: newPhaseState([]), diploma: newPhaseState([]) };
  undoStack.length = 0;
  selId = null;
  projectorIdle = true;
  missingFiles = new Set();
  Engine.forgetAll && Engine.forgetAll();
}

function readArchives() {
  try {
    return fs.readdirSync(ARCHIVE_DIR).map((name) => {
      const dir = path.join(ARCHIVE_DIR, name);
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, 'formatura.json'), 'utf8'));
        const pdf = fs.readdirSync(dir).find((f) => /\.pdf$/i.test(f));
        return { name, dir, title: j.event.title, students: j.items.length, songs: fs.readdirSync(path.join(dir, 'musicas')).length,
          size: dirSize(path.join(dir, 'musicas')), kept: !(j.archive && j.archive.songsKept === false), at: j.archive && j.archive.archivedAt, pdf: pdf && path.join(dir, pdf) };
      } catch { return null; }
    }).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  } catch { return []; }
}

function renderArchives() {
  const box = $('#sArchives');
  if (!box) return;
  const list = readArchives();
  if (!list.length) { box.innerHTML = '<p class="wiz-small">Nenhuma formatura anterior guardada ainda.</p>'; return; }
  box.innerHTML = '<p style="margin-bottom:6px"><b>Formaturas guardadas:</b></p>' + list.map((a, i) => `
    <div class="archive-row"><div><b>${esc(a.title)}</b><div class="wiz-small">${a.students} aluno(s) · ${a.kept ? `${a.songs} música(s), ${fmtMB(a.size)}` : 'sem as músicas (só a lista)'}
      ${a.at ? ' · guardada em ' + new Date(a.at).toLocaleDateString('pt-BR') : ''}</div></div>
      <div class="btn-row" style="margin:0">${a.pdf ? `<button class="btn small" data-arch-pdf="${i}">📄 Resumo</button>` : ''}
        <button class="btn small" data-arch-open="${i}">📂 Pasta</button><button class="btn small" data-arch-restore="${i}">↩ Reabrir</button></div></div>`).join('');
  $$('[data-arch-pdf]', box).forEach((b) => b.addEventListener('click', () => ipcRenderer.invoke('open-path', list[+b.dataset.archPdf].pdf)));
  $$('[data-arch-open]', box).forEach((b) => b.addEventListener('click', () => ipcRenderer.invoke('open-path', list[+b.dataset.archOpen].dir)));
  $$('[data-arch-restore]', box).forEach((b) => b.addEventListener('click', () => askRestore(list[+b.dataset.archRestore])));
}

function guardBusy() {
  if (showIsLive() || D.show.locked) { toast('Pare a música e saia do modo cerimônia antes.', 'err'); return true; }
  return false;
}

function openNewYear() {
  if (guardBusy()) return;
  const y = (D.event.title.match(/\b(20\d\d)\b/) || [])[1];
  const nextTitle = y ? D.event.title.replace(y, String(+y + 1)) : 'Formatura ' + (new Date().getFullYear() + 1);
  const songsSize = dirSize(SONGS_DIR);
  modal(`<h3>🎓 Começar nova formatura</h3>
    <p>1. A formatura atual (<b>${D.items.length}</b> alunos) é guardada, com um <b>resumo em PDF</b> de todos os alunos e músicas.</p>
    <label class="field">Nome para guardar<input type="text" id="nyName" value="${esc(uniqueArchiveName(D.event.title))}"></label>
    <label class="chk wiz-chk"><input type="checkbox" id="nyKeep" checked> Guardar também os arquivos de música (${fmtMB(songsSize)}), para poder reabrir e tocar de novo</label>
    <p id="nyWarn" class="hidden" style="color:var(--orange);margin:4px 0 0">⚠ Os arquivos de música deste ano serão <b>apagados</b> (a lista e o PDF ficam). Isso não tem volta.</p>
    <p style="margin-top:14px">2. O programa fica pronto para a próxima turma, com a <b>lista vazia</b>.</p>
    <label class="field">Título da nova formatura (aparece no telão)<input type="text" id="nyTitle" value="${esc(nextTitle)}"></label>
    <label class="chk wiz-chk"><input type="checkbox" id="nyClasses" checked> Manter os nomes das turmas (${D.classes.map((c) => esc(c.name)).join(', ') || 'nenhuma'})</label>
    <p class="wiz-small">Configurações de som, logo e telão continuam iguais. Dá para reabrir esta formatura depois, em Configurações.</p>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="nyOk">Guardar e começar a nova</button></div>`);
  $('#modalBox').classList.add('wide');
  $('#nyKeep').addEventListener('change', (e) => $('#nyWarn').classList.toggle('hidden', e.target.checked));
  $('#nyOk').addEventListener('click', async () => {
    const name = uniqueArchiveName($('#nyName').value);
    const keep = $('#nyKeep').checked;
    const title = $('#nyTitle').value.trim() || nextTitle;
    const keepClasses = $('#nyClasses').checked;
    if (!keep && !confirm('Apagar os arquivos de música deste ano? Isso não tem volta.')) return;
    modal('<h3>Guardando a formatura…</h3><p>Só um instante.</p>');
    $('#modal').dataset.busy = '1';
    try {
      await archiveCurrent(name, keep);
      resetToEmpty(title, keepClasses);
      saveNow();
      delete $('#modal').dataset.busy;
      closeModal();
      renderClassFilter();
      pushProjector();
      setTab('prep');
      renderAll();
      toast(`“${name}” guardada. Agora é só colar a lista da nova turma.`, 'ok');
    } catch (e) {
      delete $('#modal').dataset.busy;
      modal(`<h3>Não foi possível terminar</h3><p class="err-txt">${esc(e.message)}</p><p>Nada foi perdido: a pasta “dados” continua com tudo.</p><div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
    }
  });
}

function askRestore(a) {
  if (guardBusy()) return;
  const curEmpty = !D.items.length && !fs.readdirSync(SONGS_DIR).length;
  modal(`<h3>↩ Reabrir “${esc(a.title)}”?</h3>
    ${curEmpty ? '' : `<p>A formatura atual (<b>${esc(D.event.title)}</b>, ${D.items.length} alunos) será <b>guardada</b> primeiro, com as músicas. Nada é apagado.</p>`}
    <p>Depois, “${esc(a.title)}” volta a ser a formatura aberta no programa${a.kept ? '' : ' (sem as músicas: elas não foram guardadas)'}.</p>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="rOk">Reabrir</button></div>`);
  $('#rOk').addEventListener('click', async () => {
    modal('<h3>Reabrindo…</h3><p>Só um instante.</p>');
    $('#modal').dataset.busy = '1';
    try {
      if (!curEmpty) await archiveCurrent(uniqueArchiveName(D.event.title), true);
      const j = normalizeData(JSON.parse(fs.readFileSync(path.join(a.dir, 'formatura.json'), 'utf8')));
      delete j.archive;
      for (const [sub, to] of [['musicas', SONGS_DIR], ['fotos', PHOTOS_DIR], ['videos', VIDEOS_DIR]]) {
        const from = path.join(a.dir, sub);
        if (!fs.existsSync(from)) continue;
        for (const f of fs.readdirSync(from)) if (!fs.existsSync(path.join(to, f))) moveFile(path.join(from, f), path.join(to, f));
      }
      resetToEmpty(j.event.title, false);
      Object.assign(D.event, j.event);
      D.classes.push(...j.classes);
      D.items.push(...j.items);
      D.moments.splice(0, D.moments.length, ...j.moments);
      D.show = j.show;
      D.show.locked = false;
      selId = D.items[0] ? D.items[0].id : null;
      fs.rmSync(a.dir, { recursive: true, force: true });
      scanMissing();
      saveNow();
      delete $('#modal').dataset.busy;
      closeModal();
      renderClassFilter();
      pushProjector();
      preloadNext();
      renderAll();
      toast(`“${j.event.title}” reaberta.`, 'ok');
    } catch (e) {
      delete $('#modal').dataset.busy;
      modal(`<h3>Não foi possível reabrir</h3><p class="err-txt">${esc(e.message)}</p><div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
    }
  });
}

// ====================================================================
// Criar pendrive (programa + dados, pronto para rodar em outro computador)
// ====================================================================
const fmtMB = (b) => (b / 1e6 >= 1000 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.ceil(b / 1e6) + ' MB');
let copyProgressCb = null;
ipcRenderer.on('copy-progress', (e, p) => { if (copyProgressCb) copyProgressCb(p); });

// Antes de sobrescrever o pendrive: o que ele tem que este computador não tem? (ex.: músicas
// colocadas em outro computador). Traz para cá primeiro, para nada se perder.
const mergeLib = require('./merge.js');
const SLOT_LABEL = { entrada: '🚶 Entrada', diploma: '🎓 Diploma', moment: '🎵 Música do momento' };

function bringFromDrive(target) {
  const jf = path.join(target, 'dados', 'formatura.json');
  if (!fs.existsSync(jf)) return Promise.resolve(true);
  let flash;
  try { flash = JSON.parse(fs.readFileSync(jf, 'utf8')); } catch { return Promise.resolve(true); }
  // O pendrive foi atualizado por ESTE computador e ninguém mexeu na lista dele depois?
  // Então não tem nada lá que falte aqui (e alunos removidos aqui não devem "voltar").
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(target, 'dados', 'sincronia.json'), 'utf8'));
    if (rec.computador === os.hostname() && rec.fingerprint === mergeLib.fingerprint(flash)) return Promise.resolve(true);
  } catch {}
  const fSchool = (flash.settings && flash.settings.schoolId) || (flash.event && flash.event.subtitle ? 'nome:' + plainName(flash.event.subtitle) : null);
  if (fSchool && D.settings.schoolId && fSchool !== D.settings.schoolId) {
    return new Promise((resolve) => {
      modal(`<h3>⚠ Este pendrive é de outra escola</h3>
        <p>A cópia que está nele é da formatura de <b>${esc((flash.event && flash.event.subtitle) || 'outra escola')}</b>.
        As listas de escolas diferentes <b>nunca são misturadas</b>.</p>
        <p>Se continuar, a cópia da outra escola <b>neste pendrive</b> será substituída pela desta escola.</p>
        <div class="btn-row"><button class="btn primary" id="osNo">Cancelar</button><button class="btn danger" id="osYes">Substituir mesmo assim</button></div>`);
      $('#osNo').addEventListener('click', () => { closeModal(); resolve(false); });
      $('#osYes').addEventListener('click', () => resolve(true));
      $('#osNo').focus();
    });
  }
  const p = mergeLib.plan(D, flash);
  if (!p.adds.length && !p.newStudents.length && !p.conflicts.length) return Promise.resolve(true);
  return new Promise((resolve) => {
    const adds = p.adds.map((a) => `<li>${esc(a.name)} · ${SLOT_LABEL[a.slot]}: ${esc(a.flash.title)} <span style="color:var(--muted)">(${esc(a.flash.start)})</span></li>`).join('');
    const studs = p.newStudents.map((n) => `<li>${n.coll === 'moments' ? '🎵' : '👤'} ${esc(n.name)} (${n.coll === 'moments' ? 'momento' : 'aluno'} que só existe no pendrive)</li>`).join('');
    const confs = p.conflicts.map((c) => `<div class="conf-box"><b>${esc(c.name)}</b> · ${SLOT_LABEL[c.slot]}${c.kind === 'timing' ? ' <span class="wiz-small">(mesma música, momento diferente)</span>' : ''}
      <label class="chk"><input type="radio" name="${esc(c.key)}" value="local" checked> Deste computador: ${esc(c.local.title)} (${esc(c.local.start)})</label>
      <label class="chk"><input type="radio" name="${esc(c.key)}" value="flash"> Do pendrive: ${esc(c.flash.title)} (${esc(c.flash.start)})</label></div>`).join('');
    modal(`<h3>🎵 O pendrive tem coisas que este computador não tem</h3>
      <p>Provavelmente foram colocadas em outro computador. Se o pendrive for atualizado sem trazer, elas <b>se perdem</b>.</p>
      ${adds || studs ? `<ul class="mlist">${adds}${studs}</ul>` : ''}
      ${confs ? `<p style="margin-bottom:4px"><b>Diferenças: escolha qual fica</b></p>${confs}` : ''}
      <p class="wiz-small">Nada deste computador é apagado. A lista de antes fica guardada em “backups”.</p>
      <div class="btn-row"><button class="btn" id="bfCancel">Cancelar</button><button class="btn" id="bfNo">Não trazer</button>
        <button class="btn primary" id="bfYes">Trazer para cá e continuar</button></div>`);
    $('#modalBox').classList.add('wide');
    $('#bfCancel').addEventListener('click', () => { closeModal(); resolve(false); });
    $('#bfNo').addEventListener('click', () => {
      if (!confirm('Não trazer? O que está só no pendrive (listado acima) vai sumir dele quando ele for atualizado.')) return;
      resolve(true);
    });
    $('#bfYes').addEventListener('click', () => {
      const choices = {};
      for (const c of p.conflicts) {
        const sel = document.querySelector(`input[name="${CSS.escape(c.key)}"]:checked`);
        choices[c.key] = sel ? sel.value : 'local';
      }
      try {
        const n = applyFromDrive(target, flash, p, choices);
        toast(`Trazido do pendrive: ${n.added} música(s)${n.replaced ? `, ${n.replaced} trocada(s)` : ''}${n.students ? `, ${n.students} aluno(s)` : ''}.`, 'ok');
        resolve(true);
      } catch (e) {
        modal(`<h3>Não foi possível trazer</h3><p class="err-txt">${esc(e.message)}</p><div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
        resolve(false);
      }
    });
  });
}

function applyFromDrive(target, flash, p, choices) {
  saveNow();
  const stampNow = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  fs.copyFileSync(DATA_FILE, path.join(BACKUP_DIR, `antes-de-trazer-do-pendrive-${stampNow}.json`));
  const r = mergeLib.apply(D, flash, p, choices);
  for (const [sub, list, to] of [['musicas', r.songs, SONGS_DIR], ['fotos', r.photos, PHOTOS_DIR]]) {
    for (const f of list) {
      const from = path.join(target, 'dados', sub, f);
      if (fs.existsSync(from) && !fs.existsSync(path.join(to, f))) fs.copyFileSync(from, path.join(to, f));
    }
  }
  D.items.splice(0, D.items.length, ...r.data.items.map((i) => newItem(i)));
  D.moments.splice(0, D.moments.length, ...(r.data.moments || D.moments).map((m) => newMoment(m)));
  D.classes.splice(0, D.classes.length, ...r.data.classes);
  scanMissing();
  fixShowPointers();
  saveNow();
  renderClassFilter();
  renderAll();
  return r.counts;
}

async function makeFlash(parentOverride) {
  const parent = (typeof parentOverride === 'string' && parentOverride) || await ipcRenderer.invoke('pick-folder');
  if (!parent) return;
  let info = await ipcRenderer.invoke('flash-info', parent);
  if (!info.ok) { toast(info.error, 'err'); return; }
  if (info.exists) {
    if (!(await bringFromDrive(info.existingDir || info.target))) return;
    info = await ipcRenderer.invoke('flash-info', parent);
    if (!info.ok) { toast(info.error, 'err'); return; }
  }
  const free = info.free + (info.exists ? info.existing : 0);
  if (isFinite(free) && free < info.need + 20e6) {
    modal(`<h3>Espaço insuficiente</h3><p>Precisa de <b>${fmtMB(info.need)}</b>, mas só há <b>${fmtMB(free)}</b> livres em ${esc(parent)}.</p>
      <p>Use um pendrive maior (2 GB ou mais) ou apague outras coisas dele.</p><div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
    return;
  }
  const upd = info.changed; // a cópia do pendrive já existe: só o que mudou vai ser copiado
  modal(`<h3>💾 ${upd ? 'Atualizar pendrive' : 'Criar pendrive'}</h3>
    ${upd
      ? `<p>Esse pendrive já tem o programa. Vai copiar <b>só o que mudou</b>: a lista${upd.files ? ` e ${upd.files} arquivo(s) novo(s) ou trocado(s) (<b>${fmtMB(upd.bytes)}</b>)` : ' (nenhuma música nova)'}.<br>
        <span style="color:var(--muted)">Destino: ${esc(info.target)}</span></p>
        <p style="color:var(--muted)">O pendrive fica igual a este computador (inclusive alunos removidos, quem não vai e a ordem).</p>`
      : `<p>Vai copiar o programa, a lista, as músicas e as fotos (<b>${fmtMB(info.need)}</b>) para:<br><b style="word-break:break-all">${esc(info.target)}</b></p>`}
    ${info.exists && !upd ? '<p style="color:var(--orange)">⚠ Já existe uma cópia nesse pendrive' + (info.existingDir && info.existingDir !== info.target ? ' (de uma versão antiga do programa)' : '') + '. Ela será <b>substituída</b> pela deste computador (que já inclui o que foi trazido do pendrive).</p>' : ''}
    <p style="color:var(--muted)">No outro computador: abra o pendrive e dê dois cliques em <b>▶ COMECE AQUI</b>.</p>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="mFlashOk">${upd ? 'Atualizar pendrive' : 'Criar pendrive'}</button></div>`);
  $('#mFlashOk').addEventListener('click', async () => {
    saveNow();
    modal(`<h3>Copiando para o pendrive…</h3><p>Não tire o pendrive.</p>
      <div class="copy-bar"><div id="mBar"></div></div><p id="mTxt" style="color:var(--muted)">Preparando…</p>`);
    $('#modal').dataset.busy = '1';
    copyProgressCb = (p) => {
      const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      if ($('#mBar')) $('#mBar').style.width = pct + '%';
      if ($('#mTxt')) $('#mTxt').textContent = `${fmtMB(p.done)} de ${fmtMB(p.total)} (${pct}%)`;
    };
    const r = await ipcRenderer.invoke('make-flash', parent);
    copyProgressCb = null;
    delete $('#modal').dataset.busy;
    if (!r.ok) {
      modal(`<h3>Não foi possível criar o pendrive</h3><p class="err-txt">${esc(r.error)}</p><div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
      return;
    }
    modal(`<h3>✅ Pendrive ${r.incremental ? 'atualizado' : 'pronto'}!</h3>
      <p>${r.incremental
        ? `Lista atualizada${r.copied ? ` · ${r.copied} arquivo(s) copiado(s)` : ' · nenhuma música nova'}${r.removed ? ` · ${r.removed} arquivo(s) que não são mais usados foram tirados` : ''}.`
        : `${r.files} arquivos copiados e conferidos.`}</p>
      <p><b>No outro computador:</b></p>
      <ol style="line-height:1.7;margin-top:0"><li>Conecte o pendrive e abra-o.</li><li>Dê dois cliques em <b>▶ COMECE AQUI</b>.</li>
        <li>Se o programa ainda não estiver lá: <b>“Copiar para este computador e abrir”</b>.<br>
          Se já estiver: <b>“🔁 Deixar igual ao computador principal”</b>.</li></ol>
      <p style="color:var(--muted)">Se você mudar algo depois (músicas, ordem), crie o pendrive de novo para levar a versão atualizada.</p>
      <div class="btn-row"><button class="btn" id="mFlashOpen">📂 Abrir o pendrive</button><button class="btn primary" data-close>OK</button></div>`);
    $('#mFlashOpen').addEventListener('click', () => ipcRenderer.invoke('open-path', parent));
  });
}

const APP_VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).version; } catch { return ''; } })();

function themeCardsHtml(cur, withCustom = true) {
  return `<div class="theme-row">${THEMES.filter((t) => withCustom || t.c).map((t) => {
    const c = t.c || [D.settings.themeBg, D.settings.themeAccent];
    return `<button class="theme-card ${cur === t.k ? 'on' : ''}" data-theme="${t.k}" type="button">
      <i style="background:linear-gradient(135deg, ${c[0]} 0 58%, ${c[1]} 58% 100%)"></i><span>${esc(t.name)}</span></button>`;
  }).join('')}</div>`;
}
function bindThemeCards(root, onPick) {
  $$('.theme-card', root).forEach((b) => b.addEventListener('click', () => { b.blur(); onPick(b.dataset.theme); }));
}

// ---------- editor das playlists ----------
let ambSel = null;
function openAmbientEditor(selId) {
  const lists = D.ambient.playlists;
  if (!lists.length) lists.push({ id: 'pl-' + uid(), name: 'Nova playlist', shuffle: true, repeat: true, songs: [] });
  ambSel = selId || (lists.find((p) => p.id === ambSel) ? ambSel : lists[0].id);
  renderAmbEntry();
  const p = lists.find((x) => x.id === ambSel);
  const total = plSeconds(p);
  modal(`<h3>🎶 Música ambiente: playlists</h3>
    <div class="amb-tabs">${lists.map((x) => `<button class="amb-tab ${x.id === p.id ? 'on' : ''}" data-id="${x.id}">${esc(x.name)} <span class="hint">${x.songs.length}</span></button>`).join('')}
      <button class="amb-tab add" id="plNew" title="Criar outra playlist">+ Nova</button></div>
    <div class="grid2" style="margin-top:10px">
      <label class="field">Nome da playlist<input type="text" id="plName" value="${esc(p.name)}"></label>
      <div class="field">Como toca
        <div class="inline" style="gap:14px;margin-top:6px">
          <label class="chk"><input type="checkbox" id="plShuffle" ${p.shuffle ? 'checked' : ''}> Ordem aleatória (sem repetir)</label>
          <label class="chk"><input type="checkbox" id="plRepeat" ${p.repeat ? 'checked' : ''}> Recomeçar quando acabar</label></div></div>
    </div>
    <div class="inline" style="margin:12px 0 6px;justify-content:space-between">
      <span><b>${p.songs.length}</b> música(s) · <b>${fmtDur(total)}</b>${p.songs.length && !p.repeat ? ` · se começar agora, toca até <b>${hhmm(Date.now() + total * 1000)}</b>` : ''}</span>
      <span class="inline" style="gap:6px"><button class="btn small primary" id="plAdd">+ Colocar músicas…</button></span>
    </div>
    <div class="amb-list" id="plList">${p.songs.length ? p.songs.map((s, i) => `
      <div class="amb-row" draggable="true" data-i="${i}">
        <span class="hint" style="width:22px;text-align:right">${i + 1}</span>
        <span class="amb-t"><b>${esc(s.title)}</b>${s.artist ? ' <span class="hint">– ' + esc(s.artist) + '</span>' : ''}${fs.existsSync(path.join(AMB_DIR, s.file)) ? '' : ' <span style="color:var(--orange)">⚠ arquivo sumiu</span>'}</span>
        <span class="hint">${fmtShort(s.duration || 0)}</span>
        <button class="btn small" data-hear="${i}" title="Ouvir 10 segundos">▶</button>
        <button class="btn small" data-up="${i}" ${i ? '' : 'disabled'} title="Subir">▲</button>
        <button class="btn small danger" data-del="${i}" title="Tirar da playlist">✕</button>
        <span class="drag-h">⋮⋮</span>
      </div>`).join('') : '<div class="hint" style="padding:18px;text-align:center">Nenhuma música ainda. Clique em “+ Colocar músicas…” ou arraste arquivos de música para esta janela.</div>'}
    </div>
    <div class="grid2" style="margin-top:12px">
      <label class="field">Volume do ambiente (em relação às músicas da cerimônia): <b id="avLbl">${Math.round(D.ambient.volume * 100)}%</b>
        <input type="range" id="avVol" min="0.1" max="1" step="0.05" value="${D.ambient.volume}"></label>
      <label class="field">Transição entre músicas: <b id="axLbl">${D.ambient.crossfade}s</b>
        <input type="range" id="axFade" min="0" max="10" step="1" value="${D.ambient.crossfade}"></label>
    </div>
    <label class="chk" style="margin-top:6px"><input type="checkbox" id="aCd" ${D.ambient.stopAtCountdown ? 'checked' : ''}> Parar o ambiente sozinho quando a contagem regressiva chegar a zero</label>
    <label class="chk"><input type="checkbox" id="aScreen" ${D.ambient.showOnScreen ? 'checked' : ''}> Mostrar o nome da música pequeno no canto do telão (só na tela de espera)</label>
    <div class="err" id="plErr" style="color:var(--orange)"></div>
    <div class="btn-row"><button class="btn danger" id="plDel" ${lists.length > 1 ? '' : 'disabled'}>Excluir esta playlist</button><span style="flex:1"></span>
      <button class="btn primary" data-close>Pronto</button></div>`);
  $('#modalBox').classList.add('wide');
  const again = () => openAmbientEditor(p.id);
  $$('.amb-tab[data-id]').forEach((b) => b.addEventListener('click', () => openAmbientEditor(b.dataset.id)));
  $('#plNew').addEventListener('click', () => { const n = { id: 'pl-' + uid(), name: 'Nova playlist', shuffle: true, repeat: true, songs: [] }; lists.push(n); save(); openAmbientEditor(n.id); setTimeout(() => $('#plName') && $('#plName').select(), 50); });
  $('#plName').addEventListener('input', (e) => { p.name = e.target.value; save(); $('.amb-tab.on').firstChild.textContent = p.name + ' '; });
  $('#plShuffle').addEventListener('change', (e) => { p.shuffle = e.target.checked; save(); });
  $('#plRepeat').addEventListener('change', (e) => { p.repeat = e.target.checked; save(); again(); });
  $('#plAdd').addEventListener('click', async () => { const files = await ipcRenderer.invoke('pick-files', 'audio'); if (files && files.length) addAmbientSongs(p, files); });
  $('#avVol').addEventListener('input', (e) => { Amb.setVolume(parseFloat(e.target.value)); $('#avLbl').textContent = Math.round(D.ambient.volume * 100) + '%'; save(); });
  $('#axFade').addEventListener('input', (e) => { D.ambient.crossfade = parseInt(e.target.value, 10); $('#axLbl').textContent = D.ambient.crossfade + 's'; save(); });
  $('#aCd').addEventListener('change', (e) => { D.ambient.stopAtCountdown = e.target.checked; save(); });
  $('#aScreen').addEventListener('change', (e) => { D.ambient.showOnScreen = e.target.checked; save(); pushProjector(); });
  $('#plDel').addEventListener('click', () => {
    if (!confirm(`Excluir a playlist “${p.name}”? As músicas dela saem da lista.`)) return;
    lists.splice(lists.indexOf(p), 1); save(); openAmbientEditor(lists[0].id);
  });
  const list = $('#plList');
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.del) { p.songs.splice(+b.dataset.del, 1); save(); again(); }
    else if (b.dataset.up) { const i = +b.dataset.up; [p.songs[i - 1], p.songs[i]] = [p.songs[i], p.songs[i - 1]]; save(); again(); }
    else if (b.dataset.hear) {
      const s = p.songs[+b.dataset.hear];
      try {
        const buf = await Amb.decode(s);
        Engine.play(buf, { file: '', start: Math.min(30, buf.duration / 3), end: 0, level: s.normGain || 1, source: 'preview', itemId: null, slot: 'amb' }, { fadeIn: 0.3, fadeOutPrev: 0.3 });
        setTimeout(() => { const st = Engine.state(); if (st.active && st.source === 'preview' && st.slot === 'amb') Engine.stop(1); }, 10000);
      } catch { toast('Não deu para tocar esse arquivo.', 'err'); }
    }
  });
  let dragI = null;
  list.addEventListener('dragstart', (e) => { const r = e.target.closest('.amb-row'); if (r) { dragI = +r.dataset.i; e.dataTransfer.effectAllowed = 'move'; } });
  list.addEventListener('dragover', (e) => { if (dragI != null) e.preventDefault(); });
  list.addEventListener('drop', (e) => {
    if (dragI == null) return;
    e.preventDefault(); e.stopPropagation();
    const r = e.target.closest('.amb-row');
    const to = r ? +r.dataset.i : p.songs.length - 1;
    const [m] = p.songs.splice(dragI, 1); p.songs.splice(to, 0, m); dragI = null; save(); again();
  });
}
async function addAmbientSongs(p, files) {
  const ok = files.filter((f) => AUDIO_EXT.includes(extOf(f)));
  if (!ok.length) { toast('Escolha arquivos de música (MP3, M4A…).', 'err'); return; }
  modal(`<h3>Colocando músicas…</h3><p id="aaTxt">0 de ${ok.length}</p><div class="copy-bar"><div id="aaBar"></div></div>
    <p class="hint">O programa mede o volume de cada uma para ficarem todas parecidas.</p>`);
  $('#modal').dataset.busy = '1';
  const fails = [];
  for (let i = 0; i < ok.length; i++) {
    const f = ok[i];
    try {
      const name = 'amb-' + Date.now().toString(36) + i + '.' + extOf(f);
      await fsp.copyFile(f, path.join(AMB_DIR, name));
      const song = { id: 's-' + uid(), file: name, origName: path.basename(f), title: cleanTitle(path.basename(f, path.extname(f))), artist: '', duration: 0, normGain: 1 };
      try {
        const buf = await Amb.decode(song);
        song.duration = buf.duration;
        song.normGain = computeNormGain(buf, Math.min(30, buf.duration / 4));
      } catch { fs.unlinkSync(path.join(AMB_DIR, name)); throw new Error('arquivo inválido'); }
      const m = song.title.match(/^(.+?)\s+-\s+(.+)$/);
      if (m) { song.artist = m[1]; song.title = m[2]; }
      p.songs.push(song);
    } catch { fails.push(path.basename(f)); }
    if ($('#aaTxt')) { $('#aaTxt').textContent = `${i + 1} de ${ok.length}`; $('#aaBar').style.width = Math.round(((i + 1) / ok.length) * 100) + '%'; }
  }
  save();
  delete $('#modal').dataset.busy;
  openAmbientEditor(p.id);
  if (fails.length) toast('Não deu para usar: ' + fails.join(', '), 'err');
  else toast(`${ok.length} música(s) na playlist “${p.name}”.`, 'ok');
}
// arrastar músicas para a janela das playlists
document.addEventListener('drop', (e) => {
  if (!$('#plList') || $('#modal').classList.contains('hidden')) return;
  const files = [...(e.dataTransfer.files || [])].map((f) => webUtils.getPathForFile(f)).filter(Boolean);
  if (!files.length) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const p = D.ambient.playlists.find((x) => x.id === ambSel);
  if (p) addAmbientSongs(p, files);
}, true);
$('#btnAmbEdit').addEventListener('click', () => openAmbientEditor());
function renderAmbEntry() {
  const n = D.ambient.playlists.reduce((a, p) => a + p.songs.length, 0);
  $('#btnAmbEdit').innerHTML = `🎶 <b>Música ambiente</b> <span class="hint">· ${D.ambient.playlists.length} playlist(s), ${n} música(s)</span>`;
}

// ---------- vídeos ----------
function checkVideo(p) { // confere se o Windows consegue mostrar este vídeo (imagem, não só som)
  return new Promise((resolve) => {
    const v = document.createElement('video');
    let done = false;
    const end = (r) => { if (done) return; done = true; v.removeAttribute('src'); v.load(); resolve(r); };
    v.muted = true; v.preload = 'metadata';
    v.addEventListener('loadedmetadata', () => end(v.videoWidth > 0 ? { ok: true, duration: v.duration } : { ok: false, why: 'só tem som, sem imagem que o Windows consiga mostrar' }));
    v.addEventListener('error', () => end({ ok: false, why: 'formato que o Windows não consegue abrir' }));
    setTimeout(() => end({ ok: false, why: 'demorou demais para abrir' }), 12000);
    v.src = pathToFileURL(p).href;
  });
}
async function importVideo(p, label) {
  if (!VIDEO_EXT.includes(extOf(p))) { toast('Use um vídeo MP4.', 'err'); return null; }
  toast('Conferindo o vídeo…');
  const r = await checkVideo(p);
  if (!r.ok) {
    modal(`<h3>⚠ Este vídeo não vai funcionar</h3><p><b>${esc(path.basename(p))}</b>: ${esc(r.why)}.</p>
      <p>Vídeos de celular (principalmente iPhone, .MOV) às vezes usam um formato que o Windows não abre. Converta para <b>MP4 (H.264)</b>
      — por exemplo, abrindo no aplicativo “Clipchamp” do Windows e exportando — e tente de novo.</p>
      <div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
    return null;
  }
  const name = slug(label || 'video') + '-' + Date.now().toString(36) + '.' + extOf(p);
  await fsp.copyFile(p, path.join(VIDEOS_DIR, name));
  return name;
}

// ---------- fotos e vídeos de todos de uma vez, pelo nome do arquivo ----------
function matchByName(files) {
  const people = D.items;
  const keyOf = (s) => plainName(s).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const res = [];
  for (const f of files) {
    const base = keyOf(path.basename(f, path.extname(f)).replace(/[_.\-]+/g, ' ').replace(/\d+/g, ' '));
    const toks = base.split(' ').filter((t) => t.length >= 2);
    let hits = people.filter((it) => keyOf(it.name) === base || keyOf(it.fullName) === base);
    if (!hits.length && toks.length >= 2) {
      hits = people.filter((it) => {
        const nt = new Set(keyOf(it.name + ' ' + (it.fullName || '')).split(' '));
        return toks.every((t) => nt.has(t));
      });
    }
    const isVid = VIDEO_EXT.includes(extOf(f));
    res.push({ file: f, kind: isVid ? 'video' : 'photo', item: hits.length === 1 ? hits[0] : null, why: hits.length > 1 ? 'mais de um aluno com esse nome' : (hits.length ? '' : 'nenhum aluno com esse nome') });
  }
  return res;
}
async function bulkMedia() {
  const files = await ipcRenderer.invoke('pick-files', 'media');
  if (!files || !files.length) return;
  const res = matchByName(files.filter((f) => IMG_EXT.includes(extOf(f)) || VIDEO_EXT.includes(extOf(f))));
  const ok = res.filter((r) => r.item);
  const bad = res.filter((r) => !r.item);
  modal(`<h3>📁 Fotos e vídeos pelo nome do arquivo</h3>
    <p style="margin-top:0">Encontrei o aluno de <b>${ok.length}</b> de ${res.length} arquivo(s).
    ${bad.length ? 'Os outros ficam de fora (dá para colocar à mão depois).' : ''}</p>
    <div class="bulk-list">
      ${ok.map((r) => `<div>✅ ${r.kind === 'video' ? '🎬' : '🖼'} <b>${esc(r.item.name)}</b> <span class="hint">← ${esc(path.basename(r.file))}${r.item[r.kind] ? ' (substitui o atual)' : ''}</span></div>`).join('')}
      ${bad.map((r) => `<div>⚠ <span class="hint">${esc(path.basename(r.file))}: ${esc(r.why)}</span></div>`).join('')}
    </div>
    <p class="hint">Dica: dê aos arquivos o nome do aluno, por exemplo “Maria Exemplo da Silva.jpg”.</p>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button>${ok.length ? `<button class="btn primary" id="bkGo">Colocar ${ok.length}</button>` : ''}</div>`);
  if (!ok.length) return;
  $('#bkGo').addEventListener('click', async () => {
    $('#bkGo').disabled = true;
    let n = 0; const fails = [];
    for (const r of ok) {
      if (r.kind === 'video') {
        const name = await importVideo(r.file, r.item.name);
        if (name) { r.item.video = name; n++; } else fails.push(path.basename(r.file));
      } else {
        const name = slug(r.item.name) + '-' + Date.now().toString(36) + n + '.' + extOf(r.file);
        await fsp.copyFile(r.file, path.join(PHOTOS_DIR, name));
        r.item.photo = name; n++;
      }
    }
    save();
    closeModal();
    renderAll();
    pushProjector();
    toast(`${n} colocado(s).${fails.length ? ' Não funcionaram: ' + fails.join(', ') : ''}`, fails.length ? 'err' : 'ok');
  });
}

// ---------- pendrive para OUTRA escola (só o programa) ----------
async function makeSchoolFlash() {
  modal(`<h3>🏫 Pendrive para outra escola</h3>
    <p>Vai copiar <b>só o programa</b>, sem os alunos, as músicas e as fotos desta formatura.</p>
    <p>Na outra escola: abrir o pendrive → <b>▶ COMECE AQUI</b>. Na primeira vez, o programa pergunta o <b>nome da escola, o ano e as cores</b> do telão.</p>
    <p class="wiz-small">O crédito “${esc(CREDIT)}” continua no programa.</p>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><button class="btn primary" id="mSchOk">Escolher o pendrive…</button></div>`);
  $('#mSchOk').addEventListener('click', async () => {
    const parent = await ipcRenderer.invoke('pick-folder');
    if (!parent) return;
    modal(`<h3>Copiando o programa…</h3><p>Não tire o pendrive.</p>
      <div class="copy-bar"><div id="mBar"></div></div><p id="mTxt" style="color:var(--muted)">Preparando…</p>`);
    $('#modal').dataset.busy = '1';
    copyProgressCb = (p) => {
      const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      if ($('#mBar')) $('#mBar').style.width = pct + '%';
      if ($('#mTxt')) $('#mTxt').textContent = `${fmtMB(p.done)} de ${fmtMB(p.total)} (${pct}%)`;
    };
    const r = await ipcRenderer.invoke('make-school-flash', parent);
    copyProgressCb = null;
    delete $('#modal').dataset.busy;
    if (!r.ok) {
      modal(`<h3>Não foi possível criar o pendrive</h3><p class="err-txt">${esc(r.error)}</p><div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
      return;
    }
    modal(`<h3>✅ Pendrive para outra escola pronto!</h3>
      <p>Na outra escola: conecte o pendrive, abra-o e dê dois cliques em <b>▶ COMECE AQUI</b>.</p>
      <p style="color:var(--muted)">O programa vai se chamar só “Formatura” lá, e começa com a lista vazia.</p>
      <div class="btn-row"><button class="btn" id="mSchOpen">📂 Abrir o pendrive</button><button class="btn primary" data-close>OK</button></div>`);
    $('#mSchOpen').addEventListener('click', () => ipcRenderer.invoke('open-path', parent));
  });
}

// ---------- boas-vindas: primeira vez numa escola nova ----------
function openWelcome() {
  let theme = D.settings.theme || 'noite';
  modal(`<h3>🎓 Bem-vindo!</h3>
    <p style="margin-top:0">Vamos preparar o programa para a sua escola. Tudo pode ser mudado depois em <b>Configurações</b>.</p>
    <label class="field">Nome da escola<input type="text" id="wSchool" placeholder="Ex.: EEB Maria da Silva"></label>
    <label class="field" style="margin-top:8px">Título no telão<input type="text" id="wTitle" value="${esc(D.event.title)}"></label>
    <p style="margin:12px 0 6px"><b>Cores do telão</b></p>
    <div id="wThemes">${themeCardsHtml(theme, false)}</div>
    <p class="wiz-small">Logo da escola e fotos para o telão: em Configurações → Telão.</p>
    <div class="err" id="wErr" style="color:var(--orange)"></div>
    <div class="btn-row"><button class="btn primary" id="wGo" style="font-size:17px;padding:10px 22px">Começar</button></div>
    <p class="wiz-small" style="text-align:right;margin-bottom:0">${esc(CREDIT)}</p>`);
  $('#modalBox').classList.add('wide');
  $('#modal').dataset.busy = '1';
  const pick = (k) => { theme = k; $$('#wThemes .theme-card').forEach((b) => b.classList.toggle('on', b.dataset.theme === k)); };
  bindThemeCards($('#wThemes'), pick);
  $('#wSchool').focus();
  $('#wGo').addEventListener('click', () => {
    const school = $('#wSchool').value.trim();
    if (!school) { $('#wErr').textContent = 'Escreva o nome da escola.'; $('#wSchool').focus(); return; }
    D.event.subtitle = school;
    D.event.title = $('#wTitle').value.trim() || D.event.title;
    D.settings.theme = theme;
    D.settings.schoolId = 'escola-' + uid();
    D.settings.setupHost = os.hostname();
    delete D.newSchool;
    saveNow();
    delete $('#modal').dataset.busy;
    closeModal();
    setTab('prep');
    renderAll();
    pushProjector();
    toast('Pronto! Agora coloque os formandos: “📋 Colar lista de alunos”.', 'ok');
  });
}

// ====================================================================
// Assistente de preparação (abre sozinho num computador novo)
// ====================================================================
const WIZ_STEPS = ['Som', 'Telão', 'Lista', 'Pronto'];
let wizStep = 0;
let wizAuto = false;

function openWizard(auto) {
  D.settings.setupHost = os.hostname();
  save();
  wizStep = 0;
  wizAuto = !!auto;
  renderWizard();
}

function testTone() {
  if (showIsLive()) { toast('Tem música da cerimônia tocando. Pare antes de testar.', 'err'); return; }
  const ctx = Engine.ctx;
  const sr = ctx.sampleRate;
  const dur = 2.4;
  const buf = ctx.createBuffer(2, Math.floor(sr * dur), sr);
  const notes = [[523.25, 0], [659.25, 0.3], [783.99, 0.6], [1046.5, 0.9]];
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (const [f, t0] of notes) {
      const s0 = Math.floor(t0 * sr);
      for (let i = s0; i < d.length; i++) {
        const t = (i - s0) / sr;
        d[i] += 0.22 * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 2.2) * Math.min(1, t * 200);
      }
    }
  }
  Engine.play(buf, { file: '__teste', start: 0, end: 0, level: 0.8, source: 'test' }, { fadeIn: 0, fadeOutPrev: 0.2 });
  setTimeout(() => { const st = Engine.state(); if (st.active && st.source === 'test') Engine.stop(0.2); }, (dur - 0.15) * 1000);
}

async function fillSinkSelect(sel) {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default');
    devs.forEach((d, i) => {
      const o = document.createElement('option');
      o.value = d.deviceId;
      o.textContent = d.label || 'Saída de som ' + (i + 1);
      sel.appendChild(o);
    });
    sel.value = devs.some((d) => d.deviceId === D.settings.sinkId) ? D.settings.sinkId : '';
  } catch {}
  sel.addEventListener('change', async (e) => {
    D.settings.sinkId = e.target.value;
    save();
    try { await Engine.setSink(D.settings.sinkId); toast('Saída de som alterada.', 'ok'); }
    catch { toast('Não foi possível usar essa saída de som.', 'err'); }
  });
}

function resetPhaseProgress(ph) {
  const s = D.show[ph];
  const st = Engine.state();
  if (st.active && st.source === 'show' && st.slot === ph) stopShow();
  s.played = [];
  s.nowId = null;
  const i = nextPlayableIdx(-1);
  s.nextId = i >= 0 ? D.items[i].id : null;
  if (ph === D.show.phase) undoStack.length = 0;
  save();
  preloadNext();
  renderAll();
}

// "Zerar ensaio": volta tudo para o começo de uma vez (as duas partes, momento, telão, ambiente)
function progressSummary() {
  const total = D.items.filter((i) => !i.absent).length;
  return SLOTS.map((ph) => `${PHASE_NAME[ph]} ${D.show[ph].played.length} de ${total}`).join(' · ');
}
const hasProgress = () => SLOTS.some((ph) => D.show[ph].played.length > 0 || D.show[ph].nowId);
function resetAll() {
  stopShow();
  if (Amb.state().playing || Amb.state().resumeAt) Amb.stop(1);
  undoStack.length = 0;
  for (const ph of SLOTS) {
    const s = D.show[ph];
    s.played = []; s.nowId = null;
    const i = nextPlayableIdx(-1);
    s.nextId = i >= 0 ? D.items[i].id : null;
  }
  D.show.phase = 'entrada';
  momentNow = null; countdownEnd = null; projectorFinale = false; projectorRoster = false; projectorIdle = true;
  if (ducked) setDuck(false);
  save(); preloadNext(); pushProjector(); renderAll();
}
function askReset() {
  const ph = D.show.phase;
  modal(`<h3>↺ Zerar o ensaio?</h3>
    <p style="margin-top:0">Agora: <b>${esc(progressSummary())}</b></p>
    <p>“Zerar tudo” desmarca todos os chamados nas duas partes, volta para a <b>Entrada</b> no primeiro aluno,
      para a música e deixa o telão na tela de espera. Nenhuma música ou configuração é apagada.</p>
    <div class="btn-row"><button class="btn" data-close>Cancelar</button><span style="flex:1"></span>
      <button class="btn" id="rsPhase" title="Zera só “${esc(PHASE_NAME[ph])}”">Só esta parte</button>
      <button class="btn primary" id="rsAll">↺ Zerar tudo</button></div>`);
  $('#rsAll').addEventListener('click', () => { closeModal(); resetAll(); toast('Tudo zerado: começa na Entrada, primeiro aluno.', 'ok'); });
  $('#rsPhase').addEventListener('click', () => { closeModal(); resetPhaseProgress(ph); toast(`“${PHASE_NAME[ph]}” voltou para o primeiro aluno.`, 'ok'); });
  $('#rsAll').focus();
}

function startedPhasesHtml(withButtons) {
  return SLOTS.filter((ph) => D.show[ph].played.length > 0).map((ph) =>
    `<div class="check-line">⚠️ <b>${esc(PHASE_NAME[ph])}</b> já tem <b>${D.show[ph].played.length}</b> aluno(s) marcados como chamados (de um ensaio?).
      A cerimônia vai continuar de onde parou.
      ${withButtons ? `<div class="wiz-row" style="margin:6px 0"><button class="btn small" data-reset-phase="${ph}">↺ Recomeçar ${esc(PHASE_NAME[ph])} do zero</button></div>` : ''}</div>`).join('');
}

function wizListHtml() {
  scanMissing();
  const people = D.items.filter((i) => !i.absent);
  const absent = D.items.length - people.length;
  const blocks = SLOTS.map((ph) => {
    const bad = people.filter((i) => status(i, ph).k !== 'ok');
    const names = bad.slice(0, 6).map((i) => esc(i.name)).join(', ') + (bad.length > 6 ? ` e mais ${bad.length - 6}` : '');
    return `<div class="check-line">${bad.length ? '⚠️' : '✅'} <b>${SLOT_ICON[ph]} ${esc(PHASE_NAME[ph])}:</b> ${people.length - bad.length} de ${people.length} prontos
      ${bad.length ? `<div class="wiz-small">Falta: ${names}</div>` : ''}</div>`;
  }).join('');
  return blocks
    + (missingFiles.size ? `<div class="check-line">❌ <b>${missingFiles.size} arquivo(s) de música não encontrados</b> neste computador. A cópia pode ter ficado incompleta.</div>` : '<div class="check-line">✅ Todos os arquivos de música estão aqui</div>')
    + (absent ? `<div class="check-line wiz-small">ℹ️ ${absent} aluno(s) marcados como “não vai participar” (serão pulados).</div>` : '')
    + startedPhasesHtml(true);
}

function renderWizard() {
  const dots = WIZ_STEPS.map((n, i) => `<span class="wiz-dot ${i === wizStep ? 'on' : ''} ${i < wizStep ? 'done' : ''}">${i < wizStep ? '✓' : i + 1} ${n}</span>`).join('');
  let body = '';
  if (wizStep === 0) {
    body = `<h3>🔊 Som</h3>
      <label class="field">Por onde sai o som? (escolha a caixa de som)<select id="wSink"><option value="">Padrão do Windows</option></select></label>
      <div class="wiz-row"><button class="btn primary" id="wTest">▶ Tocar som de teste</button>
        <label class="vol">Volume geral <input type="range" id="wVol" min="0" max="1" step="0.01" value="${D.settings.master}"><span id="wVolLbl">${Math.round(D.settings.master * 100)}%</span></label></div>
      <p class="wiz-small">Não ouviu? Confira se a caixa de som está <b>ligada</b> e escolhida acima, e o <b>volume do Windows</b> (ícone 🔊 perto do relógio).</p>`;
  } else if (wizStep === 1) {
    body = `<h3>📽 Telão</h3><div id="wDisp">Verificando as telas…</div>`;
  } else if (wizStep === 2) {
    body = `<h3>📋 Lista e músicas</h3>${wizListHtml()}
      <div class="wiz-row"><button class="btn" id="wFix">Ir para a Preparação para completar</button></div>`;
  } else {
    body = `<h3>✅ Quase pronto</h3>
      <p>Antes de começar, confira:</p>
      <label class="chk wiz-chk"><input type="checkbox"> 🔌 Notebook ligado na <b>tomada</b></label>
      <label class="chk wiz-chk"><input type="checkbox"> 🔕 <b>“Não perturbe”</b> do Windows ligado (clique no relógio → sininho), para nenhum aviso apitar nas caixas</label>
      <label class="chk wiz-chk"><input type="checkbox"> 🔊 <b>Volume do Windows</b> alto (o ajuste fino é no programa)</label>
      <label class="chk wiz-chk"><input type="checkbox"> 🎬 Ensaio rápido com 2 ou 3 alunos (tela da Cerimônia → Modo ensaio)</label>
      <p class="wiz-small">Na hora da cerimônia, use o <b>🔒 modo cerimônia</b>: tela cheia, só os controles, e o <b>Ctrl+Z</b> desfaz um “chamar” sem querer.</p>`;
  }
  const hello = wizAuto && wizStep === 0
    ? '<p class="wiz-hello">👋 Programa aberto num <b>computador diferente</b>. Vamos conferir tudo em 4 passos rápidos.</p>' : '';
  const left = wizStep > 0 ? '<button class="btn" id="wBack">◀ Voltar</button>' : '<button class="btn" data-close>Pular</button>';
  const right = wizStep < WIZ_STEPS.length - 1
    ? '<button class="btn primary" id="wNext">Próximo ▶</button>'
    : '<button class="btn" data-close>Concluir</button><button class="btn primary" id="wLock">🔒 Ir para a cerimônia</button>';
  modal(`<div class="wiz">${hello}<div class="wiz-dots">${dots}</div>${body}<div class="btn-row">${left}<span style="flex:1"></span>${right}</div></div>`);
  $('#modalBox').classList.add('wide');

  if ($('#wBack')) $('#wBack').addEventListener('click', () => { wizStep--; renderWizard(); });
  if ($('#wNext')) $('#wNext').addEventListener('click', () => { wizStep++; renderWizard(); });
  if ($('#wLock')) $('#wLock').addEventListener('click', () => { closeModal(); setTab('show'); askLock(); });
  if (wizStep === 0) {
    fillSinkSelect($('#wSink'));
    $('#wTest').addEventListener('click', testTone);
    $('#wVol').addEventListener('input', (e) => {
      D.settings.master = parseFloat(e.target.value);
      Engine.setMaster(D.settings.master);
      $('#wVolLbl').textContent = Math.round(D.settings.master * 100) + '%';
      save();
    });
  }
  if (wizStep === 1) wizDisplays();
  if (wizStep === 2) $$('[data-reset-phase]').forEach((b) => b.addEventListener('click', () => { resetPhaseProgress(b.dataset.resetPhase); renderWizard(); toast('Pronto: vai começar do primeiro aluno.', 'ok'); }));
  if (wizStep === 2) $('#wFix').addEventListener('click', () => { closeModal(); setTab('prep'); $('#statusFilter').value = 'pending'; renderPrepList(); });
}

async function wizDisplays() {
  const n = await ipcRenderer.invoke('display-count');
  const el = $('#wDisp');
  if (!el) return;
  if (n > 1) {
    el.innerHTML = `<div class="check-line">✅ <b>${n} telas conectadas.</b></div>
      <div class="wiz-row"><button class="btn primary" id="wProj">${projectorOpen ? 'Fechar telão' : 'Abrir telão'}</button>
        <button class="btn" id="wProjMove" ${projectorOpen ? '' : 'disabled'}>Mover para a outra tela</button></div>
      <p class="wiz-small">Olhe para o projetor/TV: deve aparecer o título da formatura em tela cheia. Se apareceu no notebook, clique em “Mover para a outra tela”.</p>`;
    $('#wProj').addEventListener('click', () => { $('#btnProjector').click(); setTimeout(wizDisplays, 400); });
    $('#wProjMove').addEventListener('click', () => ipcRenderer.send('projector-next-display'));
  } else {
    el.innerHTML = `<div class="check-line">⚠️ <b>Só 1 tela encontrada.</b></div>
      <p>Ligue o projetor/TV no cabo, aperte <b>tecla Windows + P</b> e escolha <b>“Estender”</b>. Depois clique em “Verificar de novo”.</p>
      <div class="wiz-row"><button class="btn primary" id="wRecheck">🔄 Verificar de novo</button></div>
      <p class="wiz-small">Sem telão hoje? Pode pular este passo: a música funciona do mesmo jeito.</p>`;
    $('#wRecheck').addEventListener('click', () => { el.textContent = 'Verificando…'; setTimeout(wizDisplays, 300); });
  }
}

// ====================================================================
// Modal simples
// ====================================================================
function modal(html) {
  $('#modalBox').classList.remove('wide');
  $('#modalBox').innerHTML = html;
  $('#modal').classList.remove('hidden');
  $$('[data-close]', $('#modalBox')).forEach((b) => b.addEventListener('click', closeModal));
}
function closeModal() { $('#modal').classList.add('hidden'); }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal' && !$('#modal').dataset.busy) closeModal(); });

// ====================================================================
// Teclado
// ====================================================================
function typing(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' && !['checkbox', 'range', 'button'].includes(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
}
document.addEventListener('keydown', (e) => {
  if (!$('#modal').classList.contains('hidden')) { if (e.key === 'Escape' && !$('#modal').dataset.busy) closeModal(); return; }
  if (e.ctrlKey && ['1', '2', '3'].includes(e.key)) { setTab(['prep', 'show', 'settings'][+e.key - 1]); e.preventDefault(); return; }
  if (typing(e)) { if (e.key === 'Escape') e.target.blur(); return; }
  const k = e.key;
  if (currentTab === 'show') {
    if (e.ctrlKey && (k === 'z' || k === 'Z')) { e.preventDefault(); if (!e.repeat) undoLast(); return; }
    if (k === '/' || (e.ctrlKey && (k === 'f' || k === 'F'))) { e.preventDefault(); $('#findStudent').focus(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (k === ' ' || k === 'Enter' || k === 'PageDown') { e.preventDefault(); if (!e.repeat) go(); }
    else if (k === 'PageUp') { e.preventDefault(); if (!e.repeat) undoLast(); }
    else if (k === 'm' || k === 'M' || k === 'b' || k === 'B' || k === '.') { if (!e.repeat) setDuck(!ducked); }
    else if (k === 'F5') { e.preventDefault(); }
    else if (k === 'ArrowRight' || k === 'ArrowDown') { e.preventDefault(); moveNext(1); }
    else if (k === 'ArrowLeft' || k === 'ArrowUp') { e.preventDefault(); moveNext(-1); }
    else if (k === 'p' || k === 'P') togglePause();
    else if (k === 'r' || k === 'R') repeatCurrent();
    else if (k === 'Escape') {
      // com passador de slides: o botão "apresentar" manda Esc; então pede Esc duas vezes
      if (D.settings.clicker && Date.now() - (window.__lastEsc || 0) > 1500) { window.__lastEsc = Date.now(); toast('Aperte Esc de novo para parar a música.'); return; }
      stopShow(true);
    }
  } else if (currentTab === 'prep') {
    if (k === ' ') { e.preventDefault(); if (!e.repeat) togglePreview(); }
    else if (k === 'i' || k === 'I') markStart();
    else if (k === 'f' || k === 'F') markEnd();
    else if (k === 'c' || k === 'C') tryLikeCeremony();
    else if (k === 'e' || k === 'E') selectSlot('entrada');
    else if (k === 'd' || k === 'D') selectSlot('diploma');
    else if (k === 'Escape') stopPreview();
    else if (k === 'ArrowLeft' || k === 'ArrowRight') {
      e.preventDefault();
      stepCursor((k === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1 : 0.1));
    }
    else if (e.altKey && (k === 'ArrowDown' || k === 'ArrowUp')) { e.preventDefault(); moveSel(k === 'ArrowDown' ? 1 : -1); }
    else if (e.altKey && k === 'Home') { e.preventDefault(); moveSelTo(0); }
    else if (e.altKey && k === 'End') { e.preventDefault(); moveSelTo(D.items.length - 1); }
    else if (k === 'ArrowDown' || k === 'ArrowUp') {
      e.preventDefault();
      const vis = $$('#prepList .row').map((li) => li.dataset.id);
      const i = vis.indexOf(selId);
      const j = clamp(i + (k === 'ArrowDown' ? 1 : -1), 0, vis.length - 1);
      if (vis[j]) selectItem(vis[j]);
    }
  }
});
document.addEventListener('keyup', (e) => { if (e.key === ' ' && !typing(e)) e.preventDefault(); });

// ====================================================================
// Laço de atualização (relógio, cursor, parada automática, ensaio)
// ====================================================================
let cdLastSec = -1;
let cdStopHandled = null;
setInterval(() => {
  const st = Engine.state();
  if (countdownEnd && Date.now() >= countdownEnd && cdStopHandled !== countdownEnd) {
    cdStopHandled = countdownEnd;
    if (D.ambient.stopAtCountdown && Amb.state().playing) Amb.hold(5); // a cerimônia começa em silêncio
  }
  if (currentTab === 'show' && Amb.state().playing && $('.amb-prog i')) {
    const a = Amb.state();
    $('.amb-prog i').style.width = (a.duration ? Math.min(100, (a.pos / a.duration) * 100) : 0) + '%';
  }
  if (countdownEnd && currentTab === 'show') {
    const sec = Math.ceil((countdownEnd - Date.now()) / 1000);
    if (sec !== cdLastSec) { cdLastSec = sec; $('#btnCountdown').textContent = '⏳ ' + fmtClock(countdownEnd - Date.now()) + ' · parar'; }
  }
  if (currentTab === 'prep' && $('#eWave') && previewIsHere(st)) drawWave();
  if (st.active && st.source === 'show') {
    if (currentTab === 'show') updateShowClock();
    const max = rehearsal ? D.settings.rehearsalSeconds : D.settings.maxSeconds;
    if (max > 0 && st.playing && st.elapsed >= max && !autoStopped) {
      autoStopped = true;
      if (rehearsal && SH().nextId) go();
      else stopShow();
    }
  }
}, 100);

window.addEventListener('resize', () => drawWave());

// ====================================================================
// Inicialização
// ====================================================================
function renderAll() {
  if (projectorRoster) pushProjector(); // a tela "Formandos" acompanha faltas e nomes
  renderMomentList();
  renderAmbEntry();
  renderTop();
  if (currentTab === 'prep') { renderPrepList(); renderEditor(); }
  if (currentTab === 'show') renderShow();
  if (currentTab === 'settings') renderSettings();
}

scanMissing();
fixShowPointers();
Engine.setMaster(D.settings.master);
if (D.settings.sinkId) Engine.setSink(D.settings.sinkId).catch(() => {});
renderClassFilter();
if (D.show.locked) {
  // o programa foi fechado/reaberto no meio da cerimônia: volta direto para ela, travado
  applyLock(true);
  setTimeout(() => toast('Modo cerimônia retomado de onde parou.', 'ok'), 300);
} else {
  renderAll();
}
Layout.apply();
pushProjector();
preloadNext();
saveNow();
if (D.newSchool) setTimeout(openWelcome, 600);
else if (!D.settings.setupHost) { D.settings.setupHost = os.hostname(); save(); }
else if (D.settings.setupHost !== os.hostname() && !D.show.locked && !loadWarning) setTimeout(() => openWizard(true), 700);
if (loadWarning) modal(`<h3>Atenção</h3><p>${esc(loadWarning)}</p><div class="btn-row"><button class="btn primary" data-close>OK</button></div>`);
if (missingFiles.size) toast(`${missingFiles.size} arquivo(s) de música não foram encontrados. Veja as bolinhas vermelhas.`, 'err');

// para testes automatizados
window.__app = {
  D, Engine, importSong, importPhoto, go, stopShow, setTab, selectItem, selectSlot, setPhase, byId, status,
  markStart, setStart, playItem, togglePause, moveNext, cleanTitle, undoLast, requestPhase, applyLock, undoStack, openWizard, makeFlash, bringFromDrive, openWelcome, makeSchoolFlash, pushProjector, Amb, askAmbient, openAmbientEditor, addAmbientSongs, startAmbient, setDuck, ducked: () => ducked, countdown: () => countdownEnd, askCountdown, matchByName, bulkMedia, importVideo, checkVideo, slideUrls, finale: () => projectorFinale, lastPayload: () => lastProjectorPayload, moveMomentTo, playMoment, askMoment, askNewMoment, momentNow: () => momentNow, resetPhaseProgress, Layout, onScreenOk, opMedia, resetAll, askReset, progressSummary, parseNames, openPasteList, openNewYear, archiveCurrent, readArchives, askRestore,
};
