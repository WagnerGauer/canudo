// Teste do "pendrive para outra escola": cópia limpa -> COMECE AQUI -> instalar -> boas-vindas.
// Uso: node test/school.js <pastaTeste> <dadosReais>
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const [, , OUT, SEED] = process.argv;
const DIST = path.join(__dirname, '..', 'dist', 'Canudo-win32-x64');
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

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const PC1 = path.join(OUT, 'pc-carlos-fries', 'Formatura Carlos Fries');
  const USB = path.join(OUT, 'pendrive');
  const HOME2 = path.join(OUT, 'pc-outra-escola');
  const LNK = path.join(OUT, 'atalhos');
  fs.mkdirSync(USB, { recursive: true });
  fs.cpSync(DIST, PC1, { recursive: true });
  fs.cpSync(SEED, path.join(PC1, 'dados'), { recursive: true, filter: (s) => !/[\\/](backups|arquivos)([\\/]|$)/.test(s.slice(SEED.length)) });
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    // ---- 1. criar o pendrive para outra escola ----
    const p1 = spawn(path.join(PC1, 'Canudo.exe'), ['--remote-debugging-port=9410'], { env, stdio: 'ignore' });
    const a = await connect(9410);
    for (let i = 0; i < 240; i++) { try { if (await a.ev(`document.readyState === 'complete' && typeof closeModal === 'function' && !!(window.__app && __app.D)`)) break; } catch {} await sleep(250); }
    await a.ev(`closeModal(); setTab('settings'); 1`); await sleep(300);
    check('botão "Criar pendrive para outra escola"', await a.ev(`!!document.getElementById('sSchoolFlash')`));
    // pastas "Canudo" que já existem e não podem ser apagadas
    const snap = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).sort().map((r) => {
      const p = path.join(dir, r); return r + ':' + (fs.statSync(p).isFile() ? fs.readFileSync(p).toString('base64') : 'dir'); }).join('|');
    const list = (o) => JSON.stringify(Object.assign({ version: 2, event: {}, classes: [], items: [] }, o));
    const OCCUPIED = {
      'com alunos': { 'pendrive.txt': 'x', 'dados/formatura.json': list({ items: [{ id: 'a', name: 'Aluno Teste' }] }), 'dados/musicas/a.mp3': 'som' },
      'já configurada, sem alunos': { 'pendrive.txt': 'x', 'dados/formatura.json': list({}) },
      'instalada (sem pendrive.txt)': { 'dados/formatura.json': list({ newSchool: true }) },
      'limpa, mas com músicas': { 'pendrive.txt': 'x', 'dados/formatura.json': list({ newSchool: true }), 'dados/musicas/a.mp3': 'som' },
      'lista ilegível': { 'pendrive.txt': 'x', 'dados/formatura.json': '{quebrado' },
      'outra coisa': { 'foto.txt': 'x' },
    };
    await a.ev(`(() => { const { ipcRenderer } = require('electron'); const inv = ipcRenderer.invoke.bind(ipcRenderer);
      ipcRenderer.invoke = (ch, ...x) => ch === 'pick-folder' ? Promise.resolve(window.__pick) : inv(ch, ...x);
      return 1; })()`);
    const make = async (dir) => {
      await a.ev(`window.__pick = ${JSON.stringify(dir)}; closeModal(); document.getElementById('sSchoolFlash').click(); document.getElementById('mSchOk').click(); 1`);
      let t = '';
      for (let i = 0; i < 600 && !/pronto|Não foi possível/.test(t); i++) { await sleep(200); t = await a.ev(`document.getElementById('modalBox').innerText`); }
      return t;
    };
    let n = 0;
    for (const [what, files] of Object.entries(OCCUPIED)) {
      const drv = path.join(OUT, 'ocupado' + (++n));
      for (const [f, c] of Object.entries(files)) { const p = path.join(drv, 'Canudo', f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); }
      const before = snap(drv);
      const t = await make(drv);
      check(`pasta Canudo ${what}: recusa e não muda nada`, /Nada foi apagado/.test(t) && snap(drv) === before, t.replace(/\s+/g, ' ').slice(0, 60));
      if (n === 1) await a.shot('s0-recusa.png');
    }
    let ok = /pronto/.test(await make(USB));
    check('cópia limpa sem uso: pode ser refeita por cima', /pronto/.test(await make(USB)));
    check('pendrive para outra escola criado', ok, await a.ev(`document.getElementById('modalBox').innerText.split('\\n')[0]`));
    a.ws.close(); p1.kill(); await sleep(1500);
    const top = fs.readdirSync(USB).sort();
    check('no pendrive: COMECE AQUI + pasta "Canudo"', top.length === 2 && top.includes('▶ COMECE AQUI.cmd') && top.includes('Canudo'), top.join(' | '));
    const F = path.join(USB, 'Canudo');
    check('programa se chama "Canudo.exe" (sem o nome da escola)', fs.existsSync(path.join(F, 'Canudo.exe')) && !fs.readdirSync(F).some((n) => /Carlos Fries/.test(n)));
    check('SEM músicas, fotos e alunos daqui', !fs.existsSync(path.join(F, 'dados', 'musicas')) && !fs.existsSync(path.join(F, 'dados', 'fotos')) && JSON.parse(fs.readFileSync(path.join(F, 'dados', 'formatura.json'), 'utf8')).items.length === 0);
    const cmd = fs.readFileSync(path.join(USB, '▶ COMECE AQUI.cmd'), 'utf8');
    check('COMECE AQUI aponta para Canudo\\Canudo.exe', cmd.includes('%~dp0Canudo\\Canudo.exe') && !cmd.includes('Carlos Fries') && !cmd.includes('{{'));
    const leia = path.join(F, 'LEIA-ME - Como usar.txt');
    check('LEIA-ME sem o nome da nossa escola', !fs.existsSync(leia) || !/Carlos Fries/.test(fs.readFileSync(leia, 'utf8')));
    check('dados da nossa escola intactos', fs.readdirSync(path.join(PC1, 'dados', 'musicas')).length === fs.readdirSync(path.join(SEED, 'musicas')).length);

    // ---- 2. COMECE AQUI na outra escola ----
    const envFlash = Object.assign({}, env, { FORMATURA_FORCE_FLASH: '1', FORMATURA_HOME: HOME2, FORMATURA_SHORTCUT_DIR: LNK });
    spawn('cmd.exe', ['/c', path.join(USB, '▶ COMECE AQUI.cmd')], { env: envFlash, stdio: 'ignore', windowsHide: true });
    let opened = false;
    for (let i = 0; i < 30 && !opened; i++) { await sleep(500); opened = countUnder(F) >= 1; }
    check('dois cliques no COMECE AQUI abre o programa', opened);
    killUnder(F); await sleep(1500);
    spawn(path.join(F, 'Canudo.exe'), ['--remote-debugging-port=9411'], { env: envFlash, stdio: 'ignore' });
    const b = await connect(9411);
    for (let i = 0; i < 40; i++) { try { if (await b.ev(`!!(window.__inst && __inst.info())`)) break; } catch {} await sleep(250); }
    const ii = await b.ev(`__inst.info()`);
    check('tela de instalação: "nova escola" e destino "Canudo"', /nova escola/.test(await b.ev(`document.getElementById('instTitle').textContent`)) && ii.dest === path.join(HOME2, 'Canudo'), ii.dest);
    check('tela de instalação tem o crédito', /Wagner Gauer/.test(await b.ev(`document.body.innerText`)));
    await b.shot('s1-instalar.png');
    await b.ev(`document.getElementById('btnInstall').click(); 1`);
    let done = false;
    for (let i = 0; i < 240 && !done; i++) { await sleep(500); try { done = await b.ev(`!document.getElementById('vDone').classList.contains('hidden')`); } catch { break; } }
    check('instalou e mostrou "Pronto!"', done);
    const inst = path.join(HOME2, 'Canudo');
    let up = false;
    for (let i = 0; i < 60 && !up; i++) { await sleep(500); up = countUnder(inst) >= 1; }
    check('ícone "Canudo" criado', fs.existsSync(path.join(LNK, 'Canudo.lnk')));
    check('programa abriu sozinho', up);
    killUnder(inst); killUnder(F); await sleep(1500);

    // ---- 3. boas-vindas ----
    spawn(path.join(inst, 'Canudo.exe'), ['--remote-debugging-port=9412'], { env, stdio: 'ignore' });
    const c = await connect(9412);
    for (let i = 0; i < 40; i++) { try { if (await c.ev(`!!document.getElementById('wSchool')`)) break; } catch {} await sleep(250); }
    check('primeira vez: boas-vindas pedem o nome da escola', await c.ev(`!!document.getElementById('wSchool') && !document.getElementById('modal').classList.contains('hidden')`));
    check('lista começa vazia (só momentos padrão, sem músicas)', await c.ev(`__app.D.items.length === 0 && __app.D.moments.length === 5 && __app.D.moments.every(m => !m.songs.moment.file)`));
    check('assistente de computador novo não abre por cima', !(await c.ev(`!!document.querySelector('.wiz-hello')`)));
    await c.shot('s2-boas-vindas.png');
    await c.ev(`document.getElementById('wSchool').value = 'EEB Escola Teste'; document.querySelector('#wThemes .theme-card[data-theme=vinho]').click(); document.getElementById('wGo').click(); 1`);
    await sleep(800);
    check('depois: escola salva e título da janela', await c.ev(`__app.D.event.subtitle === 'EEB Escola Teste' && document.title.includes('EEB Escola Teste') && __app.D.settings.theme === 'vinho'`));
    check('depois: tela vazia oferece "Colar lista"', /Colar/.test(await c.ev(`document.body.innerText`)));
    await c.shot('s3-depois.png');
    c.ws.close(); killUnder(inst); await sleep(1200);
    // reabrir: não pergunta de novo
    spawn(path.join(inst, 'Canudo.exe'), ['--remote-debugging-port=9413'], { env, stdio: 'ignore' });
    const d = await connect(9413); await sleep(2500);
    check('reabrir: boas-vindas não aparecem de novo', !(await d.ev(`!!document.getElementById('wSchool')`)));

    // ---- 4. o pendrive Carlos Fries num computador da outra escola: não mistura ----
    d.ws.close(); killUnder(inst); await sleep(1200);
    const USB2 = path.join(OUT, 'pendrive-cf');
    fs.mkdirSync(USB2, { recursive: true });
    fs.cpSync(PC1, path.join(USB2, 'Formatura Carlos Fries'), { recursive: true });
    fs.writeFileSync(path.join(USB2, 'Formatura Carlos Fries', 'pendrive.txt'), 'x');
    // um atalho "Formatura Carlos Fries" apontando para a instalação da outra escola, como se fosse a mesma
    const LNK2 = path.join(OUT, 'atalhos2');
    fs.mkdirSync(LNK2, { recursive: true });
    const envF2 = Object.assign({}, env, { FORMATURA_FORCE_FLASH: '1', FORMATURA_HOME: HOME2, FORMATURA_SHORTCUT_DIR: LNK2 });
    spawn(path.join(USB2, 'Formatura Carlos Fries', 'Canudo.exe'), ['--remote-debugging-port=9414'], { env: envF2, stdio: 'ignore' });
    const e = await connect(9414);
    for (let i = 0; i < 40; i++) { try { if (await e.ev(`!!(window.__inst && __inst.info())`)) break; } catch {} await sleep(250); }
    await e.ev(`__inst.load(${JSON.stringify(inst)})`); await sleep(400);
    const i2 = await e.ev(`__inst.info()`);
    check('pendrive de outra escola: reconhece que é outra escola', i2.exists && i2.sameSchool === false && i2.destSchool === 'EEB Escola Teste', JSON.stringify({ s: i2.sameSchool, d: i2.destSchool }));
    check('…e esconde "Trazer as músicas" (nunca mistura)', await e.ev(`document.getElementById('btnMerge').classList.contains('hidden') && !document.getElementById('btnProgram').classList.contains('hidden')`));
    await e.shot('s4-outra-escola.png');
    e.ws.close(); killUnder(path.join(USB2, 'Formatura Carlos Fries'));
    // ---- 5. programa baixado da internet (sem pasta "dados"): também pergunta o nome da escola ----
    const DL = path.join(OUT, 'baixado', 'Canudo');
    fs.cpSync(DIST, DL, { recursive: true });
    const boot = async (port) => {
      spawn(path.join(DL, 'Canudo.exe'), [`--remote-debugging-port=${port}`], { env, stdio: 'ignore' });
      const x = await connect(port);
      for (let i = 0; i < 120; i++) { try { if (await x.ev(`document.readyState === 'complete' && !!(window.__app && __app.D)`)) break; } catch {} await sleep(250); }
      await sleep(1500); // as boas-vindas abrem 0,6 s depois
      return x;
    };
    const f1 = await boot(9415);
    check('baixado: boas-vindas pedem o nome da escola', await f1.ev(`!!document.getElementById('wSchool')`));
    check('baixado: sem alunos e sem o nome de outra escola', await f1.ev(`__app.D.items.length === 0 && __app.D.event.subtitle === '' && !document.title.includes('Carlos Fries')`), await f1.ev(`document.title`));
    await f1.shot('s5-baixado.png');
    await f1.ev(`document.getElementById('wSchool').value = 'EEB Baixada'; document.getElementById('wGo').click(); 1`);
    await sleep(800); f1.ws.close(); killUnder(DL); await sleep(1200);
    const f2 = await boot(9416);
    check('baixado, reabrir: escola salva e não pergunta de novo', await f2.ev(`__app.D.event.subtitle === 'EEB Baixada' && !document.getElementById('wSchool')`));
    f2.ws.close(); killUnder(DL);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (err) {
    res.push('ERROR ' + (err.stack || err));
  }
  killUnder(OUT);
  console.log(res.join('\n'));
  process.exit(0);
})();
