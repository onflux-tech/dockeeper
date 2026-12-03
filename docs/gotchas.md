# Gotchas — Dockeeper

Falhas que não aparecem no CI atual. Leia antes de mexer na área correspondente.

## Migration que não roda

**Sintoma:** a coleção ou o campo não existe em runtime, mas o código compila.
**Causa:** arquivo em `migrations/` sem o blank import em `cmd/manager/main.go:14`, ou constante/model ausentes.
**Correção:** numeração sequencial, `init()` com `migrations.Register`, blank import em `cmd/manager/main.go`, constante em `internal/shared/constants/collections.go` e struct em `internal/shared/models/models.go`. `migrations/migrations.go` é só o pacote; não coloque imports lá.

## Proto sem regenerar

**Sintoma:** campo novo ignorado pelo outro lado, comportamento estranho ou pânico.
**Causa:** editou `proto/dockeeper/agent/v1/agent.proto` e não rodou `make proto-gen`.
**Correção:** rode `make proto-gen` antes de buildar. Nunca edite `proto/gen/*.pb.go`.

## Compose Up com agent antigo

**Sintoma:** depois de atualizar o manager, Compose Up falha com `no configuration file provided: not found`.
**Causa:** o manager novo envia `ComposeRequest.yaml_content` (campo 4), mas o agent antigo ignora o campo e roda `docker compose` sem `-f`.
**Correção:** atualize o manager e o agent juntos antes de usar Compose Up e Pull. O campo é aditivo, mas o agent novo recusa um request sem `yaml_content` ou caminho; um agent novo com manager antigo falha com `has no yaml content or working directory`, e um manager novo com agent antigo falha com `no configuration file provided`.

## Volume nfs/tmpfs e driver_opts com agent antigo

**Sintoma:** create de volume `nfs`/`tmpfs` falha com plugin inexistente, ou um volume criado pela API com `driver=local` e `driver_opts` nasce comum e vazio.
**Causa:** `driver_opts` é o campo 4 aditivo de `CreateVolumeRequest`; o agent antigo ignora o campo e usa `driver` direto. `nfs` e `tmpfs` só funcionam no agent novo, que os traduz para `local` com `type`, `o` e `device`; `local` e driver de plugin com opções são recusados pelo agent novo, mas o antigo ignora as opções e cria o volume.
**Correção:** atualize manager e agent juntos antes de criar volumes `nfs`/`tmpfs`. Com agent antigo, use `docker volume create` no host para esses tipos e não envie `driver_opts` pela API.

## Import de compose sobrescrevendo stack rastreada

**Sintoma:** depois de importar stacks de um servidor, uma stack criada no Dockeeper vira `imported`, o YAML editado some e o Up passa a seguir o arquivo do host.
**Causa:** `compose_stacks.source` é um select `managed`/`imported` sem default, e `CreateStack` não grava o campo: a stack criada no Dockeeper tem `source` vazio, e só as rotas de leitura traduzem vazio para `managed`. Depois da #26 os containers de uma stack managed carregam os labels de compose e caem na varredura do import, que reescrevia `source` e `yaml_content` de qualquer registro de mesmo nome.
**Correção:** trate managed como `source != "imported"`; nunca compare com `"managed"`, valor que só a resposta da API produz. O import pula managed e devolve `skipped` em `results`. Uma stack já convertida não é reparada pelo produto: volte `source` para vazio no admin do PocketBase e restaure o YAML a partir de uma cópia ou backup.

## `SendCommand` devolve erro do agent como payload

**Sintoma:** uma falha real do agent (`docker compose config`, comando, inspect) chega como resposta vazia ou genérica, e a causa não aparece no manager.
**Causa:** quando o agent responde `ChannelCommandError`, `AgentChannel.SendCommand` devolve `(result, nil)`. O `err` do Go só cobre rate limit, stream fechado e timeout; a mensagem do agent está em `result.GetError()`.
**Correção:** cheque `result.GetError()` antes de ler o tipo esperado, como em `container_service.go`, e só trate "sem conteúdo" depois de descartar o payload de erro.

## Rota sem RBAC

**Sintoma:** endpoint responde para qualquer usuário autenticado, ou sem auth dependendo do middleware.
**Causa:** rota customizada sem `rbac.RequireCapability(constants.Cap*)`.
**Correção:** adicione a capability. Exceções públicas: `/api/dk/health`, download/install público de agent e action token. O `categoryLimiter` existe em `internal/manager/app.go:38`, mas nenhuma rota usa `ForCategory`; se for aplicar rate limit por categoria, use o limiter existente.

## Collection do PocketBase é superuser-only por padrão

**Sintoma:** a página abre para um `dk_users`, mas a lista mostra “No X found” ou um erro de carregamento, ou o realtime não entrega nada. Collection fechada responde 403 em `/api/collections/<nome>/records`; collection aberta por capability responde 200 com lista vazia (e 404 na leitura por id) para quem não tem a capability. Token inválido ou expirado também: o PocketBase o trata como anônimo, então a resposta é 200 vazia, não 401/403.
**Causa:** as base collections são criadas sem `ListRule`/`ViewRule` (`migrations/01_collections.go`), e o PocketBase nega list/view a não-superuser quando a regra é `nil`. O token de `dk_users` não bypassa. Hoje estão abertas:

