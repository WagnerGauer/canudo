// Canudo – música e telão para formaturas
// Copyright (C) 2026 Wagner Gauer
// Software livre: GPL-3.0 com termo adicional (seção 7b) que exige manter o crédito
// "Programa criado por Wagner Gauer" visível. Veja LICENSE e TERMO-ADICIONAL.md.
'use strict';
// Compara a lista deste computador com a do pendrive e traz só o que é novo.
// Nunca apaga nada deste computador; quando os dois lados têm músicas diferentes,
// quem decide é a pessoa (padrão: manter a deste computador).

const SLOTS = ['entrada', 'diploma'];

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const has = (sl) => !!(sl && (sl.file || (sl.songTitle && sl.songTitle.trim())));
const clone = (o) => JSON.parse(JSON.stringify(o));

function label(sl) {
  if (!has(sl)) return null;
  const m = Math.floor((sl.start || 0) / 60);
  const s = Math.floor((sl.start || 0) % 60);
  return {
    title: [sl.songTitle, sl.songArtist].filter(Boolean).join(' – ') || sl.origName || sl.file || '(sem nome)',
    start: sl.startSet ? `${m}:${String(s).padStart(2, '0')}` : 'início não marcado',
    hasFile: !!sl.file,
  };
}

// alunos (duas músicas cada) e momentos da turma toda (uma música cada)
const COLLS = { items: SLOTS, moments: ['moment'] };

function findLocal(local, fi, coll = 'items') {
  const arr = local[coll] || [];
  return arr.find((x) => x.id === fi.id)
    || arr.find((x) => norm(x.name) === norm(fi.name) && x.classId === fi.classId)
    || arr.find((x) => norm(x.name) === norm(fi.name));
}

const sameTiming = (a, b) => Math.abs((a.start || 0) - (b.start || 0)) < 0.05
  && Math.abs((a.end || 0) - (b.end || 0)) < 0.05 && (a.volumeDb || 0) === (b.volumeDb || 0) && !!a.startSet === !!b.startSet;

/** Retorna o plano: o que vai ser adicionado e onde há conflito. */
function plan(local, flash) {
  const adds = [];
  const conflicts = [];
  const newStudents = [];
  let same = 0;
  for (const coll of Object.keys(COLLS)) for (const fi of flash[coll] || []) {
    const slots = COLLS[coll];
    const li = findLocal(local, fi, coll);
    if (!li) {
      const n = slots.filter((s) => has(fi.songs && fi.songs[s])).length;
      if (coll === 'moments' && !n) continue; // momento vazio: nada a trazer
      newStudents.push({ coll, flashId: fi.id, name: fi.name, songs: n });
      continue;
    }
    for (const slot of slots) {
      const fs = fi.songs && fi.songs[slot];
      const ls = li.songs && li.songs[slot];
      if (!has(fs)) continue;
      const entry = { coll, key: li.id + ':' + slot, localId: li.id, flashId: fi.id, name: li.name, slot, local: label(ls), flash: label(fs) };
      if (!has(ls) || (!ls.file && fs.file)) { adds.push(entry); continue; }
      if (ls.file && !fs.file) { same++; continue; }
      if (ls.file && fs.file && ls.file === fs.file) {
        if (sameTiming(ls, fs)) same++;
        else conflicts.push(Object.assign(entry, { kind: 'timing' }));
        continue;
      }
      if (!ls.file && !fs.file && norm(ls.songTitle) === norm(fs.songTitle)) { same++; continue; }
      conflicts.push(Object.assign(entry, { kind: 'song' }));
    }
  }
  return { adds, conflicts, newStudents, same };
}

/**
 * Aplica o plano numa cópia da lista local.
 * choices: { [key]: 'flash' | 'local' } para os conflitos (padrão 'local').
 * Retorna { data, songs: [arquivos a copiar], photos: [arquivos a copiar], counts }.
 */
