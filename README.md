# 7ano.jogos

Álbum de figurinhas com os jogos que a turma do 7º ano programou no Scratch. Clica na figurinha, joga ali mesmo e vota no favorito.

## Como funciona

- A lista vem da planilha de respostas do formulário por um App da Web do Google Apps Script ([apps-script.gs](apps-script.gs)), que mora na própria planilha. Ele manda só turma, título, descrição, link e um nome tirado do e-mail (`maria_cb_souza@…` vira "Maria Souza"): o e-mail não sai da planilha.
- Aluno que respondeu mais de uma vez aparece só com a resposta mais recente (um jogo por e-mail). Link sem projeto do Scratch aparece como "link pendente".
- O site confere a lista a cada 30 s: jogo novo no formulário aparece sem recarregar.
- Se o App da Web não responder, o site usa a cópia salva dentro de `dados.js` (e a votação fica escondida enquanto `api` estiver vazia).

## Votação

Na tela de cada jogo o aluno digita o e-mail `@estudante.sesisenai.org.br` e vota. O Apps Script aceita um voto por e-mail e grava na aba **Votos** da planilha; a aba **Resultado** soma os votos por jogo. As duas abas são criadas no primeiro voto.

O e-mail digitado não é confirmado: quem souber o e-mail de um colega pode votar no lugar dele. Para anular um voto, apague a linha na aba Votos.

### Ligar (uma vez)

1. Na planilha de respostas: **Extensões → Apps Script**, apague o que tiver e cole o conteúdo de `apps-script.gs`. Salve.
2. **Implantar → Nova implantação → App da Web**. Executar como: **Eu**. Quem pode acessar: **Qualquer pessoa**. Autorize o acesso à planilha.
3. Copie a URL que termina em `/exec` para `api: ''` em `dados.js` e publique.

Mudou o `apps-script.gs`? **Implantar → Gerenciar implantações → editar → Nova versão** (a URL continua a mesma).

## Rodar local

```sh
python3 -m http.server 8000   # abrir http://localhost:8000
node teste-dados.mjs          # testa a camada de dados e o apps-script.gs (voto único, domínio, sem e-mail na lista)
node teste-dados.mjs --snapshot  # atualiza a cópia salva dentro de dados.js (precisa da api preenchida)
```

Site estático, sem build: `index.html`, `styles.css`, `app.js`, `dados.js`. Publica direto no GitHub Pages (Settings → Pages → branch `main`, pasta raiz).
