// Cria uma turma de EXEMPLO (nomes inventados, músicas = tons gerados) para os testes e para experimentar o
// programa sem dados reais. Nenhum aluno de verdade, nenhuma música com direitos autorais.
// Uso: node test/make-sample.js <pasta-dados>
const fs = require('fs');
const path = require('path');
const OUT = process.argv[2];
if (!OUT) { console.error('Uso: node test/make-sample.js <pasta-dados>'); process.exit(1); }

const NAMES = [
  'Ana Exemplo', 'Bruno Teste', 'Carla Modelo', 'Davi Amostra', 'Elisa Ficticia', 'Felipe Demonstracao',
  'Gabriela Simulada', 'Heitor Inventado', 'Isabela Exemplar', 'Joao Prototipo', 'Karina Rascunho', 'Lucas Ensaio',
  'Mariana Piloto', 'Nicolas Modelo', 'Olivia Teste', 'Pedro Amostra', 'Quiteria Exemplo', 'Rafael Simulado',
  'Sofia Ficticia', 'Tiago Demonstracao', 'Ursula Inventada', 'Vitor Ensaio', 'Wesley Piloto', 'Zeca Rascunho',
];
const CLASSES = [{ id: 'ta', name: '3ª Série A' }, { id: 'tb', name: '3ª Série B' }];

// WAV de 30 s, tom simples com volume e nota diferentes por arquivo
function wav(file, secs, freq, amp) {
  const sr = 22050, n = sr * secs, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = 0.6 + 0.4 * Math.sin(2 * Math.PI * 0.5 * t); // "pulsando", para a onda ter forma
    b.writeInt16LE(Math.round(Math.sin(2 * Math.PI * freq * t) * amp * env * 32767), 44 + i * 2);
  }
  fs.writeFileSync(file, b);
}
const slot = (file, title, start) => ({ songTitle: title, songArtist: 'Tom de teste', file, origName: file, start, end: 0, startSet: true, volumeDb: 0, normGain: null });

fs.mkdirSync(path.join(OUT, 'musicas'), { recursive: true });
const items = NAMES.map((name, i) => {
  const id = 'ex' + (i + 1);
  const e = `${id}-entrada.wav`, d = `${id}-diploma.wav`;
  wav(path.join(OUT, 'musicas', e), 30, 220 + i * 15, 0.15 + (i % 5) * 0.12);
  wav(path.join(OUT, 'musicas', d), 30, 330 + i * 12, 0.2 + (i % 4) * 0.1);
  return {
    id, type: 'student', name, fullName: name, classId: CLASSES[i % 2].id,
    photo: null, video: null, tagline: '', absent: i === 5 || i === 17, note: '', hideOnScreen: false,
    songs: { entrada: slot(e, 'Entrada ' + (i + 1), 2 + (i % 6)), diploma: slot(d, 'Diploma ' + (i + 1), 1 + (i % 4)) },
  };
});
// o último que participa fica SEM música de entrada (os testes de pendrive usam esse caso)
const last = items.filter((i) => !i.absent).pop();
last.songs.entrada = { songTitle: '', songArtist: '', file: null, origName: '', start: 0, end: 0, startSet: false, volumeDb: 0, normGain: null };
fs.unlinkSync(path.join(OUT, 'musicas', `${last.id}-entrada.wav`));

const moments = [
  ['m-pais', 'Homenagem aos pais', '👨‍👩‍👧', 'coracoes', 'Obrigado por tudo'],
  ['m-professores', 'Homenagem aos professores', '🍎', 'livros', 'Obrigado por nos ensinarem'],
  ['m-amigos', 'Homenagem aos amigos', '🤝', 'polaroids', 'Amigos para sempre'],
  ['m-presente', 'Entrega do presente', '🎁', 'presente', 'Com carinho'],
].map(([id, name, icon, anim, phrase], i) => {
  const f = `${id}.wav`;
  wav(path.join(OUT, 'musicas', f), 30, 440 + i * 40, 0.3);
  return { id, kind: 'moment', name, icon, on: true, note: '', phrase, anim, showTitle: false, video: null, videoSound: false, songs: { moment: slot(f, name, 0) } };
});

const data = {
  version: 2,
  event: { title: 'Formatura 2026', subtitle: 'Escola de Exemplo', logo: null },
  settings: { schoolId: 'escola-exemplo' },
  classes: CLASSES,
  items,
  show: { phase: 'entrada', locked: false, entrada: { nowId: null, nextId: null, played: [] }, diploma: { nowId: null, nextId: null, played: [] } },
  moments,
};
fs.writeFileSync(path.join(OUT, 'formatura.json'), JSON.stringify(data, null, 1));
console.log(`Turma de exemplo criada em ${OUT}: ${items.length} alunos (${items.filter((i) => i.absent).length} ausentes), ${fs.readdirSync(path.join(OUT, 'musicas')).length} tons.`);
