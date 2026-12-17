// Teste do pendrive: criar pendrive -> COMECE AQUI -> instalar -> assistente. Uso: node test/flash.js <pastaTeste> <dadosReais>
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const [, , OUT, SEED] = process.argv;
const DIST = path.join(__dirname, '..', 'dist', 'Canudo-win32-x64');
const EXE = 'Canudo.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, extra = '') => res.push(`${ok ? 'PASS' : 'FAIL'} ${n}${extra ? ' — ' + extra : ''}`);
const errors = [];

async function connect(port) {
  let t;
  for (let i = 0; i < 60 && !t; i++) {
    try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch {}
    if (!t) await sleep(500);
  }
  if (!t) throw new Error('sem página na porta ' + port);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } if (d.method === 'Runtime.exceptionThrown') errors.push(port + ': ' + (d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval'); return r.result.result.value; };
  const shot = async (f) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); };
  return { ev, shot, ws };
}
const killUnder = (dir) => { try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${dir.replace(/\//g, '\\')}*' } | Stop-Process -Force"`); } catch {} };
const countUnder = (dir) => +execSync(`powershell -NoProfile -Command "(Get-Process | Where-Object { $_.Path -like '${dir.replace(/\//g, '\\')}*' -and $_.MainWindowTitle -ne '' }).Count"`).toString().trim();
const listFiles = (d) => { const o = []; const w = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const f = path.join(p, e.name); e.isDirectory() ? w(f) : o.push(f); } }; w(d); return o; };

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const PC1 = path.join(OUT, 'pc-escritorio', 'Formatura Carlos Fries');
  const USB = path.join(OUT, 'pendrive');
  const HOME2 = path.join(OUT, 'pc-escola');
  const LNK = path.join(OUT, 'atalhos');
  fs.mkdirSync(USB, { recursive: true });
  fs.cpSync(DIST, PC1, { recursive: true });
  fs.cpSync(SEED, path.join(PC1, 'dados'), { recursive: true, filter: (s) => !/[\\\/]backups([\\\/]|$)/.test(s) });
  const nSeed = fs.readdirSync(path.join(SEED, 'musicas')).length, nPc1 = fs.readdirSync(path.join(PC1, 'dados', 'musicas')).length;
  if (nSeed !== nPc1) { console.log('ERROR cópia inicial do teste incompleta: ' + nPc1 + ' de ' + nSeed); process.exit(1); }
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    // ---- 1. criar pendrive no "computador do escritório" ----
    const p1 = spawn(path.join(PC1, EXE), ['--remote-debugging-port=9340'], { env, stdio: 'ignore' });
    const a = await connect(9340);
    await sleep(2000);
    check('computador de origem: assistente não abre sozinho', await a.ev(`document.getElementById('modal').classList.contains('hidden') && !!__app.D.settings.setupHost`));
    await a.ev(`setTab('settings')`);
    await sleep(300);
    check('botão "Criar pendrive" nas Configurações', await a.ev(`!!document.getElementById('sFlash')`));
    const info = await a.ev(`ipcRenderer.invoke('flash-info', ${JSON.stringify(USB)})`);
    check('flash-info calcula o tamanho', info.ok && info.need > 100e6 && !info.exists, Math.round(info.need / 1e6) + ' MB');
    const t0 = Date.now();
    const r = await a.ev(`ipcRenderer.invoke('make-flash', ${JSON.stringify(USB)})`);
    check('pendrive criado', r.ok, r.ok ? `${r.files} arquivos em ${((Date.now() - t0) / 1000).toFixed(1)}s` : r.error);
    a.ws.close(); p1.kill(); await sleep(1500);
    const top = fs.readdirSync(USB).sort();
    check('pendrive tem só 2 itens: COMECE AQUI + pasta', top.length === 2 && top.includes('\u25B6 COMECE AQUI.cmd') && top.includes('Canudo'), top.join(' | '));
    const flashApp = path.join(USB, 'Canudo');
    check('marcador de pendrive presente', fs.existsSync(path.join(flashApp, 'pendrive.txt')));
    check('backups não foram para o pendrive', !fs.existsSync(path.join(flashApp, 'dados', 'backups')));
    const songsSrc = fs.readdirSync(path.join(PC1, 'dados', 'musicas')).length;
    check('todas as músicas no pendrive', fs.readdirSync(path.join(flashApp, 'dados', 'musicas')).length === songsSrc, songsSrc + ' arquivos');
    check('app.asar copiado inteiro (como arquivo)', fs.statSync(path.join(flashApp, 'resources', 'app.asar')).size === fs.statSync(path.join(DIST, 'resources', 'app.asar')).size);
    console.log('cmd:', JSON.stringify(fs.readFileSync(path.join(USB, '\u25B6 COMECE AQUI.cmd'), 'utf8')));

    // ---- 2. COMECE AQUI no "computador da escola" ----
    const envFlash = Object.assign({}, env, { FORMATURA_FORCE_FLASH: '1', FORMATURA_HOME: HOME2, FORMATURA_SHORTCUT_DIR: LNK });
    spawn('cmd.exe', ['/c', path.join(USB, '\u25B6 COMECE AQUI.cmd')], { env: envFlash, stdio: 'ignore', windowsHide: true });
    let opened = false;
    for (let i = 0; i < 30 && !opened; i++) { await sleep(500); opened = countUnder(flashApp) >= 1; }
    check('dois cliques no COMECE AQUI abre o programa', opened);
    killUnder(flashApp); await sleep(1500);

    const p2 = spawn(path.join(flashApp, EXE), ['--remote-debugging-port=9341'], { env: envFlash, stdio: 'ignore' });
    const b = await connect(9341);
    for (let i = 0; i < 40; i++) { try { if (await b.ev(`!!(window.__inst && __inst.info())`)) break; } catch {} await sleep(250); }
    check('abrindo do pendrive aparece a tela de instalação', await b.ev(`location.href.includes('installer.html') && !document.getElementById('vChoose').classList.contains('hidden')`));
    const ii = await b.ev(`__inst.info()`);
    check('destino padrão = pasta do usuário', ii.dest === path.join(HOME2, 'Canudo') && !ii.exists, ii.dest);
    await b.shot('f1-instalar.png');
    await b.ev(`document.getElementById('btnInstall').click()`);
    let done = false;
    for (let i = 0; i < 240 && !done; i++) { await sleep(500); try { done = await b.ev(`!document.getElementById('vDone').classList.contains('hidden')`); } catch { break; } }
    check('copiou e mostrou "Pronto!"', done);
    try { await b.shot('f2-pronto.png'); } catch {}
    const inst = path.join(HOME2, 'Canudo');
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = countUnder(inst) >= 1; }
    check('programa instalado na pasta do usuário', fs.existsSync(path.join(inst, EXE)) && fs.existsSync(path.join(inst, 'dados', 'formatura.json')));
    check('sem marcador de pendrive na cópia instalada', !fs.existsSync(path.join(inst, 'pendrive.txt')));
    check('mesmo número de arquivos', listFiles(inst).filter((f) => !/[\\\/]backups[\\\/]/.test(f)).length === listFiles(flashApp).length - 1, listFiles(flashApp).length - 1 + ' arquivos');
    check('ícones criados (Área de Trabalho/Iniciar)', fs.existsSync(path.join(LNK, 'Canudo.lnk')));
    check('depois de instalar, o programa novo abriu sozinho', up);
    check('tela de instalação fechou', countUnder(flashApp) === 0);
    killUnder(inst); killUnder(flashApp); await sleep(1500);

    // ---- 3. assistente num computador novo ----
    const jf = path.join(inst, 'dados', 'formatura.json');
    const j = JSON.parse(fs.readFileSync(jf, 'utf8')); j.settings.setupHost = 'COMPUTADOR-DO-ESCRITORIO'; fs.writeFileSync(jf, JSON.stringify(j));
    const p3 = spawn(path.join(inst, EXE), ['--remote-debugging-port=9342'], { env, stdio: 'ignore' });
    const c = await connect(9342);
    for (let i = 0; i < 60; i++) { try { if (await c.ev(`!!document.querySelector('.wiz-hello')`)) break; } catch {} await sleep(250); }
    check('computador novo: assistente abre sozinho', await c.ev(`!document.getElementById('modal').classList.contains('hidden') && !!document.querySelector('.wiz-hello')`));
    await c.shot('f3-assistente-som.png');
    check('passo 1: lista de saídas de som', await c.ev(`document.getElementById('wSink').options.length >= 1`));
    await c.ev(`Engine.setMaster(0); document.getElementById('wTest').click()`);
    await sleep(300);
    check('som de teste toca', await c.ev(`Engine.state().active && Engine.state().source === 'test'`));
    await sleep(2600);
    check('som de teste para sozinho', await c.ev(`!Engine.state().active`));
    await c.ev(`document.getElementById('wNext').click()`); await sleep(800);
    check('passo 2: telão (conta as telas)', /tela/.test(await c.ev(`document.getElementById('wDisp').textContent`)));
    await c.shot('f4-assistente-telao.png');
    await c.ev(`document.getElementById('wNext').click()`); await sleep(400);
    const lst = await c.ev(`document.getElementById('modalBox').innerText`);
    check('passo 3: lista com prontos e arquivos', /prontos/.test(lst) && /arquivos de música estão aqui/.test(lst), lst.split('\n').filter((l) => /prontos|arquivos/.test(l)).join(' / '));
    await c.shot('f5-assistente-lista.png');
    await c.ev(`document.getElementById('wNext').click()`); await sleep(300);
    await c.shot('f6-assistente-pronto.png');
    await c.ev(`document.getElementById('wLock').click()`); await sleep(500);
    check('"Ir para a cerimônia" abre a confirmação do modo cerimônia', await c.ev(`currentTab === 'show' && !!(document.getElementById('mLockOk') || document.getElementById('mLockFresh'))`));
    check('não abre de novo no mesmo computador', await c.ev(`__app.D.settings.setupHost === require('os').hostname()`));
    c.ws.close(); killUnder(inst); await sleep(1500);

    // ---- 4. COMECE AQUI de novo: já existe cópia ----
    const p4 = spawn(path.join(flashApp, EXE), ['--remote-debugging-port=9343'], { env: envFlash, stdio: 'ignore' });
    const d = await connect(9343);
    for (let i = 0; i < 40; i++) { try { if (await d.ev(`!!(window.__inst && __inst.info())`)) break; } catch {} await sleep(250); }
    check('2ª vez: avisa que já existe cópia', await d.ev(`__inst.info().exists && !document.getElementById('existsBox').classList.contains('hidden') && !document.getElementById('btnOpenExisting').classList.contains('hidden')`));
    await d.shot('f7-ja-existe.png');
    await d.ev(`document.getElementById('btnInstall').click()`);
    done = false;
    for (let i = 0; i < 240 && !done; i++) { await sleep(500); try { done = await d.ev(`!document.getElementById('vDone').classList.contains('hidden')`); } catch { break; } }
    await sleep(4000);
    const olds = fs.readdirSync(HOME2).filter((n) => n.includes('(antiga'));
    check('substituiu e guardou a antiga', done && olds.length === 1 && fs.existsSync(path.join(inst, EXE)), olds.join());
    killUnder(inst); killUnder(flashApp);

    // ---- 5. aluno sem música: músicas colocadas em OUTRO computador e levadas no pendrive ----
    // o pendrive tem uma cópia de VERSÃO ANTIGA (pasta com o nome antigo "Formatura Carlos Fries")
    const oldApp = path.join(USB, 'Formatura Carlos Fries');
    fs.renameSync(flashApp, oldApp);
    const usbJ = path.join(oldApp, 'dados', 'formatura.json');
    const uj = JSON.parse(fs.readFileSync(usbJ, 'utf8'));
    const hen = uj.items.find((i) => !i.absent && !i.songs.entrada.file);
    const donor = uj.items.find((i) => i.songs.entrada.file);
    fs.copyFileSync(path.join(oldApp, 'dados', 'musicas', donor.songs.entrada.file), path.join(oldApp, 'dados', 'musicas', 'aluno-outro-pc.m4a'));
    hen.songs.entrada = Object.assign({}, donor.songs.entrada, { file: 'aluno-outro-pc.m4a', songTitle: 'Do outro computador', start: 7 });
    fs.writeFileSync(usbJ, JSON.stringify(uj));
    // e este computador ganhou uma música nova que o pendrive não tem
    const pcJ = path.join(PC1, 'dados', 'formatura.json');
    const pj = JSON.parse(fs.readFileSync(pcJ, 'utf8'));
    const other = pj.items.find((i) => i.id !== hen.id && !i.absent && !i.songs.diploma.file) || pj.items.find((i) => i.id !== hen.id && i.songs.diploma.file);
    fs.copyFileSync(path.join(PC1, 'dados', 'musicas', donor.songs.entrada.file), path.join(PC1, 'dados', 'musicas', 'nova-neste-pc.m4a'));
    other.songs.diploma = Object.assign({}, donor.songs.entrada, { file: 'nova-neste-pc.m4a', songTitle: 'Nova neste PC' });
    fs.writeFileSync(pcJ, JSON.stringify(pj));
    const p5 = spawn(path.join(PC1, EXE), ['--remote-debugging-port=9345'], { env, stdio: 'ignore' });
    const e5 = await connect(9345);
    await sleep(2500);
    // clica no botão de verdade (a escolha da pasta é simulada)
    await e5.ev(`(() => { const ipc = require('electron').ipcRenderer; const o = ipc.invoke.bind(ipc); ipc.invoke = (c, ...a) => c === 'pick-folder' ? Promise.resolve(${JSON.stringify(USB)}) : o(c, ...a); closeModal(); setTab('settings'); document.getElementById('sFlash').click(); return 1; })()`);
    let asked = false;
    for (let i = 0; i < 40 && !asked; i++) { await sleep(250); asked = await e5.ev(`!!document.getElementById('bfYes')`); }
    check('"Criar pendrive" avisa que o pendrive (cópia de versão antiga) tem músicas deste outro computador', asked && /Do outro computador/.test(await e5.ev(`document.getElementById('modalBox').innerText`)));
    await e5.shot('f8-trazer-do-pendrive.png');
    await e5.ev(`document.getElementById('bfYes').click()`);
    let okBtn = false;
    for (let i = 0; i < 40 && !okBtn; i++) { await sleep(250); okBtn = await e5.ev(`!!document.getElementById('mFlashOk')`); }
    check('trouxe para este computador', await e5.ev(`__app.byId(${JSON.stringify(hen.id)}).songs.entrada.file === 'aluno-outro-pc.m4a'`) && fs.existsSync(path.join(PC1, 'dados', 'musicas', 'aluno-outro-pc.m4a')));
    await e5.ev(`document.getElementById('mFlashOk').click()`);
    let fin = false;
    for (let i = 0; i < 240 && !fin; i++) { await sleep(500); fin = await e5.ev(`/Pendrive pronto/.test(document.getElementById('modalBox').innerText)`); }
    check('pendrive atualizado', fin);
    check('cópia antiga saiu do pendrive, ficou só "Canudo"', !fs.existsSync(oldApp) && fs.existsSync(path.join(flashApp, EXE)), fs.readdirSync(USB).join(' | '));
    const uj2 = JSON.parse(fs.readFileSync(path.join(flashApp, 'dados', 'formatura.json'), 'utf8'));
    check('pendrive novo tem as músicas do outro computador E as deste', uj2.items.find((i) => i.id === hen.id).songs.entrada.file === 'aluno-outro-pc.m4a'
      && uj2.items.find((i) => i.id === other.id).songs.diploma.file === 'nova-neste-pc.m4a'
      && fs.existsSync(path.join(flashApp, 'dados', 'musicas', 'aluno-outro-pc.m4a')) && fs.existsSync(path.join(flashApp, 'dados', 'musicas', 'nova-neste-pc.m4a')));
    check('backup da lista de antes', fs.readdirSync(path.join(PC1, 'dados', 'backups')).some((n) => n.startsWith('antes-de-trazer-do-pendrive')));
    await e5.ev(`__app.makeFlash(${JSON.stringify(USB)}); 1`);
    let direct = false;
    for (let i = 0; i < 40 && !direct; i++) { await sleep(250); direct = await e5.ev(`!!document.getElementById('mFlashOk')`); }
    check('2ª vez, tudo igual: vai direto, sem perguntar', direct && !(await e5.ev(`!!document.getElementById('bfYes')`)));
    e5.ws.close(); killUnder(PC1); await sleep(1500);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) { res.push('ERROR ' + e.stack); }
  killUnder(OUT);
  console.log(res.join('\n'));
  process.exit(0);
})();
