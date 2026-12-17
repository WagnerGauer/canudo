// Canudo – música e telão para formaturas
// Copyright (C) 2026 Wagner Gauer
// Software livre: GPL-3.0 com termo adicional (seção 7b) que exige manter o crédito
// "Programa criado por Wagner Gauer" visível. Veja LICENSE e TERMO-ADICIONAL.md.
'use strict';
const { ipcRenderer } = require('electron');
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mb = (b) => (b / 1e6 >= 1000 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.ceil(b / 1e6) + ' MB');
const when = (ms) => {
  if (!ms) return 'data desconhecida';
  const d = new Date(ms);
  const z = (n) => String(n).padStart(2, '0');
  return `${z(d.getDate())}/${z(d.getMonth() + 1)} às ${z(d.getHours())}:${z(d.getMinutes())}`;
};
const SLOT = { entrada: '🚶 Entrada', diploma: '🎓 Diploma', moment: '🎵 Música do momento' };
let info = null;
let newExe = null;
let mergePlan = null;

function show(id) {
  for (const v of ['#vChoose', '#vMerge', '#vSync', '#vCopy', '#vDone']) $(v).classList.toggle('hidden', v !== id);
}

async function load(dest) {
  info = await ipcRenderer.invoke('inst-info', dest);
  $('#dest').textContent = info.dest;
  $('#instTitle').textContent = '🎓 Canudo' + (info.srcSchool ? ' – ' + info.srcSchool : (info.newSchool ? ' – nova escola' : ''));
  document.title = $('#instTitle').textContent.replace('🎓 ', '');
  $('#sizeInfo').textContent = `Tamanho: ${mb(info.size)} · espaço livre: ${info.free === null || !isFinite(info.free) ? '?' : mb(info.free)}`;
  $('#chooseErr').textContent = !info.exists && isFinite(info.free) && info.free < info.size + 50e6 ? 'Não há espaço suficiente nesse disco. Escolha outra pasta.' : '';
  const ex = $('#existsBox');
  if (info.exists) {
    ex.innerHTML = `Este computador <b>já tem o programa</b> em <span class="path">${esc(info.dest)}</span><br>
      <span style="color:var(--muted)">Lista salva neste computador em ${when(info.modified)} · a do pendrive é de ${when(info.srcModified)}</span><br>
      <b>O que você quer fazer?</b>`;
    if (!info.sameSchool) {
      ex.innerHTML += `<div style="margin-top:8px;color:var(--orange)">⚠ A cópia deste computador é de <b>outra escola</b> (${esc(info.destSchool || '?')}).
        As listas nunca são misturadas: dá para <b>atualizar só o programa</b> (a lista daqui fica igual).</div>`;
    }
  }
  $('#btnMerge').classList.toggle('hidden', !!info.exists && !info.sameSchool);
  $('#btnSync').classList.toggle('hidden', !!info.exists && !info.sameSchool);
  $('#introBox').classList.toggle('hidden', info.exists);
  ex.classList.toggle('hidden', !info.exists);
  $('#btnInstall').classList.toggle('hidden', info.exists);
  $('#updOpts').classList.toggle('hidden', !info.exists);
  $('#btnOpenExisting').classList.toggle('hidden', !info.exists);
  show('#vChoose');
}

ipcRenderer.on('copy-progress', (e, p) => {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  $('#bar').style.width = pct + '%';
  $('#copyTxt').textContent = p.total ? `${mb(p.done)} de ${mb(p.total)} (${pct}%)` : 'Quase pronto…';
});

function startCopyView(title) {
  show('#vCopy');
  $('#copyErr').textContent = '';
  $('#copyErrBtns').classList.add('hidden');
  $('#copyTitle').textContent = title;
  $('#bar').style.width = '0%';
  $('#copyTxt').textContent = 'Preparando…';
}
function copyFailed(msg, retry) {
  $('#copyTitle').textContent = 'Não foi possível terminar.';
  $('#copyErr').textContent = msg;
  $('#copyErrBtns').classList.remove('hidden');
  $('#btnRetry').onclick = retry;
}
function finished(lines) {
  $('#doneTxt').innerHTML = lines.filter(Boolean).join('<br>') + '<br>Agora você pode tirar o pendrive. Abrindo o programa…';
  show('#vDone');
  setTimeout(() => ipcRenderer.send('inst-launch', newExe), 2500);
}

// --- instalar do zero / substituir tudo ---
async function install() {
  startCopyView('Copiando… não tire o pendrive.');
  const r = await ipcRenderer.invoke('inst-run', info.dest);
  if (!r.ok) return copyFailed(r.error, install);
  newExe = r.exe;
  finished([
    `O programa está em <span class="path">${esc(r.exe.replace(/\\[^\\]+$/, ''))}</span>.`,
    r.shortcuts.length ? `O ícone <b>${esc(info.folder)}</b> está na Área de Trabalho e no menu Iniciar.` : '',
    r.oldMoved ? 'A cópia que já existia foi guardada como “(antiga …)”.' : '',
  ]);
}

