// Back-end do álbum: a lista de jogos ao vivo (GET) e a votação (POST). Mora dentro da planilha de respostas.
// Instalar: planilha → Extensões → Apps Script → colar este arquivo → Implantar → Nova implantação →
// App da Web (Executar como: Eu · Quem pode acessar: Qualquer pessoa) → copiar a URL /exec para `api` em dados.js.
// Os e-mails só ficam aqui e na aba Votos: o site recebe só turma, título, descrição e link.
const EMAIL_OK = /^[a-z0-9][a-z0-9._-]*@estudante\.sesisenai\.org\.br$/
const SCRATCH = /scratch\.mit\.edu\/projects\/(\d+)/
// A planilha de respostas, pelo id: funciona colado pelo menu Extensões ou num projeto avulso em script.google.com.
const PLANILHA = '1Nke-rjlnESKqRq_0IF_U92LZ5gjVVJtPhBPpw4r963Y'

function doGet() {
  return json_(jogos_())
}

// Corpo: {"email": "...", "jogo": "<id do Scratch>"}. Resposta: {ok: true} ou {erro: "email" | "jogo" | "repetido"}.
function doPost(e) {
  const pedido = JSON.parse(e.postData.contents)
  const email = String(pedido.email || '').trim().toLowerCase()
  if (!EMAIL_OK.test(email)) return json_({ erro: 'email' })
  const jogo = jogos_().find(j => (SCRATCH.exec(j.link) || [])[1] === String(pedido.jogo))
  if (!jogo) return json_({ erro: 'jogo' })
  // Trava: dois envios do mesmo e-mail ao mesmo tempo não viram dois votos.
  const trava = LockService.getScriptLock()
  trava.waitLock(20000)
  try {
    const votos = abaVotos_()
    if (votos.getRange('B:B').createTextFinder(email).matchEntireCell(true).findNext()) return json_({ erro: 'repetido' })
    // ' na frente: título que começa com = não vira fórmula na planilha.
    votos.appendRow([new Date(), email, String(pedido.jogo), "'" + jogo.titulo, jogo.turma])
    return json_({ ok: true })
  } finally {
    trava.releaseLock()
  }
}

// Uma resposta por e-mail (a mais recente), já sem o e-mail. As colunas são achadas pelo cabeçalho.
function jogos_() {
  const ss = SpreadsheetApp.openById(PLANILHA)
  const aba = ss.getSheets().find(s => s.getFormUrl()) || ss.getSheets()[0]
  const [cab, ...linhas] = aba.getDataRange().getValues()
  const [C, E, T, J, L, D] = [/carimbo/i, /e-?mail/i, /turma/i, /t[ií]tulo/i, /link/i, /descri/i].map(re => {
    const i = cab.findIndex(h => re.test(h))
    if (i < 0) throw new Error('coluna não encontrada: ' + re)
    return i
  })
  const porEmail = {}
  for (const l of linhas) {
    const email = String(l[E]).trim().toLowerCase()
    if (!email || (porEmail[email] && porEmail[email].enviado > +l[C])) continue
    porEmail[email] = { enviado: +l[C], turma: String(l[T]), titulo: String(l[J]), link: String(l[L]), sinopse: String(l[D]) }
  }
  return Object.values(porEmail)
}

// Cria as abas Votos e Resultado no primeiro voto.
function abaVotos_() {
  const ss = SpreadsheetApp.openById(PLANILHA)
  let votos = ss.getSheetByName('Votos')
  if (votos) return votos
  votos = ss.insertSheet('Votos', ss.getNumSheets())
  votos.appendRow(['Data', 'E-mail', 'Jogo (id do Scratch)', 'Título', 'Turma'])
  const resultado = ss.getSheetByName('Resultado') || ss.insertSheet('Resultado', ss.getNumSheets())
  resultado.getRange('A1').setFormula('=QUERY(Votos!C:E,"select C, D, E, count(C) where C is not null group by C, D, E order by count(C) desc label count(C) \'Votos\'",1)')
  return votos
}

function json_(dados) {
  return ContentService.createTextOutput(JSON.stringify(dados)).setMimeType(ContentService.MimeType.JSON)
}