- por capability de grupo (`migrations/28_dk_users_collection_reads.go`, `.view` ou `.manage`, usuário `enabled`): `containers` e `container_metrics_*` (`containers`), `server_metrics_*` (`servers`), `host_apps`, `host_processes` e `host_app_metrics_raw` (`host.apps`), `backup_policies` e `backup_records` (`backups`);
- para qualquer `dk_users`: `networks`, `volumes` e `server_connectivity_raw` (migrations 23 e 26).

O resto segue `nil`, inclusive `servers` (o record carrega `enrollment_token`), `settings` (guarda `s3_secret_key`), `alert_rules`, `events`, `audit_logs`, `health_checks`, `notification_*`, `tags` e `images`. Relação para collection fechada não filtra nem ordena (`server.name` responde 400) e `expand=server` não entrega o record.
**Correção:** na UI, dado de `servers` vem de `useServers()` (rota `/api/dk/servers`), nunca de `useCollection("servers")` ou `useRecord("servers", id)`. Para abrir leitura de outra collection, escreva a regra por capability numa migration nova, começando por `@request.auth.collectionName = "dk_users"`: sem esse termo o `?=` casa `user` vazio e libera anônimo, e `@request.auth.id != ""` aceita a collection `users` pública do PocketBase. Escrita continua nil e passa pelas rotas `*.manage`. `migrations/dk_users_collection_reads_test.go` fixa o conjunto aberto, então collection nova aberta precisa entrar nele. Ao abrir uma leitura, revise cada tela que passa a ter linhas: ação de escrita só aparece com a capability `*.manage`. Não abra `settings` sem antes mover ou criptografar as credenciais S3.

## Frontend embutido desatualizado

**Sintoma:** o binário serve assets antigos, ou loga “frontend embed not available, skipping SPA handler”.
**Causa:** `make build-manager` sem `make build-web` antes.
**Correção:** use `make build-all` ou rode `make build-web` primeiro. Em CI o GoReleaser já faz `make build-web`.

## `make build-web` com EPERM no Windows

**Sintoma:** o Vite falha em `web/dist/assets` com `EPERM, Permission denied`.
**Causa:** build anterior, dev server ou antivírus ainda segurando a pasta.
**Correção:** pare o processo que usa `web/dist`, remova o artefato (`rm -rf web/dist`) e rode `make build-web` de novo. `web/dist` é saída de build e não é versionado.

## Perda do `.encryption_key`

**Sintoma:** registry credentials viram lixo; erros de decrypt.
**Causa:** o arquivo `dk_data/.encryption_key` não está no backup.
**Correção:** inclua `dk_data/` inteiro no backup. Sem a chave, as credenciais salvas são inacessíveis.

## Pull privado com agent antigo

**Sintoma:** com agent antigo, uma credencial de registry recém-salva não faz o Pull da página Images nem o auto-pull da criação de container funcionarem. O update privado também falhava antes desta entrega, mesmo com agent novo, porque o manager enviava JSON puro em vez de base64url.
**Causa:** `ImagePullRequest.registry_auth` e a chave `registry_auth` dos params do CREATE são aditivos; o agent antigo ignora os dois. O manager novo passou a enviar a auth no formato base64url que o daemon espera, e o agent novo apenas repassa.
**Correção:** atualize o agent de cada servidor para Images e create. O update usa o campo que já existia e volta a funcionar assim que o manager novo envia o formato correto, independentemente da versão do agent. O manager novo não quebra o agent antigo, mas a credencial salva só chega ao Docker no agent novo nesses dois caminhos. Não há migration; a credencial continua no manager.

## Chave de backup de volume inclui servidor e registro

**Sintoma:** regras de lifecycle ou replicação do bucket escopadas em `<prefix>/<volume>/` deixam de valer para os backups novos; restore ou retenção de um registro antigo falha se a chave for recalculada.
**Causa:** a chave de volume é `<prefix>/<server_id>/<volume>/<timestamp>-<record_id>.tar.gz`. Objetos antigos não são renomeados, e restore e retenção usam `backup_records.s3_key`, não uma chave recalculada.
**Correção:** escopar regras externas em `<prefix>/` ou migrá-las; nunca reconstruir a chave a partir de policy e volume para restore ou retenção.

## Backup de host app ainda colide entre servidores

**Sintoma:** dois servidores com app de mesmo nome e mesmo prefixo gravam o mesmo objeto; o segundo sobrescreve o primeiro.
**Causa:** `triggerAppBackup` ainda monta `<prefix>/<app>/<timestamp>.tar.gz`, sem servidor nem registro. A #28 cobriu só volume.
**Correção:** usar prefixo ou apps distintos por servidor até uma issue própria corrigir a chave de app; não presuma que o registro de app isola os objetos.

## Backup agendado sem registro quando a policy ou o servidor sumiu

