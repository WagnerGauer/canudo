// Teste automatizado: abre o app com pasta de dados de teste, controla via DevTools Protocol.
// Uso: node test/drive.js <pastaSaida>
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const DATA = path.join(OUT, 'dados-teste');
fs.rmSync(DATA, { recursive: true, force: true });
fs.mkdirSync(DATA, { recursive: true });
const SEEDDATA = process.argv[3];
if (SEEDDATA) fs.cpSync(SEEDDATA, DATA, { recursive: true });

// gera WAVs de teste (tons com volumes bem diferentes)
function wav(file, seconds, freq, amp) {
  const sr = 44100, n = sr * seconds;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const f = freq * (1 + Math.floor(t / 2) % 4 * 0.25);
    const v = Math.sin(2 * Math.PI * f * t) * amp * (0.6 + 0.4 * Math.sin(t * 3));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, buf);
}
const SRC = path.join(OUT, 'audio-src');
fs.mkdirSync(SRC, { recursive: true });
wav(path.join(SRC, 'musica-alta.wav'), 30, 330, 0.9);
wav(path.join(SRC, 'musica-baixa.wav'), 25, 440, 0.08);
wav(path.join(SRC, 'musica-media.wav'), 20, 262, 0.3);

const electron = require(path.join(__dirname, '..', 'node_modules', 'electron'));
const app = spawn(electron, ['.', '--remote-debugging-port=9333'], {
  cwd: path.join(__dirname, '..'),
  env: Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA }),
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '';
app.stdout.on('data', (d) => (logs += d));
app.stderr.on('data', (d) => (logs += d));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target(match) {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9333/json')).json();
      const t = list.find((x) => x.type === 'page' && x.url.includes(match));
      if (t) return t;
    } catch {}
    await sleep(500);
  }
  throw new Error('page not found: ' + match);
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push('console.error: ' + msg.params.args.map((a) => a.value || a.description).join(' '));
  };
  const ready = new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  return {
    ready, errors, send,
    async ev(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.result.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails));
      return r.result.result.value;
    },
    async shot(name) {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, name), Buffer.from(r.result.data, 'base64'));
    },
    close() { ws.close(); },
  };
}

