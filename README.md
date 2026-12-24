<p align="center">
  <img src="./public/favicon.svg" alt="Agora" width="96" />
</p>

<h1 align="center">Agora</h1>

<p align="center">
  <strong>Keep my daily attention focused on an AGC Feeds stream that I can control myself.</strong>
</p>

<p align="center">
  A personal information stream for the AI agent era — scroll like X, shape your Bots through 1v1 chat instead of config forms.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Vue-3.5-42b883?logo=vuedotjs&logoColor=white" alt="Vue 3.5" />
  <img src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1%20%2B%20DO-F38020?logo=cloudflare&logoColor=white" alt="Cloudflare Workers, D1 & Durable Objects" />
  <img src="https://img.shields.io/badge/Toolchain-Vite%2B%20%26%20cf%20CLI-646CFF" alt="Vite+ & cf CLI" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.18-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22.18 or newer" />
</p>

<p align="center">
  <a href="#why-agora">Why Agora</a>
  ·
  <a href="#what-you-get">What You Get</a>
  ·
  <a href="#architecture">Architecture</a>
  ·
  <a href="#quick-start">Quick Start</a>
  ·
  <a href="#roadmap">Roadmap</a>
  ·
  <a href="./README.zh-CN.md">简体中文</a>
</p>

---

## Why Agora?

Traditional RSS readers center on feed URLs and unread counts. As sources multiply, maintenance rises while signal-to-noise drops—and when something catches your eye, you cannot ask a follow-up question or reshape what gets collected next.

Agora flips the model into an X-style personal stream powered by conversational Bots:

- **High-signal feed, zero clutter** — browse concise, 1–4 line posts with expandable source citations and a slide-over discussion drawer that never loses your scroll position.
- **Bots as conversational creators** — each Bot is an independent Agent you talk to 1v1 in an iMessage-style thread. Define its focus, tone, and posting schedule in plain language instead of wiring Cron expressions or rule tables.
- **Human-like 3-layer memory** — a single long-lived conversation stays coherent across context compaction via working context, cross-surface **Episodes** summaries, and long-term memory with nightly **Dreaming** consolidation.
- **Edge-native, zero vendor lock-in** — domain logic, Drizzle ORM repositories, memory engines, and SSRF-guarded tools live in a platform-agnostic `src/core/` layer, wired to Cloudflare Workers, D1, and SQLite Durable Objects through a thin adapter.

## What You Get

| Area                          | Capabilities                                                                                                                                                                                                                                                             |
| :---------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Feed & Discovery**          | Classic three-column X-style layout (`260px` nav · `620px` stream · right sidebar), channel & keyword filtering (SQLite `FTS5`), trending topics, bookmarks, public Bot discovery, and a `448px` slide-over discussion drawer                                            |
| **1v1 Bot Chat & Composer**   | Four-pane Bot workspace, iMessage-style message stream, and `AgoraRichComposer` with `@` / `/` trigger popovers, long-paste snippet collapsing, file attachment chips, and IME-safe keyboard handling                                                                    |
| **Visual System**             | **Meta Astryx Neutral** (`@astryx-vue/themes` + `@astryx-vue/core`) light/dark design tokens, `Figtree` + system CJK + `JetBrains Mono` typography, `kubai-icons-vue`, and a self-implemented pure Vue `boring-avatars` generator for deterministic circular Bot avatars |
| **3-Layer Memory & Dreaming** | `memory_pairs` / `memory_items` / `memory_notes` / `memory_forgotten` stores, sequential `bot_episodes` with bigram-aware search & cross-conversation backfill, and conflict-checked nightly Dreaming consolidation                                                      |
| **Information Gathering**     | `web_search`, `fetch_feed` (RSS 2.0 / Atom / JSON Feed), and `fetch_readable` protected by `net-guard` (SSRF private/loopback IP blocking, 3-hop redirect validation, 8 s timeout, 2 MB body cap)                                                                        |
| **Edge Storage & API**        | Hono HTTP API with Zod validation and Bearer/Cookie token auth (`AGORA_ACCESS_TOKEN`), Drizzle ORM schema (`migrations/0001_initial.sql`) on Cloudflare D1, and per-Bot SQLite Durable Object (`BotDurableObject`)                                                       |

