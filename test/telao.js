// Teste do telão novo (temas, nomes, momentos, espera com fotos, final), prévia, crédito, boas-vindas e trava de escola.
// Uso: node test/telao.js <pastaTeste> <dadosReais>      (usa o programa empacotado em dist/)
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
  await send('Runtime.enable'); await send('Page.enable');
  const ev = async (e, ctx) => { const r = await send('Runtime.evaluate', Object.assign({ expression: e, awaitPromise: true, returnByValue: true }, ctx ? { contextId: ctx } : {})); if (!r.result) throw new Error(JSON.stringify(r.error)); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval'); return r.result.result.value; };
  const shot = async (f) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, f), Buffer.from(r.result.data, 'base64')); };
  return { ev, shot, ws, send };
}
const killUnder = (dir) => { try { execSync(`powershell -NoProfile -Command "Get-Process | Where-Object { $_.Path -like '${dir.replace(/\//g, '\\')}*' } | Stop-Process -Force"`); } catch {} };

(async () => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const APP = path.join(OUT, 'programa');
  const DATA = path.join(OUT, 'dados');
  fs.cpSync(DIST, APP, { recursive: true });
  fs.cpSync(SEED, DATA, { recursive: true, filter: (s) => !/[\\/](backups|arquivos|telao)([\\/]|$)/.test(s.slice(SEED.length)) });
  const env = Object.assign({}, process.env, { FORMATURA_DATA_DIR: DATA });
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    spawn(path.join(APP, 'Canudo.exe'), ['--remote-debugging-port=9400'], { env, stdio: 'ignore' });
    const a = await connect(9400, (u) => u.includes('index.html'));
    await a.send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(2500);
    await a.ev(`closeModal(); __app.Engine.setMaster(0); 1`);

    // ---- dados ----
    check('escola tem identificação', !!(await a.ev(`__app.D.settings.schoolId`)), await a.ev(`__app.D.settings.schoolId`));
    check('título da janela com o nome do evento e "Canudo"', (await a.ev(`document.title.includes(__app.D.event.subtitle || __app.D.event.title) && /Canudo/.test(document.title)`)), await a.ev(`document.title`));
    check('momentos têm frase para o telão', (await a.ev(`__app.D.moments.filter(m => m.phrase).length`)) >= 4);

    // ---- telão de verdade ----
    await a.ev(`document.getElementById('btnProjector').click(); 1`);
    const p = await connect(9400, (u) => u.includes('projector.html') && !u.includes('preview'));
    await sleep(1500);
    const pv = (e) => p.ev(e);
    check('telão: tela de espera com título e crédito', /Formatura/.test(await pv(`document.querySelector('.idle-title').textContent`)) && (await pv(`document.getElementById('credit').textContent`)) === 'Programa criado por Wagner Gauer');
    await a.ev(`setTab('settings'); 1`); await sleep(300);
    check('Configurações: 6 opções de cores', (await a.ev(`document.querySelectorAll('#settingsBody .theme-card').length`)) === 6);
    check('Configurações: "Sobre" com o crédito', /criado por Wagner Gauer/i.test(await a.ev(`document.querySelector('.sec.about').innerText`)) && /GPL-3\.0/.test(await a.ev(`document.querySelector('.sec.about').innerText`)));
    await a.ev(`document.querySelector('.theme-card[data-theme=vinho]').click(); 1`); await sleep(600);
    check('tema "Vinho e ouro" muda as cores do telão', (await pv(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`)) === '#e9c27a');
    await a.ev(`document.querySelector('.theme-card[data-theme=escola]').click(); 1`); await sleep(300);
    await a.ev(`(() => { const i = document.getElementById('sThBg'); i.value = '#123456'; i.dispatchEvent(new Event('input')); const j = document.getElementById('sThAc'); j.value = '#ff8800'; j.dispatchEvent(new Event('input')); return 1; })()`);
    await sleep(600);
    check('cores da escola (escolhidas à mão) chegam ao telão', (await pv(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`)) === '#ff8800' && (await pv(`getComputedStyle(document.documentElement).getPropertyValue('--bg1').trim()`)) === '#123456');
    await a.ev(`document.querySelector('.theme-card[data-theme=noite]').click(); 1`);
    // fotos na espera
    fs.writeFileSync(path.join(DATA, 'telao', 'a.png'), PNG); fs.writeFileSync(path.join(DATA, 'telao', 'b.png'), PNG);
    await a.ev(`__app.pushProjector(); renderSettings(); 1`); await sleep(900);
    check('fotos passando na tela de espera', (await pv(`document.querySelectorAll('#slides img').length`)) === 2 && (await pv(`document.getElementById('stage').classList.contains('has-slides')`)));
    check('Configurações mostram 2 fotos', /Fotos passando ao fundo: 2/.test(await a.ev(`document.getElementById('settingsBody').innerText`)));
    await p.shot('t1-espera.png');

    // ---- aluno ----
    const first = await a.ev(`__app.D.items.filter(i => !i.absent && i.songs.entrada.file)[0].id`);
    await a.ev(`(() => { const d = __app.D; d.show.phase = 'entrada'; d.show.entrada = { nowId: null, nextId: ${JSON.stringify(first)}, played: [] }; setTab('show'); return 1; })()`);
    await sleep(400);
    await a.ev(`__app.go()`);
    await sleep(2200);
    const nm = await a.ev(`__app.byId(${JSON.stringify(first)}).name`);
    check('telão: nome do aluno letra por letra', (await pv(`document.querySelectorAll('.name .ch').length`)) === nm.replace(/\s/g, '').length && (await pv(`document.querySelector('.name').textContent.replace(/\\s+/g,' ').trim()`)) === nm);
    check('telão: sem crédito enquanto chama alunos', (await pv(`document.getElementById('credit').textContent`)) === '');
    check('telão: sem fotos de espera atrás do aluno', (await pv(`document.querySelectorAll('#slides img').length`)) === 0);
    await p.shot('t2-aluno.png');

    // ---- prévia na tela do operador ----
    const tree = await a.send('Page.getFrameTree');
    const child = (tree.result.frameTree.childFrames || []).find((f) => /projector\.html\?preview/.test(f.frame.url));
    check('prévia do telão na tela da cerimônia', !!child);
    if (child) {
      const w = await a.send('Page.createIsolatedWorld', { frameId: child.frame.id });
      const ctx = w.result.executionContextId;
      check('prévia mostra o mesmo aluno', (await a.ev(`document.querySelector('.name') && document.querySelector('.name').textContent.replace(/\\s+/g,' ').trim()`, ctx)) === nm);
    }
    check('prévia cabe no quadro (escala certa)', /scale\(0\.\d+\)/.test(await a.ev(`document.getElementById('tvFrame').style.transform`)));
    await a.ev(`document.getElementById('tvToggle').click(); 1`); await sleep(200);
    check('botão "ocultar" esconde a prévia', await a.ev(`document.getElementById('tvPrev').classList.contains('collapsed') && __app.D.settings.previewHidden === true`));
    await a.ev(`document.getElementById('tvToggle').click(); 1`);
    await a.shot('t3-cerimonia-com-previa.png');

    // ---- momento ----
    await a.ev(`(() => { const m = __app.D.moments[0]; m.on = true; m.phrase = 'Obrigado por tudo'; __app.playMoment(m); return 1; })()`);
    await sleep(2200);
    check('telão: momento com animação e frase', !!(await pv(`document.querySelector('.m-icon, .heart-big, .book, .gift, .polas')`)) && /Obrigado por tudo/.test(await pv(`document.querySelector('.phrase').textContent`)));
    await p.shot('t4-momento.png');

    // ---- final ----
    await a.ev(`document.getElementById('btnFinale').click(); 1`);
    await sleep(1600);
    check('🎉 Parabéns: tela final com confete', /Formandos 2026!/.test(await pv(`document.querySelector('.fin-2').textContent`)) && (await a.ev(`__app.finale()`)) && (await a.ev(`document.getElementById('btnFinale').classList.contains('on')`)));
    await p.shot('t5-final.png');
    await a.ev(`__app.go()`); await sleep(1500);
    check('chamar o próximo sai da tela final', !(await a.ev(`__app.finale()`)) && !!(await pv(`document.querySelector('.name')`)));
    await a.ev(`document.getElementById('btnFinale').click(); 1`); await sleep(300);
    await a.ev(`document.getElementById('btnIdle').click(); 1`); await sleep(1200);
    check('"Telão: tela de espera" sai da tela final', !(await a.ev(`__app.finale()`)) && !!(await pv(`document.querySelector('.idle-title')`)));
    await a.ev(`__app.stopShow(); 1`);

    // ---- PDF ----
    check('roteiro (PDF) com o crédito', /Programa criado por Wagner Gauer/.test(await a.ev(`orderHtml(__app.D, 'x')`)));

    // ---- pendrive de outra escola não se mistura ----
    const OTHER = path.join(OUT, 'pendrive-outra', 'Formatura Carlos Fries');
    fs.mkdirSync(path.join(OTHER, 'dados'), { recursive: true });
    const oj = JSON.parse(fs.readFileSync(path.join(DATA, 'formatura.json'), 'utf8'));
    oj.event.subtitle = 'EEB Outra Escola'; oj.settings.schoolId = 'escola-xyz';
    oj.items.forEach((i) => { i.songs.entrada.file = 'outra.mp3'; i.songs.entrada.songTitle = 'Outra'; });
    fs.writeFileSync(path.join(OTHER, 'dados', 'formatura.json'), JSON.stringify(oj));
    await a.ev(`(window.__bf = __app.bringFromDrive(${JSON.stringify(OTHER)})), 1`);
    await sleep(400);
    check('pendrive de outra escola: avisa e não mistura', /outra escola/.test(await a.ev(`document.getElementById('modalBox').innerText`)) && /EEB Outra Escola/.test(await a.ev(`document.getElementById('modalBox').innerText`)));
    await a.ev(`document.getElementById('osNo').click(); 1`);
    check('cancelar: nada foi trazido', (await a.ev(`window.__bf`)) === false && (await a.ev(`__app.D.items.every(i => i.songs.entrada.file !== 'outra.mp3')`)));

    // ---- boas-vindas (escola nova) ----
    await a.ev(`__app.D.newSchool = true; __app.openWelcome(); 1`); await sleep(300);
    check('boas-vindas: pede o nome da escola (não fecha com Esc/clique fora)', await a.ev(`!!document.getElementById('wSchool') && document.getElementById('modal').dataset.busy === '1'`));
    await a.ev(`document.getElementById('wGo').click(); 1`); await sleep(200);
    check('boas-vindas: exige o nome', /Escreva o nome/.test(await a.ev(`document.getElementById('wErr').textContent`)));
    await a.shot('t6-boas-vindas.png');
    await a.ev(`document.getElementById('wSchool').value = 'EEB Nova Escola'; document.getElementById('wTitle').value = 'Formatura 2027'; document.querySelector('#wThemes .theme-card[data-theme=esmeralda]').click(); document.getElementById('wGo').click(); 1`);
    await sleep(500);
    check('boas-vindas: salva escola, título, cores e nova identificação', await a.ev(`__app.D.event.subtitle === 'EEB Nova Escola' && __app.D.event.title === 'Formatura 2027' && __app.D.settings.theme === 'esmeralda' && /^escola-/.test(__app.D.settings.schoolId) && !__app.D.newSchool && document.getElementById('modal').classList.contains('hidden')`));
    await sleep(800);
    check('telão já mostra a escola nova', /EEB Nova Escola/.test(await pv(`document.querySelector('.idle-sub').textContent`)));
    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
  } catch (e) {
    res.push('ERROR ' + (e.stack || e));
  }
  killUnder(APP);
  console.log(res.join('\n'));
  process.exit(0);
})();
