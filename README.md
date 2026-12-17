# 🎓 Canudo – música e telão para formaturas

Programa para Windows que cuida da música e do telão numa cerimônia de formatura:
cada formando entra com **a sua música, começando no ponto certo**, e o nome aparece no telão.
Funciona **sem internet**, num computador comum ligado ao som e ao projetor.

Criado por **Wagner Gauer**, professor, e usado primeiro na formatura da EEB Carlos Fries (2026).

> *English summary below.*

## O que ele faz

- **Duas músicas por formando**: entrada e entrega do diploma, cada uma com o ponto de início marcado
  numa onda sonora com lupa (precisão de 0,1 s), volume equilibrado entre as músicas e repetição se a música acabar.
- **Cerimônia com um botão**: `Espaço` chama o próximo, com transição suave. `Ctrl+Z` desfaz,
  `/` procura um aluno, `M` abaixa a música para alguém falar. Funciona com **passador de slides**.
- **Modo cerimônia (trava)**: tela cheia, só os controles da cerimônia; se o computador desligar, volta de onde parou.
- **Telão**: nome com animação, temas de cores, logotipo, contagem regressiva, foto ou vídeo do formando (opcional),
  e a retrospectiva da turma no final.
- **Momentos da turma**: homenagem aos pais, aos professores, aos amigos, entrega do presente, ou qualquer outro,
  cada um com animação própria, música ou vídeo.
- **Música ambiente**: playlists para a chegada, o intervalo e a saída, com transição entre músicas,
  e pausa automática quando a cerimônia começa.
- **Pendrive**: leva tudo para o computador da escola com um clique ("▶ COMECE AQUI"), atualiza sem perder nada,
  e junta músicas colocadas em computadores diferentes.
- **Ano que vem**: arquiva a formatura do ano e começa uma nova; cola a lista de alunos de uma planilha.
- **Privacidade**: as fotos podem aparecer só para quem opera, e cada aluno pode ficar fora do telão.
- **Impressos**: fichas para os alunos escolherem as músicas e o roteiro da cerimônia em PDF.

## Para usar

1. Baixe o arquivo `.zip` mais recente em **[Releases](../../releases)** e descompacte.
2. Dê dois cliques em **`Canudo.exe`**. Não precisa instalar.
   Se o Windows mostrar "O Windows protegeu o computador", clique em *Mais informações → Executar assim mesmo*.
3. O arquivo **`LEIA-ME - Como usar.txt`**, na mesma pasta, explica tudo passo a passo.

Requisitos: Windows 10 ou 11, 64 bits.

## Para programadores

O Canudo é feito com [Electron](https://www.electronjs.org/). Precisa do Node.js 18 ou mais novo.

```bash
npm install
npm start            # abre o programa a partir do código
npm run package      # gera dist/Canudo-win32-x64 (o programa pronto)
```

Os dados ficam na pasta `dados`, ao lado do programa (lista, músicas, fotos). Essa pasta **nunca** vai para o Git.

### Testes

Os testes abrem o programa de verdade e o controlam pelo Chrome DevTools Protocol. Eles usam uma
**turma de exemplo** com nomes inventados e tons gerados no lugar das músicas:

```bash
node test/make-sample.js amostra            # cria a turma de exemplo na pasta "amostra"
npm run package                             # alguns testes usam o programa empacotado
node test/ceremony.js saida-teste amostra   # um teste: <pasta de saída> <dados de exemplo>
node test/merge-unit.js amostra/formatura.json
```

Testes disponíveis: `ceremony`, `order`, `zoom`, `newyear`, `moments`, `telao`, `school`, `extras`,
`ambient`, `layout`, `photos`, `flash`, `update`, `merge-unit`.

## Licença

Copyright (C) 2026 Wagner Gauer.

O Canudo é software livre, sob a **GNU General Public License v3.0** ([`LICENSE`](LICENSE)), com um
**termo adicional** ([`TERMO-ADICIONAL.md`](TERMO-ADICIONAL.md)): qualquer versão, modificada ou não,
deve manter visível o crédito **"Programa criado por Wagner Gauer"** na seção "Sobre o programa" e no
rodapé dos documentos impressos que ele gera.

Você pode usar, estudar, modificar e compartilhar o programa. Versões modificadas que forem distribuídas
também precisam ser abertas, sob a mesma licença.

As músicas usadas numa formatura são responsabilidade de quem as coloca no programa.

---

## English summary

**Canudo** ("diploma tube") is an offline Windows app for graduation ceremonies: each graduate walks in
to their own song, starting at their chosen moment, with their name on the projector. It also handles
class-wide moments, background-music playlists, a lock mode for the live event, USB-drive install and update,
and yearly archives. The interface is in Portuguese.

Licensed under **GPL-3.0** with an additional term (section 7b): the credit
"Programa criado por Wagner Gauer" must stay visible in the About section and in the footer of generated
documents. See [`LICENSE`](LICENSE) and [`TERMO-ADICIONAL.md`](TERMO-ADICIONAL.md).
