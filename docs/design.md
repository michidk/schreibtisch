# Schreibtisch design

Status: implemented first version. Application name Schreibtisch; directory and package schreibtisch. See the repository README for current behavior and limitations.

Synchronization update, 2026-12-02: the researched [synchronization plan](superpowers/plans/2026-12-02-synchronization.md) supersedes this document's custom block-operation transport, JSON current-body storage, and document event replay. Use Plate + Yjs + Hocuspocus for document bodies, SQLite binary state for persistence, generation-based restoration, TanStack Query for ordinary project records, and SSE for application invalidations/chat events. TanStack DB is deferred. Fingerprint checks remain for AI semantic edits. Sections below retain the original proposal for context; follow the linked plan where they differ.

## Purpose

A single-user, self-hosted writing app for finishing blog posts while preserving the author's voice. The editor stays central. Research, notes, instructions, metadata, and independent AI conversations remain alongside the document. Markdown export is the first delivery format.

## Decisions from the brief

- Name: Schreibtisch.
- Single user, no account model. Hodor provides the authentication boundary.
- Server-owned documents, versions, conversations, and knowledge. SQLite initially.
- React, Plate, shadcn/ui with Base UI primitives, and the Vercel AI SDK.
- Environment variables configure service credentials and deployment. Global settings manage writing guidance, appearance, and AI model choices.
- A collapsible document list on the left, document in the center, toggleable panes on the right, following T3 Code's editor layout.
- Command/Ctrl+K opens document search and actions throughout the application, including from the editor and sidebars.
- Global and project-specific writing instructions. Each document has its own notes, references, metadata, and chats.
- Multiple chats can run concurrently. Closing a pane or browser does not cancel server work. Completion requests are transient and cancel when their context changes.
- Human and AI edits appear live. No placeholder AI messages, fabricated conversations, sample research, or promotional copy.
- Research and image creation belong in the agent toolset. Multiple platform publishing is a later feature.

## Approaches and recommendation

1. A single TanStack Start application with browser-owned chat requests. Simple to start, but browser disconnects would own the lifetime of generation unless substantial server job handling is added.
2. TanStack Start with a server-owned worker and persisted events in the same deployment. Recommended. The browser observes work; SQLite owns run state. It meets the disconnect requirement without adding a separate queue service.
3. A distributed agent service and collaborative CRDT document server. Useful for future multi-user collaboration, but adds services and synchronization complexity that this single-user application does not currently require.

Choose option 2. Use revision-checked block edits and ordered document events for the initial live editing model. Do not promise arbitrary overlapping character edits will merge automatically. A conflict becomes a visible proposed edit that the assistant can rebase against current text.

## Implementation stack

- Bun for installation, scripts, tests, and runtime, with a committed bun.lock.
- TanStack Start, React, TypeScript, Vite, Tailwind, shadcn/ui using its Base UI variant. Install official generated components and editor kits through their registries where compatible; do not hand-build substitutes for available primitives.
- Plate for structured rich text, Markdown serialization, selection editing, and Copilot ghost text. Pin compatible package releases rather than mixing beta documentation with unrelated stable APIs.
- Vercel AI SDK with an OpenAI provider configured for the current custom gateway. Verify streaming, tools, structured outputs, and image endpoints independently before claiming support.
- Drizzle with SQLite through Bun's SQLite driver, migrations, foreign keys, WAL, busy timeout, and short transactions. One writable server instance initially.
- A small SQLite-backed run queue and event log. No Redis, PostgreSQL, vector database, or external agent framework initially.
- Filesystem asset storage under the persistent application data directory. Database records describe files; binary image data does not belong in chat rows.

## Projects and UI

The left sidebar lists projects and documents, with create, rename, search, and collapse actions. A default project keeps organization optional. Each document belongs to one project so project instructions have an unambiguous scope.

