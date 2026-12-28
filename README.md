# 🏗️ KMZERO

Sistema de gestão inteligente de obras da **KM Consultoria, Assessoria e Serviços de Engenharia Ltda**.

## 🚀 Funcionalidades

- 📄 RDOs (Relatório Diário de Obra) automatizados
- 📅 RDO Semanal Consolidado
- 💰 Folha Quinzenal de pagamento por diária
- 👥 Gestão de equipe e trabalhadores
- 📦 Pedidos de material com aprovação
- 📷 Galeria de fotos por obra
- 🔄 Movimentações de pessoal e equipamento
- ⛽ Controle de combustível
- 💸 Despesas avulsas
- 📊 Dashboard com indicadores
- 🏗️ Cronograma de obras

## 💻 Desenvolvimento local

```bash
npm install
npm run dev
```

Acesse: http://localhost:5173

## 🚀 Build de produção

```bash
npm run build
npm run preview
```

## 📱 PWA

App pode ser instalado como aplicativo nativo no celular ou desktop.

## ☁️ Nuvem (Firebase) — como funciona

Projeto Firebase: `kmzero-aca24` (login com Google, Firestore e Storage).
Site em produção: https://kmzero.vercel.app (a Vercel publica sozinha a cada push na branch `main`).

**Acesso é sempre pela conta Google (Gmail), com uma tela só.** Ninguém digita senha no app.

Modelo multiempresa (SaaS):

| Onde | O que guarda |
|---|---|
| `usuarios/{uid}` | perfil de cada login Google: `empresaId`, `perfil` (gestor/encarregado), `obraId`, `ativo` |
| `convites/{email}` | convite do gestor: "este Gmail entra na empresa X como Y" (vira perfil no 1º login) |
| `empresas/{empresaId}` | cadastro da empresa (`gestorUid` = quem criou) |
| `empresas/{empresaId}/{colecao}` | obras, trabalhadores, equips, pedidos, rdos, presencas, fotosObras… |

Fluxos:

- **Entrar com Google** → o app confere o perfil na nuvem e abre o painel certo (gestor ou equipe).
- **Primeira vez, sem empresa** → "Criar minha empresa": cria a empresa e o perfil do gestor com a conta Google.
- **Equipe**: Sistema → Acessos do App → Adicionar → o gestor cadastra o **Gmail** da pessoa, a obra e o cargo. No celular dela: "Entrar com Google" com esse Gmail e pronto.
- Todos os cadastros e lançamentos sincronizam entre os aparelhos em tempo real (`src/lib/cloudSync.js`). Fotos em base64 ficam só no aparelho; fotos de obra sobem pelo Storage.
- **Desativar acesso** bloqueia a pessoa: a nuvem passa a recusar e o app dela sai sozinho na próxima abertura (com internet). Dá para reativar.
- **Senha**: é a da conta Google e fica só no Google. O app não guarda senha de ninguém.
- **Offline**: a sessão do Google e o cache do Firestore ficam no aparelho. Sem sinal o app continua com os dados já baixados e o que for lançado sobe quando a conexão voltar. Sair da conta exige internet para entrar de novo.
- **Sair / trocar de empresa** recarrega o app para nunca misturar dados de duas empresas no mesmo aparelho.
- **Restaurar backup** traz do arquivo só o que falta; o que já existe fica como está. Trocar o que existe pelo do arquivo é uma opção marcada na hora. **Apagar lançamentos** e **Gerar 30 dias** afetam a nuvem e todos os aparelhos da empresa: use só em empresa de teste.

### Ativar o login com Google (obrigatório uma vez, no console do Firebase)

1. https://console.firebase.google.com → projeto `kmzero-aca24` → **Authentication** → **Sign-in method** → **Google** → Ativar → informe o e-mail de suporte → Salvar.
2. **Authentication** → **Settings** → **Authorized domains** → **Add domain** → `kmzero.vercel.app` (`localhost` já vem liberado).
3. Deixe o provedor **E-mail/senha** ativado: o app não o usa, mas o script de teste abaixo cria contas temporárias por ele.

