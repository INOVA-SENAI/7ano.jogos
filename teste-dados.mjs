// Teste da camada de dados. Uso: node teste-dados.mjs [--ao-vivo] [--snapshot]
// --snapshot copia a planilha de agora para SNAPSHOT_LINHAS/SNAPSHOT_GRUPOS de dados.js e depois testa
// (as contagens fixas abaixo vão pedir atualização: confira os jogos novos antes de mudar).
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const arquivo = new URL('./dados.js', import.meta.url)
const fetchReal = globalThis.fetch
const ehGrupos = url => String(url).includes('count')

if (process.argv.includes('--snapshot')) {
  // Usa o próprio carregar() (com as checagens de cabeçalho) e guarda o que as duas consultas devolveram.
  const visto = {}
  globalThis.fetch = async (url, opcoes) => {
    const res = await fetchReal(url, opcoes)
    visto[ehGrupos(url) ? 'grupos' : 'linhas'] = await res.clone().text()
    return res
  }
  assert.equal((await require('./dados.js').carregar()).fonte, 'ao-vivo', 'a planilha não respondeu ou as colunas mudaram')
  globalThis.fetch = fetchReal
  delete require.cache[require.resolve('./dados.js')]
  // Função no replace: um "$&" dentro do CSV não vira padrão de substituição.
  writeFileSync(arquivo, readFileSync(arquivo, 'utf8')
    .replace(/var SNAPSHOT_LINHAS = "[^\n]*"\n/, () => 'var SNAPSHOT_LINHAS = ' + JSON.stringify(visto.linhas) + '\n')
    .replace(/var SNAPSHOT_GRUPOS = "[^\n]*"\n/, () => 'var SNAPSHOT_GRUPOS = ' + JSON.stringify(visto.grupos) + '\n'))
}

const fonte = readFileSync(arquivo, 'utf8')
const Dados = require('./dados.js')
const snap = nome => JSON.parse(new RegExp('var ' + nome + ' = ("[^\\n]*")\\n').exec(fonte)[1])
const linhas = snap('SNAPSHOT_LINHAS'), grupos = snap('SNAPSHOT_GRUPOS')
const jogos = Dados.processarCSV(linhas, grupos)
const doAutor = nome => jogos.filter(j => j.autor === nome)

// Snapshot: 47 respostas de 24 e-mails -> 25 alunos (um e-mail é de dois alunos), um jogo por aluno.
assert.equal(jogos.length, 25)
assert.equal(new Set(jogos.map(j => j.chave)).size, jogos.length)
assert.equal(new Set(jogos.map(j => j.autor.toLowerCase())).size, jogos.length)

// Quem respondeu mais de uma vez aparece só com a resposta mais recente, mesmo em outro projeto.
assert.deepEqual(doAutor('Endril Luiz Ronchi').map(j => j.id), ['1385870707']) // reenviou só "endril"
assert.deepEqual(doAutor('Pedro').map(j => j.titulo), ['Esse e o real'])
assert.deepEqual(doAutor('Luan').map(j => j.id), ['1395974905'])
assert.deepEqual(doAutor('Marlon Palhano Gonçalves').map(j => j.id), ['1369393684'])
assert.equal(doAutor('Ezequiel').length, 1)
assert.ok(!jogos.some(j => ['1374808095', '1367858378', '1381073058', '1393323552'].includes(j.id)))

// Conta compartilhada e xarás em e-mails diferentes continuam separados.
for (const nome of ['Matorhas Matheus Girardi', 'Evelyn Fernanda S. Andrade', 'Evelyn de Oliveira Folmann', 'Davi Eliezer', 'Davi Pitt'])
  assert.equal(doAutor(nome).length, 1, nome)

// Link inválido: continua na lista, sem id/url/embed, e substitui a resposta antiga do aluno.
const naruto = jogos.find(j => j.titulo === 'NARUTO')
assert.equal(naruto.autor, 'YGOR')
assert.deepEqual([naruto.id, naruto.url, naruto.embed], [null, null, null])
assert.ok(!jogos.some(j => j.titulo === 'Luta'))

// Title Case só quando tudo minúsculo.
assert.ok(jogos.some(j => j.autor === 'Eric de Souza de Chaves'))
for (const t of ['Roubaram a Minha Pizza', 'Street Fighter', 'Escolha seu estilo', 'O Combate Entre Cabos'])
  assert.ok(jogos.some(j => j.titulo === t), t)

// Reenvio pelo mesmo projeto: fica a última (sinopse do naruto).
const vale = jogos.find(j => j.id === '1388338161')
assert.match(vale.sinopse, /naruto/)
assert.equal(vale.url, 'https://scratch.mit.edu/projects/1388338161/')
assert.equal(vale.embed, 'https://scratch.mit.edu/projects/1388338161/embed')

// Sinopse: trim e no máximo uma linha em branco seguida.
for (const j of jogos) {
  assert.equal(j.sinopse, j.sinopse.trim())
  assert.ok(!/\n{3}/.test(j.sinopse), j.titulo)
}

