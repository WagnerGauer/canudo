// Teste dos "momentos da turma toda" (pais, professores, amigos, presente, + novo).
// Uso: node test/moments.js <pastaSaida> <pastaDadosParaCopiar>
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const DATA = path.join(OUT, 'dados-teste');
fs.rmSync(DATA, { recursive: true, force: true });
fs.cpSync(process.argv[3], DATA, { recursive: true, filter: (s) => !/[\\/](backups|arquivos)([\\/]|$)/.test(s.slice(process.argv[3].length)) });

// o teste começa com os 4 momentos padrão, sem música (independe do que já foi preenchido nos dados reais)
{
  const jf = path.join(DATA, 'formatura.json');
  const j = JSON.parse(fs.readFileSync(jf, 'utf8'));
  delete j.moments;
  fs.writeFileSync(jf, JSON.stringify(j));
}
const electron = require(path.join(__dirname, '..', 'node_modules', 'electron'));
const app = spawn(electron, ['.', '--remote-debugging-port=9390'], {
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
      try { t = (await (await fetch('http://127.0.0.1:9390/json')).json()).find((x) => x.type === 'page' && x.url.includes('index.html')); } catch {}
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
    const ev = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); if (!r.result) throw new Error(JSON.stringify(r.error)); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
    const shot = async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(OUT, n), Buffer.from(r.result.data, 'base64')); };
    await send('Runtime.enable'); await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false });
    await sleep(1500);
    await ev('__app.Engine.setMaster(0)');
    // registra o que é mandado para o telão
    await ev(`(() => { const ipc = require('electron').ipcRenderer; const o = ipc.send.bind(ipc); window.__proj = []; ipc.send = (c, p) => { if (c === 'projector-state') window.__proj.push(p); return o(c, p); }; return 1; })()`);
    const lastProj = () => ev(`(window.__proj[window.__proj.length - 1] || {})`);

    // ---- 1. momentos padrão ----
    const ms = await ev(`__app.D.moments.map(m => m.id + ':' + m.on)`);
    check('4 momentos prontos (pais, professores, amigos, presente) + retrospectiva desligada', ms.join(',') === 'm-pais:true,m-professores:true,m-amigos:true,m-presente:true,m-retro:false', ms.join(','));
    // o resto deste teste conta com os 4 momentos ligados: tira a retrospectiva da cópia
    await ev(`(() => { const i = __app.D.moments.findIndex(m => m.id === 'm-retro'); __app.D.moments.splice(i, 1); save(); renderAll(); return 1; })()`);
    await sleep(300);
    check('a lista dos alunos continua com ' + (await ev('__app.D.items.length')) + ' nomes', await ev(`__app.D.items.every(i => i.kind !== 'moment')`));
    check('aparecem na Preparação', await ev(`document.querySelectorAll('#momentList .mrow').length === 4`));

    // ---- 2. editor do momento ----
    await ev(`document.querySelector('#momentList .mrow[data-id="m-pais"]').click()`);
    await sleep(400);
    check('clicar abre o editor do momento (sem turma/ordem/foto)', await ev(`!!document.getElementById('mOn') && !document.getElementById('eName') && !document.getElementById('ePos') && !document.getElementById('ePhoto')`));
    const song = await ev(`__app.D.items.find(i => i.songs.entrada.file).songs.entrada.file`);
    await ev(`(async () => { await __app.importSong(__app.byId('m-pais'), 'moment', ${JSON.stringify(path.join(DATA, 'musicas', song))}); return 1; })()`);
    await sleep(800);
    const pais = await ev(`__app.byId('m-pais').songs.moment`);
    check('música carregada no momento', !!pais.file && /^momento-/.test(pais.file), pais.file);
    check('mostra a forma de onda e a lupa', await ev(`!!document.getElementById('eWave') && !!document.getElementById('eZoom')`));
    await ev(`__app.setStart(__app.byId('m-pais').songs.moment, 12)`);
    check('início marcado → pronto', await ev(`__app.status(__app.byId('m-pais'), 'moment').k === 'ok'`));
    await shot('m1-editor-momento.png');
    // E/D não podem quebrar o editor do momento
    await ev(`__app.selectSlot('diploma')`);
    check('teclas E/D não trocam a música do momento', await ev(`!!document.getElementById('mOn')`));

    // ---- 3. + Novo momento ----
    await ev(`__app.askNewMoment()`);
    await sleep(200);
    await ev(`document.getElementById('mNewName').value = 'Jogar o capelo'; document.getElementById('mNewOk').click()`);
    await sleep(400);
    check('"+ Novo momento" cria e abre', await ev(`__app.D.moments.length === 5 && document.querySelector('#editor h2').textContent.includes('Jogar o capelo')`));

    // ---- 4. desligar um momento ----
    await ev(`document.querySelector('#momentList .mrow[data-id="m-amigos"]').click()`);
    await sleep(300);
    await ev(`(() => { const c = document.getElementById('mOn'); c.checked = false; c.dispatchEvent(new Event('change')); return 1; })()`);
    await sleep(300);
    check('momento desligado fica apagado na lista', await ev(`document.querySelector('#momentList .mrow[data-id="m-amigos"]').classList.contains('off')`));
    check('aluno volta para a música de entrada ao clicar nele', await ev(`(() => { document.querySelector('#prepList .row').click(); return !!document.getElementById('eName') && document.querySelector('.slot-tab.active, .slot-tab.on') !== null; })()`));

    // ---- 4b. ordem dos momentos ----
    const mOrder = () => ev(`__app.D.moments.map(m => m.id).join(',')`);
    await ev(`document.querySelector('#momentList .mrow[data-id="m-presente"]').click()`);
    await sleep(300);
    check('editor do momento mostra a ordem (4º de 5)', /4º de 5/.test(await ev(`document.getElementById('mPosTxt').textContent`)));
    await ev(`document.getElementById('mUp').click()`);
    await sleep(300);
    check('▲ sobe o momento', (await mOrder()).startsWith('m-pais,m-professores,m-presente,m-amigos'), await mOrder());
    await ev(`moveSel(-1); moveSel(-1); 1`);
    await sleep(300);
    check('Alt+↑ (subir) até o primeiro', (await mOrder()).startsWith('m-presente,m-pais'), await mOrder());
    await sleep(500);
    check('▲ desativado no primeiro', await ev(`document.getElementById('mUp').disabled && document.getElementById('mPosTxt').textContent.startsWith('1º')`), await ev(`document.getElementById('mPosTxt').textContent`));
    await ev(`(() => { const dt = new DataTransfer(); const a = document.querySelector('#momentList .mrow[data-id="m-pais"]'); const b = document.querySelector('#momentList .mrow[data-id="m-presente"]');
      a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      b.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); return 1; })()`);
    await sleep(300);
    check('arrastar na lista muda a ordem', (await mOrder()).startsWith('m-pais,m-presente,m-professores'), await mOrder());
    check('a lista de alunos não mudou', await ev(`__app.D.items.every(i => i.kind !== 'moment') && __app.D.items.length === ${await ev('__app.D.items.length')}`));

    // ---- 5. cerimônia ----
    const first = await ev(`__app.D.items.filter(i => !i.absent && i.songs.entrada.file && i.songs.entrada.startSet)[0].id`);
    await ev(`(() => { const d = __app.D; d.show.phase = 'entrada'; d.show.entrada = { nowId: null, nextId: ${JSON.stringify(first)}, played: [] }; __app.setTab('show'); return 1; })()`);
    await sleep(400);
    const strip = await ev(`[...document.querySelectorAll('#momentStrip .moment-btn')].map(b => b.dataset.mid)`);
    check('cerimônia mostra só os momentos ligados', strip.length === 4 && !strip.includes('m-amigos'), strip.join(','));
    check('botões da cerimônia seguem a ordem escolhida', strip.join(',') === 'm-pais,m-presente,m-professores,' + strip[3] && strip[3] !== 'm-amigos', strip.join(','));
    check('momento sem música tem aviso ⚠', await ev(`!!document.querySelector('#momentStrip [data-mid="m-professores"] .m-warn') && !document.querySelector('#momentStrip [data-mid="m-pais"] .m-warn')`));
    await ev(`__app.go()`);
    await sleep(1200);
    check('aluno tocando', (await ev(`__app.Engine.state().itemId`)) === first);
    await ev(`document.querySelector('#momentStrip [data-mid="m-pais"]').click()`);
    await sleep(300);
    check('clicar no momento pede confirmação (TOCAR AGORA)', await ev(`!!document.getElementById('mMomGo') && document.activeElement.id === 'mMomGo'`));
    check('nada mudou antes de confirmar', (await ev(`__app.Engine.state().itemId`)) === first);
    await shot('m2-confirmar-momento.png');
    await ev(`document.getElementById('mMomGo').click()`);
    await sleep(1500);
    let s = await ev(`__app.Engine.state()`);
    check('toca a música do momento', s.itemId === 'm-pais' && s.slot === 'moment' && s.active, JSON.stringify({ i: s.itemId, sl: s.slot }));
    check('começa no início marcado', s.pos >= 12 && s.pos < 15, String(s.pos));
    let pj = await lastProj();
    check('telão mostra "Homenagem aos pais"', pj.mode === 'person' && pj.name === 'Homenagem aos pais' && !pj.cls && !pj.photo, JSON.stringify(pj));
    check('tela mostra o momento tocando', await ev(`document.getElementById('nowName').textContent.includes('Homenagem aos pais') && document.querySelector('#momentStrip [data-mid="m-pais"]').classList.contains('live')`));
    check('o próximo aluno continua o mesmo', (await ev(`__app.D.show.entrada.nextId`)) !== first);
    await shot('m3-momento-tocando.png');

    // ---- 6. desfazer ----
    await ev(`__app.undoLast()`);
    await sleep(1200);
    s = await ev(`__app.Engine.state()`);
    check('Ops, desfazer: volta a música do aluno', s.itemId === first && s.slot === 'entrada' && (await ev(`__app.momentNow()`)) === null);
    pj = await lastProj();
    check('telão volta para o aluno', pj.name === (await ev(`__app.byId(${JSON.stringify(first)}).name`)));

    // ---- 7. momento → próximo aluno ----
    await ev(`__app.playMoment(__app.byId('m-pais'))`);
    await sleep(1000);
    const nextId = await ev(`__app.D.show.entrada.nextId`);
    await ev(`__app.go()`);
    await sleep(1500);
    s = await ev(`__app.Engine.state()`);
    check('depois do momento, "chamar próximo" segue a lista', s.itemId === nextId && (await ev(`__app.momentNow()`)) === null);

    // ---- 8. momento sem música ----
    await ev(`__app.playMoment(__app.byId('m-professores'))`);
    await sleep(2200);
    pj = await lastProj();
    check('momento sem música: nome no telão, sem som', pj.name === 'Homenagem aos professores' && !(await ev(`__app.Engine.state().active`)));
    await ev(`__app.stopShow()`);
    await sleep(300);

    // ---- 9. modo cerimônia ----
    await ev(`__app.applyLock(true)`);
    await sleep(300);
    check('no modo cerimônia os momentos continuam visíveis', await ev(`getComputedStyle(document.getElementById('momentStrip')).display !== 'none' && document.querySelectorAll('#momentStrip .moment-btn').length === 4`));
    await ev(`__app.applyLock(false)`);

    // ---- 10. topo, roteiro, salvar ----
    check('topo conta os momentos', /Momentos 1\/4/.test(await ev(`document.getElementById('readyCount').textContent`)), await ev(`document.getElementById('readyCount').textContent`));
    const order = await ev(`orderHtml(__app.D, 'x')`);
    check('roteiro (PDF) lista os momentos', /Momentos da turma toda/.test(order) && /Homenagem aos pais/.test(order) && !/Homenagem aos amigos/.test(order));
    await ev(`saveNow()`);
    const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'formatura.json'), 'utf8'));
    check('salvo no arquivo', saved.moments.length === 5 && saved.moments.find((m) => m.id === 'm-pais').songs.moment.file === pais.file && saved.moments.find((m) => m.id === 'm-amigos').on === false);

    // ---- 11. pendrive: momento colocado em outro computador ----
    const merge = require(path.join(__dirname, '..', 'src', 'merge.js'));
    const flash = JSON.parse(JSON.stringify(saved));
    flash.moments.find((m) => m.id === 'm-professores').songs.moment = Object.assign({}, pais, { file: 'prof-outro-pc.mp3', songTitle: 'Do outro PC' });
    flash.moments.push({ id: 'm-xyz', kind: 'moment', name: 'Homenagem às mães', icon: '🎵', on: true, songs: { moment: Object.assign({}, pais, { file: 'maes.mp3' }) } });
    flash.moments.push({ id: 'm-vazio', kind: 'moment', name: 'Vazio', icon: '🎵', on: true, songs: { moment: { file: null, songTitle: '' } } });
    const p = merge.plan(saved, flash);
    check('comparação acha a música do momento que falta aqui', p.adds.some((a) => a.coll === 'moments' && a.localId === 'm-professores'));
    check('comparação acha o momento novo (e ignora o vazio)', p.newStudents.some((n) => n.coll === 'moments' && n.name === 'Homenagem às mães') && !p.newStudents.some((n) => n.name === 'Vazio'));
    const r = merge.apply(saved, flash, p, {});
    check('trazer: momento recebe a música e o novo entra', r.data.moments.find((m) => m.id === 'm-professores').songs.moment.file === 'prof-outro-pc.mp3'
      && r.data.moments.some((m) => m.name === 'Homenagem às mães') && r.songs.includes('prof-outro-pc.mp3') && r.songs.includes('maes.mp3'));
    const old = JSON.parse(JSON.stringify(saved)); delete old.moments;
    const p2 = merge.plan(saved, old);
    check('pendrive de versão antiga (sem momentos) não quebra nada', p2.adds.length === 0 && p2.newStudents.length === 0);
    const r2 = merge.apply(old, flash, merge.plan(old, flash), {});
    check('computador com versão antiga recebe os momentos do pendrive', Array.isArray(r2.data.moments) && r2.data.moments.some((m) => m.name === 'Homenagem às mães'));

    // ---- 12. ano novo: momentos ficam, músicas saem ----
    await ev(`resetToEmpty('Formatura 2027', true); __app.setTab('prep'); 1`);
    await sleep(300);
    check('novo ano: momentos continuam, sem música', await ev(`__app.D.moments.length === 5 && __app.D.moments.every(m => !m.songs.moment.file)`));

    check('sem erros de JavaScript', errors.length === 0, errors.join(' | '));
    ws.close();
  } catch (e) {
    res.push('ERROR ' + (e.stack || e));
  }
  console.log(res.join('\n'));
  app.kill();
  setTimeout(() => process.exit(0), 500);
})();
