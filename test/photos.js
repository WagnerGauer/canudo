// Teste: onde as fotos/vídeos dos formandos aparecem (telão e quem opera / só quem opera / não usar),
// aluno sem autorização para o telão, momentos e fotinhos na lista. Uso: node test/photos.js <pastaTeste> <dadosReais>
const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const [, , OUT, SEED] = process.argv;
const DIST = path.join(__dirname, '..', 'dist', 'Canudo-win32-x64');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = [];
const check = (n, ok, extra = '') => res.push(`${ok ? 'PASS' : 'FAIL'} ${n}${extra ? ' — ' + extra : ''}`);
const errors = [];
setTimeout(() => { console.log(res.join('\n') + '\nERROR tempo esgotado'); killUnder(OUT); process.exit(0); }, 240000);
function killUnder(dir) { try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${dir.replace(/\//g, '\\')}*' } | Stop-Process -Force"`); } catch {} }
// PNG 2x2 vermelho
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDK+mmyAAAAABJRU5ErkJggg==', 'base64');

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const APP = path.join(OUT, 'programa');
  const DATA = path.join(OUT, 'dados');
  fs.cpSync(DIST, APP, { recursive: true });
  fs.cpSync(SEED, DATA, { recursive: true, filter: (s) => !/[\\/](backups|arquivos|telao|videos|ambiente|musicas)([\\/]|$)/.test(s.slice(SEED.length)) });
  fs.mkdirSync(path.join(DATA, 'fotos'), { recursive: true });
  fs.mkdirSync(path.join(DATA, 'videos'), { recursive: true });
  for (const n of ['a.png', 'b.png', 'c.png']) fs.writeFileSync(path.join(DATA, 'fotos', n), PNG);
  fs.writeFileSync(path.join(DATA, 'videos', 'v.webm'), Buffer.alloc(10));
  const jf = path.join(DATA, 'formatura.json');
  const j = JSON.parse(fs.readFileSync(jf, 'utf8'));
  const ppl = j.items.filter((i) => !i.absent);
  ppl[0].photo = 'a.png'; ppl[1].photo = 'b.png'; ppl[2].photo = 'c.png'; ppl[2].video = 'v.webm';
  j.items.forEach((i) => { delete i.hideOnScreen; });
  delete j.settings.photosMode;
  j.show.locked = false;
  fs.writeFileSync(jf, JSON.stringify(j));
  const [A0, A1, A2] = ppl.map((p) => p.id);

  const env = Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA, FORMATURA_LAYOUT_FILE: path.join(OUT, 'tamanhos.json') });
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    spawn(path.join(APP, 'Canudo.exe'), ['--remote-debugging-port=9481'], { env, stdio: 'ignore' });
    let t;
    for (let i = 0; i < 60 && !t; i++) { try { t = (await (await fetch('http://127.0.0.1:9481/json')).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {} if (!t) await sleep(500); }
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let id = 0; const pend = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 950, deviceScaleFactor: 1, mobile: false });
    const ev = async (e) => { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval'); return r.result.result.value; };
    const shot = async (f) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); };
    await sleep(2500);
    await ev(`closeModal(); 1`);
    // mostra um aluno no telão (sem tocar música)
    const show = (idv) => ev(`(() => { const s = __app.D.show; s.phase = 'entrada'; s.entrada.nowId = ${JSON.stringify(idv)}; projectorIdle = false; __app.pushProjector(); __app.setTab('show'); renderShow(); const p = __app.lastPayload(); return { mode: p.mode, photo: !!p.photo, video: !!p.video, op: !document.getElementById('nowPhoto').classList.contains('hidden') && !!document.querySelector('#nowPhoto img,#nowPhoto video') }; })()`);
    const pics = (anim) => ev(`(() => { const m = __app.D.moments.find(x => x.anim === '${anim}') || __app.D.moments[0]; const old = m.anim; m.anim = '${anim}'; momentNow = m.id; projectorIdle = false; __app.pushProjector(); const p = __app.lastPayload(); momentNow = null; m.anim = old; return { pics: (p.pics || []).filter(u => /fotos/.test(u)).length, retro: (p.retro || []).filter(r => r.photo).length }; })()`);

    // ---- 1. padrão: telão e quem opera ----
    check('padrão: "No telão e para quem opera"', (await ev(`__app.D.settings.photosMode`)) === 'both');
    let r = await show(A0);
    check('aluno com foto: aparece no telão e para quem opera', r.mode === 'person' && r.photo && r.op, JSON.stringify(r));
    r = await show(A2);
    check('aluno com vídeo: o vídeo vai para o telão', r.video, JSON.stringify(r));
    check('lista da cerimônia mostra as fotinhos', (await ev(`document.querySelectorAll('#showList .row-face').length`)) === 3);
    r = await pics('polaroids');
    check('momento "amigos" usa as fotos', r.pics === 3, JSON.stringify(r));

    // ---- 2. um aluno sem autorização ----
    await ev(`__app.setTab('prep'); selectItem(${JSON.stringify(A0)}); 1`); await sleep(300);
    check('editor tem "Não mostrar a foto deste aluno no telão"', await ev(`!!document.getElementById('eHideScreen')`));
    await ev(`(() => { const c = document.getElementById('eHideScreen'); c.checked = true; c.dispatchEvent(new Event('change')); return 1; })()`);
    r = await show(A0);
    check('…a foto dele sai do telão', !r.photo && !r.video, JSON.stringify(r));
    check('…mas quem opera continua vendo', r.op);
    check('…e ele fica fora das fotos do momento', (await pics('polaroids')).pics === 2 && (await pics('retro')).retro === 2);
    check('lista marca quem não vai para o telão (🚫📺)', await ev(`/🚫📺/.test(document.querySelector('#showList .row[data-id="${A0}"]').innerText)`));
    r = await show(A1);
    check('os outros continuam normais', r.photo && r.op);
    await shot('p1-sem-autorizacao.png');

    // ---- 3. só para quem opera ----
    await ev(`__app.setTab('settings'); 1`); await sleep(300);
    check('Configurações tem as 3 opções', (await ev(`document.querySelectorAll('input[name=sPhotosMode]').length`)) === 3);
    await ev(`(() => { const r = document.querySelector('input[name=sPhotosMode][value=operator]'); r.checked = true; r.dispatchEvent(new Event('change')); return 1; })()`); await sleep(300);
    await shot('p2-config.png');
    check('escolher "Só para quem opera"', (await ev(`__app.D.settings.photosMode`)) === 'operator');
    r = await show(A1);
    check('só quem opera: telão sem foto', !r.photo && r.mode === 'person', JSON.stringify(r));
    check('só quem opera: quem opera vê a foto', r.op);
    r = await show(A2);
    check('só quem opera: vídeo também não vai para o telão', !r.video, JSON.stringify(r));
    r = await pics('polaroids');
    check('só quem opera: momentos sem fotos dos alunos', r.pics === 0 && (await pics('retro')).retro === 0, JSON.stringify(r));
    check('só quem opera: fotinhos continuam na lista', (await ev(`document.querySelectorAll('#showList .row-face').length`)) === 3);
    await ev(`__app.setTab('prep'); selectItem(${JSON.stringify(A1)}); 1`); await sleep(300);
    check('editor avisa que é só para quem opera', /só para quem opera/.test(await ev(`document.getElementById('editor').innerText`)));
    await ev(`__app.setTab('show'); 1`); await sleep(200);
    await show(A1); await shot('p3-so-operador.png');

    // ---- 4. não usar ----
    await ev(`__app.D.settings.photosMode = 'none'; 1`);
    r = await show(A1);
    check('não usar: nada no telão nem para quem opera', !r.photo && !r.video && !r.op, JSON.stringify(r));
    check('não usar: sem fotinhos na lista', (await ev(`document.querySelectorAll('#showList .row-face').length`)) === 0);

    // ---- 5. momento com vídeo próprio continua funcionando ----
    await ev(`__app.D.settings.photosMode = 'operator'; 1`);
    const mv = await ev(`(() => { const m = __app.D.moments[0]; m.video = 'v.webm'; momentNow = m.id; projectorIdle = false; __app.pushProjector(); const p = __app.lastPayload(); momentNow = null; m.video = null; return !!p.video; })()`);
    check('vídeo próprio de um momento não é afetado', mv);

    // ---- 6. salvo ----
    await ev(`saveNow(); 1`);
    const sv = JSON.parse(fs.readFileSync(jf, 'utf8'));
    check('salvo no arquivo (modo e aluno sem autorização)', sv.settings.photosMode === 'operator' && sv.items.find((i) => i.id === A0).hideOnScreen === true);
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) { res.push('ERROR ' + (e.stack || e)); }
  killUnder(APP);
  console.log(res.join('\n'));
  process.exit(0);
})();