**Sintoma:** o scheduler loga `trigger failed` com `record` vazio, ou o registro `failed` não aparece mesmo com a policy habilitada.
**Causa:** `backup_records.policy` e `backup_records.server` são relações obrigatórias; o PocketBase 0.39 rejeita o registro no save quando um dos dois não existe. `TriggerBackup` só cria o registro depois de ler a policy, então uma policy excluída não tem onde registrar a falha. S3 quebrado e servidor offline continuam gerando o registro `failed`.
**Correção:** verifique a policy e o servidor antes de esperar um registro; o scheduler loga o erro com `record` vazio. A exclusão em cascata da policy remove os registros junto.

## Registros de backup `failed` não são podados

**Sintoma:** uma policy diária com o S3 quebrado acumula um registro `failed` por dia.
**Causa:** `GetExpiredRecords` e `CleanupExpiredBackups` filtram `status = 'success'`; a retenção não toca em `failed` nem em `running`.
**Correção:** a acumulação é conhecida e ficou fora da #29; limpe manualmente ou trate na issue de retenção antes de confiar no espaço do PocketBase.

## Health check de servidor offline e alerta em firing

**Sintoma:** ao desligar um servidor, os checks dele param de gerar `container.health.degraded`/`host_app.health.degraded`, mas um alerta já em firing continua firing quando o servidor volta e o alvo está saudável.
**Causa:** sem canal no `channel.Registry`, o scheduler grava `status = unknown` sem log e sem evento. `handleSuccess` só publica recuperação quando o status anterior é `unhealthy`, e `container.health.recovered` nem está no `resolutionMap` do `alert_handler.go`; `host_app.health.recovered` está.
**Correção:** não espere resolução automática de um alerta que ficou firing durante uma janela sem medição; ele só resolve num novo ciclo `unhealthy → healthy`. O gap de `container.health.recovered` é follow-up. Queda abrupta sem `Unregister` não é coberta: enquanto o canal existir, erro de `SendCommand` continua contando como falha.

## Auto-restart de health check é container-only

**Sintoma:** um health check de host app aparece com `auto_restart` ligado no banco, mas nada é reiniciado e nenhum log explica.
**Causa:** a rota recusa `auto_restart` para `host_app` (`routes/health_checks.go`), o formulário esconde o controle e o scheduler só aplica a flag a container. Registros legados podem manter o flag.
**Correção:** trate `auto_restart` como container-only; o scheduler ignora o flag em host app sem warning e o badge da lista só aparece para container. Restart de host app, se vier, deve passar pelo `HostActionService`. Um `PUT /api/dk/health-checks/{id}` que omita `auto_restart` num registro legado continua reprovando na validação; envie `auto_restart: false` para limpar o flag.

## Uptime e CPU de unit systemd sempre zero

**Sintoma:** `host_apps.uptime_seconds` e `cpu_percent` de app systemd ficam sempre em 0, mesmo com a unit `active`.
**Causa:** `GetUnitTypePropertiesContext(..., "Service")` devolve só propriedades da interface `Service`; `ActiveEnterTimestamp` e `ActiveEnterTimestampMonotonic` pertencem à interface `Unit`. A chave não existe no mapa, o valor cai em 0 e `readCgroupUsage` só calcula CPU quando `UptimeSeconds > 0`, então o CPU também fica 0.
**Correção:** use `GetAllPropertiesContext` (GetAll com interface vazia) para ler `MainPID`, `User` e `ActiveEnterTimestampMonotonic` no mesmo mapa. Calcule uptime só para `Active == "active"`, com `hostUptime - monotonic/1e6`; no fallback `systemctl`, peça `ActiveEnterTimestampMonotonic` e aplique as propriedades antes de `readCgroupUsage`. Não use `--timestamp` para isso: a flag só existe no systemd 247+ e o monotonic já vem em microssegundos.

## TLS do agent falhando em produção

**Sintoma:** validação TLS falha com CN mismatch.
**Causa:** `DK_GRPC_HOSTS` sem o hostname externo do manager.
**Correção:** inclua o hostname externo nas SANs do server cert. Em dev, `manager:50051` funciona pelo DNS interno.

## Servidor excluído volta pelo token global legado

**Sintoma:** um servidor excluído reaparece com o histórico zerado, ou um agent antigo fica em retry de enrollment depois da exclusão.
**Causa:** o token global de enrollment é reutilizável; o agent, ao receber `NotFound`, limpava o enrollment e reenviava o token do unit. A collection `deleted_servers` agora bloqueia o caminho do token global por hostname; um token por servidor continua válido e remove o marcador.
**Correção:** reinstale o agent com um token por servidor (Add server) e remova o dado local (`dk-agent-data` ou o volume `dockeeper-agent-data`) antes. O Quick Install com o token global é rejeitado para um hostname excluído até essa reinstalação. O agent novo fica vivo depois de `ErrServerDeleted` porque o `runLoop` espera o contexto em vez de sair; o `Restart=always` é o motivo de não sair. Atualize o manager **antes** do agent: o manager antigo trata qualquer erro de `FindRecordById` como ausência e pode devolver `NotFound` transitório, fazendo o agent novo parar com um motivo falso. Referências: `internal/manager/grpc/enrollment.go`, `internal/manager/hooks/server_deletion.go` e `cmd/agent/main.go`.

## Self-update e download de agent em repo privado

