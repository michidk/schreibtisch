# Schreibtisch synchronization implementation plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Implementation is outside the current planning request.

**Goal:** Reliable autosave and concurrent human/AI document editing with the smallest practical self-hosted deployment.

**Architecture:** Plate binds to one Yjs document per document. Hocuspocus synchronizes and owns live server documents; SQLite stores their encoded state. Ordinary project records use server APIs and TanStack Query, while a single server-sent event feed updates application data and chat output.

**Tech stack:** TanStack Start, React, Plate, @platejs/yjs, Yjs 13-compatible packages, Hocuspocus server/provider, y-indexeddb, Drizzle, SQLite, TanStack Query, Vercel AI SDK, Bun tooling/runtime subject to compatibility checks.

**Spec:** [Schreibtisch design](../../../design.md). This document supersedes that spec's custom document-operation synchronization and its replayable document event log. It does not replace the durable agent-run design.

## Global constraints

- Single user; simultaneous human and agent writers are required.
- Single writable application deployment and one persistent SQLite database initially.
- Hodor protects HTTP, SSE, and WebSocket traffic. No separately exposed collaboration port.
- No account model, Redis, Postgres, external sync service, or custom text-merging algorithm.
- Bun for dependency installation, scripts, tests, and a committed bun.lock. Verify the selected Hocuspocus release runs under Bun before committing to its runtime integration.
- The document body has exactly one write path: the live Yjs document. No whole-document JSON autosave endpoint.
- Markdown and JSON are derived representations for export, history, and model context. They do not compete with Yjs as current body state.
- AI jobs are server-owned and independent of browser connections.
- Save acknowledgement means SQLite commit, not WebSocket delivery.
- This is a researched plan, not a claim that the integration has been run.

## Review focus

1. Two clients initialize or reopen the same document: content is never inserted twice.
2. Human typing, IME composition, and agent edits overlap: selection/undo remain usable and stale AI replacement never silently erases fresh text.
3. SQLite fails after a network acknowledgement: UI never displays Saved and recovery remains available locally.
4. A deletion is the only pending change: the save protocol still verifies durability; a Yjs state vector alone is insufficient to identify every deletion change.
5. A browser returns after history restoration or deletion: old local updates cannot resurrect superseded content.

## Research and decision

### Existing solutions examined

- **Plate Yjs integration:** official plugin supports Hocuspocus and IndexedDB providers sharing one Y.Doc. Plate uses the slate-yjs binding and the `content` Y.XmlText root. It requires skipped default initialization and explicit lifecycle management.
- **Hocuspocus:** open-source Yjs backend with authentication hooks, load/store hooks, provider reconnect, and server-side direct connections. It is not tied to Tiptap's document format. Its TiptapTransformer is not appropriate for Plate documents.
- **Hocuspocus SQLite extension:** ready-made binary-state persistence, but brings its own SQLite driver and connection. Its documentation positions it as a quick local-development setup. Use its implementation as a reference, then connect Hocuspocus hooks to our existing database rather than add another native driver and database layer.
- **y-websocket:** a viable lighter transport, but needs more application integration for authenticated access, persistence, lifecycle, and server-local editing. Plate's direct Hocuspocus provider reduces our integration work.
- **TanStack DB:** useful reactive collection and optimistic mutation layer, but is not a rich-text conflict-resolution engine. Query-backed collections still need API writes and refresh/push. It does not eliminate the document transport or save lifecycle.
- **Electric-backed TanStack DB collections:** supported real-time row synchronization, but the documented integration uses Postgres/Electric. It adds infrastructure and does not solve rich-text semantic conflicts. It does not fit the SQLite-first deployment.

### Alternatives

1. **Debounced JSON autosave with revision checks:** smallest for human-only documenting. With several AI writers, requires conflict recovery, operation rebasing, selection reconciliation, and retries. Reject for the live editing requirement.
2. **Plate + Yjs + Hocuspocus:** selected. More library dependencies, substantially less custom synchronization behavior. Browser and agent use the same live document, even when no browser remains connected.
3. **TanStack DB plus a row-sync backend:** useful for a large offline application, unnecessary for this small server-first app. It would still need Yjs or a text editing protocol.

**Recommendation:** Use Yjs/Hocuspocus for the editor body, TanStack Query for ordinary records, and one application SSE feed. Defer TanStack DB until reactive joins or a broader offline app justify it. Installing both Query and DB now would add another lifecycle without removing any required subsystem.

## Ownership and deployment

