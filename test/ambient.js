// Teste da música ambiente: playlists, volume parecido, transição, sai ao chamar alguém e volta,
// contagem, nome no telão. Uso: node test/ambient.js <pastaTeste> <dadosReais>
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const [, , OUT, SEED] = process.argv;
const DIST = path.join(__dirname, '..', 'dist', 'Canudo-win32-x64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, extra = '') => res.push(`${ok ? 'PASS' : 'FAIL'} ${n}${extra ? ' — ' + extra : ''}`);
const errors = [];
setTimeout(() => { console.log(res.join('\n') + '\nERROR tempo esgotado'); killUnder(OUT); process.exit(0); }, 400000);

function wav(file, secs, freq, amp) {
  const sr = 22050, n = sr * secs, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / sr) * amp * 32767), 44 + i * 2);
  fs.writeFileSync(file, b);
}
async function connect(port, match) {
  let t;
  for (let i = 0; i < 60 && !t; i++) {
    try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page' && match(x.url)); } catch {}
    if (!t) await sleep(500);
  }
  if (!t) throw new Error('página não encontrada');
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } if (d.method === 'Runtime.exceptionThrown') errors.push((d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text)); };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable');
  const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (!r.result) throw new Error(JSON.stringify(r.error)); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval'); return r.result.result.value; };
  const shot = async (f) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); };
  return { ev, shot, ws, send };
}
function killUnder(dir) { try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${dir.replace(/\//g, '\\')}*' } | Stop-Process -Force"`); } catch {} }

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const APP = path.join(OUT, 'programa');
  const DATA = path.join(OUT, 'dados');
  const MUS = path.join(OUT, 'musicas-ambiente');
  fs.mkdirSync(MUS, { recursive: true });
  fs.cpSync(DIST, APP, { recursive: true });
  fs.cpSync(SEED, DATA, { recursive: true, filter: (s) => !/[\\/](backups|arquivos|telao|videos|ambiente)([\\/]|$)/.test(s.slice(SEED.length)) });
  const jf = path.join(DATA, 'formatura.json');
  const j0 = JSON.parse(fs.readFileSync(jf, 'utf8')); delete j0.ambient; j0.show.entrada = { nowId: null, nextId: null, played: [] }; fs.writeFileSync(jf, JSON.stringify(j0));
  wav(path.join(MUS, 'Artista Um - Musica Baixinha.wav'), 9, 330, 0.05);
  wav(path.join(MUS, 'Musica Alta.wav'), 9, 440, 0.7);
  wav(path.join(MUS, 'Terceira.wav'), 9, 550, 0.3);
  const files = fs.readdirSync(MUS).map((f) => path.join(MUS, f));
  const env = Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA });
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    spawn(path.join(APP, 'Canudo.exe'), ['--remote-debugging-port=9430'], { env, stdio: 'ignore' });
    const a = await connect(9430, (u) => u.includes('index.html'));
    await a.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(2500);
    await a.ev(`closeModal(); __app.D.settings.master = 0; __app.Engine.setMaster(0); 1`);
    const A = (e) => a.ev(e);

    check('3 playlists prontas (chegada, intervalo, saída)', (await A(`__app.D.ambient.playlists.map(p => p.name).join('|')`)) === 'Chegada dos convidados|Intervalo|Saída e fotos');
    check('entrada "Música ambiente" na Preparação', /Música ambiente/.test(await A(`document.getElementById('btnAmbEdit').textContent`)));
    await A(`document.getElementById('btnAmbEdit').click(); 1`); await sleep(300);
    check('editor de playlists abre', await A(`!!document.getElementById('plList') && document.querySelectorAll('.amb-tab[data-id]').length === 3`));
    await A(`(async () => { await __app.addAmbientSongs(__app.D.ambient.playlists[0], ${JSON.stringify(files)}); return 1; })()`);
    await sleep(500);
    const songs = await A(`__app.D.ambient.playlists[0].songs.map(s => ({ t: s.title, a: s.artist, d: Math.round(s.duration), g: s.normGain }))`);
    check('3 músicas colocadas com duração', songs.length === 3 && songs.every((s) => s.d === 9), JSON.stringify(songs.map((s) => s.d)));
    check('nome e artista lidos do arquivo', songs.some((s) => s.t === 'Musica Baixinha' && s.a === 'Artista Um'));
    const quiet = songs.find((s) => /Baixinha/.test(s.t)).g, loud = songs.find((s) => /Alta/.test(s.t)).g;
    check('volume parecido: a baixinha sobe, a alta desce', quiet > 1.5 && loud < 0.7, `baixinha ×${quiet.toFixed(2)}, alta ×${loud.toFixed(2)}`);
    check('arquivos copiados para dados/ambiente', fs.readdirSync(path.join(DATA, 'ambiente')).length === 3);
    check('editor mostra o total', /3<\/b> música\(s\)/.test(await A(`document.getElementById('modalBox').innerHTML`)));
    await a.shot('a1-editor.png');
    await A(`document.querySelector('[data-up="1"]').click(); 1`); await sleep(200);
    check('reordenar (▲) funciona', (await A(`__app.D.ambient.playlists[0].songs.length`)) === 3);
    await A(`closeModal(); __app.D.ambient.crossfade = 2; __app.D.ambient.playlists[0].shuffle = true; setTab('show'); 1`); await sleep(300);

    // ---- tocar ----
    await A(`document.getElementById('btnAmbient').click(); 1`); await sleep(300);
    check('escolher playlist na cerimônia', /Chegada dos convidados/.test(await A(`document.getElementById('modalBox').innerText`)) && /3 música/.test(await A(`document.getElementById('modalBox').innerText`)));
    await a.shot('a2-escolher.png');
    await A(`document.querySelector('.amb-pl').click(); 1`); await sleep(1500);
    let st = await A(`(() => { const s = __app.Amb.state(); return { p: s.playing, t: s.song && s.song.title, n: s.next && s.next.title }; })()`);
    check('ambiente tocando', st.p && !!st.t, JSON.stringify(st));
    check('barra do ambiente na cerimônia, com a próxima', await A(`document.getElementById('ambBar').classList.contains('on') && /depois:/.test(document.getElementById('ambBar').innerText)`));
    await a.shot('a3-tocando.png');
    const seen = new Set([st.t]);
    for (let i = 0; i < 20 && seen.size < 3; i++) { await sleep(1000); seen.add(await A(`(__app.Amb.state().song || {}).title`)); }
    check('passa sozinho para a próxima, sem repetir até tocar todas', seen.size === 3, [...seen].join(' → '));
    await A(`__app.Amb.skip(); 1`); await sleep(2500);
    check('⏭ pula para outra', (await A(`__app.Amb.state().playing`)));

    // ---- chamar um formando ----
    const before = await A(`__app.Amb.state().song.title`);
    await A(`(() => { const p = __app.D.items.filter(i => !i.absent && i.songs.entrada.file); __app.D.show.entrada.nextId = p[0].id; go(); return 1; })()`);
    await sleep(2500);
    st = await A(`(() => { const s = __app.Amb.state(); return { p: s.playing, r: s.resumeAt && s.resumeAt.song && s.resumeAt.song.title }; })()`);
    check('chamar um formando tira o ambiente (guardando onde parou)', !st.p && st.r === before, JSON.stringify(st));
    check('aparece "▶ Voltar ao ambiente"', await A(`!!document.getElementById('ambResume')`));
    await a.shot('a4-voltar.png');
    await A(`document.getElementById('ambResume').click(); 1`); await sleep(1800);
    st = await A(`(() => { const s = __app.Amb.state(); return { p: s.playing, t: s.song && s.song.title, pos: s.pos }; })()`);
    check('"Voltar ao ambiente" continua da mesma música', st.p && st.t === before, JSON.stringify(st));
    check('…e a música da cerimônia saiu', !(await A(`__app.Engine.state().active && __app.Engine.state().source === 'show'`)));
    check('telão foi para a tela de espera', await A(`!!__app.lastPayload() && __app.lastPayload().mode !== 'person'`));

    // ---- volume separado e "abaixar para falar" ----
    await A(`__app.Amb.setVolume(0.4); 1`);
    check('volume do ambiente separado do geral', (await A(`__app.D.ambient.volume`)) === 0.4 && (await A(`__app.D.settings.master`)) === 0);

    // ---- nome no telão ----
    await A(`__app.D.ambient.showOnScreen = true; __app.pushProjector(); 1`);
    check('nome da música no canto do telão (opcional)', /^(?!$)/.test(await A(`__app.lastPayload().ambient`)));
    await A(`__app.D.ambient.showOnScreen = false; __app.pushProjector(); 1`);

    // ---- contagem ----
    await A(`countdownEnd = Date.now() + 2000; __app.pushProjector(); 1`);
    await sleep(3200);
    check('contagem chegou a zero: ambiente para sozinho', !(await A(`__app.Amb.state().playing`)));
    await A(`countdownEnd = null; __app.pushProjector(); 1`);

    // ---- playlist que não repete acaba ----
    await A(`(() => { const p = __app.D.ambient.playlists[1]; p.songs = [__app.D.ambient.playlists[0].songs[0]]; p.repeat = false; p.shuffle = false; return 1; })()`);
    await A(`__app.startAmbient(__app.D.ambient.playlists[1].id); 1`);
    await sleep(1500);
    check('playlist de 1 música tocando', await A(`__app.Amb.state().playing && __app.Amb.state().playlist === 'Intervalo'`));
    await sleep(9500);
    check('sem "recomeçar": para no fim', !(await A(`__app.Amb.state().playing`)));
    check('escolha mostra "toca até HH:MM"', await A(`(() => { __app.askAmbient(); const t = document.getElementById('modalBox').innerText; closeModal(); return /toca até \\d\\d:\\d\\d/.test(t); })()`));

    // ---- salvo ----
    await A(`saveNow(); 1`);
    const saved = JSON.parse(fs.readFileSync(jf, 'utf8'));
    check('playlists salvas no arquivo', saved.ambient && saved.ambient.playlists[0].songs.length === 3);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) {
    res.push('ERROR ' + (e.stack || e));
  }
  killUnder(APP);
  console.log(res.join('\n'));
  process.exit(0);
})();
