// Teste da lupa / marcadores arrastáveis. Uso: node test/zoom.js <pastaSaida> <pastaDadosParaCopiar>
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const DATA = path.join(OUT, 'dados-teste');
fs.rmSync(DATA, { recursive: true, force: true });
fs.cpSync(process.argv[3], DATA, { recursive: true });

const electron = require(path.join(__dirname, '..', 'node_modules', 'electron'));
const app = spawn(electron, ['.', '--remote-debugging-port=9334'], {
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
      try { t = (await (await fetch('http://127.0.0.1:9334/json')).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {}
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

    // primeiro aluno com música de entrada e início marcado
    const idx = await ev(`__app.D.items.findIndex(i => i.songs.entrada.file && i.songs.entrada.startSet)`);
    check('achou aluno com música', idx >= 0, 'idx=' + idx);
    const S = `__app.D.items[${idx}].songs.entrada`;
    const start0 = await ev(`${S}.start`);
    await ev(`__app.selectItem(__app.D.items[${idx === 0 ? 1 : 0}].id); __app.selectItem(__app.D.items[${idx}].id); __app.selectSlot('entrada')`);
    await sleep(2500);
    check('lupa existe', await ev(`!!document.getElementById('eZoom')`));
    await shot('z1-aberto.png');

    // posição da linha verde na lupa
    const geo = await ev(`(() => { const r = document.getElementById('eZoom').getBoundingClientRect(); return { l: r.left, w: r.width, top: r.top, h: r.height }; })()`);
    const view = await ev(`(() => { const b = [...document.querySelectorAll('[data-zoom]')].find(x => x.classList.contains('on')); return +b.dataset.zoom; })()`);
    // lupa deve conter o início (cursor começa no início marcado)
    const cursor = await ev(`(() => { return null })()`);
    // arrastar 1,5 s para a direita: span 10s → 0,15 de largura
    // descobre x do início: procuramos a coluna verde no canvas
    const sx = await ev(`(() => { const c = document.getElementById('eZoom'); const g = c.getContext('2d'); const d = g.getImageData(0, Math.floor(c.height/2), c.width, 1).data;
      for (let i = 0; i < c.width; i++) { const r = d[i*4], gg = d[i*4+1], b = d[i*4+2]; if (r === 62 && gg === 207 && b === 142) return i / (window.devicePixelRatio||1); } return -1; })()`);
    check('linha verde visível na lupa', sx >= 0, 'x=' + sx + ' span=' + view);
    const x0 = geo.l + sx + 1, y = geo.top + geo.h / 2;
    const dx = (1.5 / view) * geo.w;
    await mouse('mousePressed', x0, y);
    for (let k = 1; k <= 10; k++) { await mouse('mouseMoved', x0 + (dx * k) / 10, y); await sleep(20); }
    await mouse('mouseReleased', x0 + dx, y);
    await sleep(500);
    const start1 = await ev(`${S}.start`);
    check('arrastar na lupa move o início ~1,5s', Math.abs(start1 - start0 - 1.5) <= 0.15, `${start0} → ${start1}`);
    check('caixa de texto do início atualizada', (await ev(`document.getElementById('eStart').value`)) === await ev(`(() => { const t=${start1}; const m=Math.floor(t/60); return m+':'+(t-m*60).toFixed(1).padStart(4,'0'); })()`));
    check('salvou no arquivo', JSON.parse(fs.readFileSync(path.join(DATA, 'formatura.json'), 'utf8')).items[idx].songs.entrada.start === start1);
    await shot('z2-arrastado.png');

    // setas movem o cursor
    await ev('__app.Engine.stop(0)'); await sleep(300);
    await ev(`document.activeElement && document.activeElement.blur()`);
    const clk = async () => ev(`document.getElementById('eClock').textContent.split(' / ')[0]`);
    const c0 = await clk();
    await key('ArrowRight', 'ArrowRight'); await key('ArrowRight', 'ArrowRight'); await key('ArrowRight', 'ArrowRight');
    const c1 = await clk();
    await key('ArrowRight', 'ArrowRight', 8); // shift
    const c2 = await clk();
    const secs = (s) => { const [m, x] = s.split(':'); return +m * 60 + parseFloat(x); };
    const cur = await ev(`${S}.start`); // depois de parar a prévia, o cursor volta para o início marcado
    check('→ anda 0,1s (3x) e Shift+→ anda 1s',
      Math.abs(secs(c1) - (cur + 0.3)) < 0.05 && Math.abs(secs(c2) - secs(c1) - 1) < 0.05, `${c0} → ${c1} → ${c2}`);

    // clicar no meio da lupa posiciona o cursor sem mexer no início
    await mouse('mousePressed', geo.l + geo.w * 0.8, y); await mouse('mouseReleased', geo.l + geo.w * 0.8, y);
    await sleep(200);
    check('clique comum não muda o início', (await ev(`${S}.start`)) === start1);

    // botões de zoom
    await ev(`document.querySelector('[data-zoom="5"]').click()`); await sleep(200);
    await shot('z3-zoom5.png');
    await ev(`document.querySelector('[data-zoom="20"]').click()`); await sleep(200);
    check('troca de zoom ok', await ev(`document.querySelector('[data-zoom="20"]').classList.contains('on')`));

    // arrastar no início pela onda grande
    const big = await ev(`(() => { const r = document.getElementById('eWave').getBoundingClientRect(); return { l: r.left, w: r.width, top: r.top, h: r.height }; })()`);
    const dur = await ev(`(async () => (await __app.Engine.load(${S}.file)).duration)()`);
    const bx = big.l + (start1 / dur) * big.w, by = big.top + big.h / 2;
    await mouse('mousePressed', bx, by); await mouse('mouseMoved', bx + big.w * (10 / dur), by); await mouse('mouseReleased', bx + big.w * (10 / dur), by);
    await sleep(400);
    const start2 = await ev(`${S}.start`);
    check('arrastar na onda grande move o início ~10s', Math.abs(start2 - start1 - 10) < 1, `${start1} → ${start2}`);
    await shot('z4-final.png');
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
    ws.close();
  } catch (e) { res.push('ERRO ' + e.stack); }
  console.log(res.join('\n'));
  app.kill();
  process.exit(0);
})();
