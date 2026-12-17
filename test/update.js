// Teste de atualizar pelo pendrive um computador que já tem o programa.
// Uso: node test/update.js <pastaTeste> <dadosReais>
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
const winPath = (d) => d.replace(/\//g, '\\');
const killUnder = (dir) => { try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${winPath(dir)}*' } | Stop-Process -Force"`); } catch {} };
const countUnder = (dir) => +execSync(`powershell -NoProfile -Command "(Get-Process | Where-Object { $_.Path -like '${winPath(dir)}*' -and $_.MainWindowTitle -ne '' }).Count"`).toString().trim();
const readJ = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

async function connect(port) {
  let t;
  for (let i = 0; i < 80 && !t; i++) {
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
  for (let i = 0; i < 60; i++) { try { if (await ev(`!!(window.__inst && __inst.info())`)) break; } catch {} await sleep(250); }
  return { ev, shot, close: () => ws.close() };
}
async function waitDone(c) {
  for (let i = 0; i < 300; i++) {
    await sleep(500);
    try {
      if (await c.ev(`!document.getElementById('vDone').classList.contains('hidden')`)) return 'done';
      if (await c.ev(`!document.getElementById('copyErrBtns').classList.contains('hidden')`)) return 'error: ' + await c.ev(`document.getElementById('copyErr').textContent`);
    } catch { return 'closed'; }
  }
  return 'timeout';
}

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const HOME = path.join(OUT, 'computador');
  const PC = path.join(HOME, 'Formatura Carlos Fries');
  const USB = path.join(OUT, 'pendrive', 'Formatura Carlos Fries');
  const LNK = path.join(OUT, 'atalhos');
  const noBackups = { recursive: true, filter: (s) => !/[\\/]backups([\\/]|$)/.test(s) };
  // computador: programa + dados reais, com uma mudança feita só aqui
  fs.cpSync(DIST, PC, { recursive: true });
  fs.cpSync(SEED, path.join(PC, 'dados'), noBackups);
  const local = readJ(path.join(PC, 'dados', 'formatura.json'));
  local.items[2].note = 'OBS FEITA NESTE COMPUTADOR';
  fs.writeFileSync(path.join(PC, 'dados', 'formatura.json'), JSON.stringify(local));
  // pendrive: programa "novo" (arquivo marcador) + dados com música nova e uma diferente
  fs.cpSync(DIST, USB, { recursive: true });
  fs.writeFileSync(path.join(USB, 'versao-nova.txt'), 'nova');
  fs.cpSync(SEED, path.join(USB, 'dados'), noBackups);
  fs.writeFileSync(path.join(USB, 'pendrive.txt'), 'pendrive');
  const flash = readJ(path.join(USB, 'dados', 'formatura.json'));
  const semMusica = flash.items.find((i) => !i.absent && !i.songs.entrada.file);
  const donor = flash.items.find((i) => i.songs.entrada.file && i.songs.diploma.file);
  fs.copyFileSync(path.join(USB, 'dados', 'musicas', donor.songs.entrada.file), path.join(USB, 'dados', 'musicas', 'aluno-novo.m4a'));
  semMusica.songs.entrada = Object.assign({}, donor.songs.entrada, { file: 'aluno-novo.m4a', songTitle: 'Música do aluno que faltava', start: 12.5 });
  const other = flash.items.find((i) => i.id !== donor.id && i.songs.diploma.file);
  fs.copyFileSync(path.join(USB, 'dados', 'musicas', donor.songs.diploma.file), path.join(USB, 'dados', 'musicas', 'trocada.m4a'));
  other.songs.diploma = Object.assign({}, other.songs.diploma, { file: 'trocada.m4a', songTitle: 'Escolhida no pendrive' });
  fs.writeFileSync(path.join(USB, 'dados', 'formatura.json'), JSON.stringify(flash));
  const env = Object.assign({}, process.env, { FORMATURA_FORCE_FLASH: '1', FORMATURA_HOME: HOME, FORMATURA_SHORTCUT_DIR: LNK });
  delete env.ELECTRON_RUN_AS_NODE;
  const itemsJson = () => JSON.stringify(readJ(path.join(PC, 'dados', 'formatura.json')).items);
  const songsBefore = fs.readdirSync(path.join(PC, 'dados', 'musicas')).length;

  try {
    // ---- 0. programa instalado em pasta diferente (ex.: Documentos): acha pelo ícone ----
    const ALT = path.join(OUT, 'documentos', 'Projetos', 'Formatura Carlos Fries');
    fs.cpSync(PC, ALT, { recursive: true });
    fs.mkdirSync(LNK, { recursive: true });
    execSync(`powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${winPath(path.join(LNK, 'Formatura Carlos Fries.lnk'))}'); $s.TargetPath='${winPath(path.join(ALT, EXE))}'; $s.Save()"`);
    spawn(path.join(USB, EXE), ['--remote-debugging-port=9359'], { env, stdio: 'ignore' });
    let c0 = await connect(9359);
    const d0 = await c0.ev(`__inst.info().dest + '|' + __inst.info().exists`);
    check('acha o programa onde o ícone da Área de Trabalho aponta', d0 === ALT + '|true', d0);
    c0.close(); killUnder(USB); await sleep(1500);
    fs.rmSync(path.join(LNK, 'Formatura Carlos Fries.lnk'));
    fs.rmSync(path.join(OUT, 'documentos'), { recursive: true, force: true });

    // ---- 1. telas de escolha ----
    spawn(path.join(USB, EXE), ['--remote-debugging-port=9360'], { env, stdio: 'ignore' });
    let c = await connect(9360);
    check('computador com programa: mostra as 3 opções', await c.ev(`!document.getElementById('updOpts').classList.contains('hidden') && document.getElementById('btnInstall').classList.contains('hidden')`));
    await c.shot('u1-opcoes.png');

    // ---- 2. programa aberto: avisa para fechar ----
    spawn(path.join(PC, EXE), [], { env: Object.assign({}, env, { FORMATURA_FORCE_FLASH: '' }), stdio: 'ignore' });
    for (let i = 0; i < 40 && countUnder(PC) < 1; i++) await sleep(500);
    await c.ev(`document.getElementById('btnProgram').click()`);
    const r0 = await waitDone(c);
    check('programa aberto neste computador: pede para fechar', /Feche o programa/.test(r0), r0);
    check('…e não estragou nada', fs.existsSync(path.join(PC, EXE)) && !fs.readdirSync(HOME).some((n) => /copiando|verificando|antigo/.test(n)), fs.readdirSync(HOME).join(' | '));
    killUnder(PC); await sleep(1500);

    // ---- 3. atualizar só o programa ----
    // computador com a versão antiga: ícone antigo "Formatura Carlos Fries" apontando para cá
    execSync(`powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${winPath(path.join(LNK, 'Formatura Carlos Fries.lnk'))}'); $s.TargetPath='${winPath(path.join(PC, 'Formatura Carlos Fries.exe'))}'; $s.Save()"`);
    const before = itemsJson();
    await c.ev(`document.getElementById('btnRetry').click()`);
    const r1 = await waitDone(c);
    check('"Atualizar só o programa" termina', r1 === 'done', r1);
    await c.shot('u2-programa-ok.png');
    c.close();
    for (let i = 0; i < 40 && countUnder(PC) < 1; i++) await sleep(500);
    killUnder(PC); killUnder(USB); await sleep(1500);
    check('programa novo instalado', fs.existsSync(path.join(PC, 'versao-nova.txt')));
    check('versão antiga (pasta "Formatura Carlos Fries") foi encontrada e atualizada', fs.existsSync(path.join(PC, 'Canudo.exe')));
    check('ícone novo "Canudo" criado e o antigo removido', fs.existsSync(path.join(LNK, 'Canudo.lnk')) && !fs.existsSync(path.join(LNK, 'Formatura Carlos Fries.lnk')), fs.readdirSync(LNK).join(' | '));
    check('lista deste computador intocada (inclusive a observação)', itemsJson() === before && itemsJson().includes('OBS FEITA NESTE COMPUTADOR'));
    check('músicas deste computador intocadas', fs.readdirSync(path.join(PC, 'dados', 'musicas')).length === songsBefore);
    check('não sobrou pasta temporária', !fs.readdirSync(HOME).some((n) => /copiando|verificando|antigo/.test(n)), fs.readdirSync(HOME).join(' | '));

    // ---- 4. trazer as músicas novas ----
    spawn(path.join(USB, EXE), ['--remote-debugging-port=9361'], { env, stdio: 'ignore' });
    c = await connect(9361);
    await c.ev(`document.getElementById('btnMerge').click()`);
    for (let i = 0; i < 40; i++) { if (await c.ev(`!!__inst.plan()`)) break; await sleep(250); }
    const plan = await c.ev(`__inst.plan()`);
    check('revisão: 1 música nova (' + semMusica.name + ')', plan.adds.length === 1 && plan.adds[0].localId === semMusica.id, plan.adds.map((a) => a.name).join());
    check('revisão: 1 diferença para escolher', plan.conflicts.length === 1 && plan.conflicts[0].localId === other.id);
    await c.shot('u3-revisao.png');
    await c.ev(`document.querySelector('input[value=flash]').click(); document.getElementById('alsoProgram').checked = false; document.getElementById('btnMergeGo').click()`);
    const r2 = await waitDone(c);
    check('"Trazer as músicas novas" termina', r2 === 'done', r2);
    const txt = await c.ev(`document.getElementById('doneTxt').innerText`).catch(() => '');
    check('mensagem final conta o que mudou', /1 música\(s\) nova\(s\), 1 trocada/.test(txt), txt.split('\n')[0]);
    c.close();
    for (let i = 0; i < 40 && countUnder(PC) < 1; i++) await sleep(500);
    check('depois de aplicar, o programa abre sozinho', countUnder(PC) >= 1);
    killUnder(PC); killUnder(USB); await sleep(1500);
    const after = readJ(path.join(PC, 'dados', 'formatura.json'));
    const h = after.items.find((i) => i.id === semMusica.id);
    check('o aluno que faltava ganhou a música, com o início marcado', h.songs.entrada.file === 'aluno-novo.m4a' && h.songs.entrada.start === 12.5);
    check('arquivo da música copiado', fs.existsSync(path.join(PC, 'dados', 'musicas', 'aluno-novo.m4a')));
    check('a diferença usou a escolha "do pendrive"', after.items.find((i) => i.id === other.id).songs.diploma.file === 'trocada.m4a' && fs.existsSync(path.join(PC, 'dados', 'musicas', 'trocada.m4a')));
    check('observação feita neste computador continua', after.items.some((i) => i.note === 'OBS FEITA NESTE COMPUTADOR'));
    check('ordem deste computador continua', after.items.map((i) => i.id).join() === local.items.map((i) => i.id).join());
    check('lista de antes guardada no backup', fs.readdirSync(path.join(PC, 'dados', 'backups')).some((n) => n.startsWith('antes-de-trazer-do-pendrive')));

    // ---- 5. trazer de novo: nada novo ----
    spawn(path.join(USB, EXE), ['--remote-debugging-port=9362'], { env, stdio: 'ignore' });
    c = await connect(9362);
    await c.ev(`document.getElementById('btnMerge').click()`);
    for (let i = 0; i < 40; i++) { if (await c.ev(`!!__inst.plan()`)) break; await sleep(250); }
    check('2ª vez: "Nada novo"', /Nada novo/.test(await c.ev(`document.getElementById('mergeBody').innerText`)));

    // ---- 6. substituir tudo ----
    await c.ev(`document.getElementById('btnMergeBack').click(); __inst.install()`);
    const r3 = await waitDone(c);
    c.close();
    await sleep(3000);
    killUnder(PC); killUnder(USB); await sleep(1500);
    const repl = readJ(path.join(PC, 'dados', 'formatura.json'));
    check('"Substituir tudo": fica igual ao pendrive', r3 === 'done' && !repl.items.some((i) => i.note === 'OBS FEITA NESTE COMPUTADOR'), r3);
    check('…e guarda a cópia de antes como "(antiga …)"', fs.readdirSync(HOME).some((n) => n.includes('(antiga')));
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) { res.push('ERROR ' + e.stack); }
  killUnder(OUT);
  console.log(res.join('\n'));
  process.exit(0);
})();
