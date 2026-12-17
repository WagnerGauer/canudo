// Teste dos tamanhos ajustáveis: arrastar divisórias, duplo clique, dobrar momentos, zoom, lembrar ao reabrir,
// travado no modo cerimônia. Uso: node test/layout.js <pastaTeste> <dadosReais>
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const [, , OUT, SEED] = process.argv;
const DIST = path.join(__dirname, '..', 'dist', 'Canudo-win32-x64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, extra = '') => res.push(`${ok ? 'PASS' : 'FAIL'} ${n}${extra ? ' — ' + extra : ''}`);
const errors = [];
setTimeout(() => { console.log(res.join('\n') + '\nERROR tempo esgotado'); killUnder(OUT); process.exit(0); }, 300000);
function killUnder(dir) { try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${dir.replace(/\//g, '\\')}*' } | Stop-Process -Force"`); } catch {} }

async function open(APP, DATA, port) {
  const env = Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA, FORMATURA_LAYOUT_FILE: path.join(OUT, 'tamanhos.json') });
  delete env.ELECTRON_RUN_AS_NODE;
  spawn(path.join(APP, 'Canudo.exe'), [`--remote-debugging-port=${port}`], { env, stdio: 'ignore' });
  let t;
  for (let i = 0; i < 60 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {} if (!t) await sleep(500); }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval'); return r.result.result.value; };
  const shot = async (f) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); };
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', Object.assign({ type, x, y, button: 'left', clickCount: 1 }, extra));
  const drag = async (sel, dx, dy) => {
    const p = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await mouse('mousePressed', p.x, p.y);
    for (let i = 1; i <= 5; i++) { await mouse('mouseMoved', p.x + (dx * i) / 5, p.y + (dy * i) / 5); await sleep(30); }
    await mouse('mouseReleased', p.x + dx, p.y + dy);
    await sleep(200);
  };
  const dbl = async (sel) => {
    const p = await ev(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await mouse('mousePressed', p.x, p.y, { clickCount: 1 }); await mouse('mouseReleased', p.x, p.y, { clickCount: 1 });
    await mouse('mousePressed', p.x, p.y, { clickCount: 2 }); await mouse('mouseReleased', p.x, p.y, { clickCount: 2 });
    await sleep(250);
  };
  const key = async (k, code, mods = 2) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, modifiers: mods }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers: mods }); await sleep(200); };
  await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false });
  await sleep(2500);
  await ev(`closeModal(); 1`);
  return { ev, shot, drag, dbl, key, ws };
}
const W = (sel) => `Math.round(document.querySelector('${sel}').getBoundingClientRect().width)`;

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const APP = path.join(OUT, 'programa');
  const DATA = path.join(OUT, 'dados');
  fs.cpSync(DIST, APP, { recursive: true });
  fs.cpSync(SEED, DATA, { recursive: true, filter: (s) => !/[\\/](backups|arquivos|telao|videos|ambiente|musicas)([\\/]|$)/.test(s.slice(SEED.length)) });
  let a;
  try {
    a = await open(APP, DATA, 9472);
    await a.ev(`__app.Layout.reset(); __app.setTab('prep'); 1`); await sleep(300);
    check('divisórias existem (4)', (await a.ev(`document.querySelectorAll('.splitter').length`)) === 4);
    const w0 = await a.ev(W('.list-pane'));
    await a.drag('.splitter[data-split=prepW]', 150, 0);
    const w1 = await a.ev(W('.list-pane'));
    check('arrastar a linha alarga a lista de alunos', w1 - w0 >= 140, `${w0} → ${w1}px`);
    await a.drag('.splitter[data-split=prepW]', -2000, 0);
    check('não fica menor que o mínimo', (await a.ev(W('.list-pane'))) === 260);
    await a.dbl('.splitter[data-split=prepW]');
    check('duplo clique volta ao tamanho original', (await a.ev(W('.list-pane'))) === 380, '' + (await a.ev(W('.list-pane'))));
    await a.drag('.splitter[data-split=prepW]', 120, 0);

    const h0 = await a.ev(`document.getElementById('momentList').getBoundingClientRect().height`);
    await a.drag('.splitter[data-split=momH]', 0, -80);
    const h1 = await a.ev(`document.getElementById('momentList').getBoundingClientRect().height`);
    check('arrastar muda a altura dos momentos', h1 < h0 - 40, `${Math.round(h0)} → ${Math.round(h1)}px`);
    await a.ev(`document.querySelector('#momentHead .fold').click(); 1`); await sleep(200);
    check('clicar no título dobra os momentos', await a.ev(`document.getElementById('momentBox').classList.contains('collapsed') && getComputedStyle(document.getElementById('momentList')).display === 'none'`));
    await a.shot('l1-prep.png');

    await a.ev(`__app.setTab('show'); 1`); await sleep(400);
    const s0 = await a.ev(W('.show-list-pane'));
    await a.drag('.splitter[data-split=showW]', -150, 0);
    const s1 = await a.ev(W('.show-list-pane'));
    check('arrastar alarga a lista da cerimônia', s1 - s0 >= 140, `${s0} → ${s1}px`);
    const tvw0 = await a.ev(W('#tvBox'));
    await a.drag('.splitter[data-split=tvH]', 0, -90);
    const tvw1 = await a.ev(W('#tvBox'));
    check('arrastar diminui a prévia do telão (mantendo 16:9)', tvw1 < tvw0 - 60 && Math.abs(tvw1 / (await a.ev(`document.getElementById('tvBox').getBoundingClientRect().height`)) - 16 / 9) < 0.05, `${tvw0} → ${tvw1}px`);
    check('a prévia se ajusta ao novo tamanho', await a.ev(`Math.abs(parseFloat(document.getElementById('tvFrame').style.transform.replace(/[^0-9.]/g, '')) - document.getElementById('tvBox').clientWidth / 1280) < 0.01`));
    await a.shot('l2-show.png');

    // zoom
    await a.key('=', 'Equal');
    check('Ctrl + aumenta tudo (110%)', (await a.ev(`__app.Layout.get().zoom`)) === 1.1);
    await a.key('-', 'Minus'); await a.key('-', 'Minus');
    check('Ctrl − diminui (90%)', (await a.ev(`__app.Layout.get().zoom`)) === 0.9);
    await a.key('0', 'Digit0');
    check('Ctrl 0 volta a 100%', (await a.ev(`__app.Layout.get().zoom`)) === 1);
    await a.ev(`__app.setTab('settings'); 1`); await sleep(300);
    check('zoom também em Configurações', await a.ev(`!!document.getElementById('sZoom') && !!document.getElementById('sLayoutReset')`));
    await a.ev(`(() => { const s = document.getElementById('sZoom'); s.value = '1.2'; s.dispatchEvent(new Event('change')); return 1; })()`); await sleep(300);
    check('escolher 120% em Configurações', (await a.ev(`__app.Layout.get().zoom`)) === 1.2);
    await a.shot('l3-zoom.png');

    await a.ev(`__app.setTab('prep'); 1`); await sleep(300);
    const zw0 = await a.ev(W('.list-pane'));
    await a.drag('.splitter[data-split=prepW]', 60, 0);
    const zw1 = await a.ev(W('.list-pane'));
    check('com zoom, a linha acompanha o mouse', Math.abs(zw1 - zw0 - 60) <= 2, `${zw0} → ${zw1}`);

    // travado no modo cerimônia
    await a.ev(`__app.setTab('show'); __app.applyLock(true); 1`); await sleep(400);
    const sl = await a.ev(W('.show-list-pane'));
    await a.drag('.splitter[data-split=showW]', -120, 0);
    check('no modo cerimônia, a linha não se mexe', (await a.ev(W('.show-list-pane'))) === sl);
    await a.ev(`__app.applyLock(false); 1`); await sleep(300);

    const saved = await a.ev(`__app.Layout.get()`);
    a.ws.close(); killUnder(APP); await sleep(2500);

    // reabrir: lembra
    a = await open(APP, DATA, 9473);
    const again = await a.ev(`__app.Layout.get()`);
    check('ao reabrir, lembra as larguras, a altura, o dobrado e o zoom', JSON.stringify(again) === JSON.stringify(saved), JSON.stringify(again));
    check('…e aplica na tela', (await a.ev(`__app.setTab('prep'); ${W('.list-pane')}`)) === saved.prepW && (await a.ev(`document.getElementById('momentBox').classList.contains('collapsed')`)));
    await a.ev(`__app.Layout.reset(); 1`); await sleep(300);
    check('"Voltar tamanhos ao original" restaura tudo', JSON.stringify(await a.ev(`__app.Layout.get()`)) === JSON.stringify({ prepW: 380, showW: 400, momH: 190, tvH: 0, momFold: false, zoom: 1 }));
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) { res.push('ERROR ' + (e.stack || e)); }
  try { await a.ev(`__app.Layout.reset(); 1`); } catch {}
  killUnder(APP);
  console.log(res.join('\n'));
  process.exit(0);
})();