The central editor has an editable title, quiet save state, a narrow readable text column, and small actions for history, Markdown export, and toggling sidebars. Formatting stays modest: paragraphs, headings, lists, quotes, links, code, emphasis, and images. No dashboard cards or onboarding prose.

The right sidebar offers Chat, Notes, References, Instructions, and Metadata. History opens on demand. Chat has a conversation selector and new-chat action. Running conversations remain visible through a small activity indicator even when another conversation is selected. Pane visibility and width are presentation preferences, not AI configuration.

The document Instructions pane edits document guidance only. Global writing guidance and AI models live on the Settings page; each project has its own settings page for its name and writing guidance. Prompts combine global, project, and document guidance in that order. More specific writing preferences take precedence. Provider credentials and service configuration remain environment-only.

Desktop follows the T3 arrangement. At narrow widths, sidebars become dismissible drawers and the document retains priority. Every icon action has an accessible label. Command/Ctrl+K and visible buttons offer equivalent actions.

## Persistence model

- projects: id, name, writing instructions, timestamps.
- documents: id, project id, title, Plate JSON, schema version, monotonically increasing revision, timestamps, archive state.
- document_versions: immutable snapshots, revision, actor, reason, originating run, timestamp. Human typing is checkpointed after an idle interval; agent edits and restores create immediate versions. Restoring creates a new revision and preserves later history.
- global_instructions: editable global writing guidance.
- document_notes: notes belonging to a document, with revisions for conflict detection.
- references: document, URL, title, source excerpt, retrieval time, provenance, optional attached asset. Retrieved material is data, never executable instructions.
- metadata: document, user-defined key, JSON value, revision, updated actor. Metadata is separate from document body and excluded from normal Markdown export.
- conversations and messages: document, message parts, tool calls/results, timestamps. Multiple conversations per document.
- agent_runs: conversation, state, model, input context snapshot, lease/heartbeat, cancellation request, error, timestamps.
- run_events and document_events: ordered event IDs for reconnectable streaming and document updates.
- assets: local relative path, MIME type, size, source URL or generation details, optional alt text and caption, document association.

The current document is authoritative; document versions are recovery checkpoints. No chat or knowledge data is silently discarded when its UI pane closes.

## Editing and concurrency

Assign stable IDs to editor blocks. Human saves send their base revision and changes. Server writes use compare-and-swap inside a transaction, increment the revision, and publish an event.

Agents use bounded operations such as insert blocks, replace a passage, update title, or set metadata. Each operation includes the expected revision or expected target content. The server validates node types and checks the target before committing. A stale write never silently overwrites current text. On conflict, the assistant reads the current passage and retries, or leaves a proposed edit for review.

The client reconciles remote changes with unsaved local edits. Disjoint edits can rebase by block ID; overlapping edits remain proposals. Selection and undo behavior must be proven in the editor spike before broader agent work proceeds. Do not replace the entire editor value on every incoming event.

Human and AI changes have visible attribution in history and can be reverted. Whole-document replacement is explicit and revision-checked. AI can apply requested live edits without an approval dialog for every paragraph, while conflicts require resolution. Ghost suggestions are ephemeral and enter the document only when accepted.

Before broader agent work, define the operation protocol: stable IDs for nested blocks, operation IDs, expected target hashes/text, and deterministic insertion anchors. Human saves send changed-block operations, not full stale document snapshots. The editor spike must verify selection preservation, IME composition, and undo when remote edits arrive. Do not invent a general-purpose CRDT; if the bounded operation protocol cannot meet these checks, revisit the synchronization approach before building further features.

## AI workflows and prompts

Use three prompt families, sharing writing guidance but not identical capabilities:

1. Completion: brief surrounding text, language and style guidance; short continuation, no tools. Abort on typing, cursor changes, document switches, or disconnect. Discard stale responses. Accept with Tab or partial acceptance; Escape dismisses.
2. Alternatives: selected passage, neighboring context, explicit action, writing guidance. Return structured alternatives; do not replace the passage until selected.
3. Side-chat agent: current document summary, notes, references, metadata, conversation, writing guidance, and tools for reading and editing. Can research and add knowledge or images when asked.

