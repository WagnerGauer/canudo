// Teste de "Nova formatura": guardar o ano, colar lista nova, reabrir, programa novo vazio.
// Uso: node test/newyear.js <pastaSaida> <pastaDadosParaCopiar>
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const DATA = path.join(OUT, 'dados-teste');
const EMPTY = path.join(OUT, 'dados-vazio');
fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync(process.argv[3], DATA, { recursive: true, filter: (s) => !/[\\/]backups([\\/]|$)/.test(s) });
const electron = require(path.join(__dirname, '..', 'node_modules', 'electron'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, info = '') => res.push((ok ? 'PASS ' : 'FAIL ') + n + (info ? ' — ' + info : ''));
const errors = [];
let app;

async function open(dataDir, port) {
  app = spawn(electron, ['.', '--remote-debugging-port=' + port], { cwd: path.join(__dirname, '..'), env: Object.assign({}, process.env, { FORMATURA_DATA_DIR: dataDir }), stdio: 'ignore' });
  let t;
  for (let i = 0; i < 60 && !t; i++) {
    try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {}
    if (!t) await sleep(500);
  }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pend.has(msg.id)) { pend.get(msg.id)(msg); pend.delete(msg.id); } if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text); };
  await new Promise((r) => (ws.onopen = r));
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval'); return r.result.result.value; };
  const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.result.data, 'base64')); };
  await sleep(2000);
  await ev(`closeModal(); Engine.setMaster(0); 1`);
  return { ev, shot, close: () => { ws.close(); app.kill(); } };
}
const waitToast = async (ev, re) => { for (let i = 0; i < 60; i++) { const t = await ev(`document.getElementById('toast').textContent`); if (re.test(t)) return t; await sleep(250); } return ''; };