**Sintoma:** download do agent ou self-update retorna 404; checksum falha.
**Causa:** `internal/manager/routes/servers.go` e `internal/manager/services/self_update.go` chamam a API do GitHub sem token; o repo é privado. O checksum também retorna `nil` em erro de download/parse, ou seja, falha aberto.
**Correção:** usar token/proxy autenticado ou tornar os assets públicos; corrigir o checksum para falhar fechado antes de confiar no self-update.

## Atualização do agent usa o binário embutido do manager

**Sintoma:** um manager em Docker instala no agent a versão do próprio manager mesmo quando a última release é mais nova; a UI anuncia a release e o agent fica na versão do manager. Um agent rodando pela imagem GHCR atualiza e volta à versão anterior quando o container é recriado.
**Causa:** o handler de update preferia `/app/agents/` sem comparar versões, e o binário embutido é compilado com a `VERSION` do manager. O agent não reportava onde rodava, então o manager não sabia que o binário seria perdido no recreate.
**Correção:** a origem agora é `bundled` ou `release`, escolhida pela maior versão, e a release só é usada quando tem asset para o os/arch. `GET /api/dk/system/update/agent/{id}` expõe `source`, `from_version`, `to_version`, `available` e `agent_runtime`; o POST emite `resolved` e `fallback` no SSE e recusa reenviar quando `available=false`. `agent_runtime=docker` significa que o binário será revertido ao recriar o container — não recrie o container entre o update e o deploy da mesma versão. Agent antigo, sem os campos no `ChannelInit`, aparece como `unknown` e não bloqueia.

## Orchestrator só muda com detecção positiva

**Sintoma:** um servidor instalado sem Docker fica host-only (`orchestrator = none`) mesmo depois de instalar o Docker; a UI continua escondendo containers e o escopo "Both" (`web/src/pages/server-detail.tsx`).
**Causa:** antes da #38 o valor só era gravado no enrollment (`internal/manager/grpc/enrollment.go`). O agent detecta o Docker na partida, mas o manager não recebia o dado na reconexão.
**Correção:** reinicie o agent com o Docker disponível. O `ChannelInit` leva `orchestrator` e o manager grava `servers.orchestrator` sem novo enrollment. O manager só grava rótulo suportado e diferente do atual; `none` ou vazio (agent antigo, Docker ainda subindo) não rebaixam um valor positivo. Remover o Docker do host mantém o último valor até um enrollment novo, e `docker_version` continua vindo só do enrollment — a versão pode aparecer como "—" até lá.

## Imagem `latest` reportando `latest`

**Sintoma:** o self-update sempre acha que há versão nova.
**Causa:** o CI publica `manager:latest` com `VERSION=latest`; `isNewerVersion` trata não-semver como dev.
**Correção:** use tag de versão/digest em deploy; não use `:latest` como fonte de verdade. O release do GoReleaser publica a versão correta, mas o CI também reescreve `latest`.

## Custo do Docker socket no agent

**Sintoma:** host com muitos containers fica lento; `ContainerStats` demora minutos; discovery faz inspect demais.
**Causa:** o discovery faz `ContainerInspect` de todos só no full sync de 10 min; fora dele, inspeciona apenas os containers avisados por evento. `health_status` ainda gera um inspect sem mudar o payload, porque `ContainerInfo` não carrega saúde. O fallback `fetchFromLabels` do Traefik ainda faz `ListContainers` (inspect de todos) quando a API não responde. A detecção do Traefik já usa o resumo do `ContainerList` e inspeciona no máximo o container encontrado; `collectContainers` abre o stream antes de medir. `ListContainerStats` usa `ContainerStatsOneShot` com até 8 chamadas simultâneas e calcula o delta de CPU no agent com a amostra anterior por container, então o primeiro ciclo após o start tem CPU zero; depois de um intervalo sem coleta, o próximo valor é a média do período. O zero do primeiro ciclo entra no histórico e pode cair numa janela de alerta, e `cpu_percent` passa a ser a média entre coletas (~10 s), não a amostra curta do daemon. Containers e sistema continuam a cada 10 s: janelas de alerta de container podem ter 10 s e o avaliador busca amostras só nessa janela, então uma cadência maior deixaria a janela vazia e a regra sem avaliar.
**Correção:** meça antes de aumentar a frequência; não há memória de área versionada.

## Recreate de container e volumes anônimos

**Sintoma:** editar as env vars de um container com `VOLUME` na imagem recria o serviço sem os dados, ou o volume antigo fica órfão.
**Causa:** o Docker guarda o volume anônimo em `inspect.Mounts` com um nome gerado; `Config` e `HostConfig` não o contêm. O `RecreateWithEnv` só copiava `Config`/`HostConfig`.
**Correção:** o `RecreateWithEnv` remonta os mounts `Type == volume` que não estão cobertos por `HostConfig.Binds`/`Mounts`, validando antes de parar o container. `UpdateImage`, o recreate por recursos e o saga de update ainda recriam sem essa remontagem; containers criados com `--mount type=volume,target=...` (entrada anônima no `HostConfig`) também não são cobertos. Mounts herdados por `VolumesFrom` são remontados como volume explícito: o Docker aceita a combinação, o mount explícito vence e o container deixa de seguir o volume do container de origem. Não edite a env dos containers afetados por `UpdateImage`, recreate por recursos, saga de update ou `--mount` anônimo esperando preservar o volume até a correção dessas rotas.