One application deployment contains the web/API server, Hocuspocus instance, and agent runner. Co-locate them in one process if the TanStack Start production adapter exposes the required Node-compatible HTTP/WebSocket upgrade integration. The first spike must verify that integration and Bun compatibility. If the adapter cannot share upgrades, use one loopback-only collaboration listener routed through the same application front door within the deployment; do not write a WebSocket protocol or expose a second public hostname. Record the chosen adapter and route before broader implementation.

All browser requests use the same origin: regular HTTP for application actions, `/collaboration` for Hocuspocus WebSockets, and `/api/events` for SSE. Hodor sees all three. Check Origin on upgrades and mutating requests and validate the Hodor-injected upstream credential. Direct Hocuspocus connections bypass network authentication only inside the trusted server process and receive explicit document/run context.

Each document has a server-generated identity and a current generation number. Provider document names and IndexedDB keys include both, for example `document:<id>:g<generation>`. Generation changes only during explicit restore or schema migration, not ordinary edits.

## Data ownership

### Body

The live Y.Doc is authoritative while loaded; the persisted Yjs binary reconstructs it after restart. `document_state(document_id, generation, state BLOB, commit_revision, schema_version, saved_at)` stores a full encoded state snapshot. Start with full snapshots at modest intervals, not a custom append-only update journal and compaction service. Measure size and cost in the prototype before adding optimization.

The server creates the initial valid empty Plate document exactly once and persists it before returning a new document. Browser clients never seed their own default content on reconnect. A network failure does not authorize creation of an empty replacement document.

### Other records

Projects, document titles, notes, references, metadata, instructions, messages, and runs remain relational SQLite records. Use narrow APIs, with revision checks for editable text fields and patches for independent metadata keys. Debounce notes/instruction edits separately and preserve unsaved input on conflict. No last-write-wins replacement of an entire metadata object.

TanStack Query reads those resources and performs ordinary optimistic mutations. SSE sends invalidation notifications for changed resources and persisted chat events with IDs. On reconnect, refetch the open document's records and the document list; this makes missed non-chat notifications harmless. Replay chat output from durable event IDs. Do not copy document body updates into this feed.

## Autosave and durability protocol

1. Plate writes locally into Yjs; Hocuspocus sends updates. y-indexeddb preserves document state in the browser independently of the connection.
2. Hocuspocus persists the current binary through a shared `commitDocument()` function after 500 ms idle, with a 2-second maximum delay while typing. These are initial scheduling choices, not a guarantee under database failure or event-loop stalls.
3. The browser tracks a monotonic local change counter for body edits. Once Hocuspocus reports no unacknowledged document updates, debounce a small stateless `flush` request containing a request ID and the captured local counter. Use the actual underlying provider's supported hooks; its standard sync ACK only proves transport delivery.
4. The server handles `flush` by calling `commitDocument()` on the current loaded document, then responds on the same connection with `saved(requestId, commitRevision)`. This is a tiny durability control message carried by Hocuspocus, not a replacement sync protocol. A request never mutates document body state.
5. The client marks that captured counter as durably saved. It displays Saved only if no newer local edit exists, the connection is current, and there is no persistence error. Ignore stale acknowledgements after reconnect, document switch, or generation change.
6. If unsynchronized changes remain, show Saving. If disconnected, show Offline; local changes remain. If persistence fails, show Save failed and keep local recovery. Do not assume closing the page completes a save.

The flush request must follow transport receipt of the captured changes. Verify this against the exact provider version, including coalesced updates and deletion-only edits. Force a document flush before submitting a user message that asks the agent to operate on the current document. Otherwise the agent may read an older server copy. Existing runs can continue through disconnection, but starting a new editing run requires the document's pending changes to synchronize.

`commitDocument()` captures state inside its per-document serialization boundary, synchronously writes it through the shared SQLite connection, and only then acknowledges. Older queued stores must never overwrite a newer captured snapshot. Use WAL, foreign keys, busy timeout, and FULL synchronous durability for acknowledged writes. Debounced Hocuspocus storage and explicit flush call the same function. The custom function must surface failures directly; do not infer success from a Hocuspocus lifecycle wrapper that logs and swallows hook errors.

The server may have received changes that are not committed yet. A process crash can lose these pending changes if the browser recovery copy is also gone. The UI explicitly distinguishes pending from Saved; zero-loss guarantees apply to acknowledged commits, not all keystrokes regardless of device failure.

## AI editing

