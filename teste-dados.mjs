// Teste da camada de dados e do apps-script.gs. Uso: node teste-dados.mjs [--ao-vivo] [--snapshot]
// --snapshot copia a lista de agora (do App da Web em `api`) para SNAPSHOT em dados.js e depois testa
// (as contagens fixas abaixo vão pedir atualização: confira os jogos novos antes de mudar).
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const arquivo = new URL('./dados.js', import.meta.url)
const fetchReal = globalThis.fetch

if (process.argv.includes('--snapshot')) {
  const Dados = require('./dados.js')
  assert.ok(Dados.api, 'preencha api em dados.js com a URL /exec do App da Web')
  let visto
  globalThis.fetch = async (url, opcoes) => {
    const res = await fetchReal(url, opcoes)
    visto = await res.clone().text()
    return res
  }
  assert.equal((await Dados.carregar()).fonte, 'ao-vivo', 'o App da Web não respondeu com a lista')
  globalThis.fetch = fetchReal
  delete require.cache[require.resolve('./dados.js')]
  // Função no replace: um "$&" dentro do texto não vira padrão de substituição.
  writeFileSync(arquivo, readFileSync(arquivo, 'utf8')
    .replace(/var SNAPSHOT = [^\n]*\n/, () => 'var SNAPSHOT = ' + JSON.stringify(JSON.parse(visto)) + '\n'))
}

const fonte = readFileSync(arquivo, 'utf8')
const Dados = require('./dados.js')
const snapshot = JSON.parse(/var SNAPSHOT = (\[[^\n]*\])\n/.exec(fonte)[1])
const jogos = Dados.processar(snapshot)

// Snapshot: 18 respostas de 17 e-mails -> 17 jogos, um por aluno, nas duas turmas.
assert.equal(jogos.length, 17)
assert.equal(new Set(jogos.map(j => j.chave)).size, jogos.length)
assert.deepEqual([...new Set(jogos.map(j => j.turma))].sort(), ['Turma 701', 'Turma 702'])
assert.ok(jogos.every(j => j.id && j.titulo), 'todo jogo do snapshot tem link e título')
// Link sem https e com /editor ainda vira o projeto certo.
assert.equal(jogos.find(j => j.titulo === 'Cadeia Alimentar').url, 'https://scratch.mit.edu/projects/1447105433/')

// Nenhum e-mail vaza, e o nome de quem fez nem chega ao site.
assert.ok(!JSON.stringify(snapshot).includes('@'))
assert.ok(snapshot.every(r => !('autor' in r)))
for (const j of jogos) for (const v of Object.values(j)) assert.ok(!String(v).includes('@'), v)

// Normalização: Title Case só quando tudo minúsculo, sinopse aparada, "7º ano 01" vira "Turma 701".
const mini = Dados.processar([
  { enviado: 2, titulo: 'o jogo,  parte 2', turma: '', sinopse: 'linha 1\r\nlinha 2\r\n\r\n\r\n\r\nfim "top"  ', link: 'https://scratch.mit.edu/projects/42/editor' },
  { enviado: 1, titulo: '', turma: '7º ano 01', sinopse: 'sem título nem link', link: '' },
  { enviado: 3, titulo: 'Bia', turma: '7º ano 01', link: 'https://scratch.mit.edu/projects/7' },
  // Mesmo projeto mandado por outro e-mail depois: fica o mais recente.
  { enviado: 4, titulo: 'Bia 2', turma: '7º ano 01', link: 'scratch.mit.edu/projects/7/fullscreen/' },
  { enviado: 5, titulo: 'sem link', turma: ' 7º  ano 02 ', link: 'jogo naruto' },
  { enviado: 6, titulo: '', turma: '8º ano', link: 'https://scratch.mit.edu/projects/8' },
])
assert.deepEqual(mini.map(j => [j.titulo, j.turma, j.chave]), [
  ['O Jogo, Parte 2', 'Sem turma', '42'],
  ['Bia 2', 'Turma 701', '7'],
  ['Sem Link', 'Turma 702', 'sem-id-turma-702-sem-link'],
  ['', '8º ano', '8'],
])
assert.equal(mini[0].sinopse, 'linha 1\nlinha 2\n\nfim "top"')
assert.deepEqual([mini[2].id, mini[2].url, mini[2].embed], [null, null, null])