// --- atualizar só o programa ---
async function updateProgram() {
  startCopyView('Atualizando o programa… não tire o pendrive.');
  const r = await ipcRenderer.invoke('inst-update', info.dest, { program: true, merge: false });
  if (!r.ok) return copyFailed(r.error, updateProgram);
  newExe = r.exe;
  finished(['O programa foi atualizado.', 'As músicas, a lista e a ordem deste computador continuam exatamente como estavam.']);
}

// --- trazer as músicas novas ---
function mergeHtml(p) {
  const parts = [];
  if (p.adds.length) {
    parts.push(`<div><b>✅ ${p.adds.length} música(s) que este computador ainda não tem:</b><ul class="mlist">${p.adds.map((a) =>
      `<li>${esc(a.name)} · ${SLOT[a.slot]}: ${esc(a.flash.title)} <span style="color:var(--muted)">(${esc(a.flash.start)})</span></li>`).join('')}</ul></div>`);
  }
  if (p.newStudents.length) {
    parts.push(`<div style="margin-top:10px"><b>👤 ${p.newStudents.length} aluno(s) novo(s)</b> (entram no fim da lista):<ul class="mlist">${p.newStudents.map((n) => `<li>${n.coll === 'moments' ? '🎵 ' : ''}${esc(n.name)}${n.coll === 'moments' ? ' (momento da turma)' : ''}</li>`).join('')}</ul></div>`);
  }
  if (p.conflicts.length) {
    parts.push(`<div style="margin-top:12px"><b>⚠ ${p.conflicts.length} diferença(s): escolha qual fica</b>${p.conflicts.map((c) => `
      <div class="conf"><b>${esc(c.name)}</b> · ${SLOT[c.slot]}${c.kind === 'timing' ? ' <span style="color:var(--muted)">(mesma música, momento diferente)</span>' : ''}
        <label><input type="radio" name="${esc(c.key)}" value="local" checked><span class="who">Deste computador:</span><span>${esc(c.local.title)} (${esc(c.local.start)})</span></label>
        <label><input type="radio" name="${esc(c.key)}" value="flash"><span class="who">Do pendrive:</span><span>${esc(c.flash.title)} (${esc(c.flash.start)})</span></label>
      </div>`).join('')}</div>`);
  }
  if (!parts.length) {
    parts.push('<b>Nada novo:</b> este computador já tem todas as músicas do pendrive.');
  }
  parts.push(`<div style="color:var(--muted);margin-top:10px;font-size:13px">Nada deste computador é apagado. A ordem, as ausências e as observações ficam como estão aqui.
    A lista de antes fica guardada em “dados\\backups”.</div>`);
  return parts.join('');
}

async function reviewMerge() {
  show('#vMerge');
  $('#mergeErr').textContent = '';
  $('#mergeBody').textContent = 'Comparando as listas…';
  const r = await ipcRenderer.invoke('inst-merge-plan', info.dest);
  if (!r.ok) { $('#mergeBody').textContent = ''; $('#mergeErr').textContent = r.error; return; }
  mergePlan = r.plan;
  $('#mergeBody').innerHTML = mergeHtml(mergePlan);
}

async function applyMerge() {
  const choices = {};
  for (const c of mergePlan.conflicts) {
    const sel = document.querySelector(`input[name="${CSS.escape(c.key)}"]:checked`);
    choices[c.key] = sel ? sel.value : 'local';
  }
  const program = $('#alsoProgram').checked;
  startCopyView('Trazendo as músicas… não tire o pendrive.');
  const r = await ipcRenderer.invoke('inst-update', info.dest, { program, merge: true, choices });
  if (!r.ok) return copyFailed(r.error, applyMerge);
  newExe = r.exe;
  const c = r.counts;
  finished([
    c.added || c.replaced || c.students
      ? `Pronto: ${c.added} música(s) nova(s)${c.replaced ? `, ${c.replaced} trocada(s) pela do pendrive` : ''}${c.students ? `, ${c.students} aluno(s) novo(s)` : ''}.`
      : 'Nenhuma música nova: este computador já estava em dia.',
    program ? 'O programa também foi atualizado.' : '',
  ]);
}

