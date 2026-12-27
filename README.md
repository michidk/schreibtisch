# Schreibtisch

A self-hosted writing app for people who work on articles over time. Keep your documents, research, and notes together, and use AI to develop the writing while keeping control of every edit.

[Get started](#run) · [Writing workflow](#writing-and-synchronization) · [AI configuration](#configuration) · [Development](#development)

[![Runtime: Bun](https://img.shields.io/badge/runtime-Bun-14151a?logo=bun&logoColor=white)](https://bun.sh/docs/installation)

## What you can do

- **Write and organize.** Group documents into projects, apply colored tags and custom properties, archive finished work, and find actions with Command/Ctrl+K.
- **Keep research beside your writing.** Add Markdown notes to text selections or images, save references with page metadata and your own notes, and browse the document's links and images.
- **Ask AI for help.** Use ghost-text completion, independent research chats, alternative wording and titles, or targeted rewrites. Review proposed edits before accepting them.
- **Review a whole document.** Choose corrections, clarity, or style. Accept or decline suggestions individually in the text, with an explanation beside each one.
- **Work with images and voice.** Upload or generate images, crop and rotate them, edit with a prompt, and write or generate alt text. Dictate document passages with optional contextual refinement.
- **Embed videos and code.** Use **Insert embed** in the writing toolbar and paste an HTTPS YouTube video or GitHub Gist URL. Videos use YouTube's privacy-enhanced player; Gists load GitHub's official embed inside an isolated, scrollable frame. External content needs an internet connection and may be unavailable or private. Each embed keeps a link to its source and a remove action. Ordinary pasted URLs stay links.
- **Keep your work portable.** Browse version history, restore earlier versions, and export the current document or a saved version as Markdown with its images.

The interface includes light, dark, and system appearance, resizable sidebars, mobile drawers, and a distraction-free Zen mode. Footer counters can show writing speed, words, sentences, paragraphs, links, and characters.

## Run

Requires **Bun 1.4.4 or newer** and persistent writable storage. Schreibtisch is a single-user application; authentication is provided by an upstream gateway such as Hodor.

From the repository root:

```sh
bun install --frozen-lockfile
cp .env.example .env
```

Set `UPSTREAM_TOKEN` in `.env` to a private random token. Configure Hodor to proxy to `http://127.0.0.1:3000` and inject `X-Schreibtisch-Gate: <UPSTREAM_TOKEN>`, using the same token. Hodor's `UPSTREAM_HEADER` setting accepts that header and value.

```sh
bun run build
bun run start
```

Open the gateway's URL, sign in, and create a document with the plus button beside a project. Write a paragraph, then use the document action menu to export it. A document without images downloads as `.md`; a document with images downloads as a ZIP containing Markdown and an `images/` folder.

Writing, notes, history, and export work without an AI provider. Configure providers in **Settings → AI providers and tasks** when you want AI assistance.

Embedded videos and Gists export as ordinary Markdown links with the title
`schreibtisch:embed`. Other Markdown readers can open the original content;
Schreibtisch restores the embed when importing those links. Export does not
download or bundle external video or Gist content.

### Gateway and storage

The server listens on loopback by default (`APP_HOST=127.0.0.1`). The container
uses `APP_HOST=0.0.0.0` to accept published ports; the Helm chart restores loopback
so only its Hodor sidecar can reach the application. Run the gateway in the same host or network namespace, preserve the original host and forwarded protocol, and proxy WebSockets and server-sent events. Document synchronization uses `/collaboration`; ordinary application requests use `/api/`.

Persist both:

- **`DATA_DIR`**, which contains the SQLite database and image assets. It defaults to `.data` in the repository root.
- **The provider secrets directory**, which defaults to `~/.config/schreibtisch`. Set `PROVIDER_SECRETS_DIR` to use another location.

Migrations run at startup. Back up the data directory after a clean shutdown, or use SQLite's backup API for a running database and copy the image assets separately. Back up the provider secrets directory as well.

### Managed VibePod preview

For a managed VibePod environment, reuse the existing `schreibtisch` preview if one is registered. To create the first preview:

```sh
vibepod-preview run schreibtisch -- bun run dev
```

Managed previews use VibePod's authentication and do not require a separate app password. VibePod supplies the managed-preview environment flag; standalone deployments use the gateway configuration above.

## Containers and Kubernetes

CI builds and tests the production application, then publishes an AMD64/ARM64
container image to `ghcr.io/michidk/schreibtisch` using the shared container
workflow. Main publishes `main`, `latest`, and commit-specific `sha-` tags;
pull requests build without publishing. CI checks the container with a read-only
root filesystem, authentication, and a document surviving a container restart.

The [Helm chart](charts/README.md) includes Hodor authentication, persistent SQLite
and image storage, optional ingress/TLS, and configuration through an existing
Secret. Tagged releases publish the chart to
`oci://ghcr.io/michidk/charts/schreibtisch` after the container image succeeds.
Keep the `v<version>` tag, chart version, app version, and default image tag aligned.
The sibling `k8s` repository pins the published chart version and immutable image
digest and owns the production deployment; it does not fetch application source.
The application stores AI
provider credentials on the data volume and lets you configure providers in its
settings.

GitHub Pages is built and deployed independently by `demo-pages.yml`, serving the
[editable browser demo](https://michidk.github.io/schreibtisch/). Demo edits remain
in memory and AI actions are unavailable.

## Writing and synchronization

The document autosaves as you write. **Saved** means the server has committed the current document state to SQLite. Browser storage retains local document changes across reloads, and edits synchronize automatically after reconnection. A connection warning stays visible while the document is disconnected.

When you return to a background tab or the network comes back, the app checks
the connection with a server save acknowledgement. If the socket is stalled,
it reconnects without replacing your document buffer, then synchronizes any
edits made while disconnected.

Use the document action menu to export, move, duplicate, archive, or delete a document. Archived documents and projects are available from the sidebar's Archive menu. Command/Ctrl+K finds documents and application actions.

### Inline assistance

Pause while typing to request ghost-text completion. **Tab** accepts it, **Escape** dismisses it, and **Ctrl+Space** requests a suggestion explicitly.

Select text and open its context menu to add a link or note, send the passage to chat, generate alternative wording, or request a rewrite. Grammar correction and refinement run immediately; a custom rewrite opens a prompt editor. Proposed changes stay outside the saved document until accepted.

Use **Review document** in the editor toolbar for a whole-document pass:

| Review           | Focus                                                  |
| ---------------- | ------------------------------------------------------ |
| Correct mistakes | Spelling, grammar, and punctuation                     |
| Improve clarity  | Unclear, repetitive, or awkward wording                |
| Polish style     | Rhythm, word choice, and flow using your writing style |

Each suggestion has an explanation and **Accept** and **Decline** actions. Edits to the underlying passage invalidate a suggestion rather than letting it overwrite newer writing. Each pass supports up to 120,000 characters of reviewable text and returns up to 40 suggestions. Code is excluded from correction targets.

Browser spellcheck is enabled only in the document editor. Available dictionaries and grammar suggestions depend on browser settings. Right-click without selecting text for browser corrections, or hold **Shift** while right-clicking to access the browser menu with a selection.

### Notes, references, and chat

Notes support Markdown, optional titles, tags, and created/edited dates. Attach them to text or use an image's action menu to add an image note. Attached notes appear beside their target on wide screens and in popovers when space is limited. They also remain available in the Notes sidebar.

Add a reference by URL. Schreibtisch retrieves its title, icon, and description where available; you can supply your own title and notes. The document tools menu also opens History, Links, Images, and the dedicated **Knowledge & terms** page.

Each document can have multiple independent AI conversations. Chats can research sources and edit the live document. Each message automatically includes your current editor cursor or selection and nearby text, so “here” refers to where you were writing when you sent it. Moving focus to chat preserves your last editor position. Selected passages of up to 10,000 characters are anchored for safe targeted edits; longer selections include an excerpt. **Add to chat** still lets you attach additional passages explicitly. Closing the pane or browser does not cancel server-side chat work.

### Images and export

Upload, generate, or reuse images. Their action menus offer crop, rotate, flip, prompt-based image editing, and notes. Clicking an image expands its alt-text editor below it. Generated image edits can be applied or discarded; original assets remain available for undo and history.

Markdown exports bundle document images and rewrite their links to relative paths. The same export is available for historical versions. Exports support up to 100 distinct images and 50 MB of image data. If an image cannot be included, the export reports the error.

## Configuration

Configure AI addresses and credentials in **Settings → AI setup**. Supported text protocols are OpenAI Responses, OpenAI-compatible Chat Completions, and Anthropic Messages. Choose one **Writing AI** provider and model: chat, autocomplete, editing, chat titles, voice refinement, and document knowledge all use it by default. Existing configurations with unassigned writing tasks also inherit this default. Open **Writing overrides** for overrides, such as a faster autocomplete or lightweight chat-title model, or to explicitly turn off a feature. Image generation and transcription stay separate because they require specialized models and endpoints; the setup lists any features still missing configuration and refuses assigned providers without API keys. Chat titles are generated from the first message after a response completes. Use **Rename conversation** beside the chat selector to set a title yourself, even without AI configured; manual names are never replaced by automatic naming.

Provider definitions and task assignments live in SQLite. API keys entered in Settings are stored server-side in `providers.json` in the provider secrets directory, with file mode `0600`. The settings API does not return the keys. Changing a provider's address requires a new key.

### Settings and projects

Global settings apply across the app. Projects group documents and provide shared instructions, writing style, tags, and property definitions. Document settings hold document-specific instructions, writing style, and property values.

Writing instructions and style combine in this order: **global → project → document**. More specific instructions take precedence when they conflict. Autocomplete receives a compact style summary; writing and editing tasks receive the fuller guidance. Use **Learn writing style** in a document's sidebar context menu to analyze its writing and create or extend the project's style specification.

### Dictation and document knowledge

Microphone controls are available for the document, chat, notes, and reference notes. Configure a transcription provider with an OpenAI-compatible `/audio/transcriptions` endpoint and a supported model. Recording requires HTTPS and microphone permission and supports up to three minutes per recording. Audio is sent to the configured provider and is not stored by Schreibtisch. Review and insert the transcript, or discard it; chat dictation does not send the message automatically.

Enable **Refine voice input** to correct transcription, punctuation, and terminology using nearby text and document knowledge. For document writing, refinement also uses inherited writing style. The original transcript remains available during review.

**Knowledge & terms** maintains a document summary and a glossary of special terms, meanings, and spoken aliases. Refresh it manually or enable automatic refresh in Global settings. The summary draws on the document, notes, references, and metadata. AI tasks use this context without needing the full document for every request.

### Environment variables

Deployment settings remain in the environment. See [`.env.example`](.env.example) for a starting configuration.

| Variable               | Purpose                                                        | Default                           |
| ---------------------- | -------------------------------------------------------------- | --------------------------------- |
| `PORT` / `APP_PORT`    | Application port; `PORT` takes precedence                      | `3000`                            |
| `DATA_DIR`             | SQLite database and image assets                               | `.data`                           |
| `UPSTREAM_TOKEN`       | Private header token supplied by the standalone gateway        | Required outside managed previews |
| `PROVIDER_SECRETS_DIR` | Directory containing provider credentials                      | `~/.config/schreibtisch`          |
| `AI_CONCURRENCY`       | Concurrent server chat runs                                    | `2`                               |
| `SEARCH_API_KEY`       | Optional Brave Search key                                      | Bing RSS search when unset        |
| `SEARCH_API_URL`       | Optional Brave-compatible search endpoint                      | Brave Search endpoint             |
| `CODEX_PROVIDER`       | Allow the launcher to reuse local Codex provider configuration | Set to `false` in `.env.example`  |

For existing installations, `AI_API_KEY`, `AI_BASE_URL`, `AI_CHAT_MODEL`, `AI_COMPLETION_MODEL`, and `AI_IMAGE_MODEL` can bootstrap AI configuration. Saved app configuration takes precedence over bootstrap model values.

When `AI_API_KEY` is absent and `CODEX_PROVIDER` is not `false`, the launcher checks `~/.codex/auth.json` for `OPENAI_API_KEY`, then reads the selected provider's `env_key` and `base_url` from `~/.codex/config.toml`. These credentials remain in the server process environment.

### Appearance

Choose **Light**, **Dark**, or **System** in Settings. The preference is saved in the current browser and follows operating-system changes in System mode.

The app and shadcn controls share semantic color tokens in [`src/styles.css`](src/styles.css). To adapt a shadcn palette, update the light and dark tokens together with the app's context, selection, success, and warning colors.

## Development

```sh
bun run dev
bun run check
bun test tests
bun run build
```

The development server uses the same gateway and environment configuration as the production server. Run the production integration check after building:

```sh
bun scripts/production-smoke.ts
```

It starts an isolated temporary server and checks HTML delivery, API authentication, WebSocket synchronization, SQLite save acknowledgements, export, and document lifecycle operations.

Schreibtisch uses React, TanStack Start/Router/Query, shadcn with Base UI, Plate, Yjs/Hocuspocus, Drizzle with Bun SQLite, and the Vercel AI SDK. Plate JSON and Yjs state are canonical; Markdown is the export format. TanStack Query and server-sent events refresh ordinary project records. Chat work runs in the application server with persisted state.

For the implementation rationale, see the [design notes](docs/design.md) and [synchronization plan](docs/superpowers/plans/2026-12-02-synchronization.md).

## Browser demo

The GitHub Pages demo is an editable, client-only writing playground. Changes live
in memory: reloading restores the sample documents. Export Markdown
before leaving if you want to keep your writing. AI actions remain visible but
unavailable, with tooltips explaining why.

```sh
bun run dev:demo
bun run build:demo
```

The static output is `dist-demo/`, configured for `/schreibtisch/` on GitHub Pages.
The `demo-pages.yml` workflow builds pull requests and deploys changes on the
repository's default branch once GitHub Pages uses GitHub Actions as its source.

The demo uses the application's actual routes, editor, toolbar, sidebars, settings,
and styles. Its separate Vite entry replaces server events and editor sessions
with browser-only adapters at build time. Documents, notes, references, settings,
and preference changes stay in memory. AI requests are rejected locally.

The production build never imports the demo entry, sample data, or adapters.
The demo build checks that the real application components are included and
rejects server runtime and AI provider imports. The shared declarative database
schema is used only to validate the same API contracts as the production client.