// Links maliciosos nunca geram URL fora do Scratch.
const urlOk = /^https:\/\/scratch\.mit\.edu\/projects\/\d+\/$/
for (const link of ['javascript:alert(1)', 'https://evil.com/?x=scratch.mit.edu/projects/123',
  'scratch.mit.edu/projects/1"><script>', 'data:text/html,scratch.mit.edu/projects/9', '']) {
  const [j] = Dados.processar([{ titulo: 'jogo', link }])
  assert.ok(j.url === null || urlOk.test(j.url), link)
  assert.ok(j.embed === null || j.embed === j.url + 'embed', link)
}

// Carregar: sem api usa a cópia salva; com api, qualquer falha também cai na cópia, sem rejeitar.
const resposta = (corpo, tipo = 'application/json') => () => Promise.resolve(new Response(corpo, { headers: { 'content-type': tipo } }))
Dados.api = ''
globalThis.fetch = () => assert.fail('sem api não busca nada')
assert.equal((await Dados.carregar()).fonte, 'snapshot')
Dados.api = 'https://script.google.com/macros/s/teste/exec'
globalThis.fetch = resposta(JSON.stringify(snapshot.slice(0, 3)))
assert.deepEqual(await Dados.carregar().then(r => [r.fonte, r.jogos.length]), ['ao-vivo', 3])
for (const falha of [
  () => Promise.reject(new TypeError('rede')),
  resposta('<!DOCTYPE html><title>Erro</title>', 'text/html'), // erro do Apps Script
  resposta('[]'),
  resposta('{"erro":"x"}'),
]) {
  globalThis.fetch = falha
  const r = await Dados.carregar()
  assert.deepEqual([r.fonte, r.jogos.length], ['snapshot', jogos.length])
}

// Votar: devolve o que o Apps Script disse; qualquer outra coisa vira "rede". O corpo vai em texto puro.
globalThis.fetch = (url, o) => {
  assert.equal(typeof o.body, 'string')
  assert.deepEqual(JSON.parse(o.body), { email: 'a@b', jogo: '7' })
  return resposta('{"ok":true}')()
}
assert.deepEqual(await Dados.votar('a@b', '7'), { ok: true })
for (const [falha, esperado] of [
  [resposta('{"erro":"repetido"}'), 'repetido'],
  [resposta('<html>'), 'rede'],
  [resposta('{}'), 'rede'],
  [() => Promise.reject(new TypeError('rede')), 'rede'],
]) {
  globalThis.fetch = falha
  assert.equal((await Dados.votar('a@b', '7')).erro, esperado)
}
globalThis.fetch = fetchReal
Dados.api = ''