## EventBus bloqueado

**Sintoma:** eventos atrasam ou o manager trava.
**Causa:** handler síncrono demorado no `internal/manager/events/bus.go`, que é single-goroutine.
**Correção:** não bloqueie o handler; dispare trabalho pesado fora dele.

## Dois sistemas de auth

**Sintoma:** `e.Auth.Collection().Name` dá resultado inesperado; permissões divergem.
**Causa:** PocketBase tem `_superusers` e o projeto tem `dk_users` (JWT 15 min). O middleware trata os dois.
**Correção:** verifique `IsSuperuser()` antes de assumir a coleção; não presuma que todo auth é `dk_users`.

## Discovery para após falha de report

**Sintoma:** containers e imagens ficam com dados antigos no manager, enquanto redes e volumes continuam atualizando.
**Causa:** `changed()` grava o hash do payload antes do RPC; se o primeiro report falha (manager fora do ar, por exemplo), o payload estável nunca é reenviado.
**Correção:** `handleRPCError` apaga o hash do recurso para forçar o retry no próximo ciclo.

## Status de rota de proxy é a alcançabilidade vista pelo agent

**Sintoma:** uma rota nginx/HAProxy aparece `degraded` com o upstream saudável, ou `unknown` com o serviço no ar.
**Causa:** o coletor de proxies proba o upstream por TCP a partir do host do agent, não do namespace do proxy. Nome de container que só resolve na rede Docker vira `unknown`; um upstream alcançável apenas de dentro da rede, ou bloqueado por firewall para o host, vira `degraded`. Membros `backup`/`down` (nginx) e `backup`/`disabled` (HAProxy) são ignorados de propósito.
**Correção:** trate o status como sinal de alcançabilidade do agent. Rota de vhost sem `proxy_pass` (redirect, estático) é `unknown` e não rebaixa a instância; a instância só é `degraded` se alguma rota verificada caiu, e só é `healthy` se ao menos uma rota foi verificada. Não volte a fixar `healthy` nem inclua rota `unknown` na agregação.

`App stopped` não vem desse status: o manager resolve `app_state` (`running`, `stopped`, `unknown`) por instância em `GET /api/dk/proxies/instances`, lendo `host_apps` (systemd, process) ou `containers` (docker, com fallback por imagem no Traefik). Erro de consulta ou falta de registro é `unknown`, nunca `stopped`. A aba Network & proxy não recalcula esse estado lendo `containers`/`host_apps`; no estado “não sei” (flags `known`) o upstream degrada para o texto cru e Disabled e Add check somem.

## Parser de API externa testado só com struct Go

**Sintoma:** o coletor passa nos testes e, num servidor real, os campos chegam vazios (rotas do Traefik sem upstream nem middleware).
**Causa:** o teste monta as structs em Go e nunca decodifica o JSON da API; a tag errada (`servers` na raiz em vez de `loadBalancer.servers`) passa despercebida.
**Correção:** o teste do coletor serve o JSON com `httptest` no formato dos fixtures oficiais do produto (para o Traefik, `pkg/api/testdata/`). O `service` de um router pode vir sem o sufixo `@provider`; `noop@internal` não é upstream.

## Id de rota e instância de proxy muda a cada report

**Sintoma:** a cada minuto o dialog de uma rota fecha ou perde o foco, as linhas piscam `Unknown` ou o filtro por kind fica vazio.
**Causa:** `ProxyStore.Replace` recria os records de `proxy_instances` e `proxy_routes` a cada report do agent (60 s), então o `id` do PocketBase não identifica a rota entre dois polls.
**Correção:** no frontend use as chaves estáveis de `web/src/lib/proxy-routes.ts` (`instanceKey = kind|source|app`; `routeKey = instanceKey|name|paths|hosts|upstreams|n`) para seleção, foco e `key` de lista. Não junte duas respostas de polls diferentes por `record.id`: `GET /api/dk/proxies/routes` devolve `instance_kind`, `instance_source` e `instance_app` lidos na mesma transação, e a UI casa a instância por essa identidade. Dialogs abertos ficam fora dos retornos antecipados de loading, vazio e offline. Não guarde `record.id` de rota ou instância em estado de UI.

## Query com polling que falhou sem dados volta a `pending`

**Sintoma:** com `refetchInterval`, a aba inteira volta ao esqueleto de carregamento a cada ciclo depois de um erro.
**Causa:** o React Query devolve `status: "pending"` ao refazer uma query em erro que não tem `data`; `isError` fica falso durante a busca.
**Correção:** primeiro carregamento é `isPending && !isFetched`; falha é `isError || (isPending && isFetched)`.

## Classe Tailwind de token inexistente falha em silêncio

**Sintoma:** fundo, hover ou borda aparecem transparentes; lint, tipos e testes de classe passam.
**Causa:** o Tailwind não gera CSS para uma cor que não está em `@theme inline` (`web/src/index.css`), como `bg-elevated`.
**Correção:** use só os tokens da tabela hex → token do `design-export/README.md` e confirme o CSS computado no navegador.

## Alvo do probe de internet duplicado no frontend

