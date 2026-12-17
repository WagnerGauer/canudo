// Teste de mudar a ordem dos alunos. Uso: node test/order.js <pastaSaida> <pastaDadosParaCopiar>
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const DATA = path.join(OUT, 'dados-teste');
fs.rmSync(DATA, { recursive: true, force: true });
fs.cpSync(process.argv[3], DATA, { recursive: true });

const electron = require(path.join(__dirname, '..', 'node_modules', 'electron'));
const app = spawn(electron, ['.', '--remote-debugging-port=9337'], {
  cwd: path.join(__dirname, '..'),
  env: Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA }),
  stdio: 'ignore',
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const res = [];
  const check = (n, ok, info = '') => res.push((ok ? 'PASS ' : 'FAIL ') + n + (info ? ' — ' + info : ''));
  try {
    let t;
    for (let i = 0; i < 60 && !t; i++) {
      try { t = (await (await fetch('http://127.0.0.1:9337/json')).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {}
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

    const ids = async () => ev(`__app.D.items.map(i => i.id)`);
    const nameAt = async (i) => ev(`__app.D.items[${i}].name`);
    const keyM = async (k, code, vk, mods) => { await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code, modifiers: mods, windowsVirtualKeyCode: vk }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers: mods, windowsVirtualKeyCode: vk }); };
    const total = (await ids()).length;
    const before = await ids();

    // 1) último aluno -> Início
    const lastName = await nameAt(total - 1);
    await ev(`__app.selectItem(__app.D.items[${total - 1}].id)`);
    await sleep(300);
    await shot('o1-editor-ultimo.png');
    await ev(`document.getElementById('eTop').click()`);
    await sleep(400);
    check('⤒ Início leva o último aluno para o nº 1', (await nameAt(0)) === lastName, lastName);
    check('a lista rolou até ele (visível no topo)', await ev(`(() => { const r = document.querySelector('#prepList .row.sel'); const o = document.getElementById('prepList').getBoundingClientRect(); const b = r.getBoundingClientRect(); return b.top >= o.top - 1 && b.bottom <= o.bottom + 1 && r.dataset.id === __app.D.items[0].id; })()`));
    check('ninguém sumiu nem duplicou', (await ids()).slice().sort().join() === before.slice().sort().join());
    check('cerimônia: próximo agora é o 1º que participa (nas partes que não começaram)', await ev(`(() => { const f = __app.D.items.find(i => !i.absent).id; return ['entrada','diploma'].every(p => { const s = __app.D.show[p]; return (s.played.length || s.nowId) ? true : s.nextId === f; }); })()`));

    // 2) digitar posição 10 + Enter
    await ev(`(() => { const p = document.getElementById('ePos'); p.focus(); p.value = '10'; })()`);
    await keyM('Enter', 'Enter', 13, 0);
    await sleep(400);
    check('digitar 10 + Enter leva para o nº 10', (await nameAt(9)) === lastName);
    check('caixa mostra 10', (await ev(`document.getElementById('ePos').value`)) === '10');

    // 3) ⤓ Fim
    await ev(`document.getElementById('eBottom').click()`);
    await sleep(400);
    check('⤓ Fim leva para o último lugar', (await nameAt(total - 1)) === lastName);
    check('ordem voltou a ser a original', (await ids()).join() === before.join());

    // 4) teclado: Alt+Home, Alt+↓
    await ev(`document.activeElement && document.activeElement.blur()`);
    await keyM('Home', 'Home', 36, 1); // 1 = Alt
    await sleep(400);
    check('Alt+Home leva para o início', (await nameAt(0)) === lastName);
    await keyM('ArrowDown', 'ArrowDown', 40, 1);
    await sleep(400);
    check('Alt+↓ desce uma posição', (await nameAt(1)) === lastName);
    await keyM('ArrowUp', 'ArrowUp', 38, 1);
    await sleep(400);
    check('Alt+↑ sobe uma posição', (await nameAt(0)) === lastName);
    await keyM('ArrowDown', 'ArrowDown', 40, 0);
    await sleep(300);
    check('↓ sem Alt continua só selecionando o próximo', (await nameAt(0)) === lastName && (await ev(`document.querySelector('#prepList .row.sel').dataset.id === __app.D.items[1].id`)));

    // 5) arrastar com rolagem automática: arrasta o último até a borda de cima
    await ev(`__app.selectItem(__app.D.items[${total - 1}].id)`);
    await sleep(300);
    const dragName = await nameAt(total - 1);
    const sc0 = await ev(`(() => { const ol = document.getElementById('prepList'); ol.scrollTop = ol.scrollHeight; const rows = ol.querySelectorAll('.row'); const dt = new DataTransfer(); rows[rows.length-1].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); window.__dt = dt; return ol.scrollTop; })()`);
    for (let i = 0; i < 12; i++) {
      await ev(`(() => { const ol = document.getElementById('prepList'); const r = ol.getBoundingClientRect(); ol.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: r.left + 100, clientY: r.top + 5, dataTransfer: window.__dt })); })()`);
      await sleep(100);
    }
    const sc1 = await ev(`document.getElementById('prepList').scrollTop`);
    check('arrastando perto da borda de cima a lista rola sozinha', sc1 < sc0 - 300, `${sc0} → ${sc1}`);
    await sleep(800);
    await ev(`(() => { const row = document.querySelector('#prepList .row'); const b = row.getBoundingClientRect(); row.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: b.left + 20, clientY: b.top + 5, dataTransfer: window.__dt })); })()`);
    await sleep(400);
    check('soltar no primeiro nome coloca antes dele (nº 1)', (await nameAt(0)) === dragName, dragName);
    await shot('o2-depois.png');
    await sleep(700);
    const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'formatura.json'), 'utf8'));
    check('ordem nova salva no arquivo', saved.items[0].name === dragName);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) { res.push('ERROR ' + e.stack); }
  console.log(res.join('\n'));
  app.kill();
  process.exit(0);
})();