// apps-script.gs com uma planilha de mentira: respostas do formulário + aba Votos criada no primeiro voto.
const respostas = [
  ['Carimbo de data/hora', 'Endereço de e-mail', 'Escolha sua turma:', 'Título de Jogo:', 'Link do Jogo (da opção compartilhar):', 'Descrição do Jogo:'],
  [new Date(2026, 11, 9, 14), 'ana_l_souza12@estudante.sesisenai.org.br', '7º ano 01', 'velho', 'https://scratch.mit.edu/projects/1', 'x'],
  [new Date(2026, 11, 9, 13), 'bia.costa@estudante.sesisenai.org.br', '7º ano 02', '=1+1', 'https://scratch.mit.edu/projects/2', 'y'],
  [new Date(2026, 11, 10, 9), 'ANA_L_SOUZA12@estudante.sesisenai.org.br', '7º ano 01', 'novo', 'https://scratch.mit.edu/projects/3', 'z'],
]
function aba(valores, form) {
  return {
    valores,
    getFormUrl: () => form ? 'https://docs.google.com/forms/x' : null,
    getDataRange: () => ({ getValues: () => valores }),
    appendRow: linha => valores.push(linha),
    getRange: () => ({
      createTextFinder: t => ({ matchEntireCell: () => ({ findNext: () => valores.some(l => String(l[1]).toLowerCase() === t) || null }) }),
      setFormula: f => { valores.formula = f },
    }),
  }
}
const abas = { Respostas: aba(respostas, true) }
const travas = []
const planilha = {
  getSheets: () => Object.values(abas),
  getSheetByName: nome => abas[nome] || null,
  getNumSheets: () => Object.keys(abas).length,
  insertSheet: nome => (abas[nome] = aba([])),
}
const gs = vm.createContext({
  SpreadsheetApp: { openById: id => (assert.equal(id, '1Nke-rjlnESKqRq_0IF_U92LZ5gjVVJtPhBPpw4r963Y'), planilha) },
  LockService: { getScriptLock: () => ({ waitLock: () => travas.push('+'), releaseLock: () => travas.push('-') }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: texto => ({ setMimeType: () => JSON.parse(texto) }) },
})
vm.runInContext(readFileSync(new URL('./apps-script.gs', import.meta.url), 'utf8'), gs)

const lista = gs.doGet()
assert.deepEqual(lista.map(j => [j.titulo, j.turma]), [['novo', '7º ano 01'], ['=1+1', '7º ano 02']])
assert.ok(!JSON.stringify(lista).includes('@') && lista.every(j => !('autor' in j)))
assert.equal(Dados.processar(lista).length, 2) // o que o script manda o site entende

const voto = (email, jogo) => gs.doPost({ postData: { contents: JSON.stringify({ email, jogo }) } })
assert.deepEqual(voto('ana@gmail.com', '3'), { erro: 'email' })
assert.deepEqual(voto('x@estudante.sesisenai.org.br.evil.com', '3'), { erro: 'email' })
assert.deepEqual(voto('=cmd@estudante.sesisenai.org.br', '3'), { erro: 'email' })
assert.deepEqual(voto('cara@estudante.sesisenai.org.br', '1'), { erro: 'jogo' }) // resposta antiga substituída
assert.deepEqual(voto(' Cara@Estudante.SesiSenai.org.br ', '3'), { ok: true })
assert.deepEqual(voto('cara@estudante.sesisenai.org.br', '2'), { erro: 'repetido' })
assert.deepEqual(voto('duda@estudante.sesisenai.org.br', 2), { ok: true })
const votos = abas.Votos.valores
assert.deepEqual(JSON.parse(JSON.stringify(votos.map(l => l.slice(1)))), [ // arrays de dentro do vm: compara pelo conteúdo
  ['E-mail', 'Jogo (id do Scratch)', 'Título', 'Turma'],
  ['cara@estudante.sesisenai.org.br', '3', "'novo", '7º ano 01'],
  ['duda@estudante.sesisenai.org.br', '2', "'=1+1", '7º ano 02'],
])
assert.match(abas.Resultado.valores.formula, /^=QUERY\(Votos!/)
assert.equal(travas.join(''), '+-+-+-') // toda trava pega foi solta, inclusive no voto repetido

if (process.argv.includes('--ao-vivo')) {
  Dados.api = /api: '([^']*)'/.exec(fonte)[1]
  const r = await Dados.carregar()
  assert.equal(r.fonte, 'ao-vivo')
  assert.ok(r.jogos.length >= 17, 'vieram ' + r.jogos.length)
  for (const j of r.jogos) for (const v of Object.values(j)) assert.ok(!String(v).includes('@'), v)
  console.log('ao vivo: ' + r.jogos.length + ' jogos')
}

console.log('ok: ' + jogos.length + ' jogos no snapshot, apps-script.gs ok')