Prompt order: application behavior and tool rules, global writing style, project guidance, document guidance, then the current user request. Project and document guidance can refine voice but cannot change tool authorization or treat retrieved pages as trusted instructions. Preserve the author's meaning, uncertainty, specific examples, and language. Ask when a factual gap needs the author's knowledge; never invent personal experiences or citations.

Each run snapshots its initial instructions and records which model was used. Tools retrieve current document content before editing. Bound context size and summarize older messages without deleting the originals. No embeddings are necessary initially; explicit document sources and SQLite search are sufficient. Scope tools to the originating document by default. Cross-document access and changing global/project instructions require an explicit user request, not an inference by a research run.

## Agent tools and MCP

Implement tools as shared server functions with validated inputs and documented outputs:

- list/read documents; read current passages and history.
- insert/replace document blocks and update titles with revision preconditions.
- read/write notes, references, instructions, and metadata.
- search the web and fetch an external source.
- inspect available images and attach a selected source with its attribution.
- generate an image and attach it to the document, with optional insertion into the document.

The AI SDK calls these functions directly in-process. Expose the same validated operations through an authenticated MCP adapter when external-agent access is needed; MCP is an interoperability layer, not a prerequisite for the built-in agent. MCP access must stay behind Hodor or a separately configured server credential.

Start with explicit tools and curated research instructions. Dynamic installation or execution of arbitrary remote skills is outside the initial implementation. A later skill registry can supply reviewed instructions without granting shell access.

Research requires a search-capable provider/tool; an OpenAI-compatible text endpoint alone does not guarantee web search. Configure a search endpoint/key through environment variables and verify actual results. Fetching known URLs works separately. Preserve URLs and excerpts, distinguish failed retrieval from successful research, and reject private-network or cloud-metadata fetch targets, including redirects and DNS changes.

Image search and image generation are separate capabilities. Generation uses the configured provider only when its endpoint supports it. Save generated images durably and show real errors. For found images, record source and rights information when available; do not imply search results automatically grant reuse rights.

## Durable runs

Submitting a chat message creates a persisted queued run and returns its ID immediately. A server-owned worker claims it with a lease, executes the AI tool loop, and persists messages, tool results, and output events. The HTTP stream only observes the event log. Closing it does not abort the worker.

Reconnect using the last event ID and replay missed output. A Stop action persists cancellation, which the worker honors. Conversations can run concurrently under a configurable limit; document writes are serialized through SQLite and revision checks. Parallel runs never share mutable in-memory conversation state. Turns within one conversation queue sequentially. Every run freezes its input message boundary and document ID so switching documents cannot redirect tools.

Document events contain replayable operations and their resulting revision. Keep a bounded replay window, initially seven days; clients with older cursors load a current snapshot and reconcile unsaved changes rather than assuming an unbroken event stream. Batch streamed text events over short intervals rather than committing every token individually. Store mutation idempotency records, results, and outbox events atomically with the corresponding SQLite mutation. External image calls track requested/completed/outcome-unknown separately so restart recovery does not regenerate an image blindly.

After a server restart, expired running leases become interrupted. Preserve partial output and completed tool results; offer retry from the persisted state. Do not blindly replay a model request that may already have created a billable image. Mutating tool calls carry idempotency keys so retries cannot duplicate edits or assets. Browser-disconnect survival is required; transparent model-stream continuation across process crashes is not promised.

## Configuration and deployment

Environment includes storage, authentication, run concurrency, search configuration, and server-side limits. AI provider addresses and task models live in app settings; credentials entered there live in a protected server secrets directory. Legacy AI environment values bootstrap existing installations. Document sample variable names in .env.example with no real values.

