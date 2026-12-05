import type { Value } from 'platejs';
import { z } from 'zod';
import {
  documentDetailSchema,
  projectSchema,
  type Document,
} from '../src/lib/api';
import { sampleDocuments } from './model';
import { defaultFooterItems } from '../src/modules/settings/schema';
import { emptyKnowledge } from '../src/modules/documents/knowledge';
import {
  createDocumentEditor,
  toMarkdown,
  fromMarkdown,
} from '../src/modules/documents/schema';
import { tagSchema, tagAssignmentSchema } from '../src/modules/tags/schema';
import { propertySettingsSchema } from '../src/modules/metadata/definitions';
import { taskNames } from '../src/modules/ai/config';

const fields = z.record(z.string(), z.unknown());
export function createStore() {
  const project = projectSchema.parse({
    id: crypto.randomUUID(),
    name: 'My writing',
    archived: false,
    revision: 1,
    instructions: '',
  });
  const documents = new Map<string, Document>();
  const bodies = new Map<string, Value>();
  for (const sample of sampleDocuments()) {
    documents.set(sample.id, makeDocument(sample.id, project.id, sample.title));
    bodies.set(sample.id, sample.body);
  }
  const draft = tagSchema.parse({
    id: crypto.randomUUID(),
    projectId: null,
    name: 'draft',
    color: '#94a3b8',
    description: 'Work in progress',
    revision: 1,
  });
  return {
    documents,
    bodies,
    images: new Map<string, string>(),
    projects: new Map([[project.id, project]]),
    settings: new Map<string, unknown>([
      ['/api/default-document-tags', { tagIds: [draft.id], revision: 1 }],
    ]),
    versions: new Map<
      string,
      { id: string; reason: string; createdAt: number; markdown: string }[]
    >(),
    tags: new Map<string, z.infer<typeof tagSchema>>([[draft.id, draft]]),
    assignments: new Map<string, z.infer<typeof tagAssignmentSchema>[]>(),
  };
}
function makeDocument(id: string, projectId: string, title: string) {
  const now = Date.now();
  return documentDetailSchema.parse({
    id,
    projectId,
    title,
    generation: 1,
    revision: 1,
    commitRevision: 0,
    instructions: '',
    metadata: {},
    references: [],
    archived: false,
    createdAt: now,
    updatedAt: now,
    savedAt: now,
    notes: [],
    conversations: [],
    assets: [],
  });
}
export const store = createStore();
const json = (value: unknown, status = 200) => Response.json(value, { status });
const unavailable = () =>
  json(
    {
      error:
        'This feature cannot be used in demo mode. Run the self-hosted app to connect an AI provider.',
    },
    403,
  );
