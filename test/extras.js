// Teste dos extras: animações dos momentos, vídeos, importação pelo nome, foto para quem opera,
// passador de slides, "abaixar para falar", frase do formando, contagem e retrospectiva.
// Uso: node test/extras.js <pastaTeste> <dadosReais>
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const [, , OUT, SEED] = process.argv;
const DIST = path.join(__dirname, '..', 'dist', 'Canudo-win32-x64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, extra = '') => res.push(`${ok ? 'PASS' : 'FAIL'} ${n}${extra ? ' — ' + extra : ''}`);
const errors = [];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64');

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
const killUnder = (dir) => { try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${dir.replace(/\//g, '\\')}*' } | Stop-Process -Force"`); } catch {} };
const key = (a, k) => a.ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, bubbles: true })), 1`);

setTimeout(() => { console.log(res.join('\n') + '\nERROR tempo esgotado'); try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${OUT.replace(/\//g, '\\')}*' } | Stop-Process -Force"`); } catch {} process.exit(0); }, 360000);
(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const APP = path.join(OUT, 'programa');
  const DATA = path.join(OUT, 'dados');
  const MEDIA = path.join(OUT, 'arquivos-do-usuario');
  fs.mkdirSync(MEDIA, { recursive: true });
  fs.cpSync(DIST, APP, { recursive: true });
  fs.cpSync(SEED, DATA, { recursive: true, filter: (s) => !/[\\/](backups|arquivos|telao|videos)([\\/]|$)/.test(s.slice(SEED.length)) });
  // como uma lista antiga: sem a retrospectiva e sem "anim"
  const jf = path.join(DATA, 'formatura.json');
  const j0 = JSON.parse(fs.readFileSync(jf, 'utf8'));
  j0.moments = j0.moments.filter((m) => m.id !== 'm-retro').map((m) => { delete m.anim; delete m.showTitle; return m; });
  j0.show.entrada = { nowId: null, nextId: null, played: [] };
  fs.writeFileSync(jf, JSON.stringify(j0));
  const env = Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA });
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    spawn(path.join(APP, 'Canudo.exe'), ['--remote-debugging-port=9420'], { env, stdio: 'ignore' });
    const a = await connect(9420, (u) => u.includes('index.html'));
    await a.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(2500);
    await a.ev(`closeModal(); __app.Engine.setMaster(0); __app.D.settings.master = 0; 1`);

    // ---- dados antigos ganham as novidades ----
    const ms = await a.ev(`__app.D.moments.map(m => m.id + ':' + m.anim + ':' + (m.on ? 1 : 0) + ':' + (m.showTitle ? 1 : 0))`);
    check('momentos antigos ganham animação própria', ms.includes('m-pais:coracoes:1:0') && ms.includes('m-professores:livros:1:0') && ms.includes('m-amigos:polaroids:1:0') && ms.includes('m-presente:presente:1:0'), ms.join(' '));
    check('retrospectiva aparece desligada', ms.includes('m-retro:retro:0:0'));

    // ---- telão ----
    await a.ev(`document.getElementById('btnProjector').click(); 1`);
    const p = await connect(9420, (u) => u.includes('projector.html') && !u.includes('preview'));
    await sleep(1200);
    const pv = (e) => p.ev(e);
    const play = async (id) => { await a.ev(`__app.playMoment(__app.byId(${JSON.stringify(id)})), 1`); await sleep(2600); };
    await play('m-pais');
    check('pais: coração + corações subindo, sem escrever o nome', (await pv(`!!document.querySelector('.heart-big svg') && !document.querySelector('.name') && fxMode === 'hearts'`)) && /Obrigado por tudo/.test(await pv(`document.querySelector('.phrase.big').textContent`)));
    let op = '0';
    for (let i = 0; i < 10 && parseFloat(op) < 0.99; i++) { await sleep(400); op = await pv(`getComputedStyle(document.querySelector('.phrase')).opacity`); }
    check('pais: a frase aparece de verdade', parseFloat(op) >= 0.99, 'opacidade ' + op + ' ' + await pv(`(() => { const e = document.querySelector('.phrase'); return e.className + ' | ' + document.querySelectorAll('.phrase').length + ' | ' + e.getAnimations().map(a => a.animationName + ':' + a.playState + ':' + Math.round(a.currentTime)).join(',') + ' | hidden=' + document.hidden + ' | stage=' + document.getElementById('stage').className; })()`));
    await p.shot('x1-pais.png');
    await play('m-professores');
    check('professores: livro com páginas virando + estrelas', await pv(`document.querySelectorAll('.book .leaf').length === 3 && fxMode === 'stars'`));
    await p.shot('x2-professores.png');
    await play('m-amigos');
    check('amigos: 7 fotos espalhadas', (await pv(`document.querySelectorAll('.pola').length`)) === 7);
    await p.shot('x3-amigos.png');
    await play('m-presente');
    check('presente: caixa que abre', await pv(`!!document.querySelector('.gift .lid') && !!document.querySelector('.gift .rays')`));
    await sleep(1500);
    await p.shot('x4-presente.png');
    await a.ev(`__app.byId('m-pais').showTitle = true; 1`);
    await play('m-pais');
    check('"escrever o nome do momento" volta a mostrar o nome', /Homenagem aos pais/.test(await pv(`document.querySelector('.name') ? document.querySelector('.name').textContent.replace(/\\s+/g, ' ') : ''`)));
    // editor do momento
    await a.ev(`setTab('prep'); selectItem('m-amigos'); 1`); await sleep(300);
    check('editor do momento: escolher animação, nome opcional e vídeo', await a.ev(`!!document.getElementById('mAnim') && !!document.getElementById('mShowTitle') && !!document.getElementById('mVideo') && document.getElementById('mAnim').options.length === 6`));
    await a.shot('x5-editor-momento.png');

    // ---- vídeo: fabrica um vídeo de verdade (webm com som) dentro do programa ----
    const vid = path.join(MEDIA, 'video-teste.webm');
    const made = await a.ev(`(async () => {
      const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d');
      const ac = new AudioContext(); const osc = ac.createOscillator(); const dst = ac.createMediaStreamDestination(); osc.connect(dst); osc.start();
      const stream = new MediaStream([...c.captureStream(25).getVideoTracks(), ...dst.stream.getAudioTracks()]);
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' }); const parts = [];
      rec.ondataavailable = (e) => parts.push(e.data); rec.start(200);
      let f = 0; const t = setInterval(() => { g.fillStyle = 'hsl(' + (f * 9) + ',70%,50%)'; g.fillRect(0, 0, 320, 180); g.fillStyle = '#fff'; g.font = '40px sans-serif'; g.fillText('teste ' + f++, 60, 100); }, 40);
      await new Promise((r) => setTimeout(r, 3200)); const stopped = new Promise((r) => (rec.onstop = r)); rec.stop(); clearInterval(t); await stopped; osc.stop(); ac.close();
      const buf = Buffer.from(await new Blob(parts).arrayBuffer()); require('fs').writeFileSync(${JSON.stringify(vid)}, buf); return buf.length; })()`);
    check('vídeo de teste criado', made > 10000, made + ' bytes');
    fs.writeFileSync(path.join(MEDIA, 'quebrado.mp4'), 'isto não é um vídeo');
    const bad = await a.ev(`__app.checkVideo(${JSON.stringify(path.join(MEDIA, 'quebrado.mp4'))})`);
    check('vídeo que o Windows não abre é recusado (com explicação)', bad.ok === false && !!bad.why, bad.why);
    const vname = await a.ev(`__app.importVideo(${JSON.stringify(vid)}, 'Homenagem aos amigos')`);
    check('vídeo bom é aceito e copiado para dados/videos', !!vname && fs.existsSync(path.join(DATA, 'videos', vname)));
    await a.ev(`(() => { const m = __app.byId('m-amigos'); m.video = ${JSON.stringify(vname)}; m.songs.moment = newSlot(); save(); renderAll(); return 1; })()`); await sleep(300);
    await a.ev(`document.getElementById('mVideoSound').click(); 1`); await sleep(400);
    check('"usar o som do vídeo": o som do vídeo vira a música do momento', await a.ev(`__app.byId('m-amigos').videoSound && __app.byId('m-amigos').songs.moment.file === '../videos/' + ${JSON.stringify(vname)} && playable(__app.byId('m-amigos').songs.moment)`));
    await a.ev(`setTab('show'); 1`);
    await play('m-amigos');
    check('momento com vídeo: telão inteiro mostra o vídeo', await pv(`!!document.querySelector('.full-vid video.sync')`));
    check('…e o som do vídeo toca pelo programa', await a.ev(`__app.Engine.state().active && __app.Engine.state().itemId === 'm-amigos'`));
    await sleep(500);
    check('…o vídeo está andando', (await pv(`document.querySelector('.full-vid video').currentTime`)) > 0.2);
    await a.ev(`togglePause(); 1`); await sleep(700);
    check('pausar a música pausa o vídeo do telão', await pv(`document.querySelector('.full-vid video').paused`));
    await a.ev(`togglePause(); 1`); await sleep(500);
    check('continuar volta o vídeo', !(await pv(`document.querySelector('.full-vid video').paused`)));
    await p.shot('x6-video.png');
    await a.ev(`stopShow(); 1`); await sleep(900);

    // ---- importar fotos pelo nome do arquivo ----
    const people = await a.ev(`__app.D.items.filter(i => !i.absent).slice(0, 3).map(i => i.name)`);
    const f1 = path.join(MEDIA, people[0] + '.jpg');
    const toks = people[1].split(' ');
    const f2 = path.join(MEDIA, toks[0].toLowerCase() + '_' + toks[toks.length - 1].toUpperCase() + ' 2.png');
    const f3 = path.join(MEDIA, 'Fulano Desconhecido.jpg');
    const f4 = path.join(MEDIA, people[2] + '.webm');
    for (const f of [f1, f2, f3]) fs.writeFileSync(f, PNG);
    fs.copyFileSync(vid, f4);
    const mres = await a.ev(`__app.matchByName(${JSON.stringify([f1, f2, f3, f4])}).map(r => (r.item ? r.item.name : '-') + '/' + r.kind)`);
    check('casar arquivo com aluno pelo nome (exato, abreviado, vídeo)', mres[0] === people[0] + '/photo' && mres[1] === people[1] + '/photo' && mres[2] === '-/photo' && mres[3] === people[2] + '/video', mres.join(' | '));
    await a.ev(`(() => { const { ipcRenderer } = require('electron'); const inv = ipcRenderer.invoke.bind(ipcRenderer);
      ipcRenderer.invoke = (ch, ...x) => ch === 'pick-files' ? Promise.resolve(${JSON.stringify([f1, f2, f3, f4])}) : inv(ch, ...x); __app.bulkMedia(); return 1; })()`);
    await sleep(500);
    check('importação mostra a lista antes de colocar', /3 de 4/.test(await a.ev(`document.getElementById('modalBox').innerText`)));
    await a.shot('x7-importar.png');
    await a.ev(`document.getElementById('bkGo').click(); 1`);
    for (let i = 0; i < 40; i++) { await sleep(300); if (await a.ev(`document.getElementById('modal').classList.contains('hidden')`)) break; }
    check('fotos e vídeo colocados nos alunos certos', await a.ev(`(() => { const p = __app.D.items.filter(i => !i.absent); return !!p[0].photo && !!p[1].photo && !!p[2].video; })()`));

    // ---- cerimônia: foto para quem opera, frase, vídeo do aluno ----
    await a.ev(`(() => { const p = __app.D.items.filter(i => !i.absent); p[0].tagline = 'Futura engenheira'; __app.D.show.phase = 'entrada'; __app.D.show.entrada = { nowId: null, nextId: p[0].id, played: [] }; setTab('show'); return 1; })()`);
    await sleep(400);
    check('quem opera vê a foto do próximo', await a.ev(`!document.getElementById('nextPhoto').classList.contains('hidden') && !!document.querySelector('#nextPhoto img')`));
    await key(a, 'PageDown'); await sleep(2300);
    check('passador ▶ (PageDown) chama o próximo', await a.ev(`__app.D.show.entrada.nowId === __app.D.items.filter(i => !i.absent)[0].id`));
    check('quem opera vê a foto de quem está tocando', await a.ev(`!!document.querySelector('#nowPhoto img')`));
    check('telão: frase embaixo do nome', /Futura engenheira/.test(await pv(`document.querySelector('.tagline') ? document.querySelector('.tagline').textContent : ''`)));
    await a.shot('x8-cerimonia-fotos.png');
    await key(a, 'PageDown'); await sleep(1500);
    await key(a, 'PageDown'); await sleep(2300);
    check('aluno com vídeo: telão mostra o vídeo', await pv(`!!document.querySelector('.vid-wrap video')`));
    await p.shot('x9-aluno-video.png');
    await key(a, 'PageUp'); await sleep(1500);
    check('passador ◀ (PageUp) desfaz', await a.ev(`__app.D.show.entrada.nowId === __app.D.items.filter(i => !i.absent)[1].id`));

    // ---- abaixar para falar ----
    await key(a, 'm'); await sleep(200);
    check('tecla M abaixa a música (aviso na tela)', await a.ev(`__app.ducked() && document.body.classList.contains('ducked') && !document.getElementById('duckTag').classList.contains('hidden')`));
    await key(a, 'b'); await sleep(200);
    check('botão "tela preta" do passador volta a música', !(await a.ev(`__app.ducked()`)));
    await a.ev(`document.getElementById('btnDuck').click(); 1`); await sleep(100);
    await a.ev(`go(); 1`); await sleep(1500);
    check('chamar o próximo volta a música ao normal', !(await a.ev(`__app.ducked()`)));

    // ---- Esc com passador ----
    await a.ev(`__app.D.settings.clicker = true; 1`);
    await key(a, 'Escape'); await sleep(200);
    check('com passador: 1 Esc não para a música', await a.ev(`__app.Engine.state().active`));
    await key(a, 'Escape'); await sleep(300);
    check('com passador: 2 Esc param', !(await a.ev(`__app.Engine.state().active && !__app.Engine.state().stopped`)) || (await a.ev(`!__app.Engine.state().active`)));
    await a.ev(`__app.D.settings.clicker = false; 1`);

    // ---- contagem ----
    await a.ev(`__app.askCountdown(); 1`); await sleep(200);
    await a.ev(`document.querySelector('.cd-q[data-min="5"]').click(); document.getElementById('cdText').value = 'Já já começa'; document.getElementById('cdGo').click(); 1`);
    await sleep(1400);
    const clk = await pv(`document.getElementById('cdClock') ? document.getElementById('cdClock').textContent : ''`);
    check('contagem de 5 min no telão', /^4:5\d|^5:00$/.test(clk) && /Já já começa/.test(await pv(`document.querySelector('.cd-text').textContent`)), clk);
    check('botão mostra o tempo que falta', /⏳ 4:5\d · parar|⏳ 5:00 · parar/.test(await a.ev(`document.getElementById('btnCountdown').textContent`)));
    check('minutos ficam salvos para a próxima vez', (await a.ev(`__app.D.settings.countdownMin`)) === 5);
    await p.shot('x10-contagem.png');
    await a.ev(`go(); 1`); await sleep(1600);
    check('chamar alguém tira a contagem', !(await a.ev(`__app.countdown()`)) && !(await pv(`!!document.getElementById('cdClock')`)));

    // ---- retrospectiva (créditos) e final ----
    await a.ev(`(() => { const p = __app.D.items; for (const i of p) i.photo = null; const r = __app.byId('m-retro'); r.on = true; return 1; })()`);
    await play('m-retro');
    check('retrospectiva sem fotos: nomes sobem como créditos', (await pv(`document.querySelectorAll('#credits div').length`)) === (await a.ev(`__app.D.items.filter(i => !i.absent).length`)));
    await p.shot('x11-creditos.png');
    const secs = await a.ev(`Math.max(25, __app.D.items.filter(i => !i.absent).length * 1.25)`);
    await sleep(secs * 1000 + 2000);
    check('retrospectiva termina em "Parabéns" com confete', /Formandos/.test(await pv(`document.querySelector('.fin-2') ? document.querySelector('.fin-2').textContent : ''`)) && (await pv(`confettiOn`)));
    await p.shot('x12-fim-retro.png');
    await a.ev(`stopShow(); 1`);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) {
    res.push('ERROR ' + (e.stack || e));
  }
  killUnder(APP);
  console.log(res.join('\n'));
  process.exit(0);
})();
