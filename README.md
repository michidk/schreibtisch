# Schreibtisch

A self-hosted writing app that keeps your drafts, research, and notes together. Use AI for research, rewrites, and review while keeping control of what goes into your document.

[Try the demo](https://michidk.github.io/schreibtisch/) · [Get started](#run) · [AI configuration](#configuration) · [Deployment](charts/README.md) · [Development](#development)

[![Runtime: Bun](https://img.shields.io/badge/runtime-Bun-14151a?logo=bun&logoColor=white)](https://bun.sh/docs/installation)

![Schreibtisch desktop editor with project navigation, a formatted document, and the chat sidebar](docs/assets/desktop.png)

*Screenshots show the browser demo with sample documents. Demo edits stay in memory, reset on reload, and can be exported; AI is available in the self-hosted app.*

## What you can do

- **Write and organize:** rich-text editing, multiline code blocks with language-specific syntax highlighting, projects, tags, custom properties, and archives.
- **Keep research close:** Markdown notes attached to passages or images, references, and independent document chats.
- **Get AI assistance:** autocomplete, targeted rewrites, title suggestions, and whole-document corrections, clarity, or style reviews. Review proposed edits before accepting them.
- **Work beyond text:** upload or generate images, crop and edit them, dictate passages, and embed YouTube videos or GitHub Gists.
- **Keep your work portable:** autosave, version history, and Markdown export with bundled images.

Light and dark themes, mobile drawers, and Zen mode keep the writing area usable on desktop and phones.

<details>
<summary>Mobile screenshot</summary>

<p><img src="docs/assets/mobile.png" width="390" alt="Schreibtisch on a phone, with collapsed sidebars, the writing toolbar, and a formatted document" /></p>

</details>

## Run

Requires **Bun 1.4.4 or newer** and persistent writable storage. Schreibtisch is a single-user app; place it behind an authentication gateway such as Hodor.

From the repository root:

```sh
bun install --frozen-lockfile
cp .env.example .env
```

Set `UPSTREAM_TOKEN` in `.env` to a private random token. Configure your gateway to proxy to `http://127.0.0.1:3000` and inject `X-Schreibtisch-Gate: <UPSTREAM_TOKEN>`. Hodor accepts this header and value through its `UPSTREAM_HEADER` setting.

```sh
bun run build
bun run start
```

Open the gateway URL, sign in, and create a document with the plus button beside a project. Write a paragraph, then export it from the document action menu: text-only documents download as `.md`; documents with images download as a ZIP.

### Gateway and storage

- The app binds to `127.0.0.1` by default. Keep the gateway in the same host or network namespace, preserve the original host and forwarded protocol, and proxy WebSockets (`/collaboration`) and streaming API responses (`/api/`).
- Persist `DATA_DIR` (default `.data`) for SQLite and image assets, and `PROVIDER_SECRETS_DIR` (default `~/.config/schreibtisch`) for AI credentials.
- Migrations run at startup. Back up both directories after a clean shutdown; for live backups, use SQLite's backup API and copy image assets separately.

### Containers and Kubernetes

The container image is `ghcr.io/michidk/schreibtisch`. The [Helm chart guide](charts/README.md) covers Hodor authentication, persistent storage, ingress/TLS, and immutable image pins.

For a managed VibePod preview, reuse the existing `schreibtisch` preview. If none exists, run `vibepod-preview run schreibtisch -- bun run dev`; managed previews use VibePod authentication instead of a separate gateway.

## Writing and synchronization

**Saved** means the server has committed the document to SQLite. Browser storage retains local changes across reloads, and edits synchronize after reconnection. Closing sidebars or the browser does not cancel server-side chat work.

Use the document action menu for export, history, moving, duplication, and archiving. **Command/Ctrl+K** finds documents and actions. **Tab** accepts autocomplete, **Escape** dismisses it, and **Ctrl+Space** requests it explicitly. Videos and Gists export as source links; external content is not bundled.

The writing agent can list saved versions and read their contents for comparison. When explicitly asked, it can restore a version it has inspected. Restoration saves the current live content as a checkpoint first and leaves the title, notes, metadata, and chat unchanged.

**Ctrl/Cmd+Z** and the toolbar undo the latest document-content change, including agent edits. **Ctrl/Cmd+Shift+Z** or **Ctrl+Y** redo it. All connected sessions and agents share one chronological undo history; a new edit clears redo. Undo/redo requires a connection and does not change notes, titles, metadata, or the document generation. The agent can inspect this history with `readUndoHistory` and use `undoDocument` or `redoDocument` when asked; stale inspected revisions are rejected. This session history is retained for 30 minutes after activity when no clients remain, resets on server restart or version restoration, and is separate from durable saved versions.

Agent document and selection tools use Markdown source for both reading and writing, including links, images, headings, lists, tables, and code. Supported YouTube and GitHub Gist embeds use a standalone `[label](https://… "schreibtisch:embed")` paragraph; ordinary links remain links. The server retains inspected fingerprints for safe targeted edits without asking the agent to copy hashes. Selection fingerprints also reject intervening formatting or link changes.

Ask the chat “where is this?” or “what did you just modify?” to temporarily highlight up to five passages and scroll to the first. Highlights do not edit the document or move your cursor. They clear after 10 seconds, with **Clear highlights**, or with **Escape**; use **Show in document** to replay them. On phones and tablets, the context drawer closes to reveal the passage.

Chat context includes link labels and destination URLs, including embed sources, from selected passages or the block at your cursor. Attached passages retain those destinations too. These are source references, not fetched page contents; the assistant still needs to inspect sources to verify claims. Large reference lists are capped and marked as incomplete.

## Configuration

Writing, notes, history, and export work without AI. Configure providers, credentials, and per-task models in **Settings → AI providers and tasks**.

Text tasks support OpenAI Responses, OpenAI-compatible Chat Completions, and Anthropic Messages. Assign models separately for chat, autocomplete, editing, images, and voice. **Knowledge & terms** keeps document summaries and terminology available as context.

See [`.env.example`](.env.example) for deployment settings. `PORT` defaults to `3000`; `AI_CONCURRENCY` defaults to `2`. An optional `SEARCH_API_KEY` enables Brave Search; otherwise search uses Bing RSS. Existing installations can bootstrap providers with `AI_API_KEY`, `AI_BASE_URL`, and `AI_*_MODEL`; saved app settings take precedence over bootstrap model values.

## Development

```sh
bun run dev
bun run check
bun test tests
bun run build
bun scripts/production-smoke.ts
```

Development uses the same gateway and environment setup as production. The smoke check runs an isolated server to verify authentication, synchronization, save acknowledgements, export, and document lifecycle operations.

Built with React, TanStack Start, Plate, Yjs/Hocuspocus, Bun SQLite/Drizzle, and the Vercel AI SDK.

## Browser demo

```sh
bun run dev:demo
bun run build:demo
```

The demo uses the real editor and interface with in-memory adapters, without server storage or AI requests. The static build goes to `dist-demo/` for the `/schreibtisch/` GitHub Pages path.