export async function handleRequest(
  url: URL,
  init: RequestInit = {},
  state = store,
): Promise<Response> {
  const method = init.method ?? 'GET';
  const body =
    typeof init.body === 'string' ? fields.parse(JSON.parse(init.body)) : {};
  const parts = url.pathname.split('/').filter(Boolean).slice(1);
  const [resource, id, action, childId, operation] = parts;
  const write = method !== 'GET';
  if (resource === 'project-index')
    return json({
      documents: [...state.documents.values()].filter(
        (d) => !d.archived && !state.projects.get(d.projectId)?.archived,
      ),
      projects: [...state.projects.values()].map((p) => ({
        ...p,
        documentCount: [...state.documents.values()].filter(
          (d) => d.projectId === p.id,
        ).length,
      })),
      documentTags: Object.fromEntries(
        [...state.documents.keys()].map((id) => [
          id,
          (state.assignments.get(id) ?? [])
            .filter((a) => a.kind === 'document' && a.id === id)
            .flatMap((a) => {
              const tag = state.tags.get(a.tagId);
              return tag
                ? [{ id: tag.id, name: tag.name, color: tag.color }]
                : [];
            }),
        ]),
      ),
      instructions: {
        key: 'instructions',
        ...fields.parse(
          state.settings.get('/api/instructions') ?? { value: '', revision: 1 },
        ),
      },
      aiAvailable: false,
      aiCapabilities: { completion: false, editing: false },
    });
  if (resource === 'archived')
    return json([...state.documents.values()].filter((d) => d.archived));
  if (resource === 'projects') {
    if (!id) {
      const p = projectSchema.parse({
        ...body,
        id: crypto.randomUUID(),
        archived: false,
        revision: 1,
        instructions: '',
      });
      state.projects.set(p.id, p);
      return json(p);
    }
    const p = state.projects.get(id);
    if (!p) return json({ error: 'Project not found' }, 404);
    if (method === 'DELETE') {
      if ([...state.documents.values()].some((d) => d.projectId === id))
        return json(
          { error: 'Archive projects containing documents instead.' },
          409,
        );
      state.projects.delete(id);
    } else
      state.projects.set(
        id,
        projectSchema.parse({
          ...p,
          ...body,
          archived: action ? action === 'archive' : p.archived,
          revision: p.revision + 1,
        }),
      );
    return json({ ok: true });
  }
  if (resource === 'documents') {
    if (!id) {
      const d = makeDocument(
        crypto.randomUUID(),
        z.string().parse(body.projectId),
        typeof body.title === 'string' ? body.title : 'Untitled',
      );
      state.documents.set(d.id, d);
      const defaults = fields.parse(
        state.settings.get('/api/default-document-tags') ?? { tagIds: [] },
      );
      state.assignments.set(
        d.id,
        z
          .array(z.string())
          .parse(defaults.tagIds)
          .filter((id) => state.tags.has(id))
          .map((tagId) => ({ tagId, kind: 'document', id: d.id })),
      );
      return json(d);
    }
    const d = state.documents.get(id);
    if (!d) return json({ error: 'Document not found' }, 404);
    if (!action) {
      if (method === 'DELETE') {
        state.documents.delete(id);
        state.bodies.delete(id);
        return json({ ok: true });
      }
      if (write)
        state.documents.set(
          id,
          documentDetailSchema.parse({
            ...d,
            ...body,
            revision: d.revision + 1,
            updatedAt: Date.now(),
          }),
        );
      return json({ ...state.documents.get(id), ok: true });
    }
    if (action === 'archive' || action === 'unarchive') {
      d.archived = action === 'archive';
      return json({ ok: true });
    }
    if (action === 'duplicate') {
      const copy = {
        ...structuredClone(d),
        id: crypto.randomUUID(),
        title: `${d.title} (copy)`,
        createdAt: Date.now(),
      };
      state.documents.set(copy.id, copy);
      state.bodies.set(copy.id, structuredClone(state.bodies.get(id) ?? []));
      return json(copy);
    }
    if (
      action === 'images' &&
      method === 'POST' &&
      (!childId || childId === 'prepare')
    ) {
      const source = z.string().parse(body.source);
      if (!source.startsWith('data:image/'))
        return json(
          {
            error:
              'Upload an image to edit it in the demo. Remote image import requires the self-hosted server.',
          },
          403,
        );
      if (!childId) {
        const asset = {
          id: crypto.randomUUID(),
          name: typeof body.name === 'string' ? body.name : 'Uploaded image',
          mime: source.slice(5, source.indexOf(';')),
        };
        d.assets.push(asset);
        state.images.set(asset.id, source);
      }
      return json({ url: source });
    }
    if (action === 'notes') {
      if (!childId) {
        const now = Date.now();
        const n = {
          id: typeof body.id === 'string' ? body.id : crypto.randomUUID(),
          documentId: id,
          body: '',
          archived: false,
          anchor: null,
          revision: 1,
          createdAt: now,
          updatedAt: now,
          ...body,
          title:
            typeof body.title === 'string' && body.title.trim()
              ? body.title
              : new Date(now).toLocaleDateString(),
        };
        d.notes.push(documentDetailSchema.shape.notes.element.parse(n));
        return json(n);
      }
      const n = d.notes.find((n) => n.id === childId);
      if (!n) return json({ error: 'Note not found' }, 404);
      if (method === 'DELETE')
        d.notes = d.notes.filter((n) => n.id !== childId);
      else
        Object.assign(
          n,
          body,
          { revision: n.revision + 1, updatedAt: Date.now() },
          operation === 'archive' ? { archived: true } : {},
        );
      return json({ ...n, ok: true });
    }
    if (action === 'references') {
      if (!childId) {
        const r = {
          ...body,
          id: crypto.randomUUID(),
          title:
            typeof body.title === 'string' && body.title.trim()
              ? body.title
              : typeof body.url === 'string'
                ? new URL(body.url).hostname
                : '',
          excerpt: '',
          description: '',
          icon: '',
          notes: typeof body.notes === 'string' ? body.notes : '',
        };
        d.references.push(
          documentDetailSchema.shape.references.element.parse(r),
        );
        return json(r);
      }
      if (method === 'DELETE')
        d.references = d.references.filter((r) => r.id !== childId);
      else {
        const r = d.references.find((r) => r.id === childId);
        if (r) Object.assign(r, body);
      }
      d.revision++;
      return method === 'DELETE'
        ? json({ ok: true })
        : json(d.references.find((r) => r.id === childId));
    }
    if (action === 'metadata-properties') {
      const global = propertySettingsSchema.parse(
        state.settings.get('properties:global') ?? { fields: [], revision: 1 },
      );
      const project = propertySettingsSchema.parse(
        state.settings.get(`properties:${d.projectId}`) ?? {
          fields: [],
          revision: 1,
        },
      );
      return json([
        ...global.fields.map((f) => ({ ...f, projectId: null })),
        ...project.fields.map((f) => ({ ...f, projectId: d.projectId })),
      ]);
    }
    if (action === 'restore') {
      const version = state.versions
        .get(id)
        ?.find((v) => v.id === body.versionId);
      if (!version) return json({ error: 'Version not found' }, 404);
      state.bodies.set(id, fromMarkdown(version.markdown));
      d.generation++;
      return json({ ok: true });
    }
    if (action === 'tags') {
      if (write) {
        const assigned = state.assignments.get(id) ?? [];
        const target = fields.parse(body.target);
        const entry = tagAssignmentSchema.parse({
          tagId: body.tagId,
          kind: target.kind,
          id: target.id,
        });
        const remaining = assigned.filter(
          (a) => JSON.stringify(a) !== JSON.stringify(entry),
        );
        state.assignments.set(
          id,
          body.applied ? [...remaining, entry] : remaining,
        );
        return json({ ok: true });
      }
      return json({
        tags: [...state.tags.values()],
        assignments: state.assignments.get(id) ?? [],
      });
    }
    if (action === 'versions') {
      const versions = state.versions.get(id) ?? [];
      if (write) {
        const v = {
          id: crypto.randomUUID(),
          reason:
            typeof body.reason === 'string' ? body.reason : 'Manual snapshot',
          createdAt: Date.now(),
          markdown: toMarkdown(createDocumentEditor(state.bodies.get(id))),
        };
        state.versions.set(id, [v, ...versions]);
        return json([v, ...versions]);
      }
      if (childId) {
        const v = versions.find((v) => v.id === childId);
        if (v && operation === 'export')
          return markdownResponse(v.markdown, d.title);
        const previous =
          versions[versions.findIndex((v) => v.id === childId) + 1] ?? null;
        return v
          ? json({ ...v, previous })
          : json({ error: 'Version not found' }, 404);
      }
      return json(versions);
    }
    if (action === 'export')
      return markdownResponse(
        toMarkdown(createDocumentEditor(state.bodies.get(id))),
        d.title,
      );
    if (action === 'knowledge')
      return setting(`knowledge:${id}`, emptyKnowledge());
    return unavailable();
  }
  if (resource === 'tags') {
    if (!write) return json([...state.tags.values()]);
    if (method === 'DELETE' && id) {
      state.tags.delete(id);
      return json({ ok: true });
    }
    const tag = tagSchema.parse({
      ...state.tags.get(id ?? ''),
      ...body,
      id: id ?? crypto.randomUUID(),
      projectId: body.projectId ?? url.searchParams.get('projectId'),
      revision: (state.tags.get(id ?? '')?.revision ?? 0) + 1,
    });
    state.tags.set(tag.id, tag);
    return json(tag);
  }
  if (resource === 'settings') {
    if (!id)
      return json({
        instructions: state.settings.get('/api/instructions') ?? {
          value: '',
          revision: 1,
        },
        ai: {
          value: {
            chatModel: 'Unavailable in demo',
            completionModel: 'Unavailable in demo',
            imageModel: 'Unavailable in demo',
          },
          revision: 1,
        },
        aiAvailable: false,
      });
    if (id === 'footer')
      return setting(url.pathname, { value: defaultFooterItems, revision: 1 });
    if (id === 'shortcuts')
      return setting(url.pathname, { value: {}, revision: 1 });
    if (id === 'providers')
      return setting(url.pathname, {
        value: {
          providers: [],
          tasks: Object.fromEntries(
            taskNames.map((name) => [name, { providerId: '', model: '' }]),
          ),
          refineVoice: false,
          automaticKnowledge: false,
        },
        revision: 1,
        credentials: {},
      });
  }
  if (resource === 'writing-style')
    return setting(url.pathname, {
      specification: '',
      summary: '',
      revision: 1,
    });
  if (resource === 'instructions')
    return setting(url.pathname, { value: '', revision: 1 });
  if (resource === 'metadata-properties')
    return setting(
      `properties:${url.searchParams.get('projectId') ?? 'global'}`,
      { fields: [], revision: 1 },
    );
  if (resource === 'default-document-tags')
    return setting(url.pathname, { tagIds: [], revision: 1 });
  return unavailable();
  function setting(key: string, initial: unknown) {
    const current = fields.parse(state.settings.get(key) ?? initial);
    const next = write
      ? { ...current, ...body, revision: Number(current.revision) + 1 }
      : current;
    if (write) state.settings.set(key, next);
    return json({ ...next, ok: true });
  }
}

function markdownResponse(markdown: string, title: string) {
  return new Response(markdown, {
    headers: {
      'content-type': 'text/markdown',
      'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(title)}.md`,
    },
  });
}