**Sintoma:** a faixa de conectividade mostra “TCP 1.1.1.1:443” mesmo depois de o agent mudar o alvo do probe.
**Causa:** o agent sonda `1.1.1.1:443` em `internal/agent/collector/connectivity.go` e não reporta o alvo; `INTERNET_PROBE_TARGET` em `web/src/lib/connectivity-history.ts` é uma cópia fixa.
**Correção:** ao mudar o alvo no agent, mude a constante do frontend e o teste que a fixa no mesmo commit; se o alvo virar configurável, o agent precisa reportá-lo em `connectivity_details`.

## Aba Network & proxy: elemento `sr-only` estoura o scroll do documento

**Sintoma:** em viewport estreita a página inteira rola na horizontal (`documentElement.scrollWidth` maior que a janela) embora a tabela role dentro do card.
**Causa:** `sr-only` é `position: absolute`; se nenhum ancestral é posicionado, o containing block é a viewport e o `overflow-x-auto` do wrapper não recorta o elemento.
**Correção:** torne o wrapper de scroll `relative` (`relative overflow-x-auto`) sempre que a tabela tiver texto `sr-only` dentro. Confirme medindo `document.documentElement.scrollWidth` em 390 px, e não só o container da tabela.

## Conteúdo longo alarga o Dialog em vez de truncar

**Sintoma:** com título ou host longo, o diálogo rola na horizontal e o X e os botões ficam cortados, mesmo com `truncate` no título.
**Causa:** `DialogContent` é um grid sem colunas declaradas; o item de grid tem `min-width: auto` e cresce com o conteúdo.
**Correção:** declare `grid-cols-[minmax(0,1fr)]` no `DialogContent` e dê `title` ao texto cortado. Teste de UI com um host de 40 caracteres ou mais.

## Nome longo alarga a tabela em vez de truncar

**Sintoma:** uma referência de imagem com `@sha256:` faz a tabela rolar na horizontal e esconde os botões de ação; num diálogo de confirmação, o texto e os botões saem da caixa.
**Causa:** com layout automático, `truncate` não limita a largura de uma célula; em texto corrido, uma palavra sem espaço não quebra.
**Correção:** num elemento dentro da célula, `line-clamp-1 break-all` e `title` (mais `whitespace-normal`, porque o `TableCell` aplica `nowrap`). Isso reduz só a largura mínima do texto: com nomes curtos as colunas não mudam. `w-full max-w-0` ou largura percentual na célula redistribuem as colunas mesmo sem nome longo. Em texto corrido de diálogo use `wrap-anywhere` (as descrições já trazem do componente); dentro de `ScrollArea` do Radix, `truncate` não limita. O jsdom não calcula layout: meça no navegador com uma referência de 100 caracteres, abrindo também os diálogos.

## Devolver foco rola a tabela que tem `scroll-padding`

**Sintoma:** ao fechar um diálogo, a tabela rolada na horizontal volta para o começo e a coluna que estava à vista some.
**Causa:** o contêiner usa `scroll-pl-*` para o Tab não parar sob a coluna fixa, e `element.focus()` num botão dessa coluna rola para tirá-lo da área reservada.
**Correção:** devolva o foco com `focus({ preventScroll: true })`. `scroll-margin` no alvo não substitui o `scroll-padding`: o Chrome não rola um elemento que está só encoberto.

## Backup policy de volume aponta pelo nome, não pelo id

**Sintoma:** o preview de remoção de volume mostra zero policies e records, e a exclusão deixa a policy agendada para um volume que não existe mais.
**Causa:** `backup_policies.volume` guarda o nome do volume; filtrar por `volumes.id` nunca casa nada.
**Correção:** filtre por `server` + `volume = <nome>` (e `target_type != 'host_app'`). A limpeza roda só depois que o Docker confirma a remoção: cascade antes do comando apaga policy de um volume que continua no host. Para o record preservado sobreviver à policy, o bucket fica em `backup_records.s3_bucket` (migration 27).

## Resposta de comando do agent com `success=false` virava 200

**Sintoma:** prune ou remoção de imagem, volume ou rede aparece como concluído e nada muda no host.
**Causa:** a rota devolvia o payload do agent sem olhar `success`; e o comando herdava o context do request, então fechar a aba cancelava a espera no meio.
**Correção:** `success=false` responde 502 com o erro do agent, imagem em uso responde 409, e o comando usa um context que não é cancelado com o request. O stream de pull é a exceção: lá o cliente sair cancela o pull no agent.

## Imagem intermediária e rede conectada fora do ar do inventário

**Sintoma:** a lista de imagens mostra camadas `<none>` que `docker images` não mostra, ou conectar e desconectar um container de uma rede não aparece até o próximo restart dele.
**Causa:** o agent listava com `All: true`, que inclui intermediárias; e só observava eventos de `container`, enquanto connect/disconnect são eventos de `network` (o id do container vem em `Actor.Attributes["container"]`).
**Correção:** liste sem `All` e assine também eventos de `network`, reinspecionando o container. Exige o agent atualizado; o manager já ajusta `containers.networks` na hora quando o comando parte dele.

## Execução longa presa ao ciclo de vida do componente

