// Teste do modo cerimônia, desfazer, encontrar aluno. Uso: node test/ceremony.js <pastaSaida> <pastaDadosParaCopiar>
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const DATA = path.join(OUT, 'dados-teste');
fs.rmSync(DATA, { recursive: true, force: true });
fs.cpSync(process.argv[3], DATA, { recursive: true });

const electron = require(path.join(__dirname, '..', 'node_modules', 'electron'));
let app;
const launch = () => (app = spawn(electron, ['.', '--remote-debugging-port=9338'], {
  cwd: path.join(__dirname, '..'),
  env: Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA }),
  stdio: 'ignore',
}));
launch();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const res = [];
  const check = (n, ok, info = '') => res.push((ok ? 'PASS ' : 'FAIL ') + n + (info ? ' — ' + info : ''));
  try {
    let t;
    for (let i = 0; i < 60 && !t; i++) {
      try { t = (await (await fetch('http://127.0.0.1:9338/json')).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {}
      if (!t) await sleep(500);
    }
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    let id = 0; const pend = new Map(); const errors = [];
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && pend.has(msg.id)) { pend.get(msg.id)(msg); pend.delete(msg.id); }
      if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    };
    await new Promise((r) => (ws.onopen = r));
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
    const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.result.data, 'base64')); };
    const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1 });
    const key = async (k, code, mods = 0) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, modifiers: mods, windowsVirtualKeyCode: k === 'ArrowRight' ? 39 : 37 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers: mods }); };

    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(1500);
    await ev('__app.Engine.setMaster(0)');

    const keyRaw = async (k, code, vk, mods = 0) => { await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, modifiers: mods, windowsVirtualKeyCode: vk }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers: mods, windowsVirtualKeyCode: vk }); };
    const space = () => keyRaw(' ', 'Space', 32);
    const st = () => ev('__app.Engine.state()');
    const nm = (id) => ev(`(__app.byId(${JSON.stringify(id)})||{}).name`);
    const itemsWithSong = await ev(`__app.D.items.filter(i => !i.absent && i.songs.entrada.file && i.songs.entrada.startSet).map(i => i.id)`);
    // começa a cerimônia do zero, na entrada, com os 3 primeiros alunos que têm música
    await ev(`(() => { const d = __app.D; d.show.phase = 'entrada'; d.show.entrada = { nowId: null, nextId: ${JSON.stringify(itemsWithSong[0])}, played: [] }; __app.setTab('show'); return 1; })()`);
    await sleep(400);

    // ---- 0. aviso de parte já começada (ensaio) ----
    await ev(`__app.D.show.entrada.played = [${JSON.stringify(itemsWithSong[0])}]; document.getElementById('btnLock').click()`);
    await sleep(300);
    check('com chamados salvos, pergunta: começar do zero ou continuar', await ev(`/Entrada dos formandos 1 de/.test(document.getElementById('modalBox').innerText) && !!document.getElementById('mLockFresh') && !!document.getElementById('mLockGo') && !document.getElementById('mLockOk')`));
    await shot('c0-escolha.png');
    await ev(`__app.D.show.diploma.played = [${JSON.stringify(itemsWithSong[1])}]; __app.D.show.phase = 'diploma'; document.getElementById('mLockFresh').click()`);
    await sleep(500);
    check('"Começar do zero" zera as duas partes, volta para a Entrada e trava', await ev(`__app.D.show.entrada.played.length === 0 && __app.D.show.diploma.played.length === 0 && __app.D.show.phase === 'entrada' && __app.D.show.locked === true`));
    await ev(`__app.applyLock(false); __app.D.show.entrada.played = [${JSON.stringify(itemsWithSong[0])}]; document.getElementById('btnLock').click()`);
    await sleep(300);
    await ev(`document.getElementById('mLockGo').click()`);
    await sleep(400);
    check('"Continuar de onde parou" mantém os chamados', await ev(`__app.D.show.entrada.played.length === 1 && __app.D.show.locked === true`));
    await ev(`__app.applyLock(false); 1`);
    await sleep(300);
    // botão "Zerar ensaio"
    await ev(`__app.D.show.diploma.played = [${JSON.stringify(itemsWithSong[1])}]; document.getElementById('btnResetShow').click()`);
    await sleep(300);
    check('"Zerar ensaio" mostra o resumo e as opções', await ev(`/formandos 1 de .* diplomas 1 de/.test(document.getElementById('modalBox').innerText) && !!document.getElementById('rsAll') && !!document.getElementById('rsPhase')`));
    await shot('c0-zerar.png');
    await ev(`document.getElementById('rsAll').click()`);
    await sleep(400);
    check('"Zerar tudo" zera as duas partes', await ev(`__app.D.show.entrada.played.length === 0 && __app.D.show.diploma.played.length === 0 && __app.D.show.phase === 'entrada'`));
    await ev(`__app.D.show.entrada.played = [${JSON.stringify(itemsWithSong[0])}]; __app.D.show.diploma.played = [${JSON.stringify(itemsWithSong[1])}]; document.getElementById('btnResetShow').click()`);
    await sleep(300);
    await ev(`document.getElementById('rsPhase').click()`);
    await sleep(300);
    check('"Só Entrada" zera só a parte atual', await ev(`__app.D.show.entrada.played.length === 0 && __app.D.show.diploma.played.length === 1`));
    await ev(`__app.D.show.diploma.played = []; __app.D.show.entrada.nextId = ${JSON.stringify(itemsWithSong[0])}; 1`);
    await sleep(200);

    // ---- 1. modo cerimônia ----
    await ev(`document.getElementById('btnLock').click()`);
    await sleep(300);
    check('abre a confirmação do modo cerimônia', await ev(`!document.getElementById('modal').classList.contains('hidden') && !!document.getElementById('mLockOk')`));
    await shot('c1-confirmar-trava.png');
    await ev(`document.getElementById('mLockOk').click()`);
    await sleep(500);
    check('modo cerimônia ativo', await ev(`document.body.classList.contains('locked') && __app.D.show.locked === true`));
    check('abas escondidas', await ev(`getComputedStyle(document.querySelector('.tabs')).visibility === 'hidden'`));
    check('modo ensaio e "Recomeçar" escondidos', await ev(`getComputedStyle(document.querySelector('#rehearsal').closest('label')).display === 'none' && getComputedStyle(document.getElementById('btnResetShow')).display === 'none'`));
    await ev(`__app.setTab('prep')`);
    await keyRaw('1', 'Digit1', 49, 2); // Ctrl+1
    await sleep(200);
    check('não dá para ir para a Preparação (nem com Ctrl+1)', await ev(`document.getElementById('tab-show').classList.contains('active') && !document.getElementById('tab-prep').classList.contains('active')`));
    check('mostra "VOCÊ ESTÁ EM: ENTRADA"', /ENTRADA/.test(await ev(`document.getElementById('lockPhase').textContent`)));
    check('desfazer começa desabilitado', await ev(`document.getElementById('btnUndo').disabled`));

    // ---- 2. desfazer ----
    const A = itemsWithSong[0], B = itemsWithSong[1], C = itemsWithSong[2];
    await ev(`__app.D.show.entrada.nextId = ${JSON.stringify(A)}`);
    await space(); await sleep(2500);
    let s1 = await st();
    check('Espaço chama o 1º (' + await nm(A) + ')', s1.itemId === A && s1.playing);
    await sleep(600);
    await ev(`__app.D.show.entrada.nextId = ${JSON.stringify(B)}`);
    const posBefore = (await st()).pos;
    await space(); await sleep(1500);
    check('Espaço chama o 2º (' + await nm(B) + ')', (await st()).itemId === B);
    await shot('c2-tocando-B.png');
    await keyRaw('z', 'KeyZ', 90, 2); // Ctrl+Z
    await sleep(1800);
    const s2 = await st();
    check('Ctrl+Z: volta a música do 1º', s2.itemId === A && s2.playing);
    check('…de onde ela tinha parado', Math.abs(s2.pos - (posBefore + 1.8)) < 1.2, `parou em ${posBefore.toFixed(1)}s, agora ${s2.pos.toFixed(1)}s`);
    check('o 2º volta a ser o próximo e não conta como chamado', await ev(`__app.D.show.entrada.nextId === ${JSON.stringify(B)} && !__app.D.show.entrada.played.includes(${JSON.stringify(B)}) && __app.D.show.entrada.nowId === ${JSON.stringify(A)}`));
    await shot('c3-depois-desfazer.png');
    await ev(`document.getElementById('btnUndo').click()`);
    await sleep(1200);
    check('desfazer de novo: volta ao começo (música parada)', !(await st()).active && (await ev(`__app.D.show.entrada.nowId === null && __app.D.show.entrada.played.length === 0`)));
    await ev(`document.getElementById('btnUndo').click()`);
    await sleep(300);
    check('sem mais nada para desfazer: não quebra', await ev(`document.getElementById('btnUndo').disabled`));

    // ---- 3. encontrar aluno ----
    const target = await ev(`__app.D.items.find(i => !i.absent && i.name.startsWith('Zeca'))?.id || __app.D.items.filter(i=>!i.absent).slice(-1)[0].id`);
    const tname = await nm(target);
    const q = tname.split(' ')[0].slice(0, 4).toLowerCase();
    await keyRaw('/', 'Slash', 191);
    await sleep(200);
    check('tecla / vai para a busca', await ev(`document.activeElement.id === 'findStudent'`));
    await send('Input.insertText', { text: q });
    await sleep(300);
    const shown = await ev(`[...document.querySelectorAll('#showList .row')].map(r => r.dataset.id)`);
    check(`busca "${q}" filtra a lista`, shown.length >= 1 && shown.length < 10 && shown.includes(target), shown.length + ' resultado(s)');
    await shot('c4-busca.png');
    await space(); await sleep(200);
    check('Espaço dentro da busca só digita (não chama ninguém)', !(await st()).active);
    await send('Input.insertText', { text: '' });
    await ev(`(() => { const b = document.getElementById('findStudent'); b.value = ${JSON.stringify(q)}; b.dispatchEvent(new Event('input')); })()`);
    await keyRaw('Enter', 'Enter', 13);
    await sleep(300);
    check('Enter: ' + tname + ' vira o próximo', await ev(`__app.D.show.entrada.nextId === ${JSON.stringify(target)}`));
    check('busca limpa e sai do campo', await ev(`document.getElementById('findStudent').value === '' && document.activeElement.id !== 'findStudent'`));
    await space(); await sleep(1500);
    check('Espaço chama ' + tname, (await st()).itemId === target || (await ev(`__app.D.show.entrada.nowId === ${JSON.stringify(target)}`)));

    // ---- 4. duplo clique não toca ----
    const before = await ev(`__app.D.show.entrada.nowId`);
    await ev(`(() => { const r = [...document.querySelectorAll('#showList .row')].find(r => r.dataset.id === ${JSON.stringify(C)}); r.dispatchEvent(new MouseEvent('click', {bubbles:true})); r.dispatchEvent(new MouseEvent('dblclick', {bubbles:true})); })()`);
    await sleep(800);
    check('duplo clique só escolhe o próximo, não toca', (await ev(`__app.D.show.entrada.nowId`)) === before && (await ev(`__app.D.show.entrada.nextId === ${JSON.stringify(C)}`)));

    // ---- 5. trocar de parte pede confirmação ----
    await ev(`document.querySelector('.phase-btn[data-phase=diploma]').click()`);
    await sleep(300);
    check('trocar para diploma no meio pede confirmação', await ev(`!!document.getElementById('mPhOk') && __app.D.show.phase === 'entrada'`));
    await shot('c5-confirmar-troca.png');
    await ev(`document.getElementById('mPhNo').click()`);
    await sleep(200);
    check('"Ficar" mantém na entrada', (await ev(`__app.D.show.phase`)) === 'entrada');
    await ev(`document.querySelector('.phase-btn[data-phase=diploma]').click()`);
    await sleep(200);
    await ev(`document.getElementById('mPhOk').click()`);
    await sleep(400);
    check('"Trocar" vai para o diploma', (await ev(`__app.D.show.phase`)) === 'diploma' && /DIPLOMA/.test(await ev(`document.getElementById('lockPhase').textContent`)));
    await shot('c6-diploma-travado.png');

    // ---- 6. fechar e reabrir no meio: volta travado ----
    await sleep(700);
    ws.close();
    app.kill();
    await sleep(2500);
    launch();
    let t2;
    for (let i = 0; i < 60 && !t2; i++) {
      try { t2 = (await (await fetch('http://127.0.0.1:9338/json')).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {}
      if (!t2) await sleep(500);
    }
    const ws2 = new WebSocket(t2.webSocketDebuggerUrl);
    await new Promise((r) => (ws2.onopen = r));
    let id2 = 0; const pend2 = new Map();
    ws2.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pend2.has(msg.id)) { pend2.get(msg.id)(msg); pend2.delete(msg.id); } if (msg.method === 'Runtime.exceptionThrown') errors.push('(reaberto) ' + (msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text)); };
    const send2 = (method, params = {}) => new Promise((r) => { const i = ++id2; pend2.set(i, r); ws2.send(JSON.stringify({ id: i, method, params })); });
    const ev2 = async (e) => { const r = await send2('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r.result.result.value; };
    await send2('Runtime.enable');
    await sleep(2000);
    check('reaberto: continua no modo cerimônia', await ev2(`document.body.classList.contains('locked') && document.getElementById('tab-show').classList.contains('active')`));
    check('reaberto: continua no diploma, com o progresso da entrada', (await ev2(`__app.D.show.phase`)) === 'diploma' && (await ev2(`__app.D.show.entrada.played.length`)) >= 1);

    // ---- 7. sair do modo cerimônia ----
    await ev2(`document.getElementById('btnUnlock').click()`);
    await sleep(300);
    check('sair pede confirmação', await ev2(`!!document.getElementById('mUnlockOk')`));
    await ev2(`document.getElementById('mUnlockOk').click()`);
    await sleep(400);
    await ev2(`__app.setTab('prep')`);
    await sleep(300);
    check('depois de sair, a Preparação volta a abrir', await ev2(`!document.body.classList.contains('locked') && document.getElementById('tab-prep').classList.contains('active')`));
    await sleep(600);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) { res.push('ERROR ' + e.stack); }
  console.log(res.join('\n'));
  app.kill();
  process.exit(0);
})();