### Publicar as regras de segurança (antes do push, a cada mudança em `firestore.rules` ou `storage.rules`)

As regras em `firestore.rules` e `storage.rules` isolam cada empresa e só aceitam convite para e-mail verificado (conta Google). Sem elas publicadas, o cadastro e o login falham.

```bash
npm run firebase:login
```

```bash
npm run firebase:deploy-regras
```

Depois confira tudo (cria e apaga contas temporárias, sem tocar em dados reais):

```bash
npm run firebase:testar
```

Alternativa sem terminal: Console Firebase → Firestore Database → Regras → colar o conteúdo de `firestore.rules` → Publicar (e o mesmo em Storage → Regras com `storage.rules`).

### Primeiro uso depois desta versão

- Quem já tinha conta com e-mail e senha entra com o Google usando o **mesmo** Gmail: o Firebase junta as duas e o perfil continua o mesmo.
- Acessos antigos da equipe criados com "usuário sem @" não entram mais: cadastre o Gmail da pessoa em Acessos do App.
- Faça o primeiro login **no aparelho que tem os dados reais**: ele envia os cadastros para a nuvem e os outros aparelhos passam a receber. Antes disso, vale exportar um backup em Sistema → Exportar dados.

## 🎬 Modo demonstração

**O que é.** Uma visita ao sistema sem login, como gestor de uma empresa fictícia (“Construtora Exemplo”): 4 obras com nomes neutros, 18 trabalhadores, 30 dias de presenças, RDOs, fotos, pedidos, folha por ciclo, cronogramas, mensagens e avisos de exemplo. É a mesma interface do app real (modo escritório no computador, app de campo no celular) e a fonte das capturas da vitrine.

**Como abrir.** `https://kmzero.vercel.app/app/?demo=1` (apelido: `/app/demo`). Os botões “Ver demonstração” da vitrine e o link “Só quero ver como funciona” da tela de entrada levam para lá. Uma faixa grafite fixa no topo, com o fio tricolor da marca (“Modo demonstração — dados de exemplo”), marca a sessão o tempo todo.

**Como sair.** Qualquer “Sair” (faixa do topo, menu lateral, Painel, Minha conta → “Sair da demonstração”) apaga os dados de exemplo deste navegador (chaves `demo_*` do localStorage e o banco `demo_files` do IndexedDB) e volta para `/`. Abrir `/app/` em seguida mostra a empresa real do navegador exatamente como estava.

**O que NÃO faz.**

- Não toca na nuvem: em `src/lib/store.js`, `setModoDemo(true)` faz `cloudRefs()` devolver `null`, então nenhuma função de Firestore/Storage (store.js, avisos.js, cloudSync.js) envia ou recebe nada. Não há requisição ao Firestore no Network.
- Não usa a conta Google do navegador: o boot pula `aguardarSessao`, `resultadoRedirecionamento` e `verificarAcessoNuvem`; o visitante (`DEMO_USUARIO`) não tem `firebaseUid` nem e-mail, então a sincronização multiaparelho e o menu do desenvolvedor ficam desligados.
- Não mexe na empresa real: os dados vivem só no prefixo `demo_` (empresaId `demo`); as chaves `_kmzero_empresaId` e `_kmzero_sessao` nunca são gravadas. Em todo login real o app apaga o que a demo deixou.
- Não convida ninguém nem manda push: Usuários e acessos fica só de leitura, e os avisos enviados ficam em memória.

A semente vive em `src/data/catalogos.js` (`gerarDadosDemo`, `DEMO_OBRAS`, `DEMO_EMPRESA`, `DEMO_TRABALHADORES`…) e ocupa cerca de 0,5 MB do localStorage; para regerar, basta sair e abrir de novo.

## 🎓 Tutoriais em vídeo e tour de apresentação