// Mini-CSV: vírgula, quebra de linha (\n e \r\n), "" dentro de campo; gênero vazio; linha vazia ignorada.
const mini = Dados.processarCSV(
  'Carimbo,Autor,Titulo,Sinopse,Genero,Link\r\n' +
  '01/10/2026 10:00:00,"ana  maria","o jogo, parte 2","linha 1\r\nlinha 2\r\n\r\n\r\n\r\nfim ""top""",,https://scratch.mit.edu/projects/42/editor\r\n' +
  '01/10/2026 10:00:01,,,sem nome,Ação,\r\n' +
  '01/10/2026 10:00:02,Bia,Bia,"a\nb",Ação,https://scratch.mit.edu/projects/7'
)
assert.deepEqual(mini.map(j => [j.autor, j.titulo, j.sinopse, j.genero, j.chave]), [
  ['Ana Maria', 'O Jogo, Parte 2', 'linha 1\nlinha 2\n\nfim "top"', 'Outros', '42'],
  ['Bia', 'Bia', 'a\nb', 'Ação', '7'],
])

// Agrupamento: e-mail 1 tem Ana (2 envios) e Bia (conta compartilhada); e-mail 2 tem o Caio.
const mLinhas = 'C,A,T,S,G,L\n' +
  '01/10/2026 10:00:00,Ana Souza,velho,,Ação,https://scratch.mit.edu/projects/1\n' +
  '01/10/2026 11:00:00,bia,da bia,,Ação,https://scratch.mit.edu/projects/3\n' +
  '02/10/2026 10:00:00,ana,novo,,Ação,https://scratch.mit.edu/projects/2\n' +
  '01/10/2026 09:00:00,Caio,do caio,,Ação,https://scratch.mit.edu/projects/4\n'
const mGrupos = c => 'count,min,max\n' + c
const agrupado = Dados.processarCSV(mLinhas, mGrupos('3,2026-10-01 10:0:0.2,2026-10-02 10:0:0.4\n1,2026-10-01 9:0:0.1,2026-10-01 9:0:0.1\n'))
assert.deepEqual(agrupado.map(j => [j.autor, j.titulo, j.id]), [['Caio', 'Do Caio', '4'], ['Bia', 'Da Bia', '3'], ['Ana Souza', 'Novo', '2']])
// Consultas que não batem (alguém respondeu entre uma e outra) lançam erro em vez de esconder alguém.
assert.throws(() => Dados.processarCSV(mLinhas, mGrupos('2,2026-10-01 10:0:0,2026-10-02 10:0:0\n2,2026-10-01 9:0:0,2026-10-01 9:0:0\n')))
assert.throws(() => Dados.processarCSV(mLinhas, mGrupos('3,2026-10-01 10:0:0,2026-10-02 10:0:0\n')))

// Nenhum e-mail vaza.
for (const j of jogos) for (const v of Object.values(j)) assert.ok(!String(v).includes('@'), v)
assert.ok(!linhas.includes('@') && !grupos.includes('@'))

// Links maliciosos nunca geram URL fora do Scratch.
const maliciosos = ['javascript:alert(1)', 'https://evil.com/?x=scratch.mit.edu/projects/123',
  'scratch.mit.edu/projects/1"><script>', 'data:text/html,scratch.mit.edu/projects/9', '']
const urlOk = /^https:\/\/scratch\.mit\.edu\/projects\/\d+\/$/
for (const link of maliciosos) {
  const [j] = Dados.processarCSV('h\n01/10/2026 10:00:00,fulano,jogo,,,"' + link.replace(/"/g, '""') + '"')
  assert.ok(j.url === null || urlOk.test(j.url), link)
  assert.ok(j.embed === null || j.embed === j.url + 'embed', link)
}

// Fallback: qualquer falha da busca ao vivo cai no snapshot, sem rejeitar.
const csv = conteudo => Promise.resolve(new Response(conteudo, { headers: { 'content-type': 'text/csv; charset=utf-8' } }))
const planilha = (l, g) => url => csv(ehGrupos(url) ? g : l)
globalThis.fetch = planilha(linhas, grupos)
assert.equal((await Dados.carregar()).fonte, 'ao-vivo')
const respostas = [
  () => Promise.reject(new TypeError('rede')),
  () => Promise.resolve(new Response('erro', { status: 500, headers: { 'content-type': 'text/csv' } })),
  () => Promise.resolve(new Response('<!DOCTYPE html><title>Login</title>', { headers: { 'content-type': 'text/html' } })),
  planilha('"Carimbo de data/hora","Nome do Aluno:"\n', '"count x"\n'),
  // Coluna inserida antes do e-mail: C passa a ser o e-mail, e não pode ir para a página.
  planilha('"Carimbo de data/hora","Endereço de e-mail","Nome do Aluno:"\n01/10/2026 10:00:00,ana.souza@escola.br,Ana', grupos),
  // Um envio novo entre as duas consultas: as contagens não batem.
  planilha(linhas, grupos.replace(/\n"1",/, '\n"2",')),
]
for (const resposta of respostas) {
  globalThis.fetch = resposta
  const r = await Dados.carregar()
  assert.equal(r.fonte, 'snapshot')
  assert.equal(r.jogos.length, jogos.length)
}
globalThis.fetch = fetchReal

if (process.argv.includes('--ao-vivo')) {
  const r = await Dados.carregar()
  assert.equal(r.fonte, 'ao-vivo')
  assert.ok(r.jogos.length >= 25, 'vieram ' + r.jogos.length)
  for (const j of r.jogos) for (const v of Object.values(j)) assert.ok(!String(v).includes('@'), v)
  console.log('ao vivo: ' + r.jogos.length + ' jogos')
}

console.log('ok: ' + jogos.length + ' jogos no snapshot')
