import { instructionGenerationSchema } from '../modules/settings/instruction-generation';
import { chatEditorContextSchema } from '../modules/documents/chat-context';
import { reviewInputSchema } from '../modules/documents/document-review';
import { transcribeVoice } from './voice';
import {
  createKnowledgeService,
  readKnowledge,
  knowledgeSource,
  saveKnowledgeTerms,
} from './document-knowledge';
import { knowledgeSchema } from '../modules/documents/knowledge';
import {
  publicProviderConfiguration,
  saveProviderConfiguration,
  taskAvailable,
} from './ai-providers';
import { saveAIConfigurationSchema } from '../modules/ai/config';
import {
  listProjects,
  getProject,
  setProjectArchived,
  deleteProject,
} from './projects';
import { exportDocument } from './document-export';
import { readVersionBody } from './document-history';
import { readDefaultDocumentTags } from './tag-defaults';
import { saveDefaultDocumentTags } from './tags';
import { defaultDocumentTagsSchema } from '../modules/tags/schema';
import { readVersion } from './document-history';
import {
  readProperties,
  resolvedProperties,
  saveProperties,
} from './metadata-definitions';
import { propertySettingsSchema } from '../modules/metadata/definitions';
import {
  listTags,
  saveTag,
  deleteTag,
  documentTags,
  assignTag,
  documentTagSummaries,
} from './tags';
import { tagFieldsSchema, tagTargetSchema } from '../modules/tags/schema';
import { noteAnchorSchema } from '../modules/documents/note-anchor';
import { duplicateDocument } from './duplicate-document';
import { readWritingStyle, saveWritingStyle } from './writing-style';
import { styleTargetSchema } from '../modules/settings/writing-style';
import { metadataSchema } from '../modules/metadata/schema';
import {
  chatPassageSchema,
  encodeChatMessage,
} from '../modules/documents/chat-passage';
import { importImage, imageImportSchema, prepareImage } from './image-import';
import { requestOrigin } from './request-origin';
import { eq, and, asc, desc } from 'drizzle-orm';
import { z } from 'zod';
import { unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { openStore, AppError } from './store';
import { createCollaboration, roomName } from './documents';
import {
  readAISettings,
  readFooterSettings,
  saveFooterSettings,
  readShortcutSettings,
  saveShortcutSettings,
} from './settings';
import {
  aiSettingsSchema,
  footerSettingsSchema,
  shortcutSettingsSchema,
} from '../modules/settings/schema';
import { createAI } from './ai';
import { renameConversation } from './chat-titles';
import * as schema from './db/schema';
import { addReference, addReferenceSchema } from './references';
import { referenceSchema } from '../modules/documents/schema';

const patchSchema = z.object({
  revision: z.number().int(),
  patch: z.object({
    title: z.string().min(1).max(300).optional(),
    instructions: z.string().max(30000).optional(),
    projectId: z.string().optional(),
    metadata: metadataSchema.optional(),
    references: z
      .array(referenceSchema.extend({ id: z.string() }))
      .max(100)
      .optional(),
  }),
});
export function authenticated(headers: Headers) {
  if (
    process.env.AUTH_MODE === 'managed-preview' &&
    process.env.VIBEPOD_PREVIEW === '1'
  )
    return true;
  const expected = process.env.UPSTREAM_TOKEN;
  if (!expected) return false;
  const actual = headers.get('x-schreibtisch-gate') ?? '';
  const a = Buffer.from(actual),
    b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function createRuntime(databasePath?: string) {
  const dataDir = resolve(process.env.DATA_DIR ?? '.data');
  const store = openStore(
    databasePath ?? resolve(dataDir, 'schreibtisch.sqlite'),
  );
  const sync = createCollaboration(store);
  const ai = createAI(store, sync, dataDir);
  const knowledge = createKnowledgeService(store, sync);
  const json = (value: unknown, status = 200) =>
    Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
  const api = async (request: Request): Promise<Response> => {
    const url = new URL(request.url),
      path = url.pathname.split('/').filter(Boolean);
    if (url.pathname === '/api/health') return json({ ok: true });
    if (!authenticated(request.headers))
      return json({ error: 'Authentication required' }, 401);
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('origin');
      if (origin && origin !== requestOrigin(request))
        return json({ error: 'Invalid origin' }, 403);
    }
    try {
      if (url.pathname === '/api/metadata-properties') {
        const projectId = url.searchParams.get('projectId');
        if (request.method === 'GET')
          return json(readProperties(store.db, projectId));
        if (request.method === 'PUT')
          return json(
            saveProperties(
              store,
              projectId,
              propertySettingsSchema.parse(await request.json()),
            ),
          );
      }
      if (url.pathname === '/api/default-document-tags') {
        if (request.method === 'GET')
          return json(readDefaultDocumentTags(store.db));
        if (request.method === 'PUT')
          return json(
            saveDefaultDocumentTags(
              store,
              defaultDocumentTagsSchema.parse(await request.json()),
            ),
          );
      }
      if (path[1] === 'tags') {
        if (path.length === 2 && request.method === 'GET')
          return json(listTags(store, url.searchParams.get('projectId')));
        if (path.length === 2 && request.method === 'POST') {
          const input = tagFieldsSchema
            .extend({ projectId: z.string().nullable() })
            .parse(await request.json());
          return json(saveTag(store, input), 201);
        }
        if (path[2] && request.method === 'PUT') {
          const input = tagFieldsSchema
            .extend({
              projectId: z.string().nullable(),
              revision: z.number().int().positive(),
            })
            .parse(await request.json());
          return json(
            saveTag(store, input, { id: path[2], revision: input.revision }),
          );
        }
        if (path[2] && request.method === 'DELETE') {
          const input = z
            .object({ revision: z.number().int().positive() })
            .parse(await request.json());
          deleteTag(store, path[2], input.revision);
          return json({ ok: true });
        }
      }
      if (url.pathname === '/api/events') {
        const cursor = Number(
          request.headers.get('last-event-id') ??
            url.searchParams.get('cursor') ??
            store.latestEvent(),
        );
        let current = Number.isSafeInteger(cursor) ? cursor : 0;
        const encoder = new TextEncoder();
        let timer: ReturnType<typeof setInterval>;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(encoder.encode('data: {"kind":"reset"}\n\n'));
            const send = () => {
              try {
                for (const event of store.eventsAfter(current)) {
                  controller.enqueue(
                    encoder.encode(
                      `id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`,
                    ),
                  );
                  current = event.id;
                }
                controller.enqueue(encoder.encode(': heartbeat\n\n'));
              } catch {
                clearInterval(timer);
              }
            };
            send();
            timer = setInterval(send, 500);
            request.signal.addEventListener(
              'abort',
              () => {
                clearInterval(timer);
                try {
                  controller.close();
                } catch {}
              },
              { once: true },
            );
          },
          cancel() {
            clearInterval(timer);
          },
        });
        return new Response(stream, {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
          },
        });
      }
      if (
        url.pathname === '/api/generate-instructions' &&
        request.method === 'POST'
      ) {
        const input = instructionGenerationSchema.parse(await request.json());
        // Validate the target before using a provider; generation never saves settings.
        readWritingStyle(store, input.target);
        return json(await ai.generateInstructions(input, request.signal));
      }
      if (path[1] === 'writing-style') {
        const target = styleTargetSchema.parse({ scope: path[2], id: path[3] });
        if (request.method === 'GET')
          return json(readWritingStyle(store, target));
        if (request.method === 'PUT') {
          const input = z
            .object({
              specification: z.string().max(30000),
              revision: z.number().int().positive(),
            })
            .parse(await request.json());
          const current = readWritingStyle(store, target);
          if (current.revision !== input.revision)
            throw new AppError(
              409,
              'Writing style changed elsewhere. Reload before saving.',
            );
          const summary = await ai.summarizeStyle(
            input.specification,
            request.signal,
          );
          return json(
            saveWritingStyle(store, target, input.revision, {
              specification: input.specification,
              summary,
            }),
          );
        }
      }
      if (url.pathname === '/api/settings/providers') {
        if (request.method === 'GET')
          return json(publicProviderConfiguration(store));
        if (request.method === 'PUT')
          return json(
            saveProviderConfiguration(
              store,
              saveAIConfigurationSchema.parse(await request.json()),
            ),
          );
      }
      if (url.pathname === '/api/settings/shortcuts') {
        if (request.method === 'GET') return json(readShortcutSettings(store));
        if (request.method === 'PUT')
          return json(
            saveShortcutSettings(
              store,
              shortcutSettingsSchema.parse(await request.json()),
            ),
          );
      }
      if (url.pathname === '/api/settings/footer') {
        if (request.method === 'GET') return json(readFooterSettings(store));
        if (request.method === 'PUT')
          return json(
            saveFooterSettings(
              store,
              footerSettingsSchema.parse(await request.json()),
            ),
          );
      }
      if (url.pathname === '/api/settings' && request.method === 'GET') {
        const instructions = store.db
          .select()
          .from(schema.settings)
          .where(eq(schema.settings.key, 'instructions'))
          .get()!;
        return json({
          instructions: {
            value: instructions.value,
            revision: instructions.revision,
          },
          ai: readAISettings(store),
          aiAvailable: taskAvailable(store, 'chat'),
          aiCapabilities: {
            completion: taskAvailable(store, 'completion'),
            editing: taskAvailable(store, 'editing'),
          },
        });
      }
      if (url.pathname === '/api/settings/ai' && request.method === 'PUT') {
        const input = z
          .object({
            revision: z.number().int().positive(),
            value: aiSettingsSchema,
          })
          .parse(await request.json());
        const current = readAISettings(store);
        if (current.revision !== input.revision)
          throw new AppError(
            409,
            'AI settings changed elsewhere. Reload before saving.',
          );
        store.db
          .insert(schema.settings)
          .values({
            key: 'ai',
            value: JSON.stringify(input.value),
            revision: input.revision + 1,
          })
          .onConflictDoUpdate({
            target: schema.settings.key,
            set: {
              value: JSON.stringify(input.value),
              revision: input.revision + 1,
            },
          })
          .run();
        store.emit('projects', null);
        return json({ ok: true });
      }
      if (url.pathname === '/api/archived')
        return json(store.listDocuments(true));
      if (url.pathname === '/api/project-index')
        return json({
          documents: store.listDocuments(),
          documentTags: documentTagSummaries(store),
          projects: listProjects(store),
          instructions: store.db
            .select()
            .from(schema.settings)
            .where(eq(schema.settings.key, 'instructions'))
            .get(),
          aiAvailable: taskAvailable(store, 'chat'),
          aiCapabilities: {
            completion: taskAvailable(store, 'completion'),
            editing: taskAvailable(store, 'editing'),
          },
        });
      if (url.pathname === '/api/projects' && request.method === 'POST') {
        const { name } = z
          .object({ name: z.string().trim().min(1).max(100) })
          .parse(await request.json());
        const project = {
          id: crypto.randomUUID(),
          name,
          instructions: '',
          revision: 1,
          archived: false,
        };
        store.db.insert(schema.projects).values(project).run();
        store.emit('projects', null);
        return json(project, 201);
      }
      if (
        path[1] === 'projects' &&
        path[2] &&
        (request.method === 'DELETE' ||
          ((path[3] === 'archive' || path[3] === 'unarchive') &&
            request.method === 'POST'))
      ) {
        const input = z
          .object({ revision: z.number().int().positive() })
          .parse(await request.json());
        const project = getProject(store, path[2], input.revision);
        if (request.method === 'DELETE')
          deleteProject(store, project.id, input.revision);
        else {
          const archived = path[3] === 'archive';
          if (archived && !project.archived) {
            const children = store.db
              .select()
              .from(schema.documents)
              .where(eq(schema.documents.projectId, project.id))
              .all();
            for (const child of children) {
              await ai.cancelDocument(child.id);
              if (!child.archived) {
                await sync.read(child.id, child.generation);
                store.checkpoint(child.id, 'Before archiving project');
              }
            }
          }
          setProjectArchived(store, project.id, input.revision, archived);
          if (archived)
            for (const child of store.db
              .select()
              .from(schema.documents)
              .where(eq(schema.documents.projectId, project.id))
              .all())
              sync.hocuspocus.closeConnections(
                roomName(child.id, child.generation),
              );
        }
        return json({ ok: true });
      }
      if (path[1] === 'projects' && path[2] && request.method === 'PATCH') {
        const patch = z
          .object({
            name: z.string().trim().min(1).max(100).optional(),
            instructions: z.string().max(30000).optional(),
            revision: z.number().int(),
          })
          .parse(await request.json());
        const updated = store.db
          .update(schema.projects)
          .set({
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.instructions !== undefined
              ? { instructions: patch.instructions }
              : {}),
            revision: patch.revision + 1,
          })
          .where(
            and(
              eq(schema.projects.id, path[2]),
              eq(schema.projects.revision, patch.revision),
            ),
          )
          .returning()
          .get();
        if (!updated)
          throw new AppError(
            409,
            'Project instructions changed. Your text is preserved.',
          );
        store.emit('projects', null);
        return json({ ok: true });
      }
      if (url.pathname === '/api/instructions' && request.method === 'PUT') {
        const { value, revision } = z
          .object({ value: z.string().max(30000), revision: z.number().int() })
          .parse(await request.json());
        const result = store.db
          .update(schema.settings)
          .set({ value, revision: revision + 1 })
          .where(
            and(
              eq(schema.settings.key, 'instructions'),
              eq(schema.settings.revision, revision),
            ),
          )
          .returning()
          .get();
        if (!result)
          throw new AppError(
            409,
            'Instructions changed. Reload before saving.',
          );
        store.emit('projects', null);
        return json({ value, revision: revision + 1 });
      }
      if (url.pathname === '/api/documents' && request.method === 'POST') {
        const { title, projectId } = z
          .object({
            title: z.string().max(300).default('Untitled'),
            projectId: z.string().min(1).optional(),
          })
          .parse(await request.json());
        return json(store.createDocument(title, projectId), 201);
      }
      const id = path[2];
      if (path[1] === 'documents' && id && path[3] === 'knowledge') {
        if (request.method === 'GET')
          return json({
            ...readKnowledge(store, id),
            stale:
              readKnowledge(store, id).fingerprint !==
              knowledgeSource(store, id).fingerprint,
          });
        if (request.method === 'POST') {
          knowledge.refresh(id);
          return json({ ok: true }, 202);
        }
        if (request.method === 'PUT') {
          const input = z
            .object({
              terms: knowledgeSchema.shape.terms,
              revision: z.number().int().positive(),
            })
            .parse(await request.json());
          return json(
            saveKnowledgeTerms(store, id, input.revision, input.terms),
          );
        }
      }
      if (
        path[1] === 'documents' &&
        id &&
        path[3] === 'voice' &&
        request.method === 'POST'
      )
        return json(await transcribeVoice(store, id, request));
      if (path[1] === 'documents' && id) {
        const document = store.getDocument(id);
        if (
          path[3] === 'references' &&
          path.length === 4 &&
          request.method === 'POST'
        ) {
          return json(
            await addReference(
              store,
              id,
              addReferenceSchema.parse(await request.json()),
            ),
            201,
          );
        }
        if (path[3] === 'references' && path[4] && request.method === 'PATCH') {
          const input = z
            .object({ notes: z.string().max(30000), baseNotes: z.string() })
            .parse(await request.json());
          const reference = document.references.find((r) => r.id === path[4]);
          if (!reference) throw new AppError(404, 'Reference not found');
          if ((reference.notes ?? '') !== input.baseNotes)
            throw new AppError(
              409,
              'Reference notes changed elsewhere. Your text is preserved.',
            );
          const updated = { ...reference, notes: input.notes };
          store.updateDocument(id, document.revision, {
            references: document.references.map((r) =>
              r.id === reference.id ? updated : r,
            ),
          });
          return json(updated);
        }
        if (path[3] === 'metadata-properties' && request.method === 'GET')
          return json(resolvedProperties(store.db, document.projectId));
        if (path[3] === 'tags') {
          if (request.method === 'GET') return json(documentTags(store, id));
          if (request.method === 'PUT') {
            const input = z
              .object({
                target: tagTargetSchema,
                tagId: z.uuid(),
                applied: z.boolean(),
              })
              .parse(await request.json());
            return json(assignTag(store, id, input));
          }
        }
        if (path[3] === 'notes') {
          if (path[4] && path[5] === 'archive' && request.method === 'PUT') {
            const input = z
              .object({
                revision: z.number().int().positive(),
                archived: z.boolean(),
              })
              .parse(await request.json());
            return json(
              store.archiveNote(id, path[4], input.revision, input.archived),
            );
          }

          if (path[4] && path[5] === 'attachment' && request.method === 'PUT') {
            const input = z
              .object({
                revision: z.number().int().positive(),
                anchor: noteAnchorSchema.nullable(),
              })
              .parse(await request.json());
            const note = document.notes.find((note) => note.id === path[4]);
            if (!note) throw new AppError(404, 'Note not found');
            return json(
              store.updateNote(id, note.id, input.revision, {
                title: note.title,
                body: note.body,
                anchor: input.anchor,
              }),
            );
          }

          const fields = z.object({
            title: z.string().max(300).default(''),
            body: z.string().max(80000).default(''),
          });
          if (path.length === 4 && request.method === 'POST') {
            const input = fields
              .extend({
                id: z.uuid(),
                anchor: noteAnchorSchema.nullable().optional(),
                tagIds: z.array(z.uuid()).max(100).default([]),
              })
              .parse(await request.json());
            const { tagIds, ...noteInput } = input;
            const saved = store.db.transaction(() => {
              const note = store.createNote(id, noteInput);
              for (const tagId of new Set(tagIds))
                assignTag(store, id, {
                  target: { kind: 'note', id: note.id },
                  tagId,
                  applied: true,
                });
              return note;
            });
            return json(saved, 201);
          }
          if (path[4] && request.method === 'PATCH') {
            const input = fields
              .extend({
                revision: z.number().int().positive(),
                anchor: noteAnchorSchema.nullable().optional(),
              })
              .parse(await request.json());
            return json(store.updateNote(id, path[4], input.revision, input));
          }
          if (path[4] && request.method === 'DELETE') {
            const { revision } = z
              .object({ revision: z.number().int().positive() })
              .parse(await request.json());
            store.deleteNote(id, path[4], revision);
            return json({ ok: true });
          }
        }
        if (path.length === 3 && request.method === 'GET')
          return json({
            ...document,
            conversations: store.db
              .select()
              .from(schema.conversations)
              .where(eq(schema.conversations.documentId, id))
              .orderBy(desc(schema.conversations.createdAt))
              .all(),
            assets: store.db
              .select({
                id: schema.assets.id,
                name: schema.assets.name,
                mime: schema.assets.mime,
              })
              .from(schema.assets)
              .where(eq(schema.assets.documentId, id))
              .all(),
          });
        if (path.length === 3 && request.method === 'PATCH') {
          const body = patchSchema.parse(await request.json());
          return json(store.updateDocument(id, body.revision, body.patch));
        }
        if (path[3] === 'archive' && request.method === 'POST') {
          await ai.cancelDocument(id);
          const c = await sync.openDocument(id, document.generation);
          try {
            sync.commit(c.document!);
            store.archive(id);
            sync.hocuspocus.closeConnections(roomName(id, document.generation));
          } finally {
            await c.disconnect();
          }
          return json({ ok: true });
        }
        if (path[3] === 'duplicate' && request.method === 'POST') {
          return json(await duplicateDocument(store, sync, dataDir, id), 201);
        }
        if (path[3] === 'unarchive' && request.method === 'POST') {
          store.unarchive(id);
          return json({ ok: true });
        }
        if (path.length === 3 && request.method === 'DELETE') {
          await ai.cancelDocument(id);
          const files = store.deleteDocument(id);
          await Promise.allSettled(files.map((file) => unlink(file.path)));
          return json({ ok: true });
        }
        if (
          path[3] === 'versions' &&
          path[4] &&
          path[5] === 'export' &&
          request.method === 'GET'
        ) {
          const version = readVersionBody(store, id, path[4]);
          return await exportDocument({
            store,
            documentId: id,
            title: `${document.title}-${new Date(version.createdAt).toISOString().replaceAll(':', '-')}`,
            body: version.body,
            origin: url.origin,
          });
        }
        if (path[3] === 'versions' && request.method === 'GET')
          return json(
            path[4] ? readVersion(store, id, path[4]) : store.listVersions(id),
          );
        if (path[3] === 'versions' && request.method === 'POST') {
          const c = await sync.openDocument(id, document.generation);
          try {
            sync.commit(c.document!);
            store.checkpoint(id, 'Manual checkpoint');
          } finally {
            await c.disconnect();
          }
          return json(store.listVersions(id));
        }
        if (path[3] === 'restore' && request.method === 'POST') {
          const b = z
            .object({ versionId: z.string(), generation: z.number().int() })
            .parse(await request.json());
          return json(await sync.restore(id, b.versionId, b.generation));
        }
        if (path[3] === 'export' && request.method === 'GET') {
          const current = await sync.read(id, document.generation);
          return await exportDocument({
            store,
            documentId: id,
            title: document.title,
            body: current.blocks,
            origin: url.origin,
          });
        }
        if (path[3] === 'conversations' && request.method === 'POST') {
          const c = {
            id: crypto.randomUUID(),
            documentId: id,
            title: `Chat ${store.db.select().from(schema.conversations).where(eq(schema.conversations.documentId, id)).all().length + 1}`,
            createdAt: Date.now(),
          };
          const created = store.db
            .insert(schema.conversations)
            .values(c)
            .returning()
            .get();
          store.emit('documents', id);
          return json(created, 201);
        }
        if (path[3] === 'completion' && request.method === 'POST') {
          const body = z
            .object({
              prompt: z.string().max(30000),
              suffix: z.string().max(1500).default(''),
            })
            .passthrough()
            .parse(await request.json());
          return ai.complete(id, body.prompt, body.suffix, request.signal);
        }
        if (path[3] === 'learn-style' && request.method === 'POST') {
          const proposal = await ai.learnStyle(id, request.signal);
          const project = store.db
            .select()
            .from(schema.projects)
            .where(eq(schema.projects.id, proposal.projectId))
            .get();
          if (!project) throw new AppError(404, 'Project not found');
          return json({ ...proposal, projectName: project.name });
        }
        if (path[3] === 'title-alternatives' && request.method === 'POST') {
          const input = z
            .object({ currentTitle: z.string().max(300) })
            .parse(await request.json());
          return json(
            await ai.titleAlternatives(id, input.currentTitle, request.signal),
          );
        }
        if (path[3] === 'review' && request.method === 'POST') {
          const input = reviewInputSchema.parse(await request.json());
          return json(await ai.reviewDocument(id, input, request.signal));
        }
        if (path[3] === 'refine' && request.method === 'POST') {
          const input = z
            .object({
              text: z.string().min(1).max(10000),
              instruction: z.string().trim().min(1).max(2000),
            })
            .parse(await request.json());
          return json(
            await ai.refine(id, input.text, input.instruction, request.signal),
          );
        }
        if (path[3] === 'write' && request.method === 'POST') {
          const input = z
            .object({
              instruction: z.string().trim().min(1).max(2000),
              prefix: z.string().max(3000),
              suffix: z.string().max(1000),
            })
            .parse(await request.json());
          return json(await ai.write(id, input, request.signal));
        }
        if (path[3] === 'alternatives' && request.method === 'POST') {
          const b = z
            .object({
              text: z.string().min(1).max(10000),
            })
            .parse(await request.json());
          return json(await ai.alternatives(id, b.text, request.signal));
        }
      }
      if (path[1] === 'conversations' && id) {
        const conversation = store.db
          .select()
          .from(schema.conversations)
          .where(eq(schema.conversations.id, id))
          .get();
        if (!conversation) throw new AppError(404, 'Conversation not found');
        if (request.method === 'DELETE') {
          await ai.deleteConversation(id);
          return json({ ok: true });
        }
        if (request.method === 'GET')
          return json({
            conversation,
            messages: store.db
              .select()
              .from(schema.messages)
              .where(eq(schema.messages.conversationId, id))
              .orderBy(asc(schema.messages.createdAt))
              .all(),
            runs: store.db
              .select()
              .from(schema.runs)
              .where(eq(schema.runs.conversationId, id))
              .orderBy(asc(schema.runs.createdAt), asc(schema.runs.id))
              .all(),
          });
        if (request.method === 'PATCH')
          return json(renameConversation(store, id, await request.json()));
        if (request.method === 'POST') {
          const b = z
            .object({
              message: z.string().min(1).max(50000),
              passages: z.array(chatPassageSchema).max(5).default([]),
              editorContext: chatEditorContextSchema.optional(),
            })
            .parse(await request.json());
          if (
            b.editorContext &&
            (b.editorContext.documentId !== conversation.documentId ||
              b.editorContext.generation !==
                store.getDocument(conversation.documentId).generation)
          )
            throw new AppError(
              400,
              'Editor context belongs to another document version',
            );
          for (const passage of [
            ...b.passages,
            ...(b.editorContext?.passage ? [b.editorContext.passage] : []),
          ]) {
            if (passage.documentId !== conversation.documentId)
              throw new AppError(
                400,
                'Referenced passage belongs to another document',
              );
            await sync.readPassage(passage);
          }
          return json(
            ai.enqueue(
              id,
              encodeChatMessage(b.message, b.passages, b.editorContext),
            ),
            202,
          );
        }
      }
      if (path[1] === 'runs' && id && !path[3] && request.method === 'PATCH') {
        const { action } = z
          .object({ action: z.enum(['up', 'down', 'steer', 'cancel']) })
          .parse(await request.json());
        if (action === 'steer') ai.steer(id);
        else if (action === 'cancel') ai.cancelQueued(id);
        else ai.moveQueued(id, action);
        return json({ ok: true });
      }
      if (path[1] === 'runs' && id && request.method === 'DELETE') {
        ai.stop(id);
        store.emit('run', null, { id });
        return json({ ok: true });
      }
      if (
        path[1] === 'documents' &&
        id &&
        path[3] === 'images' &&
        !path[4] &&
        request.method === 'POST'
      ) {
        return json(
          await importImage(
            store,
            dataDir,
            id,
            imageImportSchema.parse(await request.json()),
          ),
          201,
        );
      }
      if (
        path[1] === 'documents' &&
        id &&
        path[3] === 'images' &&
        request.method === 'POST'
      ) {
        store.row(id);
        const input = z
          .object({
            source: z.string().max(1_900_000).default(''),
            prompt: z.string().trim().min(1).max(6000).optional(),
          })
          .parse(await request.json());
        if (path[4] === 'prepare')
          return json(await prepareImage(store, dataDir, id, input.source));

        if (path[4] === 'generate' && input.prompt)
          return json(await ai.generateImage(id, input.prompt, request.signal));
        if (path[4] === 'alt')
          return json(await ai.describeImage(id, input.source, request.signal));
        if (path[4] === 'edit' && input.prompt)
          return json(
            await ai.editImage(id, input.source, input.prompt, request.signal),
          );
        throw new AppError(
          400,
          'Choose an image action and provide a prompt for AI editing',
        );
      }
      if (path[1] === 'assets' && id) {
        const asset = store.db
          .select()
          .from(schema.assets)
          .where(eq(schema.assets.id, id))
          .get();
        if (!asset) throw new AppError(404, 'Image not found');
        return new Response(Bun.file(asset.path), {
          headers: {
            'Content-Type': asset.mime,
            'Cache-Control': 'private, max-age=3600',
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      return json({ error: 'Not found' }, 404);
    } catch (error) {
      if (error instanceof z.ZodError)
        return json(
          { error: error.issues[0]?.message ?? 'Invalid request' },
          400,
        );
      return json(
        { error: error instanceof Error ? error.message : 'Request failed' },
        error instanceof AppError ? error.status : 500,
      );
    }
  };
  return {
    api,
    store,
    sync,
    async close() {
      await knowledge.close();
      await ai.close();
      await sync.close();
      store.close();
    },
  };
}
export type Runtime = ReturnType<typeof createRuntime>;
