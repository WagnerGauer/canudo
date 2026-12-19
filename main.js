// Canudo – música e telão para formaturas
// Copyright (C) 2026 Wagner Gauer
// Software livre: GPL-3.0 com termo adicional (seção 7b) que exige manter o crédito
// "Programa criado por Wagner Gauer" visível. Veja LICENSE e TERMO-ADICIONAL.md.
'use strict';
const { app, BrowserWindow, ipcMain, dialog, screen, shell, powerSaveBlocker, Menu, session } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
// fs "puro": o fs normal do Electron trata o app.asar como pasta, o que atrapalha copiar o programa
const ofs = require('original-fs');

// O programa se chama "Canudo". Versões antigas se chamavam "Formatura Carlos Fries" (e "Formatura", nas
// cópias para outras escolas): o programa ainda reconhece essas pastas e atalhos para atualizar sem perder nada.
const APP_NAME = 'Canudo';
const APP_FOLDER = APP_NAME;
const OLD_NAMES = ['Formatura Carlos Fries', 'Formatura'];
const MARKER = 'pendrive.txt'; // existe só na cópia que vai no pendrive

// Música toca sem precisar de clique prévio
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// ---------- Pasta de dados (portátil: fica ao lado do .exe) ----------
function resolveDataDir() {
  if (process.env.FORMATURA_DATA_DIR) {
    fs.mkdirSync(process.env.FORMATURA_DATA_DIR, { recursive: true });
    return process.env.FORMATURA_DATA_DIR;
  }
  const base = app.isPackaged ? path.dirname(process.execPath) : __dirname;
  const preferred = path.join(base, 'dados');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    const probe = path.join(preferred, '.teste-escrita');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return preferred;
  } catch {
    const alt = path.join(app.getPath('documents'), appFolder());
    fs.mkdirSync(alt, { recursive: true });
    return alt;
  }
}

let dataDir;
let controlWin = null;
let projectorWin = null;
let lastProjectorState = null;
let isLive = false;
let isLocked = false;
let displayIndex = -1;

function createControlWindow() {
  controlWin = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1100,
    minHeight: 700,
    backgroundColor: '#0f1420',
    icon: path.join(__dirname, 'build', 'icone.ico'),
    title: APP_NAME,
    show: false,
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  controlWin.loadFile(path.join(__dirname, 'src', 'index.html'));
  controlWin.once('ready-to-show', () => {
    controlWin.maximize();
    controlWin.show();
  });

  controlWin.on('close', (e) => {
    if (!isLive && !isLocked) return;
    const r = dialog.showMessageBoxSync(controlWin, {
      type: 'warning',
      buttons: ['Fechar mesmo assim', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      title: isLive ? 'Música tocando' : 'Modo cerimônia ativo',
      message: isLive ? 'Há uma música tocando agora.' : 'O modo cerimônia está ativo.',
      detail: isLive
        ? 'Se fechar o programa, a música para imediatamente. Deseja fechar?'
        : 'Deseja mesmo fechar o programa durante a cerimônia?',
    });
    if (r !== 0) e.preventDefault();
  });
  controlWin.on('closed', () => {
    controlWin = null;
    if (projectorWin) projectorWin.destroy();
    app.quit();
  });
}

function externalDisplays() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().filter((d) => d.id !== primary.id);
}

function placeProjector(display, fullscreen) {
  if (!projectorWin) return;
  if (projectorWin.isFullScreen()) projectorWin.setFullScreen(false);
  const b = display.bounds;
  if (fullscreen) {
    projectorWin.setBounds({ x: b.x + 50, y: b.y + 50, width: 800, height: 450 });
    projectorWin.setFullScreen(true);
  } else {
    projectorWin.setBounds({ x: b.x + 80, y: b.y + 80, width: 960, height: 540 });
  }
}

function openProjector() {
  if (projectorWin) {
    projectorWin.show();
    projectorWin.focus();
    return;
  }
  const ext = externalDisplays();
  const target = ext[0] || screen.getPrimaryDisplay();
  displayIndex = screen.getAllDisplays().findIndex((d) => d.id === target.id);
  projectorWin = new BrowserWindow({
    x: target.bounds.x + 80,
    y: target.bounds.y + 80,
    width: 960,
    height: 540,
    backgroundColor: '#0b1022',
    title: 'Telão – Formatura',
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false },
  });
  projectorWin.setMenuBarVisibility(false);
  projectorWin.loadFile(path.join(__dirname, 'src', 'projector.html'));
  projectorWin.webContents.on('did-finish-load', () => {
    if (lastProjectorState) projectorWin.webContents.send('state', lastProjectorState);
  });
  if (ext.length > 0) placeProjector(target, true);
  projectorWin.on('closed', () => {
    projectorWin = null;
    if (controlWin) controlWin.webContents.send('projector-closed');
  });
  if (controlWin) controlWin.focus();
}

