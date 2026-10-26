// Camada de dados do catálogo: lê a planilha do formulário (ao vivo) ou o snapshot embutido.
// Sem DOM aqui. Os textos voltam crus (não escapados): a interface deve usar textContent.
(function (root) {
  'use strict'

  // As consultas usam o e-mail (B) só para ordenar e agrupar no servidor do Google: ele nunca vem na resposta.
  var PLANILHA = 'https://docs.google.com/spreadsheets/d/1CdXYCjGnyWVIqHW8PtEDSdBJclfyHO-ufkGYiJRaIME/gviz/tq?tqx=out:csv&tq='
  // Carimbo (A) + autor, título, sinopse, gênero e link (C..G), com as respostas de cada e-mail juntas e em ordem de envio.
  var URL_LINHAS = PLANILHA + encodeURIComponent('select A,C,D,E,F,G order by B, A')
  // Quantas respostas cada e-mail mandou, na mesma ordem, com o primeiro e o último carimbo para conferir.
  var URL_GRUPOS = PLANILHA + encodeURIComponent('select count(A), min(A), max(A) group by B')
  var TIMEOUT_MS = 6000
  var PARTICULAS = ['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'em', 'no', 'na', 'com']

  // CSV (RFC 4180): aspas, "" escapado, vírgulas e quebras de linha dentro de campos.
  function lerCSV(texto) {
    var linhas = [], linha = [], campo = '', aspas = false
    for (var i = 0; i < texto.length; i++) {
      var c = texto[i]
      if (aspas) {
        if (c !== '"') campo += c
        else if (texto[i + 1] === '"') { campo += '"'; i++ }
        else aspas = false
      } else if (c === '"') aspas = true
      else if (c === ',') { linha.push(campo); campo = '' }
      else if (c === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = '' }
      else if (c !== '\r') campo += c
    }
    if (campo || linha.length) { linha.push(campo); linhas.push(linha) }
    return linhas
  }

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

  // "19/10/2026 14:30:01" (linhas) ou "2026-10-19 14:30:1.46" (min/max dos grupos) -> segundos.
  function segundos(t) {
    var n = (t || '').match(/\d+(\.\d+)?/g) || []
    if (n[0] && n[0].length < 4) n = [n[2], n[1], n[0]].concat(n.slice(3))
    return Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4]) / 1000 + Number(n[5]) || 0
  }

  // col = [carimbo, autor, título, sinopse, gênero, link]
  function montar(col) {
    var autor = titleCase(limpar(col[1]))
    var titulo = titleCase(limpar(col[2]))
    if (!autor && !titulo) return null
    // O link cru da planilha nunca é usado: só o id numérico, e as URLs são montadas aqui.
    var m = /scratch\.mit\.edu\/projects\/(\d+)/.exec(col[5] || '')
    var id = m ? m[1] : null
    var base = 'https://scratch.mit.edu/projects/' + id + '/'
    return {
      chave: id || 'sem-id-' + slug(autor + '-' + titulo),
      id: id,
      titulo: titulo,
      autor: autor,
      genero: limpar(col[4]) || 'Outros',
      sinopse: (col[3] || '').replace(/\r\n?/g, '\n').trim().replace(/\n{3,}/g, '\n\n'),
      url: id && base,
      embed: id && base + 'embed',
      enviado: segundos(col[0])
    }
  }

  // linhas: CSV de URL_LINHAS. grupos: CSV de URL_GRUPOS (sem ele, cada resposta conta como um aluno).
  // Lança erro se as duas consultas não baterem (a planilha mudou entre uma e outra).
  function processarCSV(linhas, grupos) {
    var respostas = lerCSV(linhas).slice(1).filter(function (c) { return c.length > 1 })
    var blocos = grupos
      ? lerCSV(grupos).slice(1).filter(function (g) { return g.length > 2 })
      : respostas.map(function (c) { return [1, c[0], c[0]] })
    var jogos = [], i = 0
    blocos.forEach(function (g) {
      var bloco = respostas.slice(i, i += Number(g[0]))
      if (!bloco.length || Math.abs(segundos(bloco[0][0]) - segundos(g[1])) > 1 ||
          Math.abs(segundos(bloco[bloco.length - 1][0]) - segundos(g[2])) > 1) throw new Error('grupos desalinhados')
      // Mesmo e-mail + mesmo primeiro nome = mesmo aluno: fica só a resposta mais recente.
      // Um e-mail usado por dois alunos (conta compartilhada) continua com um jogo de cada.
      var porAluno = {}
      bloco.forEach(function (c) {
        var j = montar(c)
        if (!j) return
        var k = slug(j.autor).split('-')[0], antes = porAluno[k]
        // No reenvio o aluno às vezes põe só o primeiro nome: fica o nome mais completo que ele já digitou.
        if (antes && antes.autor.length > j.autor.length) j.autor = antes.autor
        porAluno[k] = j
      })
      for (var k in porAluno) jogos.push(porAluno[k])
    })
    if (i !== respostas.length) throw new Error('grupos desalinhados')

    // Ordem de envio. Mesmo projeto do Scratch enviado por e-mails diferentes: fica o mais recente.
    jogos.sort(function (a, b) { return a.enviado - b.enviado })
    var ultimo = {}
    jogos.forEach(function (j) { ultimo[j.chave] = j })
    return jogos.filter(function (j) { return ultimo[j.chave] === j })
  }

  function buscar(url, cabecalho, signal) {
    return fetch(url, { signal: signal })
      .then(function (res) {
        // Planilha privada devolve página HTML de login com 200: exige CSV de verdade.
        if (!res.ok || !/csv/.test(res.headers.get('content-type') || '')) throw new Error('HTTP ' + res.status)
        return res.text()
      })
      .then(function (texto) {
        // As colunas são escolhidas por letra: se alguém inserir coluna na planilha, C deixa de ser o nome
        // (e pode virar o e-mail). Cabeçalho diferente = não confia e usa o snapshot.
        if (!cabecalho.test(texto)) throw new Error('colunas mudaram')
        return texto
      })
  }

  function carregar() {
    var ctrl = new AbortController()
    var timer = setTimeout(function () { ctrl.abort() }, TIMEOUT_MS)
    return Promise.all([
      buscar(URL_LINHAS, /^"Carimbo de data\/hora","Nome do Aluno/, ctrl.signal),
      buscar(URL_GRUPOS, /^"count /, ctrl.signal)
    ])
      .then(function (r) {
        var jogos = processarCSV(r[0], r[1])
        if (!jogos.length) throw new Error('CSV sem jogos')
        return { jogos: jogos, fonte: 'ao-vivo' }
      })
      .catch(function () {
        return { jogos: processarCSV(SNAPSHOT_LINHAS, SNAPSHOT_GRUPOS), fonte: 'snapshot' }
      })
      .finally(function () { clearTimeout(timer) })
  }

  var Dados = { carregar: carregar, processarCSV: processarCSV }

  // Cópia das duas consultas (sem e-mails), usada quando a busca ao vivo falha.
  // Não edite à mão: para copiar a planilha de agora, rode `node teste-dados.mjs --snapshot`.
  var SNAPSHOT_LINHAS = "\"Carimbo de data/hora\",\"Nome do Aluno:\",\"Nome do Jogo:\",\"Sínopse do Jogo:\",\"Gênero do Jogo:\",\"Link do Jogo:\"\n\"19/10/2026 16:14:46\",\"Ana Julia Rocha Reinehr\",\"Busca das  maçãs encantadas\",\"Em um reino mágico,uma princesa corajosa precisa coletar maçãs encantadas espalhadas pelo castelo,floresta e deserto.Mas cuidado!Algumas maçãs possuem poderes especiais,tentarão impedir sua missão.\n   Ajude a princesa a pegar o maior número de maçãs possível,ganhar pontos e completar sua missão, mesmo enfrentando dificuldades ela consegue enfrentar isso para ganhar reconhecimento.\",\"Aventura\",\"https://scratch.mit.edu/projects/1385865839\"\n\"19/10/2026 14:34:52\",\"Angelo\",\"Parkour\",\"É um jogo de aventura, com plataformas igual um de parkour\n\",\"Aventura\",\"https://scratch.mit.edu/projects/1374812789\"\n\"19/10/2026 14:42:31\",\"Davi Eliezer\",\"bandeira capiturada\",\"O gato captura a bandeira.\",\"Ação\",\"https://scratch.mit.edu/projects/1366312106\"\n\"19/10/2026 15:31:51\",\"Davi Pitt\",\"Pesca Divertida\",\"Seria um jogo de ação cujo tem de pegar peixes para mudar de cenário. \nCada peixe tem sua pontuação e vida o caranguejo perde vida e os outros adicionam pontos variados  como o tubarão aumenta 10 o peixe 1 a estrela do mar 5 e o baiacu 3.\",\"Esportes\",\"https://scratch.mit.edu/projects/1374812775\"\n\"19/10/2026 15:29:01\",\"David\",\"vale do fim\",\"é um jogo de luta \",\"Ação\",\"https://scratch.mit.edu/projects/1388338161\"\n\"19/10/2026 15:33:37\",\"david\",\"vale do fim\",\"naruto contra sasuke jogar poder e esquivar se acertar o outro tira vida\",\"Ação\",\"https://scratch.mit.edu/projects/1388338161\"\n\"19/10/2026 14:36:02\",\"Dyovan Simoes Morais\",\"Basquetebol\",\"meu jogo é um jogo de Basquete com dois jogadores arremessando  para a sesta de basquete \n\",\"Esportes\",\"https://scratch.mit.edu/projects/1381072963/editor\"\n\"19/10/2026 15:37:45\",\"Dyovan\",\"Basquete \",\"O basquete é um esporte coletivo cheio de emoção, agilidade e trabalho em equipe, no qual duas equipes competem para marcar pontos arremessando a bola na cesta adversária. Durante o jogo, os jogadores utilizam habilidades como dribles, passes, arremessos e estratégias de defesa para superar os adversários. Mais do que uma competição, o basquete ensina valores importantes, como respeito, disciplina, cooperação e perseverança. Vence a equipe que marcar mais pontos ao final da partida.\",\"Esportes\",\"https://scratch.mit.edu/projects/1381072963\"\n\"19/10/2026 14:30:01\",\"Endril Luiz Ronchi\",\"hollow knight\",\"Hollow Knight é um jogo de aventura e exploração em 2D que se passa em Hallownest, um reino subterrâneo habitado por insetos que foi tomado pela ruína e por uma misteriosa infecção.\n\nVocê controla um pequeno cavaleiro silencioso que viaja por cavernas sombrias, cidades abandonadas e ruínas antigas, enfrentando criaturas perigosas e chefes poderosos. Durante sua jornada, ele descobre segredos sobre o passado do reino, a origem da infecção e o destino de seus habitantes.\n\nCom combates desafiadores, habilidades especiais e um mundo cheio de mistérios, o cavaleiro precisa desvendar a verdade por trás da queda de Hallownest e descobrir qual é o seu verdadeiro papel nessa história.\",\"Ação\",\"https://scratch.mit.edu/projects/1374808095/editor\"\n\"26/10/2026 14:00:15\",\"Endril Luiz Ronchi\",\"hollow knight\",\"Hollow Knight é um jogo de aventura e exploração em 2D que se passa em Hallownest, um reino subterrâneo habitado por insetos que foi tomado pela ruína e por uma misteriosa infecção.\n\nVocê controla um pequeno cavaleiro silencioso que viaja por cavernas sombrias, cidades abandonadas e ruínas antigas, enfrentando criaturas perigosas e chefes poderosos. Durante sua jornada, ele descobre segredos sobre o passado do reino, a origem da infecção e o destino de seus habitantes.\n\nCom combates desafiadores, habilidades especiais e um mundo cheio de mistérios, o cavaleiro precisa desvendar a verdade por trás da queda de Hallownest e descobrir qual é o seu verdadeiro papel nessa história.\n\nGênero: Aventura, ação, exploração e metroidvania.\n\nObjetivo: Explorar Hallownest, derrotar inimigos e descobrir os segredos do reino.\",\"Ação\",\"https://scratch.mit.edu/projects/1374808095\"\n\"26/10/2026 14:21:21\",\"endril\",\"hollow knight\",\"Hollow Knight é um jogo de aventura e exploração em 2D que se passa em Hallownest, um reino subterrâneo habitado por insetos que foi tomado pela ruína e por uma misteriosa infecção.\n\nVocê controla um pequeno cavaleiro silencioso que viaja por cavernas sombrias, cidades abandonadas e ruínas antigas, enfrentando criaturas perigosas e chefes poderosos. Durante sua jornada, ele descobre segredos sobre o passado do reino, a origem da infecção e o destino de seus habitantes.\n\nCom combates desafiadores, habilidades especiais e um mundo cheio de mistérios, o cavaleiro precisa desvendar a verdade por trás da queda de Hallownest e descobrir qual é o seu verdadeiro papel nessa história.\n\nGênero: Aventura, ação, exploração e metroidvania.\n\nObjetivo: Explorar Hallownest, derrotar inimigos e descobrir os segredos do reino.\",\"Ação\",\"https://scratch.mit.edu/projects/1385870707\"\n\"19/10/2026 14:34:04\",\"eric de souza de chaves\",\"guerra infinita\",\"esse jogo, e sobre um personagem que seria de inicio um vilao, mas acabou sendo atacado, e acabaria tendo que se esquivar de ataques de seus inimigos.\",\"Ação\",\"https://scratch.mit.edu/projects/1385854307\"\n\"19/10/2026 14:28:55\",\"Evelyn de Oliveira Folmann\",\"Escolha seu estilo\",\"Escolha seu estilo, vista roupas e se divirta com cada tema e cada roupa\",\"Ação\",\"https://scratch.mit.edu/projects/1392543092\"\n\"19/10/2026 14:39:37\",\"Ezequiel\",\"Savage Clash\",\"           O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 14:38:32\",\"Ezequiel\",\"Savage Clash\",\"Se trata de um jogo de ação, é um jogo em que seus personagem é um dinossauro e você precisa matar um urso que tem 100 de vida. O urso fica mudando de lugar aleatóriamente a cada 5 segundos e para atirar no urso é necessário clicar espaço. O jogo possui tempo de 2 minutos. Se o urso aparecer perto de você, perde dano o seu personagem.\n\nDetalhe: Para o jogo ser justo o seu personagem também possui 100 vidas.\nObrigado pela atenção :)(:\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 14:43:40\",\"Ezequiel\",\"Savage Clash\",\"O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 14:48:40\",\"Ezequiel\",\"Savage Clash\",\"O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 14:53:04\",\"Ezequiel\",\"Savage Clash\",\"O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 15:16:25\",\"Ezequiel\",\"Savage Clash\",\"O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 15:25:28\",\"Ezequiel\",\"Savage clash\",\"O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 15:37:45\",\"Ezequiel\",\"Savage Clash\",\"O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"26/10/2026 15:47:09\",\"Ezequiel\",\"Savage Clash\",\"O jogo basicamente se trata de ação, melhor dizendo, luta. Seria um dinossauro controlável que luta contra um urso, que parece ter muita vida. A cada 5 segundos o urso aparece em um lugar aleatório, e se ele aparece perto de seu dinossauro você leva dano ( Perde vida ), o urso tem 100 vidas, ou seja, você precisa acertar 100 tiros nele para ele morrer.\",\"Ação\",\"https://scratch.mit.edu/projects/1393322260\"\n\"19/10/2026 14:31:40\",\"Gabriela Vitória Urmann\",\"O combate: Cabo de guerra\",\"O jogo de combate sobre o cabo de guerra, mostra dois personagens (gatos), batalhando entre si pela vitória, uma corda, dois personagens e um objetivo final. Jogo simples, porém com muita diversão, recomendado a jogar entre amigos. \",\"Esportes\",\"https://scratch.mit.edu/projects/1388333908/editor\"\n\"26/10/2026 13:59:53\",\"Gabriela Vitória Urmann\",\"o combate entre cabos\",\"Um jogo simples, porém planejado para uma diversão entre dois amigos que batalham pela vitória, um cabo, dois guerreiros e um troféu. Jogado entre dois amigos ou mais, brinquem, se divirtam e saibam que independente do resultado ambos sejam vencedores. Até mais.\",\"Esportes\",\"https://scratch.mit.edu/projects/1388333908\"\n\"19/10/2026 16:17:57\",\"Heloiza Santos Antunes\",\"A última fatia\",\"Você precisa montar a pizza que o cliente deseja, porém, cuide das anomalias, que é identificável pelos números do pedido. Quando o número do pedido é 0000, 0001, 6666 ou ???(Cliente desconhecido ou o cliente não existe.) faça o pedido de forma errada.\",\"Terror\",\"https://scratch.mit.edu/projects/1374820698\"\n\"19/10/2026 16:21:36\",\"Heloiza Santos Antunes\",\"A ultima fatia\",\"faca a pizza que o cliente deseja, mas cuide das anomalias\",\"Terror\",\"https://scratch.mit.edu/projects/1374820698\"\n\"19/10/2026 14:30:55\",\"Rennielys Carolina\",\"roubaram a minha pizza\",\"É um jogo simples, consiste em o personagem principal,onde ele basicamente anda por todo um restaurante depizza em busca de quem foi a pessoa que roubou a sua pizza, mas no caminho ele encontra gente meio estrnha com queal ele terá que lidar caso queira a sua pizza de volta. \",\"Aventura\",\"https://scratch.mit.edu/projects/1374811538\"\n\"19/10/2026 14:30:58\",\"Jorge\",\"Arremesso de basquete\",\"Meu jogo é um jogo de arremessos de bola de basquete na cesta,quando erra você perde uma vida,e quando acerta adiciona um a ponto.\",\"Esportes\",\"https://scratch.mit.edu/projects/1393323552/editor\"\n\"19/10/2026 15:37:44\",\"jorge\",\"jorge\",\"O arremesso é um dos fundamentos mais importantes do basquete, pois é por meio dele que os jogadores tentam marcar pontos para sua equipe. Ele consiste em lançar a bola em direção à cesta, utilizando técnica, precisão, força e concentração. Existem diferentes tipos de arremesso, como o arremesso parado, o de três pontos, o lance livre e a bandeja. Para realizar um bom arremesso, é importante manter o equilíbrio do corpo, posicionar corretamente as mãos e acompanhar o movimento da bola até a cesta. A prática constante ajuda a desenvolver a habilidade e a melhorar o desempenho durante o jogo.\n\n\n\n\",\"Esportes\",\"https://scratch.mit.edu/projects/1393323552\"\n\"26/10/2026 14:02:43\",\"Jorge\",\"Pique bandeira\",\"Um jogo que vc tem que pular uma mini bola para pegar a bandeira\na tecla para cima pula e a tecla para direita caminha para direita\",\"Aventura\",\"https://scratch.mit.edu/projects/1366304038\"\n\"26/10/2026 15:35:52\",\"Jorge Henrique \",\"PIque bandeira \",\"Pegar a bandeira pulando sobre a bolinha\nUsando a tecla para cima pula,e a seta direita vai para a direita.\",\"Aventura\",\"https://scratch.mit.edu/projects/1366304038\"\n\"19/10/2026 15:43:34\",\"Kemilly\",\"magia\",\"faz magia e quando fala 123 aparece as coisas\",\"Aventura\",\"https://scratch.mit.edu/projects/1388360371\"\n\"26/10/2026 13:42:47\",\"Luan \",\"Sonic 2D\",\"O brilhante e maligno cientista Dr. Ivo Robotnik (Eggman)  começou a raptar os animais inocentes do planeta para transformá-los em um exército de robôs aprisionados (os Badniks). O objetivo do vilão é usar a energia deles para encontrar as místicas e poderosas Esmeraldas do Caos, joias raras que garantem poder absoluto a quem as possuir.\",\"Aventura\",\"https://scratch.mit.edu/projects/1367858378\"\n\"26/10/2026 15:24:48\",\"Luan\",\"jogo de Ping Pong\",\"é um jogo de ping pong\",\"Esportes\",\"https://scratch.mit.edu/projects/1395974905\"\n\"19/10/2026 14:42:44\",\"Marcos Emanuel\",\"street fighter \",\"O Street Fighter é uma famosa franquia de jogos eletrônicos de luta desenvolvida pela Capcom, iniciada em 1987.\",\"Ação\",\"https://scratch.mit.edu/projects/1388335192\"\n\"19/10/2026 14:30:52\",\"Marlon Palhano Gonçalves\",\"Baskete\",\"meu jogo é um jogo de baskete criado para fazer arremessos,quando vc erra o arremesso vc perde uma vida,quando vc acerta vc ganha um ponto.\",\"Esportes\",\"https://scratch.mit.edu/projects/1381073058/editor\"\n\"26/10/2026 14:02:27\",\"marlon palhano gonçalves\",\"captura de maçãs\",\"o meu jogo foi criado para capturar maçãs\",\"Esportes\",\"https://scratch.mit.edu/projects/1369393684\"\n\"20/10/2026 09:47:37\",\"Miguel Pierezan de Oliveira\",\"Quiz interativo\",\"É um quiz interativo com perguntas sobre pokémon, genshin impact, língua portuguesa e também historia\",\"Ação\",\"https://scratch.mit.edu/projects/1381329958/\"\n\"19/10/2026 15:41:20\",\"Miguel\",\"nexora\",\"é um jogo baseado em tenis de mesa e objetivo é fazer o maximo de pontos que voce conseguir\",\"Esportes\",\"https://scratch.mit.edu/projects/1388344980\"\n\"26/10/2026 14:00:57\",\"Nathalia\",\"aventura do cachorrinho\",\"É jogo de aventura do cachorrinho, Que ele se morrer ele inicia de novo\n\n\",\"Aventura\",\"https://scratch.mit.edu/projects/499394542/\"\n\"26/10/2026 09:00:56\",\"Matorhas Matheus Girardi\",\"Zombie Shot\",\"O objetivo do jogo é atirar contra os zumbis ate mata-los todos. Caso seja atingido por eles você perde uma vida. Total de Vidas 5. \",\"Ação\",\"https://scratch.mit.edu/projects/1379795178/\"\n\"26/10/2026 09:11:07\",\"Evelyn Fernanda S. Andrade\",\"Fute da Evelyn\",\"O jogo cosiste em chutar a bola e fazer Gol. Se acertar no goleiro ou zagueiro perde pontos. Se os pontos chegarem a Zero o jogador Perde. \",\"Ação\",\"https://scratch.mit.edu/projects/1368522112/\"\n\"26/10/2026 14:28:35\",\"Pedro\",\"Tenis de mesa dos crias\",\"Um garoto estava em casa e decidiu fritar um ovo só dentro que  desse ovo tinha um alienígena que o condenou a jogar contra ele pelo bem da humanidade \",\"Esportes\",\"https://scratch.mit.edu/projects/1395967052\"\n\"26/10/2026 15:39:53\",\"Pedro\",\"A partida final\",\"Um garoto brasileiro esta em  uma final de tênis de mesa e tenta ganhar o título pelo país\",\"Esportes\",\"https://scratch.mit.edu/projects/1396001076\"\n\"26/10/2026 15:45:41\",\"Pedro\",\"Esse e o real\",\"Uma partida entre amigos(o único original meu)\",\"Esportes\",\"https://scratch.mit.edu/projects/1396003629\"\n\"19/10/2026 15:31:26\",\"ygor\",\"luta\",\"e um jogo\",\"Ação\",\"jogavel\"\n\"26/10/2026 14:30:01\",\"YGOR\",\"NARUTO\",\"BATALHA DE KONOHA NARUTO VS SASUKE UMA BATALHA INSANA\",\"Ação\",\"jogo naruto\""
  var SNAPSHOT_GRUPOS = "\"count Carimbo de data/hora\",\"min Carimbo de data/hora\",\"max Carimbo de data/hora\"\n\"1\",\"2026-10-19 16:14:45.505\",\"2026-10-19 16:14:45.505\"\n\"1\",\"2026-10-19 14:34:51.928\",\"2026-10-19 14:34:51.928\"\n\"1\",\"2026-10-19 14:42:30.539\",\"2026-10-19 14:42:30.539\"\n\"1\",\"2026-10-19 15:31:50.729\",\"2026-10-19 15:31:50.729\"\n\"2\",\"2026-10-19 15:29:1.242\",\"2026-10-19 15:33:37.139\"\n\"2\",\"2026-10-19 14:36:1.684\",\"2026-10-19 15:37:45.260\"\n\"3\",\"2026-10-19 14:30:1.46\",\"2026-10-26 14:21:21.281\"\n\"1\",\"2026-10-19 14:34:4.319\",\"2026-10-19 14:34:4.319\"\n\"1\",\"2026-10-19 14:28:55.439\",\"2026-10-19 14:28:55.439\"\n\"9\",\"2026-10-19 14:39:36.954\",\"2026-10-26 15:47:9.37\"\n\"2\",\"2026-10-19 14:31:40.259\",\"2026-10-26 13:59:53.179\"\n\"2\",\"2026-10-19 16:17:57.414\",\"2026-10-19 16:21:35.581\"\n\"1\",\"2026-10-19 14:30:55.254\",\"2026-10-19 14:30:55.254\"\n\"4\",\"2026-10-19 14:30:58.481\",\"2026-10-26 15:35:52.477\"\n\"1\",\"2026-10-19 15:43:33.624\",\"2026-10-19 15:43:33.624\"\n\"2\",\"2026-10-26 13:42:47.8\",\"2026-10-26 15:24:48.359\"\n\"1\",\"2026-10-19 14:42:44.121\",\"2026-10-19 14:42:44.121\"\n\"2\",\"2026-10-19 14:30:51.796\",\"2026-10-26 14:2:26.621\"\n\"1\",\"2026-10-20 9:47:37.108\",\"2026-10-20 9:47:37.108\"\n\"1\",\"2026-10-19 15:41:20.486\",\"2026-10-19 15:41:20.486\"\n\"1\",\"2026-10-26 14:0:56.743\",\"2026-10-26 14:0:56.743\"\n\"2\",\"2026-10-26 9:0:55.981\",\"2026-10-26 9:11:6.904\"\n\"3\",\"2026-10-26 14:28:34.570\",\"2026-10-26 15:45:41.454\"\n\"2\",\"2026-10-19 15:31:26.3\",\"2026-10-26 14:30:1.295\""

  root.Dados = Dados
  if (typeof module === 'object' && module.exports) module.exports = Dados
})(typeof window !== 'undefined' ? window : globalThis)