The worker opens a Hocuspocus direct connection to the document, obtains its live Y.Doc, and binds a headless Plate/Slate-compatible editor to the same `content` root using the supported slate-yjs binding. It must not load a separate JSON document, modify it, and replace the whole shared body.

Tools read named blocks and return their IDs and content fingerprints. A tool edit contains an operation ID and expected target fingerprint. Immediately before applying, locate the current target and compare. If the target changed or disappeared, return a conflict and fresh context to the agent. Editing an unrelated block does not invalidate the target unnecessarily.

Serialize the short validation-and-apply section for each document. Multiple chats may research and generate in parallel. Do not hold the document lock while waiting for a model, fetching a source, or generating an image. Apply completed passage/block edits atomically, rather than streaming every generated token into a paragraph under the author's cursor. The chat can stream tokens while the document updates at passage boundaries.

Yjs merges the transport operations; fingerprints prevent stale semantic rewrites. A human edit that was still offline when an agent edit committed can nevertheless merge awkwardly. Do not promise otherwise. Keep the offline state visible, preserve history, and flag overlapping offline/agent changes for review when detected. Automatic online fingerprints cannot see unpublished offline text.

Track server AI edits under a distinct transaction origin so local Cmd/Ctrl+Z only undoes the human's own typing. Provide a separate Revert AI edit/history action with target checks; do not simply restore a full stale snapshot to undo one passage edit.

Put the tool operation ID and result marker in a reserved shared Y.Map in the same Yjs transaction as its content changes. Persist that encoded state and the run's tool result together in SQLite before reporting tool success. A restart can reconstruct deduplication from the persisted marker. In-memory mutation and SQL commit are not one atomic transaction: if persistence fails, stop further agent edits for that document, report failure, retain dirty state for recovery, and retry persistence without reapplying the operation. Do not claim that throwing from a Yjs transaction rolls it back.

Keep one short-lived headless editor/direct connection per tool mutation, close/detach it reliably, and retain only the server's canonical live document. Do not create a new WebSocket client for each model token. Prototype exact headless binding compatibility before adopting server edit helpers.

## Versions, restore, export, and deletion

History checkpoints store immutable Plate JSON, schema version, timestamp, actor/reason, and commit revision. They are derived recovery/export representations, never a competing autosave path. Create a checkpoint after 30 seconds idle following human edits, at most every five minutes during continuous typing, before/after an agent editing run, and before restore. Skip identical content. Every confirmed AI tool edit also retains enough before/after target content in its tool result to support a bounded revert.

Restore is deliberately a generation switch rather than overwriting old Yjs history. Pause/cancel document mutations, capture current state as a recovery version, create a new Y.Doc from the selected version, atomically persist its state and increment generation, then close old room connections and invalidate document queries. Reject old-generation connections and agent tools. New clients use the new IndexedDB key. Never merge an offline old-generation document into the restored one automatically; offer export/recovery of its unsaved text. Pre-restore chat runs become interrupted and require retry against the new generation.

Archive keeps a document recoverable and read-only; reopening it can be an explicit action. Do not implement irreversible deletion initially. An archived or missing room must not be recreated implicitly by a WebSocket connection. Reject stale agent writes. Local IndexedDB recovery can be removed only when the user explicitly discards it or it has a confirmed durable successor.

For Markdown export, first wait for local pending changes to receive a save acknowledgement, then export a consistent server snapshot using the shared Plate serializer. Export metadata/frontmatter only on explicit request. Offline local Markdown export can be a recovery action clearly identified as a local copy. Images require bundled assets or explicit external URLs.

## Chat lifetime and application events

Chat submission persists a run and returns its ID; the server worker owns generation. SSE is an observer. Closing a pane/browser stops no run. Parallel conversations are independent; messages in a single conversation queue in order. Persist chat events in short batches and replay them by ID; never use the browser's `useChat` request as the sole owner of work.

Project changes insert lightweight outbox notifications in the same transaction as their database writes. One SSE feed carries these invalidations and chat events. On expired cursors send a reset event and refetch canonical records/messages. Initial retention is seven days for streaming events; completed messages and tool results remain durable. Document synchronization retains its own provider lifecycle and is not replayed through SSE.

## Proposed files and interfaces

Paths below are proposed inside the future Schreibtisch application, not existing source files.