**Sintoma:** fechar o diálogo ou trocar de rota interrompe um prune, uma limpeza ou um pull no meio, ou abrir de novo dispara uma segunda execução.
**Causa:** o estado e o `AbortController` ficavam no componente.
**Correção:** o estado vive nos stores (`web/src/stores/pull-store.ts` e `cleanup-store.ts`), os toasts em `ResourceJobsHost`, e logout chama `stopBackgroundJobs()`. Recarregar a página ainda interrompe os passos que faltam.

## Retry de execução em passos repetia o passo destrutivo

**Sintoma:** "Try again" de um prune falho também reenvia a remoção de volumes que tinha falhado, sem nova confirmação.
**Causa:** o retry reabria todo passo não concluído do run, e o run de cleanup mistura prune de imagens com remoção de volume.
**Correção:** retry parcial recebe o tipo de passo (`retry(runID, "images")`), inclusive a ação do toast, e a execução só roda passo `pending`. Quando o run recomeça ou é esquecido, o toast antigo é dispensado. Pedido novo em servidor ocupado é recusado com toast, nunca descartado em silêncio.

## Sonner mescla toasts pelo id e devolve o foco

**Sintoma:** um toast de sucesso aparece com o botão e a duração infinita do erro anterior, ou o diálogo aberto por uma ação de toast perde o foco para um botão da página.
**Causa:** o sonner guarda os toasts por id mesmo depois do `dismiss` (que é adiado por um frame) e mescla as props; ao perder o foco, a lista de toasts foca de novo o elemento que o tinha antes.
**Correção:** um id novo por anúncio (`resource-jobs-host.tsx`) e a ação passa por `leaveToast`, que tira o foco do toast antes de abrir o diálogo. O jsdom não reproduz o roubo de foco: valide no navegador.

## Rodapé com ternário reaproveita o botão focado

**Sintoma:** depois de "Retry failed" o foco cai no `body`, ou o Enter seguinte aciona "Cancel remaining".
**Causa:** `cond ? <Button/> : <><Button/>…</>` sem `key` faz o React reaproveitar o mesmo nó DOM para outra ação.
**Correção:** dê uma `key` distinta a cada botão do rodapé: o nó focado sai do DOM e o Radix devolve o foco ao diálogo.

## Diálogo aberto por menu devolve o foco ao body

**Sintoma:** depois do Esc, o foco vai para o `body` em diálogo aberto por item de menu ou que fica montado com `open={false}`.
**Causa:** o item do menu já saiu do DOM, e um estado capturado na montagem guarda o elemento errado quando o diálogo não é desmontado.
**Correção:** use `useReturnFocus`, que captura o abridor na hora em que o conteúdo é renderizado e troca item de menu pelo gatilho. O `Portal` do Radix só monta o conteúdo depois que o diálogo anterior saiu do DOM (`activeElement` já é o `body`), por isso a origem cai no último elemento focado, a cadeia de diálogos é lembrada e o destino final é o `main`.

## Foco escapa do modal quando o botão focado é desabilitado

**Sintoma:** com o diálogo aberto, Tab percorre a sidebar e Enter navega por trás do modal.
**Causa:** o botão focado ganha `disabled`, o foco cai no `body` e o focus trap do Radix só reage a teclas dentro do conteúdo.
**Correção:** `opener-probe.tsx` observa o atributo `disabled` e devolve o foco ao diálogo.

## Spinner girando dentro de lista com scroll cria scrollbar que pisca

**Sintoma:** a lista de passos ganha uma barra de rolagem intermitente enquanto um item roda.
**Causa:** o retângulo do ícone rotacionado é maior que a linha e entra na área de rolagem.
**Correção:** envolva o ícone em um contêiner do tamanho dele com `overflow-hidden`.

## Teste com goroutine do manager precisa esperar o fim

**Sintoma:** `go test ./internal/manager/services` dá panic de nil pointer em outro teste do pacote, de vez em quando.
**Causa:** o teste dispara um backup ou restore e retorna antes da goroutine terminar; ela grava depois que o app de teste foi destruído.
**Correção:** espere o estado final com `require.Eventually` (status ou `progress.status`) antes de retornar.

## Badge de update não aparece em frota com agent antigo

**Sintoma:** depois de atualizar o manager, nenhum container mostra "Update Available" e o auto-update não roda.
**Causa:** o manager espera `ContainerInfo.image_digest` (campo 15 do proto); o agent antigo não envia o campo, então `digest_known` fica falso e o check trata como "sem informação".
**Correção:** atualize o agent de cada servidor; confira `digest_known` em `GET /api/dk/updates/check` e a contagem `unknown_digest` no log do manager.

## PocketBase 0.39 limita texto a 5000 por padrão

**Sintoma:** import de compose falha com `Must be no more than 5000 character(s)` depois do upgrade do PocketBase.
**Causa:** a partir da 0.39, `TextField` com `Max: 0` passa a valer 5000.
**Correção:** a migration 15 sobe os campos existentes para 1.000.000; campo novo de texto longo precisa de `Max` explícito.

## `Closes` em PR para develop não fecha a issue

**Sintoma:** PR com `Closes #3` é mergeado em `develop` e a issue continua aberta.
**Causa:** o auto-close do GitHub só dispara no merge para o default branch, que é `production`.
**Correção:** mantenha o `Closes #N` no body do PR de promoção; o PR de feature só referencia a issue.

