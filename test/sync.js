// Teste de ponta a ponta do "Atualizar pendrive" + "Deixar igual ao computador principal".
// Uso: node test/sync.js <pasta>   (a pasta precisa ter main/Canudo = programa empacotado + dados)
// Cria <pasta>/flash (o "pendrive") e <pasta>/other/Canudo (o "outro computador").
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const S = path.resolve(process.argv[2]);
const MAIN = path.join(S, 'main', 'Canudo');
const FLASH = path.join(S, 'flash');
const OTHER = path.join(S, 'other', 'Canudo');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, info = '') => { res.push((ok ? 'PASS ' : 'FAIL ') + n + (info ? ' — ' + info : '')); console.log(res[res.length - 1]); };

function killTest() {
  try {
    execSync(`powershell -NoProfile -Command "Get-Process Canudo -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${S.replace(/'/g, "''")}*' } | Stop-Process -Force"`);
  } catch {}
}

function wav(file, seconds, freq) {
  const sr = 22050, n = sr * seconds, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * i / sr) * 8000), 44 + i * 2);
  fs.writeFileSync(file, buf);
}

async function open(exe, port, page, env = {}) {
  spawn(exe, [`--remote-debugging-port=${port}`], { cwd: path.dirname(exe), env: Object.assign({}, process.env, env), stdio: 'ignore', detached: true }).unref();
  let t;
  for (let i = 0; i < 80 && !t; i++) {
    try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page' && x.url.includes(page)); } catch {}
    if (!t) await sleep(500);
  }
  if (!t) throw new Error('página não abriu: ' + page);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pend.has(msg.id)) { pend.get(msg.id)(msg); pend.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  };
  await new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(e.slice(0, 80) + ' :: ' + JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails)); return r.result.result.value; };
  const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(S, n), Buffer.from(r.result.data, 'base64')); };
  await send('Runtime.enable'); await send('Page.enable');
  const waitFor = async (expr, ms = 120000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(expr)) return true; } catch {} await sleep(300); } return false; };
  return { ev, shot, waitFor, errors, close: () => ws.close() };
}

const readJ = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const files = (dir) => { const out = []; const walk = (r) => { for (const e of fs.readdirSync(path.join(dir, r), { withFileTypes: true })) { const x = path.join(r, e.name); if (e.isDirectory()) walk(x); else out.push(x); } }; walk(''); return out; };

async function makeFlash(app) {
  await app.ev(`(window.__mf = __app.makeFlash(${JSON.stringify(FLASH)}), 1)`);
  const ok = await app.waitFor(`!!document.getElementById('mFlashOk') || /outra escola|tem coisas/.test(document.getElementById('modal').textContent)`, 60000);
  const txt = await app.ev(`document.getElementById('modal').textContent.replace(/\\s+/g,' ').trim()`);
  if (!ok || !(await app.ev(`!!document.getElementById('mFlashOk')`))) return { prompt: txt };
  await app.ev(`document.getElementById('mFlashOk').click()`);
  const t0 = Date.now();
  await app.waitFor(`/Pendrive (pronto|atualizado)|Não foi possível/.test(document.getElementById('modal').textContent)`, 300000);
  return { confirm: txt, done: await app.ev(`document.getElementById('modal').textContent.replace(/\\s+/g,' ').trim()`), secs: Math.round((Date.now() - t0) / 1000) };
}

