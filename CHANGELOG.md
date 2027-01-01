# Changelog

Tudo que muda para quem usa o Arara Code. Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Padrão de versão e escrita: `ac-docs/agents/release/AGENTS.md`.

## [Não lançado]

### Novidades
- Chat: receba uma notificação quando uma pergunta chegar a uma conversa em segundo plano e clique para abrir a conversa.
- Orquestra: compartilhe uma sala para até 5 pessoas com aprovação do anfitrião, bate-papo entre participantes, cursores ao vivo e cor por pessoa nos cartões alheios.
- Orquestra: rode agentes de cada participante no computador do anfitrião com permissões configuráveis e navegue pelos arquivos do projeto em um explorador somente leitura.
- App: controle a Orquestra pelo celular no Arara App, acompanhe o estado das agentes e envie mensagens.
- Orquestra: adicione cartões de terminal ao canvas.
- Terminal: sugere comandos em texto apagado e completa a linha ao segurar TAB por 250 ms com progresso na própria tecla, permitindo escolher entre os últimos 1000 comandos (padrão), últimos 5 minutos, 1 hora, 1 dia ou desativar em Configurações.
- Obsidian: o botão de joia no topo abre o projeto no Obsidian, instala o Obsidian se faltar e mantém as notas do mapa do código sincronizadas; o botão do mapa do código saiu do topo.
- Obsidian: clique com o botão direito no botão do topo para Abrir Obsidian ou Sincronizar vault do Obsidian.
- Chat: a IA pesquisa e atualiza o vault do Obsidian sozinha durante a conversa e, depois de tarefas grandes, oferece atualizar o vault; o grafo agrupa as notas por tipo de arquivo.
- Navegador: escolha Qualidade ou Performance e reutilize elementos inspecionados como referências clicáveis no chat.
- Chat: a IA dá um título curto à conversa já no início e mostra "Renomeando conversa…" no lugar de um cartão de ferramenta, também no Arara Bot, no Arara Vibes e no app.
- App: controle os chats e bots da IDE pelo celular em um aplicativo instalável, com pareamento por código e conexão direta ao computador.
- Chat: quem tem o plano Supporter escolhe de 1 a 8 chats por plataforma em Configurações; o padrão continua 3.
- Chat: modo Goal acompanha o objetivo até a conclusão, com recuperação de comunicação e opção de desligar, também no Arara Bot e na Orquestra.
- Instalação: AppImage opcional para Linux, com atualização no mesmo formato escolhido pelo usuário.
- Kiro: escolha do nível de esforço do modelo no chat, no Arara Bot e na Orquestra.
- Chat: botão Copiar mensagem abaixo de cada resposta, também no Arara Bot e na Orquestra.
- Chat: botão Fork abaixo da resposta abre uma nova conversa com as mensagens até ali, com o título "(Fork) Nome original" e numeração nos forks seguintes.