**O que é.** Um vídeo curto, narrado e legendado, para cada tela do sistema, e um tour que abre as telas de verdade e explica cada uma num cartão. Ficam em **Sistema → Tutoriais em vídeo**; também há atalho na Ajuda, na tela inicial do encarregado e na faixa da demonstração (“Fazer o tour”).

**Botãozinho em cada tela.** Ao lado do título de toda tela há um ▶ que abre o vídeo daquela tela (`BotaoTutorial`, em `src/components/PlayerTutorial.jsx`; qual vídeo é de qual tela: `tutorialDaTela`, em `src/lib/tour.js`). Tela sem vídeo não mostra o botão.

**Quem vê o quê.** O gestor recebe todas as telas; quem tem áreas limitadas, só as que abre (`telaPermitida`); o encarregado, só as do app de campo. As regras estão em `src/lib/tour.js`. A parada atual fica guardada no aparelho (`_kmzero_tour`) para continuar depois.

**Links diretos.** `/app/?demo=1&tour=1` abre a demonstração já no tour completo; `&tour=rapido` abre só o essencial; `&perfil=campo` mostra a demonstração como encarregado.

**Os arquivos.** Os vídeos de dentro do app (720p) e as miniaturas ficam em `public/tutoriais/`, fora do cache offline: precisam de internet. A lista `src/data/tutoriais.js` é gerada, não edite à mão.

### Refazer ou criar um vídeo

Tudo parte de `scripts/tutoriais/roteiro.txt` (texto falado e ações na tela). Tela nova no menu precisa de um bloco no roteiro, senão `tests/tour.test.mjs` reprova.

```bash
npm run build
python scripts/tutoriais/narrar.py <pasta-audio> 0 1                              # voz local (Kokoro), sem internet
python scripts/tutoriais/gravar.py dist <pasta-audio> <pasta-videos> --ensaio     # só confere as ações, com fotos
python scripts/tutoriais/gravar.py dist <pasta-audio> <pasta-videos> --so=rdo     # grava em 1080p (sem --so, todos)
python scripts/tutoriais/publicar.py <pasta-audio> <pasta-videos>                 # versão leve + miniaturas
python scripts/tutoriais/publicar.py <pasta-audio> <pasta-videos> --lista         # atualiza src/data/tutoriais.js
```

O `narrar.py` precisa de um Python com o pacote `kokoro`; os outros, de `playwright` e `imageio-ffmpeg`. A gravação usa a demonstração, então nenhum dado real aparece.

## ✅ Testes — critério de release

Antes de publicar qualquer mudança que mexa em **tela, componente, tema ou dado de exemplo**, roda-se a bateria abaixo. O que não passa, não sobe.

```bash
npm run build      # precisa terminar limpo
npm run test:ui    # interface, em modo demonstração
npm run capturas   # regera as imagens da vitrine com a cara nova
```

### `npm run test:ui` — varredura da interface

Sobe o bundle de produção num preview, abre a demonstração (empresa fictícia “Construtora Exemplo”, semeada no próprio navegador — nada vai para a nuvem) e percorre **todas as telas do menu**, nos dois temas, clicando em cada botão que não seja destrutivo. Usa o Chrome ou o Edge já instalado, falando CDP direto: não baixa Chromium nem instala Puppeteer.

Cada tela precisa passar em quatro coisas:

1. abrir sem erro no console e sem exceção não tratada;
2. renderizar conteúdo de verdade (não ficar em branco nem cair no aviso de erro);
3. ter **nome acessível em todo botão visível** (texto, `title` ou `aria-label`);
4. continuar de pé depois de exercitados todos os comandos: cada botão não destrutivo e cada opção dos seletores (obra, período, mês) — telas de relatório quase não têm botão, quem as comanda são os seletores.

Botão que leva para outra tela (um indicador do Painel, um atalho) não é erro: o teste volta pela entrada do menu e segue de onde parou. No fim ele lista, como **aviso** (não reprova), o que cada tela disparou — documentos gerados, impressões, confirmações recusadas, alertas e quantos botões navegam.