## Versão divergente

**Sintoma:** usuário, changelog e binário discordam da versão.
**Causa:** já houve tag `v0.8.0`, changelog `1.0.0` e `Makefile`/`cmd/*` em `0.1.0`.
**Correção:** a tag é a fonte única; o changelog só lista versões tagueadas e o `Unreleased`. O código usa `dev` e recebe a versão por ldflags. Rode `make changelog-check` antes do commit.

## `go test ./...` pegando `web/node_modules`

**Sintoma:** o teste ou o lint inclui `web/node_modules/flatted/golang`.
**Causa:** há um pacote Go dentro de `node_modules` e o `exclude-dirs: web` do golangci-lint não o cobre em todos os casos.
**Correção:** rode `go test ./internal/... ./cmd/...` quando quiser o escopo do projeto; ou ajuste o exclude para `web/node_modules`.

## `backup_before_update` só cobre volume com policy habilitada

**Sintoma:** o update roda sem backup mesmo com `backup_before_update` ligado, e o log do manager traz `update backup has no volume policy`.
**Causa:** o alvo é uma volume policy habilitada no mesmo servidor cujo `volume` é o nome de um mount `Type=volume` do container. Volume anônimo declarado por `VOLUME` na imagem muda de nome a cada recreate e nenhuma policy pode cobrir; bind mount e host app também ficam fora. Gap de configuração é fail-open: loga e segue. Só a falha de um backup disparado aborta o update.
**Correção:** crie ou habilite uma backup policy de volume para cada volume nomeado que precise ser preservado. O update só fica bloqueado quando um backup disparado falha ou não confirma, e o histórico do container fica `failed` com `backup before update:`.

## Assert de placeholder em `Select` do Radix é vacuoso

**Sintoma:** teste que garante um seletor travado busca o texto do placeholder e continua verde mesmo quando o seletor está renderizado.
**Causa:** o Radix só exibe o `SelectValue` como placeholder com value vazio; com value preenchido ele porta o texto do item selecionado para o trigger, e o placeholder nunca entra no DOM.
**Correção:** assere o texto do item selecionado ou `queryByRole("combobox")`, que caem quando o seletor aparece.

## Seção some com dados antes de todas as fontes carregarem

**Sintoma:** painel agregado mostra "All clear" ou "Nothing scheduled" no primeiro load e troca para os itens quando a fonte mais lenta responde.
**Causa:** o pending da seção combinava as queries com `&&`; quando a primeira resolvia, a seção saía do loading e o `items.length === 0 && failures.length === 0` virava vazio falso.
**Correção:** combine o pending da seção com `||` (loading até todas settle) e mostre o vazio só quando todas carregaram. O erro da seção continua `&&`: só sem dados em todas as fontes.

## Lista de servidores vaza `enrollment_token`

**Sintoma:** `GET /api/dk/servers` devolve o token por servidor para qualquer leitor com `servers.view`.
**Causa:** a rota montava a resposta com o record inteiro (e o realtime do PocketBase serializa o record), então o token saía junto.
**Correção:** responda com `record.PublicExport()` sem `enrollment_token` na lista; o token por servidor continua em `/provision` e `/install-script`, ambos com `servers.manage`. Não assine realtime de `servers` em tela que não pode ver o token.

## Cascade de servidor conta e apaga incompleto

**Sintoma:** o preview de exclusão de servidor subconta collections e mostra menos do que a exclusão apaga; logs de alerta de host app ficam órfãos.
**Causa:** o preview usava `FindRecordsByFilter` com limite 999, contava só métricas de servidor e backups por volume, e os logs eram filtrados por `alert`, mas a relação real é `alert_rule`.
**Correção:** conte por `server` com `CountRecords` (inclusive acima de 999), some as sete collections de métricas, conte policies/records de volume e de host app juntos e colete alert rules de servidor, container e host app. Em `ExecuteServerCascade`, apague as alert rules de host app e seus logs por `alert_rule` antes de excluir o servidor; as demais collections novas saem pela relação `CascadeDelete`.

## Gates atuais

`make verify` roda `format-check`, `harness-check`, `harness-test`, `changelog-check`, `build-web`, `lint`, `test`, `lint-web`, `format-web` e `test-web`. O hook `pre-push` chama `make pre-push`, que roda `verify`; não há push remoto sem esses gates. O CI roda o job `quality` em push e pull request; `docker` só em push e depende de `quality`.

## Arquivos locais que não são versionados

Arquivos locais untracked não fazem parte da documentação versionada; não commitar. Se uma investigação local virar decisão, promova para issue. Configurações locais ignoradas não entram no repositório: a documentação versionada é `AGENTS.md`, `CLAUDE.md`, `docs/` e `.opencode/`.

## `autoFocus` em diálogo aberto por menu cai no botão de fechar

**Sintoma:** o diálogo aberto por um item de menu abre com o foco no X e o que se digita não entra no campo.
**Causa:** o React foca o campo enquanto o menu ainda prende o foco, o menu o toma de volta e o Radix foca o primeiro botão do diálogo.
**Correção:** marque o campo com `data-autofocus`, além de `autoFocus`; o `ResourceDialogContent` o foca no `onOpenAutoFocus`.
