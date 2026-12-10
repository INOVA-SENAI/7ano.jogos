// Camada de dados do álbum: lista ao vivo (Apps Script da planilha) ou a cópia salva, e o envio do voto.
// Sem DOM aqui. Os textos voltam crus (não escapados): a interface deve usar textContent.
(function (root) {
  'use strict'

  var TIMEOUT_MS = 8000
  var PARTICULAS = ['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'no', 'na', 'com']

  function limpar(s) {
    return (s || '').replace(/\s+/g, ' ').trim()
  }

  // Title Case só se o aluno digitou tudo em minúsculas; senão mantém como digitado.
  function titleCase(s) {
    if (s !== s.toLocaleLowerCase('pt-BR')) return s
    return s.split(' ').map(function (p, i) {
      if (i > 0 && PARTICULAS.indexOf(p) !== -1) return p
      return p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1)
    }).join(' ')
  }

  function slug(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  }

  // "7º ano 01" -> "Turma 701". Outro formato fica como veio.
  function turma(s) {
    var m = /^(\d+)\D+(\d+)$/.exec(s)
    return m ? 'Turma ' + m[1] + m[2] : s || 'Sem turma'
  }

  // r = { enviado, turma, titulo, link, sinopse }, como o apps-script.gs manda (uma por e-mail, sem e-mail).
  function montar(r) {
    var titulo = titleCase(limpar(r.titulo))
    // O link cru da planilha nunca é usado: só o id numérico, e as URLs são montadas aqui.
    var m = /scratch\.mit\.edu\/projects\/(\d+)/.exec(r.link || '')
    var id = m ? m[1] : null
    if (!titulo && !id) return null
    var base = 'https://scratch.mit.edu/projects/' + id + '/'
    var t = turma(limpar(r.turma))
    return {
      chave: id || 'sem-id-' + slug(t + '-' + titulo),
      id: id,
      titulo: titulo,
      turma: t,
      sinopse: (r.sinopse || '').replace(/\r\n?/g, '\n').trim().replace(/\n{3,}/g, '\n\n'),
      url: id && base,
      embed: id && base + 'embed',
      enviado: Number(r.enviado) || 0
    }
  }

  // Ordem de envio. Mesmo projeto do Scratch enviado por e-mails diferentes: fica o mais recente.
  function processar(lista) {
    var jogos = lista.map(montar).filter(Boolean).sort(function (a, b) { return a.enviado - b.enviado })
    var ultimo = {}
    jogos.forEach(function (j) { ultimo[j.chave] = j })
    return jogos.filter(function (j) { return ultimo[j.chave] === j })
  }

  function carregar() {
    var salva = { jogos: processar(SNAPSHOT), fonte: 'snapshot' }
    if (!Dados.api) return Promise.resolve(salva)
    return fetch(Dados.api, { signal: AbortSignal.timeout(TIMEOUT_MS) })
      .then(function (res) { return res.json() }) // erro do Apps Script vem como página HTML: o json() falha
      .then(function (lista) {
        var jogos = processar(lista)
        if (!jogos.length) throw new Error('lista vazia')
        return { jogos: jogos, fonte: 'ao-vivo' }
      })
      .catch(function () { return salva })
  }

  // chave = id do Scratch. Resposta: { ok: true } ou { erro: 'email' | 'jogo' | 'repetido' | 'rede' }.
  function votar(email, chave) {
    // Corpo em texto puro: pedido "simples", sem o preflight de CORS que o Apps Script não responde.
    return fetch(Dados.api, { method: 'POST', body: JSON.stringify({ email: email, jogo: chave }), signal: AbortSignal.timeout(20000) })
      .then(function (res) { return res.json() })
      .then(function (r) { return r && (r.ok || r.erro) ? r : { erro: 'rede' } })
      .catch(function () { return { erro: 'rede' } })
  }

  var Dados = {
    // URL /exec do App da Web do apps-script.gs. Vazia: o álbum mostra a cópia salva e não abre a votação.
    api: 'https://script.google.com/macros/s/AKfycbySsW0GFyIPNp7I2ixsK1qz64FQm3nJSVRwq-GBWFZC2x42jFEv9uteADVjaQ9sS_xjyg/exec',
    carregar: carregar,
    votar: votar,
    processar: processar
  }

  // Cópia da lista (sem e-mails), usada quando a busca ao vivo falha.
  // Não edite à mão: para copiar a planilha de agora, rode `node teste-dados.mjs --snapshot`.
  var SNAPSHOT = [{"enviado":1796920542830,"turma":"7º ano 02","titulo":"atravessando o perigo","link":"https://scratch.mit.edu/projects/1447130322/editor","sinopse":"um personagem tem que atravessar uma rua para chegar a o outro lado\n"},{"enviado":1796836844593,"turma":"7º ano 02","titulo":"Invasores do espaço","link":"https://scratch.mit.edu/projects/1447108027","sinopse":"Um foguete de defesa espacial dispara tiros para cima para combater uma invasão de alienígenas que vêm caindo do céu. O objetivo é acertar e destruir o maior número possível de alienígenas antes que eles atinjam o chão. A cada alienígena eliminado, o jogador ganha pontos e aumenta sua pontuação. Quanto mais alienígenas destruir, mais pontos acumula. O desafio é ter boa mira, rapidez e reflexos para proteger a Terra da invasão extraterrestre"},{"enviado":1796837226938,"turma":"7º ano 02","titulo":"defesa central-emanuelle e maria clara","link":"https://scratch.mit.edu/projects/1447095035","sinopse":"Objetivo: conseguir pontos eliminando os clones inimigos sem ser tocado por eles"},{"enviado":1796837285998,"turma":"7º ano 02","titulo":"quebrar-tijolos","link":"https://scratch.mit.edu/projects/1447111162","sinopse":"nesse jogo você terá que rebater a bolinha contra os tijolos dourados até fazer 30 pontos, caso a bolinha encostar na parte vermelha você perderá"},{"enviado":1796837321197,"turma":"7º ano 02","titulo":"Não encoste no tubarão","link":"https://scratch.mit.edu/projects/1447107030","sinopse":"O objetivo do jogo e vc não encostar na bomba se não vc perde  um ponto"},{"enviado":1796837335949,"turma":"7º ano 02","titulo":"jogo de pegador","link":"https://scratch.mit.edu/projects/1447106576","sinopse":"tente fazer o maximo de pontos com o bob esponja pegador"},{"enviado":1796843053094,"turma":"7º ano 02","titulo":"voo Perigoso","link":"https://scratch.mit.edu/projects/1448553252","sinopse":"ATENÇÃO: É PROIBIDO ENCOSTAR NOS TUBOS! "},{"enviado":1796920356184,"turma":"7º ano 01","titulo":"Quebra-tijolos","link":"https://scratch.mit.edu/projects/1447601850","sinopse":"Quebre os tijolos"},{"enviado":1796920477459,"turma":"7º ano 01","titulo":"Quebra - Tijolos","link":"https://scratch.mit.edu/projects/1447558132","sinopse":"Quebre os tijolos. "},{"enviado":1796920491137,"turma":"7º ano 01","titulo":"Dino Evolution","link":"https://scratch.mit.edu/projects/1447560675","sinopse":"🦖 Dino Evolution – Uma aventura pré-histórica!\n\nPrepare-se para uma aventura cheia de desafios! Controle seu dinossauro, desvie dos obstáculos, pule no momento certo e tente chegar o mais longe possível.\n\nSerá que você consegue bater seu próprio recorde e se tornar o melhor jogador?\n\n🎮 Objetivo: Sobreviver aos obstáculos e alcançar a maior pontuação!\n\n🏆 Desafie seus reflexos e divirta-se!"},{"enviado":1796920516979,"turma":"7º ano 02","titulo":"cadeia alimentar","link":"scratch.mit.edu/projects/1447105433/editor","sinopse":"cadeia alimentar"},{"enviado":1796920583145,"turma":"7º ano 01","titulo":"voo perigoso","link":"https://scratch.mit.edu/projects/1447560946","sinopse":"voe com o passarinho desviando do obstáculo assim conseguindo pontos objectivo chegar em 10 ou 20 pontos   conseguindo medalhas"},{"enviado":1796920621465,"turma":"7º ano 01","titulo":"corrida de Autódromo","link":"https://scratch.mit.edu/projects/1447561376","sinopse":"Dirija com o carro sem encostar na grama para ganhar passando na linha de chegada\n"},{"enviado":1796920676436,"turma":"7º ano 01","titulo":"Coletor frenético","link":"https://scratch.mit.edu/projects/1447564978","sinopse":"Esse é um jogo em que você tem que coletar cerejas boas, só que você não pode pegar cerejas ruins senão.....você perde."},{"enviado":1796921029578,"turma":"7º ano 02","titulo":"Subway Surfers","link":"https://scratch.mit.edu/projects/1447112018","sinopse":"subway surfers"},{"enviado":1796921207173,"turma":"7º ano 01","titulo":"Cozinha","link":"https://scratch.mit.edu/projects/1374820698","sinopse":"monte pizza"},{"enviado":1796921509466,"turma":"7º ano 01","titulo":"3. Atravessando o Perigo","link":"https://scratch.mit.edu/projects/1448837848","sinopse":"objetivo do jogo é atravessar a faixa de pedestres sem causar danos tanto quanto na Lucy (personagem do jogo) quanto nos carros de luxo. Jogo simples zero dificuldade"}]

  root.Dados = Dados
  if (typeof module === 'object' && module.exports) module.exports = Dados
})(typeof window !== 'undefined' ? window : globalThis)