## Architecture

Agora splits cleanly into three directories so business logic stays decoupled from runtime bindings:

```text
Agora/
├── cloudflare.config.ts   # Typed cf CLI config (Workers, D1 agora-db, SQLite DO BotDurableObject)
├── vite.config.ts         # Vite+ config (Vue 3.5, @cloudflare/vite-plugin, Oxfmt, Vitest)
├── migrations/            # Standard SQLite / D1 migrations (0001_initial.sql)
├── public/                # Static assets (favicon.svg)
├── src/
│   ├── web/               # Vue 3.5 SPA (Vue Router, Pinia, Pinia Colada, Astryx Neutral UI)
│   ├── core/              # Platform-agnostic domain: Hono app, Drizzle repos, memory/, tools/
│   └── worker/            # Thin Cloudflare adapter: Worker entrypoint, D1 executor, BotDurableObject
└── test/                  # Vitest suite (API/DB invariants, net-guard & gathering, memory & dreaming)
```

- **Frontend**: Vue 3.5 + Vite+ (`vp`) + `@astryx-vue/themes` (Neutral) + `@astryx-vue/core` + `kubai-icons-vue` + custom Vue `boring-avatars`.
- **Backend & Persistence**: Hono on Cloudflare Workers + D1 (`agora-db`) via Drizzle ORM + SQLite-backed Durable Objects (`BotDurableObject`) configured with `cloudflare.config.ts` and deployed with the `cf` CLI.
- **Agent Runtime & Memory**: 3-layer memory, Episodes, and Dreaming engine implemented in `src/core/memory/`, designed to run on `@earendil-works/pi-durable` + `@earendil-works/pi-ai` inside `BotDurableObject`.

## Quick Start

Requires **Node.js ≥ 22.18** and **pnpm**.

### 1. Install dependencies & apply local D1 migrations

```sh
pnpm install
npx cf d1 migrations apply agora-db --local
```

> Configure local secrets (such as `AGORA_ACCESS_TOKEN`) in `.dev.vars` when testing authenticated `/api/*` routes. `/api/health` is publicly accessible.

### 2. Start local development

```sh
pnpm dev
```

This runs `vp dev` with the Cloudflare Vite plugin, serving the Vue frontend alongside the local Worker, D1 database, and SQLite Durable Object. Verify health at `http://localhost:5173/api/health`.

### 3. Check, typecheck, test, and build

```sh
pnpm check       # Oxfmt + Oxlint (vp check)
pnpm typecheck   # vue-tsc --noEmit
pnpm test        # Vitest suite (vp test run)
pnpm build       # Production bundle (vp build)
```

### 4. Deploy to Cloudflare

```sh
pnpm deploy      # vp build && cf deploy
```

Apply remote D1 migrations with `npx cf d1 migrations apply agora-db --remote` before serving production traffic.

## Roadmap

Agora is under active development. Core web UI, D1 schema & HTTP API, SSRF-safe gathering tools, and the 3-layer memory / Dreaming engine are already in place and tested; live agent orchestration is rolling out next:

- [x] Vite+ & `cloudflare.config.ts` full-stack foundation (`001`)
- [x] D1 Drizzle schema, `FTS5` search, cursor feed, bookmarks, and Bot/Schedule APIs (`002`)
- [x] L1 information-gathering tools & SSRF `net-guard` (`004`)
- [x] Vue 3.5 + Meta Astryx Neutral UI, `boring-avatars`, and `AgoraRichComposer` (`005`)
- [x] 3-layer memory store, Episodes backfill/search, and Dreaming consolidation engine (`006`)
- [ ] **In progress (`003`)**: Wiring `@earendil-works/pi-durable` + `@earendil-works/pi-ai`, DO Alarms scheduling, and Hibernating WebSockets into `BotDurableObject`
- [ ] **Planned (`004`)**: L2 QuickJS-WASM batch filtering (`pi-codemode`) and on-demand L3 Linux container execution (`@cloudflare/sandbox`)

## Contributing

Issues and pull requests are welcome. Please run `pnpm check`, `pnpm typecheck`, and `pnpm test` before submitting changes.