### Melhorias
- Orquestra: a Maestro recebe aviso automático quando todas as agentes ligadas a ela ficam paradas.
- Orquestra: a Maestro lista todas as agentes do canvas com filtros por dono, estado, conclusão recente e arquivo.
- Orquestra: a Maestro é avisada quando uma agente para com erro.
- App: o aplicativo instalável passa a se chamar Arara App e o plano grátis permite 60 minutos de uso por dia.
- Navegador: a IA pode preencher campos de senha quando você autorizar.
- Chat: a Orquestra mantém notas de resumo no vault do Obsidian para retomar o contexto entre sessões.
- Chat: limpar uma conversa pede confirmação antes de apagar o histórico e interromper uma resposta em andamento.
- Chat: o seletor de assistente mostra avisos de limite de uso e acompanha o consumo de cada pedido.
- Editor: Arara AI e Orquestra passam a ficar habilitados em todos os perfis, inclusive após atualizar uma instalação em que estavam desabilitados.
- Editor: o modo otimizado oculta os breakpoints e o clique para criá-los; o modo completo conserva as marcações salvas.
- Chat: responder uma pergunta entrega a resposta durante o trabalho, sem interromper a geração, e a IA pode consultá-la pelo ID.
- Arara Vibes: a janela flutuante verifica e atualiza o próprio app e o Arara Code, mantendo as duas versões em dia pelo mesmo lugar.
- Atualização: no macOS, a IDE instala a nova versão em Aplicativos e reabre sem arrastar pelo Finder; o botão de instalar o Vibes também instala o app diretamente.
- Atualização: no Linux, a IDE prepara a reabertura por um serviço temporário do usuário e continua aberta se não conseguir prepará-lo.
- Instalação: macOS passa a ter um DMG para Macs Intel e outro para Apple Silicon, e a atualização baixa o do seu processador.
- WhatsApp: a conexão informa os riscos da integração não oficial e recomenda o app do Arara antes de continuar.
- Chat: voltar ao chat 1, 2 ou 3 mostra a conversa como ela estava, já no fim e com o que chegou enquanto você estava em outro chat, sem carregar tudo de novo.
- Chat: o painel lateral direito mantém largura mínima suficiente para o campo e seus controles.
- Kiro: chat, Arara Bot, Orquestra e terminal passam a usar o Kiro CLI V3.
- Kiro: o "A propósito" chega direto à conversa em andamento.
- Kiro: os créditos abaixo de cada resposta são só os daquele pedido, mesmo com várias conversas ao mesmo tempo, e aparecem assim que a resposta termina.
- Arara Bot: os créditos do Kiro aparecem abaixo de cada resposta.
- Chat: as instruções do workspace avisam a IA sobre o AGENTS.md e o CLAUDE.md da pasta do projeto, quando existem.
- Atualização: depois do clique, o botão Atualizar fica desabilitado e mostra "Atualizando" até o instalador fechar, por no máximo 2 minutos.
- Chat: Transferir conversa vai direto para um chat livre da plataforma escolhida e, sem chat livre, pergunta em qual chat abrir.
- Chat: as notas mostram Lendo… e mudam para Lido quando chegam à IA.
- Chat: Arara Smooth e Arara Dark 2027 atualizam os fundos das notas e das mensagens do usuário.

### Correções
- Instalação: a atualização automática volta a oferecer as versões publicadas após a virada do ano.
- Chat: o aviso fecha quando você responde ou dispensa a última pergunta pelo computador ou pelo Arara App.
- Arara Desktop: o Arara Code avisa quando a cópia integrada precisa de atualização ou reparo.
- Git: a busca automática continua ligada e roda sem abrir janelas de login. Use Buscar para autenticar quando precisar.
- Instalação no Linux: o pacote DEB declara as bibliotecas necessárias para executar o editor.
- Atualização local das extensões: o instalador reconhece a pasta `Contents` do aplicativo macOS em volumes que diferenciam maiúsculas de minúsculas.
- Atualização: no macOS, o botão encontra a instância correta da IDE mesmo com o Arara Vibes aberto e processos intermediários; falhas não deixam pastas temporárias em Aplicativos.
- Terminal no macOS: Ctrl+Shift com acento grave ou apóstrofo abre um novo terminal nos layouts inglês e português.
- Atualização: no macOS, versões assinadas pelo mesmo autor atualizam e reabrem automaticamente; instalações sem identidade persistente oferecem o instalador no Finder quando necessário.
- Chat: reconexão fica no status temporário; falhas de conexão têm mensagem traduzida e editar sem ponto de restauração preserva os arquivos.
- App: a fila aparece imediatamente no desktop, sincroniza as mensagens entre as duas telas e permanece ao reconectar o celular.
- Chat: a seta de expansão só aparece em notas com mais de três linhas.
- Navegador no macOS: a automação usa uma aplicação própria e permite abrir o Chrome pessoal ao mesmo tempo.
- Chat: compactação tenta o recurso nativo antes do resumo e evita reenviar histórico grande demais ao editar mensagens.
- Editor no macOS: Cmd+K, Cmd+O abre pasta e Ctrl+E busca arquivos, preservando Cmd+P e os atalhos personalizados.
- Instalação: corrigida a geração do pacote universal para Macs Intel e Apple Silicon.
- Inicialização: janelas sem pasta mostram o Explorer e ações para abrir pasta e projetos recentes, mesmo enquanto a tela inicial carrega.
- Chat: Nova conversa durante uma resposta abre a conversa já parada, sem o "Pensando…" da resposta anterior, e encerra os subagentes dela.
- Chat: subagentes que a IA deixou rodando são encerrados quando a resposta termina.
- Links: clicar em um link abre o navegador direto, sem o diálogo Abrir, Copiar ou Configurar domínios confiáveis.
- Chat: o botão Instruções volta a abrir o editor de instruções.
- Arara Bot: ativar o Goal usa o servidor atualizado e deixa de retornar erro de configuração não suportada.
- Arara Bot: o nível de esforço escolhido no seletor deixa de ser recusado ao salvar e ao enviar o pedido.
- Inicialização: a tela de boas-vindas abre antes da leitura do histórico e não espera a instalação das skills.
- Atualização: instalações portáteis do Windows recebem o ZIP correspondente, com orientação para preservar os dados.
- Editor: a tela inicial com os projetos recentes deixa de piscar quando a pasta aberta tem muitos repositórios Git.
- Navegador: a IA espera 1 segundo depois de clicar num campo antes de digitar e não perde mais a primeira letra; campos fora da tela são alcançados com rolagem suave, também no Meu navegador.

