# Schreibtisch implementation ledger

Plan: docs/superpowers/plans/2026-12-02-synchronization.md

- Started new repository on the initial feature branch; no remote exists, so git pull is inapplicable.
- Using executing-plans, TypeScript, TanStack Start architecture, and frontend-design skills.
- Ruling: use route-colocated UI and shared modules per local architecture skill rather than plan's illustrative feature paths.
- Ruling: small Bun dependency/build work fits available 11 GiB; no heavy Rust or container builds. Docker is unavailable. Hodor will be obtained as a released image binary if practical.
- Design: T3-style dark neutral editor; graphite #18191b canvas, #202124 panels, #292b2f borders, #eceef2 text, #9ca1aa muted, #a9b5ed selected/accent. Geist UI, system serif optional prose styling, restrained 5px radii, no marketing copy or seeded messages.
- Pre-flight: schema/binding from Task 1 feeds persistence and edits; one shared Yjs root and exact pinned release are required. Commit receipt is shared by save-state and agent tools. History generation must be checked by room loader and agent tool; application events never carry body updates.
- Task 1 compatibility: real Hocuspocus transport, two Plate clients and a headless editor converge. Published Hocuspocus Server wrapper rejects Bun through crossws; use its supported Hocuspocus core + ws on the application HTTP server. No custom wire protocol.
- Found and fixed integration defect: applying raw withYjs to Plate loses deletion changes. The official BaseYjsPlugin maps Plate's editor transforms correctly; all server bindings now use it. Restart/deletion persistence tests pass.

- User refinement: brand Schreibtisch; directory and package schreibtisch. Use document terminology in UI, TypeScript, routes and database. Add a preserving SQL rename migration. Remove footer/tips and move export/history/archive into the document action menu.
- Authentication ruling: managed VibePod previews provide the shared Hodor boundary. No app-specific preview password. Standalone deployment requires an injected private Hodor upstream header and a loopback listener.

- Validation: 11 tests pass, TypeScript check passes, production SPA build passes. Production server smoke covers static HTML, authenticated API, Hocuspocus WebSocket synchronization, SQLite commit acknowledgement, Markdown export, archive/unarchive/permanent delete. Real configured provider produced a persisted tool call and completion. Browser verification confirmed live AI append and metadata, saved content after restart, ghost suggestions, and the document action menu.
- Final review completed. Fixed all four findings: context buffers persist locally and retain original revisions; project instructions also use revision checks; new documents enter Query cache before selection; flush deadlines include network-drain time and reject on disconnect.
- Ruling: use in-process agent tools initially rather than exposing an external MCP endpoint or arbitrary skills execution. The server worker and editor share the same document-edit service; an MCP adapter can be added later without changing synchronization.
- Limitations: image-generation tool is wired but not provider-tested; exported Markdown retains protected asset URLs rather than bundling images; external platform publishing is deferred. Full IME/offline browser matrix remains unverified. Managed preview uses https://schreibtisch.preview.vibe.lohr.dev/ behind the shared VibePod authentication gate; public loopback checks from this pod may time out.

- Added separate global and project settings pages, project creation/rename and document moves. Model choices persist in SQLite. Shared prompt composition applies global, project, and document writing guidance to all AI workflows. Context tabs fit without their own scrollbar.

- Voice and knowledge: app settings now manage provider URLs, protocols, credentials, and per-task model assignments. Existing provider environment values bootstrap migration; entered keys are stored outside the repo in a mode-0600 server file and bound to the destination URL.
- Added reviewed microphone dictation to article text, side chat, notes, and reference notes. Optional refinement uses nearby text, inherited prose style for article insertion, and document knowledge; failures preserve the original transcript.
- Added the Knowledge sidebar with manual/background summarization and editable special terms. Distillation preserves user definitions and dismissed terms. Writing agents receive bounded summaries and glossary context rather than repeatedly receiving the whole article.
- Verification: 76 automated tests pass, including mocked transcription/refinement and asynchronous structured distillation, credential redaction and destination binding, and manual edits during refresh. TypeScript and production build pass. Microphone permission/device behavior and real speech-provider accuracy have not been tested on a device.