(async () => {
  const results = [];
  const check = (name, ok, info = '') => { results.push((ok ? 'PASS ' : 'FAIL ') + name + (info ? ' — ' + info : '')); };
  try {
    const t = await target('index.html');
    const c = connect(t.webSocketDebuggerUrl);
    await c.ready;
    await c.send('Runtime.enable');
    await c.send('Page.enable');
    await c.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 860, deviceScaleFactor: 1, mobile: false });
    await sleep(1500);
    await c.ev('__app.Engine.setMaster(0)'); // teste em silêncio

    const A = JSON.stringify(path.join(SRC, 'musica-alta.wav'));
    const B = JSON.stringify(path.join(SRC, 'musica-baixa.wav'));
    const it = (i) => `__app.D.items[${i}]`;
    const n = await c.ev('__app.D.items.length');
    check('48 alunos', n === 48, 'n=' + n);

    // ---- migração dos dados reais (versão 1) ----
    const mig = await c.ev(`__app.D.items.filter(i=>i.songs.entrada.file).map(i=>({n:i.name,t:i.songs.entrada.songTitle,s:i.songs.entrada.start,e:i.songs.entrada.end,ok:i.songs.entrada.startSet,d:i.songs.diploma.file}))`);
    check('as 6 músicas de entrada continuam lá', mig.length === 6, JSON.stringify(mig.map(m=>m.n)));
    const maisa = mig.find(m => m.n.startsWith('Maisa')) || {};
    const naiara = mig.find(m => m.n.startsWith('Naiara')) || {};
    check('início/fim preservados (Maisa 132.6, Naiara 65.9→165)', maisa.s === 132.6 && naiara.s === 65.9 && naiara.e === 165);
    check('diploma começa vazio', mig.every(m => !m.d));
    check('nomes de música limpos', mig.every(m => !/YTSave|_256k|_128k/.test(m.t)), mig.map(m=>m.t).join(' | '));
    check('arquivo antigo sem campos soltos', (await c.ev(`'file' in ${it(0)} || 'start' in ${it(0)}`)) === false);

    // ---- diploma da Anna ----
    await c.ev(`(async()=>{ await __app.importSong(${it(0)}, 'diploma', ${A}); return 1 })()`);
    await c.ev(`__app.selectItem(${it(1)}.id); __app.selectItem(${it(0)}.id); __app.selectSlot('diploma')`);
    await sleep(800);
    await c.ev(`__app.setStart(${it(0)}.songs.diploma, 3)`);
    check('diploma da Anna pronto', (await c.ev(`__app.status(${it(0)}, 'diploma').k`)) === 'ok');
    check('entrada da Anna intacta', (await c.ev(`${it(0)}.songs.entrada.start`)) === 9.7);
    await sleep(300);
    await c.shot('01-editor-diploma.png');
    await c.ev(`__app.selectSlot('entrada')`);
    await sleep(1500);
    await c.shot('02-editor-entrada.png');

    // ---- "usar a mesma música" no Cezar (índice 2) ----
    await c.ev(`__app.selectItem(${it(2)}.id); __app.selectSlot('diploma')`);
    await sleep(400);
    const hasCopy = await c.ev(`!!document.getElementById('eCopy')`);
    check('botão "usar a mesma música da entrada" aparece', hasCopy);
    if (hasCopy) await c.ev(`document.getElementById('eCopy').click()`);
    await sleep(300);
    const cz = await c.ev(`[${it(2)}.songs.diploma.file === ${it(2)}.songs.entrada.file, __app.status(${it(2)}, 'diploma').k]`);
    check('cópia usa o mesmo arquivo e pede para marcar início', cz[0] && cz[1] === 'warn', JSON.stringify(cz));

    // ---- cerimônia: entrada ----
    await c.ev(`__app.setTab('show')`);
    await sleep(300);
    await c.ev('__app.go()');
    await sleep(2500);
    let st = await c.ev('__app.Engine.state()');
    check('entrada: Anna toca a música real (.m4a) a partir de 9,7s', st.active && st.slot === 'entrada' && st.pos >= 9.7 && st.pos < 13, 'pos=' + (st.pos||0).toFixed(2));
    await c.shot('03-cerimonia-entrada.png');
    await c.ev('__app.go()');
    await sleep(1200);
    check('entrada: próximo foi o aluno 2', (await c.ev(`__app.D.show.entrada.played.length`)) === 2);

    // ---- troca para diploma ----
    await c.ev(`__app.stopShow(); __app.setPhase('diploma')`);
    await sleep(2000);
    check('diploma: lista própria começa do 1º', (await c.ev(`__app.D.show.diploma.nextId === ${it(0)}.id`)));
    await c.ev(`document.getElementById('btnProjector').click()`);
    await sleep(2500);
    await c.ev('__app.go()');
    await sleep(1500);
    st = await c.ev('__app.Engine.state()');
    check('diploma: Anna toca a música do diploma a partir de 3s', st.active && st.slot === 'diploma' && st.pos >= 3 && st.pos < 5.5, 'pos=' + (st.pos||0).toFixed(2));
    await c.shot('04-cerimonia-diploma.png');
    const pt = await target('projector.html');
    const pc = connect(pt.webSocketDebuggerUrl);
    await pc.ready;
    await pc.send('Page.enable');
    await sleep(800);
    const ptxt = await pc.ev('document.body.innerText');
    check('telão mostra "Entrega dos diplomas" + nome', /Entrega dos diplomas/i.test(ptxt) && ptxt.includes('Anna Luiza'), ptxt.replace(/\s+/g,' ').slice(0,90));
    await pc.shot('05-telao-diploma.png');
    // aluno 2 (Arthur) sem música de diploma
    await c.ev('__app.go()');
    await sleep(1200);
    check('diploma sem música: sem som, avisa', !(await c.ev('__app.Engine.state().active')));
    // voltar para entrada mantém o progresso
    await c.ev(`__app.setPhase('entrada')`);
    await sleep(300);
    check('voltar para entrada mantém quem já entrou', (await c.ev(`__app.D.show.entrada.played.length`)) === 2 && (await c.ev(`__app.D.show.diploma.played.length`)) === 2);
    await c.ev(`__app.setTab('prep')`);
    await sleep(300);
    await c.shot('06-lista.png');
    await sleep(700);
    const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'formatura.json'), 'utf8'));
    check('salvo em disco no formato novo', saved.version === 2 && saved.items[0].songs.diploma.start === 3 && saved.items[0].songs.entrada.start === 9.7);
    pc.close();
    check('sem erros de JavaScript', c.errors.length === 0, c.errors.join(' | '));
    c.close();
  } catch (e) {
    results.push('ERROR ' + e.stack);
  }
  console.log(results.join('\n'));
  if (/error/i.test(logs)) console.log('--- electron logs ---\n' + logs.slice(-2000));
  app.kill();
  process.exit(0);
})();