### Removido
- Chat: os botões de editar e remover mensagens da fila ficam temporariamente ocultos.
- Orquestra: acessos pelo topo do chat e do Arara Bot e botões de mover bots ocultos temporariamente; comandos e dados preservados.
- Instalação: retirado o instalador Windows UserSetup; use o instalador normal para todos os usuários.

## [1.135.06934] - 2026-10-15

## [1.135.06930] - 2026-10-15

## [1.135.06929] - 2026-10-15

## [1.135.06923] - 2026-10-15

## [1.135.06907] - 2026-10-14

## [1.135.06906] - 2026-10-14

### Novidades
- OpenCode: quinto assistente no painel direito, usando o OpenCode CLI (`opencode`, V2) instalado na máquina. Mesma interface dos outros: mensagens em tempo real, cartões de ferramentas, histórico, continuar a conversa, parar, modelo e nível de pensamento, imagens anexadas, perguntas do assistente, "A propósito", compactar, transferir conversa, Ctrl+L, terminal do modo otimizado e WhatsApp.
- OpenCode: permissões "Acesso total", "Pedir aprovação no chat" e "Somente leitura", sem alterar a configuração do OpenCode.
- OpenCode: consumo de cada pedido em tokens e no custo informado pelo provedor; MCPs do Arara Code (incluindo o chrome-devtools) sincronizados no OpenCode.

## [1.135.06904] - 2026-10-14

## [1.135.06890] - 2026-10-14

## [1.135.06884] - 2026-10-13

## [1.135.06881] - 2026-10-13

### Novidades
- MCPs: busca de servidores no catálogo e opções de login e gerenciamento por assistente.

## [1.135.06878] - 2026-10-13

### Novidades
- CLIs: instalação pelo terminal integrado e ajuda de login nos painéis Codex, Claude Code, Antigravity e Kiro.
- Chat: perguntas do assistente aparecem em cartões e podem ser respondidas enquanto ele trabalha.
- Primeiro acesso: escolha idioma, tema e modo de uso antes de começar.
- Configurações: importe preferências e atalhos de outras IDEs na primeira abertura.
- Terminal: escolha o assistente pelo seletor do modo otimizado.

### Melhorias
- Chat: todos os assistentes recebem o arquivo ativo, a linha do cursor e o contexto das abas abertas.
- WhatsApp: respostas, progresso e perguntas ficam mais claros, com suporte à troca de projeto em outra janela.

### Correções
- Login: falhas temporárias de conexão preservam a sessão e tentam recuperar o acesso.
- Controle remoto: conexões abandonadas deixam de bloquear o WhatsApp e a atualização da IDE.

## [1.135.06874] - 2026-10-13

## [1.135.06867] - 2026-10-13

## [1.135.06866] - 2026-10-13

## [1.135.06865] - 2026-10-13

## [1.135.06855] - 2026-10-12

Versão de teste, só para Linux (x64).

### Novidades
- WhatsApp / Controle Remoto: integração e controle remoto do assistente via arara-zap (WebSocket direto) com reconexão resiliente.

### Melhorias
- Telemetria de Uso: aprimoramentos no rastreamento de consumo e exibição no chat da extensão.

## [1.135.06851] - 2026-10-12

Versão de teste, só para Linux (x64).

### Novidades
- WhatsApp / Controle Remoto: integração e controle remoto do assistente via Evolution API.