// --- deixar igual ao computador principal ---
let syncPlan = null;
function syncHtml(r) {
  const d = r.diff;
  const parts = [];
  const nm = (x) => `${x.coll === 'moments' ? '🎵 ' : ''}${esc(x.name)}`;
  const list = (title, arr, fn) => { if (arr.length) parts.push(`<div class="chg"><b>${title} (${arr.length})</b><ul class="mlist">${arr.map(fn).join('')}</ul></div>`); };
  const song = (l) => (l ? `${esc(l.title)} (${esc(l.start)})` : '<i>sem música</i>');
  if (r.localEdited) {
    parts.push(`<div class="box warn" style="margin-bottom:6px">⚠ <b>A lista DESTE computador foi mudada aqui</b> depois da última atualização${r.lastSync ? ' (' + when(Date.parse(r.lastSync)) + ')' : ''}.
      Essas mudanças vão ser trocadas pelas do pendrive. Se alguém colocou músicas neste computador, volte e use <b>“Só trazer as músicas novas”</b>.</div>`);
  }
  if (d.none) {
    parts.push('<b>✅ A lista deste computador já está igual à do pendrive.</b>');
  } else {
    parts.push('<b style="font-size:17px">O que vai mudar neste computador:</b>');
    list('👤 Alunos novos', d.added, (x) => `<li>${nm(x)}</li>`);
    list('❌ Saem da lista', d.removed, (x) => `<li>${nm(x)}</li>`);
    list('🚫 Não vão participar (serão pulados)', d.absent, (x) => `<li>${nm(x)}</li>`);
    list('↩ Voltam a participar', d.back, (x) => `<li>${nm(x)}</li>`);
    list('🎵 Músicas trocadas', d.songs, (x) => `<li>${nm(x)} · ${SLOT[x.slot]}: ${song(x.from)} <span class="arrow">→</span> <b style="display:inline">${song(x.to)}</b></li>`);
    list('✏ Nomes corrigidos', d.renamed, (x) => `<li>${esc(x.from)} <span class="arrow">→</span> ${esc(x.to)}</li>`);
    if (d.orderChanged) parts.push('<div class="chg"><b>↕ A ordem de entrada mudou</b></div>');
    if (d.other) parts.push('<div class="chg"><b>📝 Outros detalhes</b> (observações, fotos, turmas ou título)</div>');
  }
  parts.push(`<div style="color:var(--muted);margin-top:12px;font-size:13px">
    ${r.files ? `Arquivos novos para copiar: ${r.files} (${mb(r.bytes)}).` : 'Nenhuma música nova para copiar.'}
    ${r.program ? ' O programa do pendrive é diferente: ele também será atualizado (demora um pouco mais).' : ' O programa já é o mesmo: não precisa copiar.'}<br>
    O som e o volume deste computador ficam como estão. A lista de antes fica guardada em “dados\\backups”.</div>`);
  return parts.join('');
}

async function reviewSync() {
  show('#vSync');
  $('#syncErr').textContent = '';
  $('#syncBody').textContent = 'Comparando as listas…';
  const r = await ipcRenderer.invoke('inst-sync-plan', info.dest);
  if (!r.ok) { $('#syncBody').textContent = ''; $('#syncErr').textContent = r.error; return; }
  syncPlan = r;
  $('#syncBody').innerHTML = syncHtml(r);
}

async function applySync() {
  startCopyView('Deixando igual ao computador principal… não tire o pendrive.');
  const r = await ipcRenderer.invoke('inst-sync', info.dest);
  if (!r.ok) return copyFailed(r.error, applySync);
  newExe = r.exe;
  finished([
    'Pronto: a lista deste computador está igual à do computador principal.',
    r.program ? 'O programa também foi atualizado.' : '',
  ]);
}

$('#btnSync').addEventListener('click', reviewSync);
$('#btnSyncGo').addEventListener('click', applySync);
$('#btnSyncBack').addEventListener('click', () => show('#vChoose'));
$('#btnInstall').addEventListener('click', install);
$('#btnReplace').addEventListener('click', () => {
  const other = info && !info.sameSchool ? `\n\nATENÇÃO: a cópia deste computador é de OUTRA ESCOLA (${info.destSchool || '?'}).` : '';
  if (confirm('Substituir tudo pela cópia do pendrive?\n\nAs músicas, a lista e a ordem deste computador serão trocadas pelas do pendrive. A cópia atual fica guardada numa pasta “(antiga …)”.' + other)) install();
});
$('#btnProgram').addEventListener('click', updateProgram);
$('#btnMerge').addEventListener('click', reviewMerge);
$('#btnMergeGo').addEventListener('click', applyMerge);
$('#btnMergeBack').addEventListener('click', () => show('#vChoose'));
$('#btnBack').addEventListener('click', () => load(info.dest));
$('#btnPick').addEventListener('click', async () => { const d = await ipcRenderer.invoke('inst-pick'); if (d) load(d); });
$('#btnOpenExisting').addEventListener('click', () => ipcRenderer.send('inst-launch', info.dest + '\\' + info.exe));
$('#btnDirect').addEventListener('click', () => {
  if (confirm('Abrir direto do pendrive?\n\nFunciona, mas é mais lento e, se o pendrive sair durante a cerimônia, a música para. As mudanças ficam salvas no pendrive.')) ipcRenderer.send('inst-direct');
});
$('#btnOpenNew').addEventListener('click', () => ipcRenderer.send('inst-launch', newExe));

load();
window.__inst = { load, install, updateProgram, reviewMerge, applyMerge, reviewSync, applySync, info: () => info, plan: () => mergePlan, syncPlan: () => syncPlan };
