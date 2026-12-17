// Teste da comparação de listas (sem abrir o programa). Uso: node test/merge-unit.js <formatura.json>
const merge = require('../src/merge.js');
const local = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
const res = [];
const check = (n, ok, x = '') => res.push(`${ok ? 'PASS' : 'FAIL'} ${n}${x ? ' — ' + x : ''}`);
const clone = (o) => JSON.parse(JSON.stringify(o));
const flash = clone(local);
const empty = flash.items.find((i) => !i.songs.entrada.file && !i.absent);
const withSong = flash.items.filter((i) => i.songs.entrada.file && i.songs.diploma.file);
// 1) pendrive tem as músicas de quem não tinha
empty.songs.entrada = Object.assign({}, withSong[0].songs.entrada, { file: 'novo-entrada.m4a', songTitle: 'Música Nova' });
// 2) mesmo aluno, música diferente nos dois lados
withSong[1].songs.diploma = Object.assign({}, withSong[1].songs.diploma, { file: 'outra.m4a', songTitle: 'Outra Música' });
// 3) mesma música, início ajustado no pendrive
withSong[2].songs.entrada.start += 3;
// 4) aluno novo só no pendrive
flash.items.push({ id: 'novo123', type: 'student', name: 'Aluno Novo Teste', fullName: '', classId: 't31i', photo: null, absent: false, note: '', songs: { entrada: Object.assign({}, withSong[0].songs.entrada, { file: 'aluno-novo.m4a' }), diploma: { songTitle: '', file: null } } });
// 5) mudança só no computador local (não pode ser perdida)
const loc = clone(local);
loc.items[3].note = 'observação feita aqui';
const order = loc.items.map((i) => i.id).reverse(); loc.items.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

const p = merge.plan(loc, flash);
check('acha a música nova de ' + empty.name, p.adds.length === 1 && p.adds[0].localId === empty.id && p.adds[0].slot === 'entrada');
check('acha o conflito de música diferente', p.conflicts.some((c) => c.localId === withSong[1].id && c.kind === 'song'));
check('acha o conflito de início diferente', p.conflicts.some((c) => c.localId === withSong[2].id && c.kind === 'timing'));
check('acha o aluno novo', p.newStudents.length === 1 && p.newStudents[0].name === 'Aluno Novo Teste');
check('o resto é igual', p.conflicts.length === 2, p.same + ' iguais');

const keepAll = merge.apply(loc, flash, p, {});
const it = (d, id) => d.items.find((x) => x.id === id);
check('aplica a música nova', it(keepAll.data, empty.id).songs.entrada.file === 'novo-entrada.m4a');
check('conflito sem escolha: mantém a deste computador', it(keepAll.data, withSong[1].id).songs.diploma.file === withSong[1].songs.diploma.file.replace('outra.m4a', '') || it(keepAll.data, withSong[1].id).songs.diploma.file === local.items.find((x) => x.id === withSong[1].id).songs.diploma.file);
check('ordem local mantida', keepAll.data.items.slice(0, loc.items.length).map((i) => i.id).join() === loc.items.map((i) => i.id).join());
check('observação local mantida', keepAll.data.items.some((i) => i.note === 'observação feita aqui'));
check('aluno novo no fim', keepAll.data.items[keepAll.data.items.length - 1].name === 'Aluno Novo Teste');
check('lista de arquivos a copiar', keepAll.songs.includes('novo-entrada.m4a') && keepAll.songs.includes('aluno-novo.m4a') && !keepAll.songs.includes('outra.m4a'), keepAll.songs.join(', '));
const c1 = p.conflicts.find((c) => c.kind === 'song').key;
const takeFlash = merge.apply(loc, flash, p, { [c1]: 'flash' });
check('escolher "do pendrive" troca a música', it(takeFlash.data, withSong[1].id).songs.diploma.file === 'outra.m4a' && takeFlash.songs.includes('outra.m4a'));
check('não altera a lista original', it(loc, empty.id).songs.entrada.file !== 'novo-entrada.m4a');
const p2 = merge.plan(keepAll.data, keepAll.data);
check('mesma lista dos dois lados: nada a fazer', !p2.adds.length && !p2.conflicts.length && !p2.newStudents.length);
console.log(res.join('\n'));
