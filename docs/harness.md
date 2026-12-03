# Harness — Dockeeper

Fonte única, portas geradas e checagem de drift para Claude Code e OpenCode.

| Campo | Valor |
|---|---|
| Fontes | `harness/skills/`, `harness/commands/`, `harness/agents/`, `harness/hooks/` |
| Portas | `.claude/{skills,commands,agents,hooks}/` e `.opencode/{skills,commands,agents}/` |
| Gerador | `make harness-sync` (`scripts/harness.mjs sync`) |
| Checagem | `make harness-check` (`scripts/harness.mjs check`) |
| Testes do gerador e do changelog | `make harness-test` (`node --test scripts/harness.test.mjs scripts/changelog.test.mjs`) |

## Regra de ouro

Edite `harness/` e rode `make harness-sync`. Não edite as portas à mão; o header `Gerado por make harness-sync` marca o que é gerado. `make harness-check` falha em drift, referência quebrada, doc fora do índice, target inexistente, migration fora de sequência, collection sem constante, frontmatter inválido, path pessoal, segredo e agente read-only sem shell amplo, com `edit`/`write` liberado ou sem hook/plugin registrado.

## Fluxo de evolução

No processo completo, antes do `/review`:

1. Liste o que a entrega ensinou.
2. Aplique a tabela abaixo.
3. Rode `make harness-sync`, `make harness-check` e `make harness-test`.
4. Registre a mudança em `## Registro de evolução`.
5. Rode `make verify`.
6. Rode `/review` no diff completo (commits mais working tree).
7. Commite fonte e portas juntas, depois do `GO`.

| O que a entrega ensinou | Destino | Quem decide |
|---|---|---|
| Armadilha nova | `docs/gotchas.md` | agente |
| Convenção que se repete | `AGENTS.md` ou `docs/review.md` | agente |
| Lente de review recorrente | corpo de `harness/agents/dockeeper-reviewer/body.md` | agente |
| Procedimento repetido em duas entregas | skill em `harness/skills/` | usuário |
| Comando, path ou collection novo | `AGENTS.md`, `docs/` e o check | agente |
| Ferramenta ou MCP novo | `.mcp.json` e `.opencode/opencode.json` | usuário |
| Papel novo | `harness/agents/` | usuário |

## Antes de mexer em X, leia Y

| Vou mexer em | Leia |
|---|---|
| manager/agent, streams, auth, EventBus | `docs/architecture.md` |
| migration, collection, campo, índice | `docs/migrations.md` e `docs/gotchas.md` |
| proto | `docs/gotchas.md` e `proto/dockeeper/agent/v1/agent.proto` |
| rota customizada | `AGENTS.md` e `internal/manager/middleware/rbac.go` |
| frontend embutido | `docs/gotchas.md` e `Makefile` |
| review, push ou achado | `docs/review.md` |
| release, tag ou GHCR | `docs/release.md` |
| skill, command ou agent | este arquivo e `harness/README.md` |
| processo, Gate 0, spec ou plano | `docs/process.md` |

## Registro de evolução