// ---------- Pendrive: copiar programa + dados ----------
function programDir() { return path.dirname(process.execPath); }
function exeName() { return path.basename(process.execPath); }
// cópias para OUTRAS escolas usam o mesmo nome (o programa não tem mais o nome da escola)
const SCHOOL_FOLDER = APP_FOLDER;
function appFolder() { return APP_FOLDER; }
function launcherCmd(folder, exe) {
  // COMECE AQUI: mostra que está abrindo, confere se abriu e deixa um registro no pendrive
  return fs.readFileSync(path.join(__dirname, 'src', 'comece-aqui.cmd'), 'utf8')
    .split('{{PASTA}}').join(folder).split('{{EXE}}').join(exe).replace(/\r?\n/g, '\r\n');
}
function readJson(p) { try { return JSON.parse(ofs.readFileSync(p, 'utf8')); } catch { return null; } }
const normTxt = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
function schoolOf(d) {
  if (!d) return null;
  const id = (d.settings && d.settings.schoolId) || (d.event && d.event.subtitle ? 'nome:' + normTxt(d.event.subtitle) : null);
  return { id, name: (d.event && d.event.subtitle) || '' };
}

function isFlashCopy() {
  if (!app.isPackaged) return false;
  const dir = programDir();
  const mk = path.join(dir, MARKER);
  if (!ofs.existsSync(mk)) return false;
  if (process.env.FORMATURA_FORCE_FLASH) return true;
  // se alguém copiou a pasta do pendrive à mão para o disco do computador, já é a cópia "instalada"
  const root = (p) => path.parse(p).root.toLowerCase();
  if (root(dir) === root(os.homedir())) { try { ofs.unlinkSync(mk); } catch {} return false; }
  return true;
}