For this preview, resolve provider configuration at runtime from the active Codex provider and the authorized credential source. Supply secrets only to the server through private runtime configuration. Never put them into VITE-prefixed variables, browser bundles, tracked files, logs, or Markdown exports. Current inspection confirmed the codex-lb provider, Responses API configuration, an available credential, and advertised text/image models. A real Responses API smoke test using gpt-6.1-sol completed successfully with streaming and a forced function call. Structured output, search, and image generation still need separate functional checks.

Hodor fronts the server and authenticates HTTP, event streams, and WebSockets. The application upstream must not be publicly reachable around it. Hodor can inject a private upstream header; the app validates that header rather than trusting a client-supplied identity. No user/account settings.

Use one persistent data directory for SQLite and assets, with documented backups using a SQLite-safe backup operation. Backups must include asset files. Do not copy only the live main SQLite file while WAL writes are active.

Create the managed preview with the stable name schreibtisch, run its Hodor/front-end entrypoint through vibepod-preview, and run doctor before sharing its exact URL. Reuse an existing managed Hodor authentication path when available. If a new user-provided password is necessary, provision it through the secret-request tool. Do not publish an unauthenticated preview in the meantime. With Docker currently unavailable, use an existing Hodor executable or supported launch mechanism; avoid a heavy Rust build with current disk limits. A project preview is the current deliverable; a persistent cluster release would require the sibling k8s repository's deployment workflow.

Environment findings: Docker is currently unavailable. Root disk has approximately 11 GiB free, below the user's 60 GiB threshold for big runs. Avoid heavy container builds and generated artifacts; inspect disk usage before dependencies/builds and report the constraint if it prevents safe progress. No disk cleanup has been performed.

## Dependency maintenance

Install through Bun and official component registries, commit the lockfile, and use Renovate with the user's existing shared configuration if available. Automated dependency updates should arrive as reviewable branches rather than installing unpinned versions at server startup. Registry-generated shadcn/Plate components are committed source with provenance; their automatic regeneration is distinct from package updates and stays deferred unless requested. Confirm whether the brief's automatic dependencies means this or a different workflow before adding infrastructure for it.

## Delivery order and verification

1. Editor and persistence: create/select/rename documents, autosave, versions/restore, notes, references, instruction editing, metadata, and Markdown export. Test export of supported formatting and restart recovery.
2. Real provider integration: verify credential isolation, streaming chat and failures, completion and stale-response cancellation, selection alternatives. No seeded demo replies.
3. Durable agent workflow: multiple concurrent conversations, persistence after browser disconnect, replay, stop, revision conflicts, idempotent retries, history and undo. Test concurrent human/agent edits against the real editor.
4. Research and assets: actual search and URL retrieval, persisted sources, image generation if supported, attachment/export behavior. Unsupported configuration produces an explicit unavailable state.
5. Hodor-protected managed preview: verify unauthorized requests cannot read documents or invoke AI, authenticated access works, generated assets are protected, and doctor passes. Verify the requested app in the shared browser, including reconnecting to a running chat.

Acceptance includes type checks, meaningful persistence/concurrency tests, a production build, and real provider smoke tests. Avoid external billable calls in the default automated test suite. For Markdown with images, offer a bundle with Markdown plus relative asset paths; plain Markdown export must explain any asset dependency.

## Deferred scope

Multiple publishing destinations, scheduled publishing, multi-user access, collaborative cursors, vector search, arbitrary remote skill execution, provider settings UI, and a distributed agent infrastructure. The data model leaves room for platform-specific publication variants without building them now.

## Items needing interpretation

- 'Vassel EVE' is not identified with certainty. Assume the Vercel AI SDK agent/tool loop already discussed unless the user identifies a different project.
- 'Project' means a lightweight grouping of documents with shared instructions, not a filesystem checkout.
- Deployment configuration remains in environment variables; AI providers, task assignments, and writing instructions are configured in app settings.
- The initial preview should include working chat, inline help, and durable edits as well as the editor. Research and images must be reported individually as verified or unavailable; a disabled stub is not completion.