| Data | Mudança |
|---|---|
| 2026-11-20 | Fonte única em `harness/`, `make harness-sync`/`harness-check` e skill `dockeeper-close`. |
| 2026-11-20 | Changelog com `Unreleased` e versões tagueadas, `changelog-draft`/`changelog-check`/`release-check` e gate de changelog no `verify` e no CI. |
| 2026-11-21 | Fluxo com PR: feature em `develop` por squash, promoção em `production` por merge commit, template de PR e base de review por PR. |
| 2026-11-21 | Papel `dockeeper-refuter`: refutação adversarial dos achados e do `GO` do `dockeeper-reviewer`, orquestrada pelo `/review`, com contrato em `docs/review.md`. |
| 2026-11-21 | Permissões de reviewer e refuter alinhadas ao contrato: `skill` e `go test` focado liberados; shell git simples, na raiz do repo, sem comandos compostos. |
| 2026-11-21 | Hook `subagent-guard.mjs` gerado para `.claude/hooks/` e referenciado no frontmatter dos agentes read-only: no Claude, nega git de escrita, composto, pipe e teste sem `-run`; no OpenCode, a allowlist de `permissions` faz o mesmo. |
| 2026-11-21 | Refuter alinhado ao `reviewer-2` do takeflow: refutação por achado mais lente operacional (concorrência, stream, recurso, modo degradado, silêncio), com achado novo permitido nessa lente. |
| 2026-11-21 | Modelo de Bash amplo + deny-list: sem Edit/Write, shell livre para leitura (git, gh, cat, rg, compostos) e bloqueio de mutação de git, suíte, pipe de teste, flags de escrita e destrutivos no OpenCode e no hook do Claude. |
| 2026-11-21 | Guarda única: hook do Claude e plugin `.opencode/plugins/subagent-guard.js` aplicam a mesma `evaluate`; as `permissions` do OpenCode ficam só com a estrutura read-only e o Bash amplo. |
| 2026-11-22 | Papel `dockeeper-ui-qa` e comando `/qa`: QA read-only da UI renderizada para diffs `web/**`, com viewports 1440/1024/768/390, hierarquia, densidade/paginação, estados, a11y e fluxo principal; despachado pelo `/review` em paralelo ao reviewer. |
| 2026-11-22 | Regra de evidência obrigatória: toda mudança no diff precisa de teste e saída colada; ausência é achado Important, nunca `GO`. |
| 2026-11-23 | Processo gateado: `dockeeper-process`, `/feature`, `/spec`, `dockeeper-spec-reviewer`, close com evolução antes do review, veredito em `tmp/<entrega>/review.md` e política de `tmp`. |
| 2026-11-28 | Feature, fix e chore em `develop` passam a usar rebase merge; os commits da branch são preservados e o histórico continua linear. Promoção segue com merge commit. |
| 2026-11-29 | Gotchas de compose: `source` vazio é a forma de managed e `SendCommand` entrega erro do agent como payload, não como erro Go. |
| 2026-11-29 | Health check sem canal vira `unknown` sem log, alerta ou restart; alerta em firing sobrevive à janela `unknown` até um novo ciclo `unhealthy → healthy`. |
| 2026-11-29 | `auto_restart` é container-only: host app legado é ignorado sem warning e sem badge na lista. |
| 2026-11-29 | Propriedade de systemd é por interface: uptime e CPU de host app systemd vêm de `ActiveEnterTimestampMonotonic` e só para unit `active`. |
| 2026-11-29 | Volumes: `nfs`/`tmpfs` viram `local` com `DriverOpts`, e `driver_opts` é campo aditivo que exige agent novo. Tamanho por volume vem de `/system/df` com cache de 5 min e timeout de 10 s, só para volume `local` sem mount options. |
| 2026-11-29 | Registry credentials: Images › Pull e auto-pull do create levam `registry_auth` base64url; o cache recarrega em create/update/delete e normaliza `docker.io`/`registry-1.docker.io` no lookup. Os campos são aditivos e o agent antigo ignora a auth. |
| 2026-11-30 | Gotcha de teste de frontend: assert de placeholder em `Select` do Radix é vacuoso com value preenchido; assere o item selecionado ou `combobox`. |
| 2026-11-30 | Frota de Servers redesenhada com abas, toolbar e estados; Add server em sheet com Name it first/Quick install; exclusão com o impacto completo, token redigido na lista e cascade de host apps. |
| 2026-11-30 | Gotcha de fontes independentes: pending de seção agregada usa `||` (loading até todas settle); `&&` mostra vazio falso no primeiro load. |
| 2026-11-30 | QA de UI: contrato visual declarado no plano/issue torna o frame exportado a régua (ícone, medida, copy e estado); contador do painel casa com as linhas exibidas. |
| 2026-11-30 | Server detail e agent update: não exportar constantes fora de `.tsx` para evitar warnings do react-refresh; usar o mesmo filtro de status entre badge da aba e lista de pendências. |
| 2026-12-01 | Compose stacks: listagem/detalhe via `/api/dk/compose` e `useServers()` para `dk_users`, `compose_stacks` em `query-invalidation.ts`, `StackSheet` com confirmação explícita no `Down` e resultado por stack no import. |
| 2026-12-02 | Auth: campo novo da sessão (`groups`) precisa sair em `/me` e dentro de `admin` em login, setup e refresh, porque a store grava `res.admin` a cada refresh; testes de rota do setup precisam de um `TestApp` com um só superuser trocado para `core.DefaultInstallerEmail`, já que o app de teste nasce com superusers. |
| 2026-12-02 | Aba Network & proxy: o QA de UI mede `document.documentElement.scrollWidth` em 390 px, não só o container da tabela, porque `sr-only` absoluto escapa do `overflow-x-auto` sem ancestral posicionado; id de rota/instância de proxy muda a cada report e a UI usa chaves estáveis (veja `docs/gotchas.md`). |
| 2026-12-02 | Gate do 31a: a régua visual precisa preservar a família de fonte (`font-['Geist_Mono']` no HTML exportado) e o QA confere o CSS computado, porque classe de token inexistente falha em silêncio; teste com estado de query fixo não vê a volta a `pending` do polling. |
| 2026-12-02 | Pacote B do redesign: abas Network, Storage e Processes e `/images`; execução longa vive em store fora do componente e o QA exercita fechar o diálogo no meio; `image_id` chega como 12 hex sem `sha256:`. |
| 2026-12-03 | Leitura de collection para `dk_users` é regra por capability que começa pelo nome da collection de auth, e o conjunto aberto é fixado por teste; a verificação no navegador entra com um `dk_users` de grupo, porque o superuser esconde o 403. |

## Cadência

- `make harness-check` roda em `make verify`, no pre-push e no CI.
- O `/review` roda no diff do PR antes do merge; a promoção revisa contra `origin/production`.
- No release, rode `make harness-check` e confira o registro de evolução.
- Quando o check falhar, corrija a fonte e regenere; não edite a porta.
- Prosa desatualizada não é detectável por check; o fechamento de cada entrega é o ponto de revisão.