- `src/features/editor/schema.ts`: supported node types and serializer configuration shared by browser/server.
- `src/features/editor/collaborative-editor.tsx`: Plate/Yjs setup, provider lifecycle, selection and local undo.
- `src/features/editor/save-state.ts`: local change counters, flush requests, connection-scoped save acknowledgements.
- `src/server/documents/collaboration.ts`: Hocuspocus configuration, authenticated room loading and direct connections.
- `src/server/documents/storage.ts`: SQLite state loading/commit, no provider-specific UI logic.
- `src/server/documents/edits.ts`: headless editor binding, fingerprint validation, operation deduplication.
- `src/server/documents/history.ts`: checkpoints, generation-based restore, export snapshots.
- `src/server/events.ts`: outbox/SSE replay, invalidations, and resets.
- `src/features/projects/queries.ts`: TanStack Query keys, reads/mutations, event-driven invalidation.
- `src/server/agents/runs.ts`: persistent execution and per-conversation scheduling, already required by the app design.
- `tests/sync/`: real provider/editor/SQLite integration tests and browser interaction checks.

Application interfaces, with concrete library types chosen and verified in Task 1:

```ts
type DocumentKey = { documentId: string; generation: number };
type CommitReceipt = { commitRevision: number; savedAt: string };
type EditRequest = {
  operationId: string;
  key: DocumentKey;
  blockId: string;
  expectedFingerprint: string;
  replacement: PlateBlock[];
};
type EditResult =
  | { status: 'applied'; receipt: CommitReceipt }
  | { status: 'conflict'; currentBlocks: PlateBlock[] }
  | {
      status: 'unavailable';
      reason: 'archived' | 'generation-changed' | 'storage-failed';
    };
```

`PlateBlock` is the application's validated supported-node union, not an unconstrained object. `commitDocument(key, liveDocument)` returns a receipt only after persistence. `applyAgentEdit(request, runContext)` returns `EditResult`. `restoreVersion(documentId, versionId, expectedGeneration)` creates a new generation and returns its key. `exportMarkdown(key)` reads a consistent committed snapshot.

## Implementation tasks

### Task 1: Prove the library path and deployment shape

**Files:** `tests/sync/compatibility.test.ts`, `src/features/editor/schema.ts`, a small browser editor harness, and a recorded dependency compatibility note.

**Interfaces:** Produces the validated Plate node union, exact root/type binding, pinned compatible packages, and the production upgrade integration decision.

- [ ] Resolve compatible published versions of Plate, @platejs/yjs, @slate-yjs/core, Yjs, Hocuspocus server/provider, and y-indexeddb. Do not assume repository main equals published release.
- [ ] Prove two real Plate clients, a headless server editor, and a real Hocuspocus server converge for paragraph insertion, deletion, formatting, nested lists, and simultaneous edits. No mocked editor binding.
- [ ] Verify Bun runtime support and production HTTP/WebSocket routing behind Hodor. If one-process integration fails, record a concrete supported entrypoint before proceeding. No handwritten transport fallback.
- [ ] Verify Yjs undo, selection retention, ghost suggestions staying outside the shared document, IME composition, and independent initialization without duplicate empty blocks. Run `bun test tests/sync/compatibility.test.ts` and inspect the browser harness.
- [ ] Stop broader implementation if the supported headless binding cannot edit Plate's exact representation; revisit the editor integration rather than using TiptapTransformer or JSON replacement.

### Task 2: Implement autosave, recovery, and honest save status

**Files:** `storage.ts`, `collaboration.ts`, `save-state.ts`, `collaborative-editor.tsx`, SQLite migration, `tests/sync/persistence.test.ts`.

**Interfaces:** Produces `commitDocument(key, liveDocument): CommitReceipt` and the connection-scoped flush/saved control messages.

- [ ] Implement server-only initialization and binary-state persistence through the existing SQLite connection; reject unknown, archived, and stale-generation rooms.
- [ ] Add IndexedDB and explicit provider/editor cleanup. Await local recovery loading before network reconciliation and do not seed browser defaults.
- [ ] Implement 500 ms/2 second persistence scheduling and the flush request/commit acknowledgement. Make retries commit current state and never overwrite it with an older captured snapshot.
- [ ] Test restart after acknowledged saves, deletion-only saves, delayed/failed SQLite commits, ongoing typing during an acknowledgement, offline reload/reconnect, stale messages after document switching, and two clients opening a new document together.
- [ ] Run `bun test tests/sync/persistence.test.ts`; kill and restart the real harness after it reports Saved and compare recovered editor content. Force a storage error and verify the UI never reports Saved.

### Task 3: Add server AI edits through the same document

**Files:** `edits.ts`, durable tool-result migration, `tests/sync/agent-edits.test.ts`.