### Melhorias
- Controle Remoto: reconexão automática resiliente e tratamento aprimorado de cancelamento de requisições.

## [1.135.06848] - 2026-10-12

Versão de teste, só para Linux (x64).

### Novidades
- Branding: ícones e assets de identidade visual atualizados em todas as plataformas.
- Rede e Endpoints: configuração nativa de endpoint de produção do Arara Code na versão instalada.

### Melhorias
- Agente: suporte a pesquisa na web nativa diretamente pelo servidor.

## [1.135.06790] - 2026-10-09

Versão de teste, só para Linux (x64).

### Novidades
- ChatGPT: integração com assistente ChatGPT via automação web / extensão de navegador.
- Terminal: atalhos `Ctrl+Shift+'` e `Ctrl+Shift+`` configurados para criar um novo terminal.

### Melhorias
- Interface: ajuste de espaçamento e alinhamento no título da janela.
- Chat: aprimoramentos na edição e restauração de mensagens no fluxo do chat.

## [1.135.06782] - 2026-10-09

Versão de teste, só para Linux (x64).

### Novidades
- Git History: extensão `donjayamanne.githistory` vem embutida na IDE por padrão para consultar histórico de commits, arquivos e linhas.
- Chat: botão de desfazer (ícone ao lado da mensagem do usuário) permite restaurar o projeto para o estado exato antes do pedido.
- Chat: mensagens antigas são carregadas sob demanda ao chegar no topo do painel ("Carregar mais mensagens").

### Melhorias
- Chat: botão "Compactar conversa" agora pode ser usado a partir de 3 mensagens, resumindo as antigas e mantendo as 2 mais recentes no contexto.

## [1.135.06780] - 2026-10-09

Versão de teste, só para Linux (x64).

### Novidades
- Atualização: quando sai versão nova, aparece o botão "Atualizar" no topo da janela, que abre a página de download.
- Atualização: instalou o `.deb` novo com a IDE aberta? Ela percebe e reinicia sozinha em 10 s, sem perder arquivos não salvos. Dá para adiar.
- Codex, Claude Code, Antigravity e Kiro: no topo do painel, ao lado do nome, quanto você já gastou do limite da conta (janela de 5h, ou a que a sua conta tiver; no Kiro, os créditos usados do total). O mesmo aparece com uma barra no seletor de modelos.
- Kiro: o seletor de modelos mostra o custo de cada modelo em créditos (1x, 2x, 0.5x…).
- Antigravity: modelos com raciocínio aparecem marcados como "Thinking" no seletor.
- Chat: dá para editar uma mensagem na fila (lápis ao lado do X). Ela continua na mesma posição.
- Chat: "Compactar conversa" no topo do painel resume as mensagens antigas e mantém as 5 últimas, na mesma conversa. Funciona na Arara, Codex, Claude Code, Antigravity e Kiro.

### Melhorias
- Codex, Claude Code, Antigravity e Kiro: nomes de modelo mais legíveis no seletor (ex.: "Claude Opus 5.5" em vez de "claude-opus-5.5").
- Chat: a conversa não desce mais sozinha enquanto você lê mensagens anteriores durante uma resposta.
- Chat: botões da fila de mensagens maiores e mais fáceis de clicar.

### Correções
- Atualização: o botão "Atualizar" não aparece mais quando você já está na versão mais nova.

## [1.135.06777] - 2026-10-09

Versão de teste, só para Linux (x64).

### Novidades
- Kiro: quarto assistente no painel direito, ao lado de Codex, Claude Code e Antigravity, usando o Kiro CLI (`kiro-cli`) instalado e logado na máquina. Mesma interface de chat: mensagens em tempo real, cartões de ferramentas (ler, editar, buscar, comandos), histórico de conversas, continuar a conversa, parar, escolher o modelo (com o custo em créditos), Ctrl+L e transferir conversa entre assistentes.
- Kiro: permissões "Acesso total", "Pedir aprovação no chat" (cada comando/edição aparece com Aceitar/Recusar) e "Somente leitura".
- Source Control: ícone de IA no canto da caixa de mensagem de commit gera uma mensagem curta no padrão `feat:`/`fix:`/`chore:`…, seguindo o estilo dos últimos commits do repositório. Funciona com um ou vários repositórios. Precisa estar conectado.

### Melhorias
- Chat: só dá para transferir a conversa entre assistentes quando a IA não está gerando resposta.

## [1.135.06755] - 2026-10-08

Versão de teste, só para Linux (x64).

### Novidades
- Chat: botão direito em um ou vários arquivos no Explorer → "Adicionar ao chat" coloca os arquivos como referência no chat, igual ao Ctrl+L.
- Chat: botão direito no editor → "Adicionar seleção ao chat" menciona as linhas selecionadas (sem seleção, "Adicionar ao chat" coloca o arquivo).
- Menus: itens de IA mostram uma estrelinha à esquerda.

## [1.135.06753] - 2026-10-08

Versão de teste, só para Linux (x64).

### Novidades
- Terminal: botão com ícone de IA na barra do terminal (entre dividir e novo terminal). Descreva o que você quer e a Arara escreve o comando e cola no terminal, sem executar — você revisa e aperta Enter. Precisa estar conectado.
- Terminal: o campo de pedido guarda um histórico dos últimos pedidos, para reaproveitar.
- Terminal: a IA usa como contexto as últimas linhas do terminal, o diretório atual e os arquivos e pastas de onde você está, e pode olhar outras pastas para montar o comando certo.
- Autocomplete: opção para desligar o aviso que convida a orientar as sugestões.

### Melhorias
- Secondary Side Bar: o botão de fechar (X) aparece sempre ao lado do maximizar, mesmo com a barra de atividades no topo.
- Terminal: enquanto a Arara escreve o comando, o terminal escurece e fica travado para execução até terminar.
- Login: a mensagem "conectado como…" some sozinha depois de alguns segundos, em vez de ficar na tela.

## [1.135.06736] - 2026-10-07

Versão de teste, só para Linux (x64).

### Novidades
- Autocomplete: clicar em "Autocomplete" na barra de status abre um menu para habilitar, desabilitar ou orientar as sugestões.
- Autocomplete: "Orientar sugestões" recebe em poucas palavras o que você está construindo. Vale por 30 min, só naquele projeto. 10 min depois de abrir o projeto, uma notificação lembra dessa opção.
- Chat: a IA sabe a linha onde você está e as últimas 10 abas abertas.
- Chat: aparece "Thinking..." quando a IA fica um tempo sem responder.

### Melhorias
- Chat: o que o Codex faz pelo terminal aparece como "Ler arquivo", "Buscar no projeto" ou "Editando arquivo…".
- Chat: as ações do Antigravity aparecem em português.
- Chat: comandos de terminal mostram um ícone em vez do título.
- Chat: enquanto uma ação roda, o rótulo mostra o que ela está fazendo ("Lendo arquivo…").

### Correções
- Chat: colar texto no campo de mensagem funciona sempre.
- Chat: no Codex, as ações da segunda mensagem em diante não se misturam mais com as anteriores.
- DevTools não abre na versão instalada, nem quando uma extensão pede.

## [1.135.06709] - 2026-10-07

Versão de teste, só para Linux (x64). Baseada no VS Code 1.135.

### Novidades
- Chat Arara na barra lateral direita, com agente que lê e edita arquivos do projeto.
- Codex, Claude Code e Antigravity no mesmo chat. Dá para passar a conversa de um para outro.
- Ctrl+L manda o trecho selecionado para o assistente que está aberto. Clicar na referência abre o arquivo no trecho certo.
- Fila de mensagens: dá para mandar a próxima enquanto o assistente ainda responde.
- Autocomplete com IA. Também sugere correções perto de erros ou do que você acabou de editar. Tab aceita, Esc recusa.
- Tab para importar: corrige o import que falta sem chamar a IA.
- Tela de configurações própria (conta e conversas).
- Entrar com a conta Arara pelo navegador.
- Desinstalador: `arara-code-uninstall`.

### Melhorias
- Toda vez que abre, o chat começa numa conversa nova.
- O chat avisa quando há arquivos não salvos. Ctrl+S salva todos.
- Tema padrão Dark 2026.
- Busca de comandos (Ctrl+Shift+P) centralizada.
- Pergunta curta, em português, ao abrir uma pasta pela primeira vez.

### Removido
- Atalho e comando do DevTools na versão instalada.
- Página de boas-vindas.