Antes disso o teste confere a semeadura (obras, trabalhadores, pedidos, RDOs, dias de chamada, ativos, equipamentos, fotos) e, no fim, que alternar claro/escuro ao vivo não derruba a tela.

**O que ele não faz, de propósito:** `confirm()` devolve sempre `false`, e `alert`, `prompt`, `print`, `window.open` e download ficam dublados — o teste registra a chamada em vez de executar. Botão cujo nome casa com *sair, excluir, apagar, zerar, restaurar, negar, importar…* não é clicado, e o grupo **Desenvolvedor** fica fora da varredura (“Limpar banco” apagaria a própria demonstração).

A lista de telas sai de `src/components/menuGrupos.js`: tela nova no menu entra no teste sozinha.

Variáveis úteis: `TELAS=rdo,custos` (só essas), `TEMAS=claro` (só um), `SEM_CLIQUE=1` (só confere que abre), `LENTO=1` (máquina lenta ou CI), `PORTA=4179`, `KMZERO_NAVEGADOR=<caminho do chrome.exe>`.

### `npm run capturas` — imagens da vitrine

Regera `public/capturas/*.png` (as cinco telas de computador e a de celular, em 2×) e `public/og.png` (o cartão social, 1200×630 exatos), tudo a partir da própria demonstração rodando. **Rode sempre depois de mudança visual**, senão a vitrine fica mostrando uma interface que não existe mais. A arte do cartão social é `scripts/og/og.html` — edite ali, não no PNG.

### Os outros testes

- `npm run test:security` — regras e limites, em Node, sem emulador.
- `npm run test:security:rules` — regras do Firestore e do Storage nos emuladores (precisa de Java).

## 🌐 Site e domínio próprio

O endereço do KMZERO tem duas partes:

- **`/` (a raiz)** é a **vitrine**: página pública que apresenta o KMZERO Obras (o que faz, para quem, contato). Não pede login e não carrega o sistema.
- **`/app/`** é o **sistema**: a tela de login e o app de campo/escritório. É esse endereço que a equipe instala no celular (ícone na tela inicial, funciona sem sinal). Quem já entrou uma vez e abre a raiz é levado direto para `/app/`.

Hoje: https://kmzero.vercel.app (vitrine) e https://kmzero.vercel.app/app/ (sistema).

### Domínio próprio (ex.: kmzero.com.br) — passo a passo

Não precisa programar. Tenha em mãos o login da Vercel e do Firebase; leva uns 30 minutos mais o tempo de espera do item 4.

1. **Registrar o domínio**
   - `.com.br`: em https://registro.br → pesquisar `kmzero.com.br` → registrar. Pede CPF ou CNPJ e o valor é anual e baixo (algumas dezenas de reais por ano).
   - `.app`: em um registrador internacional (Namecheap, GoDaddy, Squarespace Domains…) → pesquisar `kmzero.app` → registrar (cartão internacional).
2. **Avisar a Vercel**: https://vercel.com → projeto `kmzero` → **Settings** → **Domains** → **Add** → digitar o domínio (ex.: `kmzero.com.br`) → Add. A Vercel mostra na tela os registros de DNS que ela espera. Deixe essa tela aberta.
3. **Apontar o domínio para a Vercel**: no painel DNS do registrador (no Registro.br: "Editar zona DNS"; nos outros: "DNS" ou "DNS Management"), crie dois registros:
   - Tipo **A** · nome `@` (ou em branco) · valor `76.76.21.21`
   - Tipo **CNAME** · nome `www` · valor `cname.vercel-dns.com`

   Use exatamente os valores que a Vercel mostrou no passo 2. Se forem diferentes destes, valem os da Vercel.
4. **Esperar propagar**: de alguns minutos até algumas horas. Na tela Domains da Vercel o domínio ganha um ✓ verde quando estiver pronto (o certificado HTTPS é emitido sozinho).
5. **Liberar o login com Google no domínio novo**: https://console.firebase.google.com → projeto `kmzero-aca24` → **Authentication** → **Settings** → **Authorized domains** → **Add domain** → `kmzero.com.br` (e também `www.kmzero.com.br`, se for usar). Sem isso, o botão "Entrar com Google" dá erro no domínio novo.
6. **Conferir**: abrir `https://kmzero.com.br` (vitrine) e `https://kmzero.com.br/app/` (sistema) e fazer um login de teste.