(async () => {
  try {
    const songsDir = path.join(DATA, 'musicas');
    const nSongs = fs.readdirSync(songsDir).length;
    let a = await open(DATA, 9370);
    const before = await a.ev(`({ n: __app.D.items.length, title: __app.D.event.title, ready: __app.D.items.filter(i => __app.status(i,'entrada').k === 'ok').length, classes: __app.D.classes.length })`);

    // ---- 1. guardar 2026 e começar 2027 ----
    await a.ev(`setTab('settings')`); await sleep(300);
    check('Configurações tem "Começar nova formatura"', await a.ev(`!!document.getElementById('sNewYear') && /Nenhuma formatura anterior/.test(document.getElementById('sArchives').textContent)`));
    await a.ev(`document.getElementById('sNewYear').click()`); await sleep(300);
    const nyTitle = await a.ev(`document.getElementById('nyTitle').value`);
    check('sugere o título do próximo ano', /2027/.test(nyTitle), nyTitle);
    await a.shot('n1-nova-formatura.png');
    await a.ev(`document.getElementById('nyOk').click()`);
    const t1 = await waitToast(a.ev, /guardada/);
    check('guardou e começou a nova', !!t1, t1);
    const arch = path.join(DATA, 'arquivos', before.title);
    check('pasta do ano guardada', fs.existsSync(path.join(arch, 'formatura.json')), arch);
    const aj = JSON.parse(fs.readFileSync(path.join(arch, 'formatura.json'), 'utf8'));
    check('ano guardado tem todos os alunos', aj.items.length === before.n, aj.items.length + ' alunos');
    check('músicas foram junto', fs.readdirSync(path.join(arch, 'musicas')).length === nSongs && fs.readdirSync(songsDir).length === 0, nSongs + ' músicas');
    check('resumo em PDF criado', fs.readdirSync(arch).some((f) => /^Resumo.*\.pdf$/.test(f)));
    check('lista nova vazia, título 2027, turmas mantidas', await a.ev(`__app.D.items.length === 0 && /2027/.test(__app.D.event.title) && __app.D.classes.length === ${before.classes}`));
    check('tela vazia convida a colar a lista', await a.ev(`currentTab === 'prep' && !!document.getElementById('eEmptyPaste')`));
    await a.shot('n2-lista-vazia.png');

    // ---- 2. colar lista bagunçada ----
    await a.ev(`openPasteList()`); await sleep(200);
    const messy = 'Nº\tNome\tMatrícula\n1\tANA SILVA\t1234567\n2 - JOÃO DA COSTA\n\n  maria de souza  \n4\tana silva\t7654321\nTurma\n';
    await a.ev(`(() => { const t = document.getElementById('pText'); t.value = ${JSON.stringify(messy)}; t.dispatchEvent(new Event('input')); return 1; })()`);
    const prev = await a.ev(`document.getElementById('pPreview').innerText`);
    check('entende a lista colada (ignora cabeçalho, números e repetidos)', /^3 nome/.test(prev) && /1 repetido/.test(prev), prev);
    await a.shot('n3-colar.png');
    await a.ev(`document.getElementById('pOk').click()`); await sleep(400);
    const names = await a.ev(`__app.D.items.map(i => i.name)`);
    check('nomes adicionados e arrumados', names.join('|') === 'Ana Silva|João da Costa|Maria de Souza', names.join(', '));
    await a.ev(`openPasteList(); document.getElementById('pClass').value='__new'; document.getElementById('pClass').dispatchEvent(new Event('change')); document.getElementById('pNew').value='3ª Série 3'; document.getElementById('pText').value='PEDRO ALVES'; document.getElementById('pText').dispatchEvent(new Event('input')); document.getElementById('pOk').click(); 1`);
    await sleep(400);
    check('colar numa turma nova cria a turma', await a.ev(`__app.D.classes.length === ${before.classes + 1} && __app.D.items.length === 4 && className(__app.D.items[3]) === '3ª Série 3'`));

    // ---- 3. reabrir 2026 ----
    await a.ev(`setTab('settings')`); await sleep(300);
    const list = await a.ev(`__app.readArchives().map(x => x.title + ':' + x.students + ':' + x.songs)`);
    check('lista de formaturas guardadas', list.length === 1 && list[0] === `${before.title}:${before.n}:${nSongs}`, list.join());
    await a.shot('n4-arquivos.png');
    await a.ev(`document.querySelector('[data-arch-restore]').click()`); await sleep(200);
    await a.ev(`document.getElementById('rOk').click()`);
    const t3 = await waitToast(a.ev, /reaberta/);
    check('reabriu ' + before.title, !!t3 && await a.ev(`__app.D.items.length === ${before.n} && __app.D.event.title === ${JSON.stringify(before.title)}`));
    check('músicas de volta e todas tocáveis', fs.readdirSync(songsDir).length === nSongs && await a.ev(`__app.D.items.filter(i => __app.status(i,'entrada').k === 'ok').length === ${before.ready}`), before.ready + ' prontos');
    const list2 = await a.ev(`__app.readArchives().map(x => x.title + ':' + x.students)`);
    check('2027 ficou guardada (nada perdido)', list2.length === 1 && /2027:4/.test(list2[0]), list2.join());

    // ---- 4. guardar sem as músicas ----
    await a.ev(`window.confirm = () => true; openNewYear(); document.getElementById('nyKeep').checked = false; document.getElementById('nyKeep').dispatchEvent(new Event('change')); 1`);
    check('avisa que as músicas serão apagadas', await a.ev(`!document.getElementById('nyWarn').classList.contains('hidden')`));
    await a.ev(`document.getElementById('nyOk').click()`);
    for (let i = 0; i < 80; i++) { if (await a.ev(`__app.D.items.length === 0 && document.getElementById('modal').classList.contains('hidden')`)) break; await sleep(250); }
    const arch2 = fs.readdirSync(path.join(DATA, 'arquivos')).find((n) => n.startsWith(before.title));
    const aj2 = JSON.parse(fs.readFileSync(path.join(DATA, 'arquivos', arch2, 'formatura.json'), 'utf8'));
    check('sem músicas: lista e PDF guardados, arquivos apagados', aj2.items.length === before.n && aj2.archive.songsKept === false && fs.readdirSync(songsDir).length === 0 && fs.readdirSync(path.join(DATA, 'arquivos', arch2)).some((f) => /\.pdf$/.test(f)));
    a.close(); await sleep(1500);

    // ---- 5. programa novo (sem dados): começa vazio ----
    fs.mkdirSync(EMPTY, { recursive: true });
    const b = await open(EMPTY, 9371);
    check('programa novo começa com a lista vazia', await b.ev(`__app.D.items.length === 0 && __app.D.classes.length === 0 && !!document.getElementById('eEmptyPaste')`));
    check('…e colar a 1ª lista pede o nome da turma', await b.ev(`openPasteList(); document.getElementById('pClass').value === '__new' && !document.getElementById('pNewWrap').classList.contains('hidden')`));
    await b.shot('n5-programa-novo.png');
    b.close(); await sleep(1000);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) { res.push('ERROR ' + e.stack); }
  console.log(res.join('\n'));
  try { app.kill(); } catch {}
  process.exit(0);
})();
