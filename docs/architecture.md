# Meshwork — Architecture (C4)

Срез архитектуры на текущий момент (ветка `falkordb`, бэкенд переезжает на
Rust). Не путать с [MISSION.md](../MISSION.md) — там продуктовое видение,
здесь — как оно устроено технически. Диаграммы будут расходиться с кодом
по мере разработки, актуализировать по факту значимых изменений.

## Level 1 — System Context

Кто вообще взаимодействует с системой.

```mermaid
C4Context
    title Meshwork — System Context

    Person(user, "Пользователь", "Участник команды: ставит задачи, работает по графу, смотрит канбан/таблицу")
    Person(lead, "Руководитель / ревьюер", "Верифицирует результат задач перед закрытием")

    System(meshwork, "Meshwork", "Граф задач: зависимости, лог изменений, канбан/таблица/граф-вью поверх одной модели")

    System_Ext(vcs, "GitHub / GitLab", "Источник PR/коммитов для artifact-based верификации задач (план)")

    Rel(user, meshwork, "Создаёт и ведёт задачи, строит граф зависимостей")
    Rel(lead, meshwork, "Подтверждает / отклоняет результат задачи")
    Rel(meshwork, vcs, "Забирает статус PR/коммитов как артефакт для верификации", "HTTPS API (план)")
```

## Level 2 — Containers

Что из чего физически состоит сейчас.

```mermaid
C4Container
    title Meshwork — Containers (as-is)

    Person(user, "Пользователь")
    System_Ext(agent, "AI-агент", "Claude Code и др. MCP-клиенты")

    System_Boundary(meshwork, "Meshwork") {
        Container(frontend, "Webapp", "SvelteKit + Svelte 5, Tailwind, @xyflow/svelte + dagre", "Граф-вью, форма задачи. Канбан/таблица — план")
        Container(backend, "Backend API", "Rust, axum, falkordb", "REST /v0/...: пространства, CRUD графа и задач, connect/disconnect зависимостей; обязательный bearer-токен → актёр (GET /v0/me; без токена 401, кроме MESHWORK_ALLOW_ANONYMOUS=true), CLI meshwork-token выдаёт токены")
        Container(mcp, "MCP Server", "Rust, axum 0.8, rmcp", "Streamable HTTP :8080/mcp, токены актёров (проверка через бэкенд, токен пробрасывается в каждый вызов); инструменты для AI-агентов поверх REST бэкенда (list_ready_tasks, get_task_context, update_task, link_tasks...)")
        ContainerDb(db, "FalkorDB", "Graph DB (Redis protocol :6379, browser UI :3001 на хосте)", "Ноды Space/Graph/Task/Actor/Token, рёбра IN/PART_OF/DEPENDS_ON/ASSIGNED_TO/OF (BLOCKS/AFFECTS — план)")
    }

    Rel(user, frontend, "HTTPS", "браузер")
    Rel(frontend, backend, "REST /v0/...", "JSON over HTTP :8000, Bearer токен актёра со страницы /me")
    Rel(backend, db, "Redis protocol", "falkordb crate (async)")
    Rel(agent, mcp, "MCP over HTTP", "Authorization: Bearer")
    Rel(mcp, backend, "REST /v0/...", "JSON over HTTP :8000, Bearer токен клиента")
```

**Пространства.** Верхний уровень данных — пространство (`(:Space)`), в нём
графы (`(:Graph)-[:IN]->(:Space)`, у графа ровно одно пространство), в графе —
задачи. Пространство — граница арендатора и (в будущем) доступа; это не нода-проект
из MISSION.md, которая живёт внутри графа. Все пространства и графы лежат в одном
FalkorDB-графе; id графа глобально уникален, поэтому пути `/v0/:graph/...` не
содержат пространства. Графы, созданные без пространства, и графы со старых данных
(миграция при старте) попадают в пространство по умолчанию (`id: "default"`).

## Level 2 — Containers (целевое, по MISSION.md)

Куда движемся: те же контейнеры, плюс то, что нужно под прозрачность и
верификацию из [MISSION.md](../MISSION.md).

```mermaid
C4Container
    title Meshwork — Containers (target)

    Person(user, "Пользователь")
    Person(lead, "Ревьюер")

    System_Boundary(meshwork, "Meshwork") {
        Container(frontend, "Webapp", "SvelteKit", "Три проекции одной модели: граф / канбан / таблица")
        Container(backend, "Backend API", "Rust, axum, falkordb", "CRUD графа, вычисление frontier (готовых задач), запись в audit log")
        ContainerDb(db, "FalkorDB", "Graph DB", "Ноды задач/проектов, рёбра BLOCKS/PART_OF/AFFECTS, FieldDefinition (план)")
        ContainerDb(auditlog, "Audit Log store", "FalkorDB (события как ноды) или отдельный append-only store — не решено", "Полная история изменений задач и структуры графа")
        Container(verify, "Verification flow", "часть backend", "Artifact-based верификация: PR/коммит/саммари/аппрув привязаны к задаче перед переводом в done")
    }

    System_Ext(vcs, "GitHub / GitLab", "PR, коммиты, CI-статусы")

    Rel(user, frontend, "HTTPS")
    Rel(lead, frontend, "HTTPS, подтверждает верификацию")
    Rel(frontend, backend, "REST/GraphQL")
    Rel(backend, db, "Redis protocol")
    Rel(backend, auditlog, "запись события на каждое изменение")
    Rel(backend, verify, "проверка условия закрытия задачи")
    Rel(verify, vcs, "статус PR/CI как артефакт")
```

## Открытые архитектурные вопросы

- **Audit log** — *решено для MVP*: события-ноды в той же FalkorDB
  (`(:Event)-[:ON]->(:Task)`), см. [TODO.md](../TODO.md). Если события начнут
  мешать основным обходам графа — вынести в отдельный append-only store,
  синхронизированный по `task_id`. Логи сервисов — отдельно (Loki + Grafana, после MVP).
- **Кастомные поля**: отложено см. [MISSION.md § Открытые вопросы](../MISSION.md).
  Если решится в пользу произвольных полей — вероятно, `FieldDefinition`
  ноды на уровне проекта (см. обсуждение), без отдельной document DB.