function apply(local, flash, p, choices = {}) {
  const data = clone(local);
  if (!data.moments && flash.moments) data.moments = [];
  const songs = new Set();
  const photos = new Set();
  const byId = (arr, id) => arr.find((x) => x.id === id);
  let added = 0, replaced = 0, students = 0;

  const take = (li, fi, slot) => {
    li.songs[slot] = clone(fi.songs[slot]);
    if (fi.songs[slot].file) songs.add(fi.songs[slot].file);
  };
  const C = (x) => x.coll || 'items';
  for (const a of p.adds) {
    take(byId(data[C(a)], a.localId), byId(flash[C(a)], a.flashId), a.slot);
    added++;
  }
  for (const c of p.conflicts) {
    if (choices[c.key] !== 'flash') continue;
    take(byId(data[C(c)], c.localId), byId(flash[C(c)], c.flashId), c.slot);
    replaced++;
  }
  for (const ns of p.newStudents) {
    if (C(ns) === 'moments') {
      const fm = clone(byId(flash.moments, ns.flashId));
      if (byId(data.moments, fm.id)) fm.id = fm.id + Math.random().toString(36).slice(2, 6);
      if (fm.songs && fm.songs.moment && fm.songs.moment.file) songs.add(fm.songs.moment.file);
      data.moments.push(fm);
      students++;
      continue;
    }
    const fi = clone(byId(flash.items, ns.flashId));
    if (byId(data.items, fi.id)) fi.id = fi.id + Math.random().toString(36).slice(2, 6);
    if (fi.classId && !byId(data.classes, fi.classId)) {
      const fc = byId(flash.classes || [], fi.classId);
      if (fc) data.classes.push(clone(fc));
    }
    for (const s of SLOTS) if (fi.songs && fi.songs[s] && fi.songs[s].file) songs.add(fi.songs[s].file);
    if (fi.photo) photos.add(fi.photo);
    data.items.push(fi);
    students++;
  }
  return { data, songs: [...songs], photos: [...photos], counts: { added, replaced, students } };
}

// ====================================================================
// "Deixar igual ao computador principal": a lista do pendrive substitui a deste
// computador, mas o que é DESTE computador (saída de som, volume geral, progresso da
// cerimônia) continua como está.
// ====================================================================
const LOCAL_SETTINGS = ['sinkId', 'master', 'setupHost', 'clicker', 'previewHidden'];

// Impressão digital só do conteúdo (alunos, momentos, turmas, evento): muda quando alguém mexe
// na lista, mas não quando só a cerimônia anda ou o som muda.
function fingerprint(d) {
  if (!d) return null;
  const crypto = require('crypto');
  const body = JSON.stringify({ e: d.event || null, c: d.classes || [], i: d.items || [], m: d.moments || [] });
  return crypto.createHash('sha1').update(body).digest('hex');
}

function mirror(local, flash) {
  const data = clone(flash);
  if (local) {
    data.settings = Object.assign({}, data.settings || {});
    for (const k of LOCAL_SETTINGS) {
      if (local.settings && k in local.settings) data.settings[k] = local.settings[k];
      else delete data.settings[k];
    }
    if (local.show) data.show = clone(local.show);
  }
  return data;
}

/** O que muda neste computador se ele ficar igual ao pendrive (para mostrar antes de aplicar). */
function diff(local, flash) {
  const out = { added: [], removed: [], absent: [], back: [], songs: [], renamed: [], orderChanged: false, other: false };
  const SL = { entrada: 'entrada', diploma: 'diploma', moment: 'moment' };
  for (const coll of Object.keys(COLLS)) {
    const L = (local && local[coll]) || [];
    const F = (flash && flash[coll]) || [];
    const matched = new Map(); // id local -> item do pendrive
    for (const fi of F) {
      const li = findLocal({ [coll]: L.filter((x) => !matched.has(x.id)) }, fi, coll);
      if (!li) { out.added.push({ coll, name: fi.name }); continue; }
      matched.set(li.id, fi);
      if (norm(li.name) !== norm(fi.name)) out.renamed.push({ coll, from: li.name, to: fi.name });
      if (!li.absent && fi.absent) out.absent.push({ coll, name: fi.name });
      if (li.absent && !fi.absent) out.back.push({ coll, name: fi.name });
      for (const slot of COLLS[coll]) {
        const a = li.songs && li.songs[SL[slot]];
        const b = fi.songs && fi.songs[SL[slot]];
        const ha = has(a), hb = has(b);
        if (!ha && !hb) continue;
        const same = ha && hb && (a.file || '') === (b.file || '') && norm(a.songTitle) === norm(b.songTitle) && sameTiming(a, b);
        if (!same) out.songs.push({ coll, name: fi.name, slot, from: label(a), to: label(b) });
      }
    }
    for (const li of L) if (!matched.has(li.id)) out.removed.push({ coll, name: li.name });
    // ordem: os que existem dos dois lados estão na mesma sequência?
    const localOrder = L.filter((x) => matched.has(x.id)).map((x) => matched.get(x.id).id);
    const flashOrder = F.filter((x) => localOrder.includes(x.id)).map((x) => x.id);
    if (localOrder.join('|') !== flashOrder.join('|')) out.orderChanged = true;
  }
  const listed = out.added.length + out.removed.length + out.absent.length + out.back.length + out.songs.length + out.renamed.length;
  out.other = !listed && !out.orderChanged && fingerprint(local) !== fingerprint(flash);
  out.none = !listed && !out.orderChanged && !out.other;
  return out;
}

module.exports = { plan, apply, label, fingerprint, mirror, diff, LOCAL_SETTINGS };