**Interfaces:** Consumes Task 1 binding and Task 2 commit; produces `applyAgentEdit(request, runContext): Promise<EditResult>`.

- [ ] Implement short per-document mutation serialization and fingerprint-checked edits, distinct transaction origins, operation IDs, and persisted deduplication markers.
- [ ] Test disjoint simultaneous edits, stale replacement rejection, deleted targets, multiple agents, duplicate operations, disk failure after in-memory application, and restart/retry without a duplicate insertion.
- [ ] Verify an agent can edit and persist with zero browsers connected, then reconnect a client and observe the change. Verify local undo preserves remote edits.
- [ ] Run `bun test tests/sync/agent-edits.test.ts` and exercise a real model tool call against the harness after deterministic tests pass.

### Task 4: Add history and generation-safe restore

**Files:** `history.ts`, history migration, export route, `tests/sync/history.test.ts`.

**Interfaces:** Produces `restoreVersion(documentId, versionId, expectedGeneration): Promise<DocumentKey>` and `exportMarkdown(key): Promise<string>`.

- [ ] Add meaningful history checkpoints and per-tool before/after data, with identical-content deduplication and schema-version checks.
- [ ] Implement generation-safe restore with run interruption, room rejection/closure, and old IndexedDB recovery handling. Restore selected content into a new Y.Doc; do not apply an old binary state as an additive update to the current document.
- [ ] Test offline old-client reconnection after restore, an in-flight agent edit during restore, archived rooms, failed restore transaction, and consistent Markdown export after flush. Older history remains available.
- [ ] Run `bun test tests/sync/history.test.ts` and compare exported supported formatting with editor content.

### Task 5: Connect project data and durable chats without another sync engine

**Files:** `events.ts`, `queries.ts`, run observer UI, `tests/sync/project-events.test.ts`.

**Interfaces:** Resource invalidations identify document/project and resource kind; persisted chat events carry run IDs and monotonic cursor IDs.

- [ ] Add transactional outbox notifications, one SSE observer, and Query invalidation/refetch. Preserve pending note/instruction edits across stale responses and return explicit revision conflicts.
- [ ] Keep chat work in the server runner; browser disconnect only closes its observer. Reconnect refetches project resources and resumes chat events from its cursor, with a reset path after retention expires.
- [ ] Test two concurrent conversations, ordered same-conversation turns, notes/metadata conflicts, browser closure during tool work, missed invalidations, expired event cursors, and request scoping when switching documents.
- [ ] Run `bun test tests/sync/project-events.test.ts`, type checks and production build. Verify authenticated and unauthenticated HTTP/SSE/WebSocket requests through Hodor and run managed-preview doctor before sharing the URL.

## Deliberately excluded

TanStack DB, a row replication service, a custom text operation format, Redis, per-token editor writes, collaboration cursors, IndexedDB copies of the entire app, and horizontal scaling. Offline protection initially covers document text; offline research/chat requests and relational mutations are not queued automatically. No custom Yjs update compactor until measured data warrants one.

## Source references

- Plate collaboration guide: https://github.com/udecode/plate/blob/main/content/docs/(plugins)/(collaboration)/yjs.mdx
- Plate package compatibility: https://github.com/udecode/plate/blob/main/packages/yjs/package.json
- Plate binding/root: https://github.com/udecode/plate/blob/main/packages/yjs/src/lib/withPlateYjs.ts
- Hocuspocus: https://github.com/ueberdosis/hocuspocus
- Direct connections: https://github.com/ueberdosis/hocuspocus/blob/main/packages/server/src/DirectConnection.ts
- Persistence and debounce: https://github.com/ueberdosis/hocuspocus/blob/main/packages/server/src/Hocuspocus.ts
- SQLite extension and driver: https://tiptap.dev/docs/hocuspocus/server/extensions/sqlite
- slate-yjs headless binding/flush behavior: https://github.com/BitPhinix/slate-yjs/blob/main/packages/core/src/plugins/withYjs.ts
- Browser recovery: https://github.com/yjs/y-indexeddb
- TanStack DB architecture: https://github.com/TanStack/db/blob/main/docs/overview.md
- Query-backed collections: https://github.com/TanStack/db/blob/main/docs/collections/query-collection.md
- Electric's Postgres integration: https://github.com/TanStack/db/blob/main/docs/collections/electric-collection.md

Sources inspected 2026-12-02. Repository main and released package behavior may differ; Task 1 verifies actual compatible releases.