> **Depois do domínio, reinstale o app no celular pelo endereço novo**: abrir `https://kmzero.com.br/app/` no navegador → menu → "Adicionar à tela inicial" / "Instalar app". O ícone antigo, instalado por `kmzero.vercel.app`, continua abrindo o endereço antigo (que segue funcionando); remova-o para a equipe não confundir.

## 🔔 Avisos e notificações

- **No app**: sininho (🔔) com contador em todas as telas iniciais e "Avisos" no menu lateral. O gestor escreve aviso para *todos*, *gestores e diretores*, *encarregados*, *uma obra* ou *uma pessoa*; o encarregado escreve para o escritório.
- **Automáticos**: pedido de material novo (→ gestores) e aprovado/negado (→ quem pediu); e, pelo servidor:
  - **~4h (todo dia)**: quem foi emprestado "apenas hoje" volta para a obra de casa. Não avisa ninguém;
  - **~16h (seg–sex)**: obra sem ponto lançado → lembrete para o encarregado da obra;
  - **~19h**: ponto ainda não lançado, pagamento no próximo dia útil (Equipe 1/2, mensal) e prazos (contrato perto do fim/vencido, etapa atrasada, ASO, equipamento quebrado) → gestores. Cada alerta de prazo é avisado **uma vez**.
- **No celular com o app fechado**: Firebase Cloud Messaging + `api/notificar.js` e `api/cron-avisos.js` (funções da Vercel). No iPhone só funciona com o app **instalado na Tela de Início** (iOS 16.4+).

### Ligar as notificações no celular (uma vez)

São 3 variáveis na Vercel → projeto → **Settings → Environment Variables** (ambiente *Production*):

| Variável | De onde vem |
|---|---|
| `VITE_FCM_VAPID_KEY` | Firebase → ⚙️ Configurações do projeto → **Cloud Messaging** → *Certificados push da Web* → **Gerar par de chaves** → copiar a chave (é pública) |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase → ⚙️ Configurações do projeto → **Contas de serviço** → **Gerar nova chave privada** → abrir o `.json` baixado e colar **o conteúdo inteiro**. É secreta: não mande por e-mail/WhatsApp, não suba no GitHub e apague o arquivo depois de colar |
| `CRON_SECRET` | Uma senha longa inventada por você (ex.: 40 letras e números). A Vercel a usa para chamar a rotina das 4h, 16h, 17h e 19h |

Depois: **Deployments → ⋯ → Redeploy**. Para conferir: app → 🔔 Avisos → **Ativar notificações** → **Testar**.

### Variáveis opcionais (agendamento e IA)

| Variável | Para que serve |
|---|---|
| `CRON_EMPRESA_IDS` | **Obrigatória para o agendamento funcionar.** Ids das empresas que recebem os avisos automáticos, separados por vírgula (máximo 20). Sem ela, `api/cron-avisos.js` responde **503** e NINGUÉM recebe lembrete -- inclusive empresa nova cadastrada depois |
| `IA_LIMITE_EMPRESA_DIA` | Teto de análises da IA por empresa por dia (padrão `20`) |
| `IA_LIMITE_GLOBAL_DIA` | Disjuntor de custo da conta Groq, somando todas as empresas (padrão `1000`). É só proteção de fatura: deixe bem acima do teto por empresa, senão uma empresa sozinha derruba a IA das outras |


## � Documentação Técnica

- [Dossiê Técnico KMZero](./docs/DOSSIE_TECNICO_KMZERO.md)

## �👤 Responsável Técnico

**Eng. Kleber Vieira Martins**
CREA-ES
📧 kvmprojetos@gmail.com
📞 (28) 99925-8172