async function listTree(root, excludeTop = []) {
  const out = [];
  const skip = excludeTop.map((x) => x.toLowerCase());
  async function walk(rel) {
    const ents = await ofs.promises.readdir(path.join(root, rel), { withFileTypes: true });
    for (const e of ents) {
      if (!rel && skip.includes(e.name.toLowerCase())) continue;
      const r = rel ? path.join(rel, e.name) : e.name;
      if (e.isDirectory()) await walk(r);
      else if (e.isFile()) {
        const st = await ofs.promises.stat(path.join(root, r));
        out.push({ from: path.join(root, r), rel: r, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  }
  if (ofs.existsSync(root)) await walk('');
  return out;
}

async function runCopy(jobs, send) {
  const total = jobs.reduce((a, j) => a + j.size, 0);
  let done = 0;
  let last = 0;
  send({ done, total });
  for (const j of jobs) {
    await ofs.promises.mkdir(path.dirname(j.to), { recursive: true });
    await ofs.promises.copyFile(j.from, j.to);
    done += j.size;
    if (Date.now() - last > 120) { send({ done, total }); last = Date.now(); }
  }
  send({ done, total });
  for (const j of jobs) {
    const st = await ofs.promises.stat(j.to);
    if (st.size !== j.size) throw new Error('O arquivo ' + j.rel + ' não foi copiado inteiro.');
  }
}

// Mesmo arquivo? (tamanho igual e mesma data de modificação; o pendrive (exFAT/FAT) guarda a data
// arredondada para 2 segundos). Copiar com copyFile no Windows mantém a data, então só o que mudou é copiado.
function sameFile(f, other) {
  try {
    const st = ofs.statSync(other);
    return st.size === f.size && Math.abs(st.mtimeMs - f.mtimeMs) <= 2100;
  } catch { return false; }
}

// Registro da última atualização ("sincronia.json" dentro de dados): de qual computador veio e
// a impressão digital da lista naquele momento. Nunca é copiado junto com os dados.
const SYNC_FILE = 'sincronia.json';
const DATA_SKIP = ['backups', 'arquivos', SYNC_FILE];
function writeSyncRecord(dataFolder, data, extra) {
  const rec = Object.assign({ fingerprint: merge.fingerprint(data), quando: new Date().toISOString(), computador: os.hostname() }, extra || {});
  ofs.writeFileSync(path.join(dataFolder, SYNC_FILE), JSON.stringify(rec, null, 1));
}
function readSyncRecord(dataFolder) {
  try { return JSON.parse(ofs.readFileSync(path.join(dataFolder, SYNC_FILE), 'utf8')); } catch { return null; }
}

async function freeBytes(p) {
  try {
    const st = await ofs.promises.statfs(path.parse(p).root);
    return st.bavail * st.bsize;
  } catch { return Infinity; }
}

async function folderSize(dir) {
  return (await listTree(dir)).reduce((a, f) => a + f.size, 0);
}

function stamp() {
  const d = new Date();
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}h${z(d.getMinutes())}`;
}

function friendlyError(e) {
  if (e && (e.code === 'EBUSY' || e.code === 'EPERM' || e.code === 'EACCES')) {
    return 'Um arquivo está em uso ou protegido. Feche o programa da formatura se ele estiver aberto (inclusive o telão) e tente de novo.';
  }
  if (e && e.code === 'ENOSPC') return 'Acabou o espaço no disco/pendrive.';
  return (e && e.message) || String(e);
}

function shortcutDirs() {
  return process.env.FORMATURA_SHORTCUT_DIR
    ? [process.env.FORMATURA_SHORTCUT_DIR]
    : [app.getPath('desktop'), path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')];
}

function makeShortcuts(exe) {
  const dirs = shortcutDirs();
  const made = [];
  for (const d of dirs) {
    try {
      ofs.mkdirSync(d, { recursive: true });
      const lnk = path.join(d, appFolder() + '.lnk');
      if (shell.writeShortcutLink(lnk, 'create', { target: exe, cwd: path.dirname(exe), icon: exe, iconIndex: 0, description: APP_NAME + ' – música e telão para formaturas' })) made.push(lnk);
      // atalhos antigos ("Formatura Carlos Fries") que apontavam para esta mesma pasta saem
      for (const old of OLD_NAMES) {
        const ol = path.join(d, old + '.lnk');
        try {
          const t = shell.readShortcutLink(ol).target;
          if (path.dirname(t).toLowerCase() === path.dirname(exe).toLowerCase() || !ofs.existsSync(t)) ofs.unlinkSync(ol);
        } catch {}
      }
    } catch {}
  }
  return made;
}

// Tela "copiar para este computador" (quando abre pelo pendrive)
function createInstallerWindow() {
  controlWin = new BrowserWindow({
    width: 800,
    height: 720,
    resizable: false,
    maximizable: false,
    backgroundColor: '#0f1420',
    icon: path.join(__dirname, 'build', 'icone.ico'),
    title: APP_NAME,
    show: false,
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: true, contextIsolation: false, spellcheck: false },
  });
  controlWin.loadFile(path.join(__dirname, 'src', 'installer.html'));
  controlWin.once('ready-to-show', () => controlWin.show());
  controlWin.on('closed', () => { controlWin = null; app.quit(); });
}

function defaultInstallDest() {
  // Se este computador já tem o programa em outro lugar (ex.: Documentos), o ícone da Área de Trabalho aponta para lá
  for (const name of [appFolder(), ...OLD_NAMES]) {
    for (const d of shortcutDirs()) {
      try {
        const target = shell.readShortcutLink(path.join(d, name + '.lnk')).target;
        const dir = path.dirname(target);
        if (dir.toLowerCase() !== programDir().toLowerCase() && ofs.existsSync(path.join(dir, 'dados', 'formatura.json'))) return dir;
      } catch {}
    }
  }
  const home = process.env.FORMATURA_HOME || os.homedir();
  for (const name of OLD_NAMES) { // versão antiga instalada na pasta do usuário, sem atalho
    const dir = path.join(home, name);
    if (!ofs.existsSync(path.join(home, appFolder())) && ofs.existsSync(path.join(dir, 'dados', 'formatura.json'))) return dir;
  }
  return path.join(home, appFolder());
}

async function destInfo(dest) {
  const exe = path.join(dest, exeName());
  const json = path.join(dest, 'dados', 'formatura.json');
  const exists = ofs.existsSync(exe) || ofs.existsSync(json);
  let modified = null;
  try { modified = ofs.statSync(json).mtimeMs; } catch {}
  return { dest, exists, modified, free: await freeBytes(dest) };
}

ipcMain.handle('inst-info', async (e, dest) => {
  const src = programDir();
  const files = await listTree(src, [MARKER]);
  let srcModified = null;
  try { srcModified = ofs.statSync(path.join(src, 'dados', 'formatura.json')).mtimeMs; } catch {}
  const info = await destInfo(dest || defaultInstallDest());
  const srcSchool = schoolOf(readJson(path.join(src, 'dados', 'formatura.json')));
  const destSchool = info.exists ? schoolOf(readJson(path.join(info.dest, 'dados', 'formatura.json'))) : null;
  // mesma escola se um dos lados ainda não tem identificação (versão antiga) ou se for igual
  const sameSchool = !srcSchool || !destSchool || !srcSchool.id || !destSchool.id || srcSchool.id === destSchool.id;
  return Object.assign(info, { src, size: files.reduce((a, f) => a + f.size, 0), srcModified, exe: exeName(), folder: appFolder(),
    srcSchool: srcSchool && srcSchool.name, destSchool: destSchool && destSchool.name, sameSchool, newSchool: !!(readJson(path.join(src, 'dados', 'formatura.json')) || {}).newSchool });
});

ipcMain.handle('inst-pick', async () => {
  const r = await dialog.showOpenDialog(controlWin, { title: 'Onde guardar o programa neste computador?', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled) return null;
  const p = r.filePaths[0];
  return [appFolder(), ...OLD_NAMES].some((n) => path.basename(p).toLowerCase() === n.toLowerCase()) ? p : path.join(p, appFolder());
});

ipcMain.handle('inst-run', async (e, dest) => {
  const send = (p) => { if (!e.sender.isDestroyed()) e.sender.send('copy-progress', p); };
  const tmp = dest + ' (copiando)';
  try {
    const src = programDir();
    if (path.resolve(src).toLowerCase() === path.resolve(dest).toLowerCase()) throw new Error('A pasta escolhida é a própria pasta do pendrive.');
    const files = await listTree(src, [MARKER]);
    const need = files.reduce((a, f) => a + f.size, 0);
    if ((await freeBytes(dest)) < need + 50e6) throw new Error('Não há espaço suficiente neste computador (precisa de ' + Math.ceil(need / 1e6) + ' MB).');
    await ofs.promises.rm(tmp, { recursive: true, force: true });
    await runCopy(files.map((f) => Object.assign(f, { to: path.join(tmp, f.rel) })), send);
    let oldMoved = null;
    if (ofs.existsSync(dest)) {
      oldMoved = `${dest} (antiga ${stamp()})`;
      await ofs.promises.rename(dest, oldMoved);
    }
    await ofs.promises.rename(tmp, dest);
    const exe = path.join(dest, exeName());
    return { ok: true, exe, shortcuts: makeShortcuts(exe), oldMoved };
  } catch (err) {
    try { await ofs.promises.rm(tmp, { recursive: true, force: true }); } catch {}
    return { ok: false, error: friendlyError(err) };
  }
});

// --- atualizar uma cópia que já existe neste computador ---
const merge = require(path.join(__dirname, 'src', 'merge.js'));

async function ensureNotRunning(dest) {
  // se o programa (ou o telão) estiver aberto nessa pasta, o Windows não deixa renomear
  const probe = dest + ' (verificando)';
  try {
    await ofs.promises.rename(dest, probe);
    await ofs.promises.rename(probe, dest);
  } catch (err) {
    if (ofs.existsSync(probe) && !ofs.existsSync(dest)) { try { await ofs.promises.rename(probe, dest); } catch {} }
    throw Object.assign(new Error('Feche o programa da formatura neste computador (inclusive o telão) e tente de novo.'), { code: 'RUNNING' });
  }
}

async function updateProgramOnly(dest, send) {
  await ensureNotRunning(dest);
  const tmp = dest + ' (copiando)';
  const old = `${dest} (programa antigo ${stamp()})`;
  const files = (await listTree(programDir(), ['dados', MARKER])).map((f) => Object.assign(f, { to: path.join(tmp, f.rel) }));
  await ofs.promises.rm(tmp, { recursive: true, force: true });
  await runCopy(files, send);
  await ofs.promises.rename(dest, old);
  try {
    await ofs.promises.rename(tmp, dest);
  } catch (err) {
    await ofs.promises.rename(old, dest); // desfaz
    throw err;
  }
  const oldData = path.join(old, 'dados');
  if (ofs.existsSync(oldData)) {
    try {
      await ofs.promises.rename(oldData, path.join(dest, 'dados')); // mesmo disco: instantâneo, nada é copiado
    } catch (err) {
      await ofs.promises.rename(dest, tmp); // desfaz tudo
      await ofs.promises.rename(old, dest);
      throw err;
    }
  }
  await ofs.promises.rm(old, { recursive: true, force: true }); // só sobrou o programa antigo
}

function readJson(p) { return JSON.parse(ofs.readFileSync(p, 'utf8')); }

ipcMain.handle('inst-merge-plan', async (e, dest) => {
  try {
    const local = readJson(path.join(dest, 'dados', 'formatura.json'));
    const flash = readJson(path.join(programDir(), 'dados', 'formatura.json'));
    return { ok: true, plan: merge.plan(local, flash) };
  } catch (err) {
    return { ok: false, error: 'Não foi possível ler as listas: ' + friendlyError(err) };
  }
});

ipcMain.handle('inst-update', async (e, dest, opts) => {
  const send = (p) => { if (!e.sender.isDestroyed()) e.sender.send('copy-progress', p); };
  try {
    await ensureNotRunning(dest);
    if (opts.program) await updateProgramOnly(dest, send);
    let counts = null;
    if (opts.merge) {
      const dataDst = path.join(dest, 'dados');
      const dataSrc = path.join(programDir(), 'dados');
      const jf = path.join(dataDst, 'formatura.json');
      const local = readJson(jf);
      const flash = readJson(path.join(dataSrc, 'formatura.json'));
      const p = merge.plan(local, flash);
      const r = merge.apply(local, flash, p, opts.choices || {});
      const jobs = [];
      for (const [sub, list] of [['musicas', r.songs], ['fotos', r.photos]]) {
        for (const f of list) {
          const from = path.join(dataSrc, sub, f);
          const to = path.join(dataDst, sub, f);
          if (!ofs.existsSync(from)) continue;
          const size = ofs.statSync(from).size;
          if (ofs.existsSync(to) && ofs.statSync(to).size === size) continue;
          jobs.push({ from, to, size, rel: path.join(sub, f) });
        }
      }
      await runCopy(jobs, send);
      // guarda a lista de antes, por segurança
      await ofs.promises.mkdir(path.join(dataDst, 'backups'), { recursive: true });
      await ofs.promises.copyFile(jf, path.join(dataDst, 'backups', `antes-de-trazer-do-pendrive ${stamp()}.json`));
      await ofs.promises.writeFile(jf + '.tmp', JSON.stringify(r.data, null, 1));
      await ofs.promises.rename(jf + '.tmp', jf);
      counts = r.counts;
    }
    const exe = path.join(dest, exeName());
    return { ok: true, exe, counts, shortcuts: makeShortcuts(exe) };
  } catch (err) {
    return { ok: false, error: err.code === 'RUNNING' ? err.message : friendlyError(err) };
  }
});

// --- "Deixar igual ao computador principal": lista + músicas novas; o programa só se for diferente ---
async function programDiffers(dest) {
  const prog = await listTree(programDir(), ['dados', MARKER]);
  return prog.some((f) => !sameFile(f, path.join(dest, f.rel)));
}
async function dataJobsTo(dest) {
  const src = path.join(programDir(), 'dados');
  const files = await listTree(src, [...DATA_SKIP, 'formatura.json']);
  return files.map((f) => Object.assign(f, { to: path.join(dest, 'dados', f.rel) })).filter((j) => !sameFile(j, j.to));
}

ipcMain.handle('inst-sync-plan', async (e, dest) => {
  try {
    const jf = path.join(dest, 'dados', 'formatura.json');
    const local = ofs.existsSync(jf) ? readJson(jf) : null;
    const flash = readJson(path.join(programDir(), 'dados', 'formatura.json'));
    const rec = readSyncRecord(path.join(dest, 'dados'));
    const localFp = merge.fingerprint(local);
    const flashFp = merge.fingerprint(flash);
    const jobs = await dataJobsTo(dest);
    return {
      ok: true,
      diff: merge.diff(local, flash),
      // a lista deste computador foi mexida depois da última atualização pelo pendrive?
      localEdited: localFp !== flashFp ? (rec ? rec.fingerprint !== localFp : null) : false,
      lastSync: rec && rec.quando,
      files: jobs.length,
      bytes: jobs.reduce((a, j) => a + j.size, 0),
      program: await programDiffers(dest),
    };
  } catch (err) {
    return { ok: false, error: 'Não foi possível comparar as listas: ' + friendlyError(err) };
  }
});

ipcMain.handle('inst-sync', async (e, dest) => {
  const send = (p) => { if (!e.sender.isDestroyed()) e.sender.send('copy-progress', p); };
  try {
    await ensureNotRunning(dest);
    const program = await programDiffers(dest);
    if (program) await updateProgramOnly(dest, send);
    const dataDst = path.join(dest, 'dados');
    await ofs.promises.mkdir(dataDst, { recursive: true });
    await runCopy(await dataJobsTo(dest), send);
    const jf = path.join(dataDst, 'formatura.json');
    const local = ofs.existsSync(jf) ? readJson(jf) : null;
    const flash = readJson(path.join(programDir(), 'dados', 'formatura.json'));
    if (local) {
      await ofs.promises.mkdir(path.join(dataDst, 'backups'), { recursive: true });
      await ofs.promises.copyFile(jf, path.join(dataDst, 'backups', `antes-de-igualar-ao-pendrive ${stamp().replace(/:/g, '')}.json`));
    }
    const data = merge.mirror(local, flash);
    await ofs.promises.writeFile(jf + '.tmp', JSON.stringify(data, null, 1));
    await ofs.promises.rename(jf + '.tmp', jf);
    writeSyncRecord(dataDst, data, { origem: 'pendrive' });
    const exe = path.join(dest, exeName());
    return { ok: true, exe, program, shortcuts: makeShortcuts(exe) };
  } catch (err) {
    return { ok: false, error: err.code === 'RUNNING' ? err.message : friendlyError(err) };
  }
});

ipcMain.on('inst-launch', (e, exe) => {
  try { spawn(exe, [], { detached: true, stdio: 'ignore', cwd: path.dirname(exe) }).unref(); } catch {}
  setTimeout(() => app.quit(), 400);
});
ipcMain.on('inst-direct', () => {
  app.relaunch({ args: process.argv.slice(1).concat('--direto') });
  app.exit(0);
});

// "Criar pendrive" (botão nas Configurações)
ipcMain.handle('flash-info', async (e, parent) => {
  if (!app.isPackaged) return { ok: false, error: 'Isso só funciona no programa instalado (o .exe), não no modo de desenvolvimento.' };
  const target = path.join(parent, appFolder());
  if (path.resolve(programDir()).toLowerCase() === path.resolve(target).toLowerCase()) {
    return { ok: false, error: 'Este programa já está rodando a partir dessa pasta. Escolha outro pendrive.' };
  }
  const prog = await listTree(programDir(), ['dados', MARKER]);
  const data = await listTree(dataDir, DATA_SKIP);
  const need = [...prog, ...data].reduce((a, f) => a + f.size, 0);
  // cópia que já está no pendrive: com o nome novo ou, de uma versão antiga, com o nome antigo
  const existingDir = ofs.existsSync(target) ? target
    : OLD_NAMES.map((n) => path.join(parent, n)).find((o) => ofs.existsSync(path.join(o, MARKER))) || null;
  const exists = !!existingDir;
  const existing = exists ? await folderSize(existingDir) : 0;
  // já existe uma cópia com o nome atual: só o que mudou vai ser copiado
  let changed = null;
  if (existingDir === target) {
    const jobs = flashJobs(target, prog, data);
    changed = { files: jobs.length, bytes: jobs.reduce((a, j) => a + j.size, 0) };
  }
  return { ok: true, target, existingDir, need, free: await freeBytes(parent), exists, existing, changed };
});

// o que precisa ser copiado para atualizar uma cópia que já está no pendrive
function flashJobs(target, prog, data) {
  const all = [
    ...prog.map((f) => Object.assign({}, f, { to: path.join(target, f.rel) })),
    ...data.map((f) => Object.assign({}, f, { to: path.join(target, 'dados', f.rel) })),
  ];
  // a lista (formatura.json) vai sempre, por último e de forma segura (ver abaixo)
  return all.filter((j) => j.rel !== 'formatura.json' && !sameFile(j, j.to));
}

// Atualiza o pendrive copiando só o que mudou; apaga do pendrive o que não existe mais aqui.
async function updateFlashInPlace(target, prog, data, send) {
  const jobs = flashJobs(target, prog, data);
  await runCopy(jobs, send);
  // lista: grava num arquivo temporário e troca (se o pendrive sair no meio, a lista antiga continua inteira)
  const jf = path.join(target, 'dados', 'formatura.json');
  await ofs.promises.copyFile(path.join(dataDir, 'formatura.json'), jf + '.tmp');
  await ofs.promises.rename(jf + '.tmp', jf);
  // apaga do pendrive o que foi tirado deste computador (músicas trocadas, alunos removidos…)
  const keep = new Set([
    ...prog.map((f) => f.rel.toLowerCase()),
    ...data.map((f) => path.join('dados', f.rel).toLowerCase()),
    path.join('dados', 'formatura.json').toLowerCase(), path.join('dados', SYNC_FILE).toLowerCase(), MARKER.toLowerCase(),
  ]);
  let removed = 0;
  for (const f of await listTree(target)) {
    const r = f.rel.toLowerCase();
    if (keep.has(r) || r.startsWith(path.join('dados', 'backups').toLowerCase() + path.sep)) continue;
    try { await ofs.promises.unlink(f.from); removed++; } catch {}
  }
  return { copied: jobs.length, bytes: jobs.reduce((a, j) => a + j.size, 0), removed };
}

ipcMain.handle('make-flash', async (e, parent) => {
  const send = (p) => { if (!e.sender.isDestroyed()) e.sender.send('copy-progress', p); };
  const target = path.join(parent, appFolder());
  const tmp = target + ' (copiando)';
  try {
    const localData = readJson(path.join(dataDir, 'formatura.json'));
    if (ofs.existsSync(target)) {
      const progL = await listTree(programDir(), ['dados', MARKER]);
      const dataL = await listTree(dataDir, DATA_SKIP);
      const r = await updateFlashInPlace(target, progL, dataL, send);
      await ofs.promises.writeFile(path.join(target, MARKER),
        'Este arquivo indica que esta é a cópia do PENDRIVE.\r\nNo outro computador, abra o pendrive e dê dois cliques em "COMECE AQUI".\r\n');
      writeSyncRecord(path.join(target, 'dados'), localData, { origem: 'principal' });
      await ofs.promises.writeFile(path.join(parent, '\u25B6 COMECE AQUI.cmd'), launcherCmd(appFolder(), exeName()));
      return Object.assign({ ok: true, target, incremental: true, files: progL.length + dataL.length }, r);
    }
    const prog = (await listTree(programDir(), ['dados', MARKER])).map((f) => Object.assign(f, { to: path.join(tmp, f.rel) }));
    const data = (await listTree(dataDir, DATA_SKIP)).map((f) => Object.assign(f, { to: path.join(tmp, 'dados', f.rel) }));
    await ofs.promises.rm(tmp, { recursive: true, force: true });
    // o pendrive pode não ter espaço para a cópia nova + a antiga: apaga a antiga do pendrive antes
    // (o original continua neste computador)
    if (ofs.existsSync(target)) await ofs.promises.rm(target, { recursive: true, force: true });
    await runCopy([...prog, ...data], send);
    await ofs.promises.writeFile(path.join(tmp, MARKER),
      'Este arquivo indica que esta é a cópia do PENDRIVE.\r\nNo outro computador, abra o pendrive e dê dois cliques em "COMECE AQUI".\r\n');
    writeSyncRecord(path.join(tmp, 'dados'), localData, { origem: 'principal' });
    await ofs.promises.rename(tmp, target);
    for (const old of OLD_NAMES) { // cópia de uma versão antiga (com o nome antigo) neste pendrive
      const o = path.join(parent, old);
      if (o.toLowerCase() !== target.toLowerCase() && ofs.existsSync(path.join(o, MARKER))) { try { await ofs.promises.rm(o, { recursive: true, force: true }); } catch {} }
    }
    // COMECE AQUI: mostra que está abrindo, confere se abriu e deixa um registro no pendrive
    const cmd = launcherCmd(appFolder(), exeName());
    await ofs.promises.writeFile(path.join(parent, '\u25B6 COMECE AQUI.cmd'), cmd);
    return { ok: true, target, files: prog.length + data.length };
  } catch (err) {
    try { await ofs.promises.rm(tmp, { recursive: true, force: true }); } catch {}
    return { ok: false, error: friendlyError(err) };
  }
});

app.whenReady().then(() => {
  if (isFlashCopy() && !process.argv.includes('--direto')) {
    Menu.setApplicationMenu(null);
    createInstallerWindow();
    return;
  }
  dataDir = resolveDataDir();
  Menu.setApplicationMenu(null);
  // libera nomes dos dispositivos de áudio (para escolher a saída de som)
  session.defaultSession.setPermissionCheckHandler(() => true);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(true));
  // impede que a tela/PC durma durante a cerimônia
  powerSaveBlocker.start('prevent-display-sleep');
  createControlWindow();
});

app.on('window-all-closed', () => app.quit());

// ---------- IPC ----------
ipcMain.on('get-data-dir', (e) => { e.returnValue = dataDir; });

ipcMain.on('live', (e, v) => { isLive = !!v; });
ipcMain.on('locked', (e, v) => {
  isLocked = !!v;
  if (controlWin) controlWin.setFullScreen(isLocked);
});

ipcMain.handle('pick-file', async (e, kind) => {
  const filters = kind === 'image'
    ? [{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'] }]
    : kind === 'video'
      ? [{ name: 'Vídeos', extensions: ['mp4', 'm4v', 'webm', 'mov'] }]
      : [{ name: 'Músicas', extensions: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus', 'webm', 'mp4'] }];
  const r = await dialog.showOpenDialog(controlWin, { properties: ['openFile'], filters });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('pick-files', async (e, kind) => {
  const img = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
  const r = await dialog.showOpenDialog(controlWin, { properties: ['openFile', 'multiSelections'],
    filters: kind === 'media'
      ? [{ name: 'Fotos e vídeos', extensions: img.concat(['mp4', 'm4v', 'webm', 'mov']) }]
      : kind === 'audio'
        ? [{ name: 'Músicas', extensions: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus', 'webm'] }]
        : [{ name: 'Imagens', extensions: img }] });
  return r.canceled ? [] : r.filePaths;
});

// ---------- pendrive para OUTRA escola: só o programa, sem alunos nem músicas ----------
// Só uma cópia limpa que ninguém usou ainda pode ser substituída. Qualquer outra pasta "Canudo"
// (com alunos, músicas, já configurada, ou que não dá para ler) nunca é apagada.
function isUnusedSchoolCopy(dir) {
  if (!ofs.existsSync(path.join(dir, MARKER))) return false;
  const data = path.join(dir, 'dados');
  try {
    const d = JSON.parse(ofs.readFileSync(path.join(data, 'formatura.json'), 'utf8'));
    if (!d || d.newSchool !== true || !Array.isArray(d.items) || d.items.length) return false;
    return ofs.readdirSync(data).every((n) => n === 'formatura.json');
  } catch { return false; }
}

ipcMain.handle('make-school-flash', async (e, parent) => {
  const send = (p) => { if (!e.sender.isDestroyed()) e.sender.send('copy-progress', p); };
  if (!app.isPackaged) return { ok: false, error: 'Isso só funciona no programa instalado (o .exe).' };
  const target = path.join(parent, SCHOOL_FOLDER);
  const tmp = target + ' (copiando)';
  try {
    if (path.resolve(programDir()).toLowerCase() === path.resolve(target).toLowerCase()) return { ok: false, error: 'Escolha outro pendrive.' };
    if (ofs.existsSync(target) && !isUnusedSchoolCopy(target)) {
      return { ok: false, error: `Já existe uma pasta "${SCHOOL_FOLDER}" nesse lugar, e ela pode ter alunos e músicas. Nada foi apagado. Escolha outro pendrive ou outra pasta, ou mude o nome da pasta que já existe: ${target}` };
    }
    const prog = (await listTree(programDir(), ['dados', MARKER])).map((f) => Object.assign(f, {
      to: path.join(tmp, f.rel),
    }));
    const need = prog.reduce((a, f) => a + f.size, 0);
    const free = await freeBytes(parent);
    const existing = ofs.existsSync(target) ? await folderSize(target) : 0;
    if (isFinite(free) && free + existing < need + 20e6) return { ok: false, error: 'Não há espaço suficiente no pendrive.' };
    await ofs.promises.rm(tmp, { recursive: true, force: true });
    if (ofs.existsSync(target)) await ofs.promises.rm(target, { recursive: true, force: true });
    await runCopy(prog, send);
    // LEIA-ME sem o nome da nossa escola
    const leia = path.join(tmp, 'LEIA-ME - Como usar.txt');
    if (ofs.existsSync(leia)) {
      // cópia para outra escola: tira as linhas que citam a nossa escola
      ofs.writeFileSync(leia, ofs.readFileSync(leia, 'utf8').split(/\r?\n/).filter((l) => !/Carlos Fries/i.test(l)).join('\r\n'));
    }
    ofs.mkdirSync(path.join(tmp, 'dados'), { recursive: true });
    const year = new Date().getFullYear();
    ofs.writeFileSync(path.join(tmp, 'dados', 'formatura.json'), JSON.stringify({
      version: 2, newSchool: true,
      event: { title: 'Formatura ' + year, subtitle: '', logo: null },
      classes: [], items: [],
    }, null, 1));
    ofs.writeFileSync(path.join(tmp, MARKER), 'Cópia do programa para OUTRA escola (sem alunos nem músicas).\r\nDê dois cliques em "COMECE AQUI".\r\n');
    await ofs.promises.rename(tmp, target);
    ofs.writeFileSync(path.join(parent, '\u25B6 COMECE AQUI.cmd'), launcherCmd(SCHOOL_FOLDER, exeName()));
    return { ok: true, target, files: prog.length };
  } catch (err) {
    try { await ofs.promises.rm(tmp, { recursive: true, force: true }); } catch {}
    return { ok: false, error: friendlyError(err) };
  }
});

ipcMain.handle('pick-folder', async () => {
  const r = await dialog.showOpenDialog(controlWin, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('open-path', (e, p) => shell.openPath(p || dataDir));

ipcMain.handle('make-pdf', async (e, html, fileName, landscape, outPath) => {
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, landscape: !!landscape });
    if (outPath) { fs.writeFileSync(outPath, pdf); return outPath; } // salva sem abrir
    let out = path.join(dataDir, fileName);
    try { fs.writeFileSync(out, pdf); } catch {
      out = path.join(dataDir, fileName.replace(/\.pdf$/i, '') + '-' + Date.now() + '.pdf');
      fs.writeFileSync(out, pdf);
    }
    shell.openPath(out);
    return out;
  } finally {
    w.destroy();
  }
});

ipcMain.on('projector-open', () => openProjector());
ipcMain.on('projector-close', () => { if (projectorWin) projectorWin.close(); });
ipcMain.on('projector-next-display', () => {
  if (!projectorWin) return;
  const all = screen.getAllDisplays();
  displayIndex = (displayIndex + 1) % all.length;
  const d = all[displayIndex];
  const isPrimary = d.id === screen.getPrimaryDisplay().id;
  placeProjector(d, !isPrimary);
});
ipcMain.on('projector-fullscreen', () => {
  if (projectorWin) projectorWin.setFullScreen(!projectorWin.isFullScreen());
});
ipcMain.on('projector-state', (e, state) => {
  lastProjectorState = state;
  if (projectorWin) projectorWin.webContents.send('state', state);
});
ipcMain.handle('display-count', () => screen.getAllDisplays().length);