(async () => {
  try {
    killTest();
    fs.rmSync(FLASH, { recursive: true, force: true }); fs.mkdirSync(FLASH, { recursive: true });
    fs.rmSync(path.join(S, 'other'), { recursive: true, force: true });
    fs.mkdirSync(path.join(S, 'links'), { recursive: true });

    // ---------- 1) computador principal cria o pendrive (cópia completa) ----------
    let app = await open(path.join(MAIN, 'Canudo.exe'), 9341, 'index.html');
    await sleep(2500);
    await app.ev(`document.querySelectorAll('#modal [data-close]').forEach(b=>b.click()); 1`);
    let r = await makeFlash(app);
    check('1ª vez: cópia completa', /Pendrive pronto/.test(r.done || ''), (r.done || r.prompt || '').slice(0, 120) + ` (${r.secs}s)`);
    check('pendrive tem sincronia.json', fs.existsSync(path.join(FLASH, 'Canudo', 'dados', 'sincronia.json')));

    // ---------- "outro computador" instalado com essa cópia ----------
    fs.cpSync(path.join(FLASH, 'Canudo'), OTHER, { recursive: true, preserveTimestamps: true });
    fs.rmSync(path.join(OTHER, 'pendrive.txt'));
    fs.rmSync(path.join(OTHER, 'dados', 'sincronia.json'));
    const oj = readJ(path.join(OTHER, 'dados', 'formatura.json'));
    oj.settings.sinkId = 'SAIDA-DO-OUTRO-PC'; oj.settings.master = 0.55; oj.settings.setupHost = 'OUTRO-PC';
    oj.show.entrada.played = [oj.items[0].id];
    fs.writeFileSync(path.join(OTHER, 'dados', 'formatura.json'), JSON.stringify(oj, null, 1));

    // ---------- 2) 2ª vez sem mudança: rápido, nada copiado, sem pergunta ----------
    r = await makeFlash(app);
    check('2ª vez sem mudanças: não pergunta nada do pendrive', !!r.done, (r.prompt || '').slice(0, 100));
    check('2ª vez sem mudanças: só a lista', /atualizado/.test(r.done || '') && /nenhuma música nova/.test(r.done || ''), (r.done || '').slice(0, 140) + ` (${r.secs}s)`);

    // ---------- 3) mudanças no principal ----------
    const newSong = path.join(S, 'musica-nova-teste.wav'); wav(newSong, 4, 440);
    const names = await app.ev(`(async () => {
      const D = __app.D, it = D.items;
      const absent = it.slice(5, 10).find((x) => !x.absent); absent.absent = true;
      const removed = it.splice(10, 1)[0];
      const swap = it[3]; [swap.songs.entrada, swap.songs.diploma] = [swap.songs.diploma, swap.songs.entrada];
      const moved = it.splice(0, 1)[0]; it.splice(2, 0, moved);
      const nw = JSON.parse(JSON.stringify(it[1])); nw.id = 'teste' + Date.now(); nw.name = 'Aluno Novo Teste'; nw.fullName = 'ALUNO NOVO TESTE'; nw.absent = false;
      nw.songs.entrada = Object.assign({}, nw.songs.entrada, { file: '', songTitle: '', startSet: false });
      it.push(nw);
      await __app.importSong(it[it.length - 1], 'entrada', ${JSON.stringify(newSong)});
      saveNow();
      // a música do aluno removido também é apagada deste computador (para testar a limpeza do pendrive)
      for (const f of [removed.songs.entrada.file, removed.songs.diploma.file].filter(Boolean)) {
        if (!it.some((i) => i.songs.entrada.file === f || i.songs.diploma.file === f)) require('fs').unlinkSync(require('path').join(SONGS_DIR, f));
      }
      return { absent: absent.name, removed: removed.name, swap: swap.name, moved: moved.name, removedFiles: [removed.songs.entrada.file, removed.songs.diploma.file].filter(Boolean) };
    })()`);
    console.log('mudanças:', JSON.stringify(names));
    r = await makeFlash(app);
    check('3ª vez (com mudanças): não pergunta nada e atualiza', /atualizado/.test(r.done || ''), (r.prompt || r.done || '').slice(0, 160) + ` (${r.secs}s)`);
    check('confirmação mostra "só o que mudou"', /só o que mudou/.test(r.confirm || ''), (r.confirm || '').slice(0, 200));
    const fj = readJ(path.join(FLASH, 'Canudo', 'dados', 'formatura.json'));
    check('pendrive: aluno removido saiu', !fj.items.some((i) => i.name === names.removed));
    check('pendrive: música apagada no principal sumiu do pendrive', names.removedFiles.length > 0 && names.removedFiles.every((f) => !fs.existsSync(path.join(FLASH, 'Canudo', 'dados', 'musicas', f))), names.removedFiles.join(', '));
    check('pendrive: mesmas músicas do principal', fs.readdirSync(path.join(MAIN, 'dados', 'musicas')).sort().join('|') === fs.readdirSync(path.join(FLASH, 'Canudo', 'dados', 'musicas')).sort().join('|'));
    const newFile = fj.items.find((i) => i.name === 'Aluno Novo Teste').songs.entrada.file;
    check('pendrive: música nova copiada', !!newFile && fs.existsSync(path.join(FLASH, 'Canudo', 'dados', 'musicas', newFile)));
    check('sem erros no principal', app.errors.length === 0, app.errors.join(' | '));
    app.close(); killTest(); await sleep(1500);

    // ---------- 4) outro computador: abre pelo pendrive ----------
    const env = { FORMATURA_FORCE_FLASH: '1', FORMATURA_HOME: path.join(S, 'other'), FORMATURA_SHORTCUT_DIR: path.join(S, 'links') };
    let inst = await open(path.join(FLASH, 'Canudo', 'Canudo.exe'), 9342, 'installer.html', env);
    await inst.waitFor(`__inst.info() && !document.getElementById('vChoose').classList.contains('hidden')`);
    check('opção "Deixar igual" aparece', await inst.ev(`!document.getElementById('btnSync').classList.contains('hidden')`));
    await inst.shot('s1-opcoes.png');
    await inst.ev(`document.getElementById('btnSync').click(); 1`);
    await inst.waitFor(`!!__inst.syncPlan()`);
    await sleep(300);
    const plan = await inst.ev(`__inst.syncPlan()`);
    const d = plan.diff;
    check('resumo: aluno novo', d.added.some((x) => x.name === 'Aluno Novo Teste'), JSON.stringify(d.added));
    check('resumo: aluno removido', d.removed.some((x) => x.name === names.removed));
    check('resumo: não vai participar', d.absent.some((x) => x.name === names.absent));
    check('resumo: músicas trocadas (2 da troca)', d.songs.filter((x) => x.name === names.swap).length === 2, JSON.stringify(d.songs.map((s) => s.name + ':' + s.slot)));
    check('resumo: ordem mudou', d.orderChanged);
    check('resumo: programa igual, não copia', plan.program === false);
    check('resumo: copia só 1 arquivo novo', plan.files === 1, `${plan.files} arquivo(s)`);
    await inst.shot('s2-resumo.png');
    await inst.ev(`document.getElementById('btnSyncGo').click(); 1`);
    const ok = await inst.waitFor(`!document.getElementById('vDone').classList.contains('hidden') || !!document.getElementById('copyErr').textContent`, 120000);
    check('aplicou sem erro', ok && !(await inst.ev(`document.getElementById('copyErr').textContent`)), await inst.ev(`document.getElementById('copyErr').textContent`));
    await inst.shot('s3-pronto.png');
    inst.close(); await sleep(3500); killTest(); await sleep(1500);

    const after = readJ(path.join(OTHER, 'dados', 'formatura.json'));
    const fresh = readJ(path.join(FLASH, 'Canudo', 'dados', 'formatura.json'));
    check('outro PC: lista igual à do pendrive', JSON.stringify(after.items) === JSON.stringify(fresh.items) && JSON.stringify(after.classes) === JSON.stringify(fresh.classes));
    check('outro PC: saída de som/volume/configuração dele mantidos', after.settings.sinkId === 'SAIDA-DO-OUTRO-PC' && after.settings.master === 0.55 && after.settings.setupHost === 'OUTRO-PC');
    check('outro PC: progresso da cerimônia dele mantido', JSON.stringify(after.show.entrada.played) === JSON.stringify([oj.items[0].id]));
    check('outro PC: música nova chegou', fs.existsSync(path.join(OTHER, 'dados', 'musicas', newFile)));
    check('outro PC: backup da lista antiga', fs.readdirSync(path.join(OTHER, 'dados', 'backups')).some((f) => f.startsWith('antes-de-igualar')));
    check('outro PC: registro de sincronia', fs.existsSync(path.join(OTHER, 'dados', 'sincronia.json')));
    check('outro PC: programa não foi recopiado', !fs.readdirSync(path.join(S, 'other')).some((f) => /programa antigo|copiando/.test(f)));

    // ---------- 5) de novo: nada muda; depois alguém mexe no outro PC → aviso ----------
    inst = await open(path.join(FLASH, 'Canudo', 'Canudo.exe'), 9343, 'installer.html', env);
    await inst.waitFor(`__inst.info() && !document.getElementById('vChoose').classList.contains('hidden')`);
    await inst.ev(`__inst.reviewSync()`);
    let p2 = await inst.ev(`__inst.syncPlan()`);
    check('2ª atualização: "já está igual"', p2.diff.none && p2.files === 0 && p2.localEdited === false, JSON.stringify(p2.diff).slice(0, 150));
    const o2 = readJ(path.join(OTHER, 'dados', 'formatura.json'));
    o2.items[7].absent = !o2.items[7].absent;
    fs.writeFileSync(path.join(OTHER, 'dados', 'formatura.json'), JSON.stringify(o2, null, 1));
    await inst.ev(`__inst.reviewSync()`);
    p2 = await inst.ev(`__inst.syncPlan()`);
    check('mudança feita no outro PC é avisada', p2.localEdited === true);
    await inst.shot('s4-aviso.png');
    check('sem erros no instalador', inst.errors.length === 0, inst.errors.join(' | '));
    inst.close();
  } catch (e) { res.push('ERRO ' + e.stack); console.log(e.stack); }
  killTest();
  console.log('\n' + res.join('\n'));
  process.exit(0);
})();
