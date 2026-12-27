import { tool } from 'ai';
import { z } from 'zod';
import type { ChatPassage } from '../modules/documents/chat-passage';
import {
  createDocumentEditor,
  fingerprint,
  toMarkdown,
} from '../modules/documents/schema';
import type { Collaboration } from './documents';

export const documentSourceInstructions = `Document tools read and write Markdown source, not rendered plain text or editor JSON. Preserve existing source formatting unless asked to change it. Use [label](https://example.com) for links and ![alt text](image-url) for images; headings, lists, tables, block quotes, and fenced code are supported. To embed a supported HTTPS YouTube video or GitHub Gist, put [label](url "schreibtisch:embed") alone in its own paragraph, separated by blank lines. Ordinary links stay links; raw HTML, scripts, and iframes are not an embed format. Read current source before editing; the tools retain the inspected fingerprints for you. Pass only insertable Markdown, without a surrounding code fence. A request to fix or apply corrections authorizes direct targeted edits without requiring a passage attachment. If an edit conflicts, readDocument again, re-evaluate the requested edit against the new source, and retry with its current block ID; never overwrite concurrent changes or ask the author to attach paragraphs just to work around a block conflict.`;

function sourceBlocks(
  blocks: Awaited<ReturnType<Collaboration['read']>>['blocks'],
) {
  return blocks.map((block) => ({
    id: block.id,
    fingerprint: fingerprint(block),
    markdown: toMarkdown(createDocumentEditor([block])),
  }));
}

export function createDocumentTools({
  sync,
  documentId,
  runId,
  generation,
  assertCurrent,
  passages,
}: {
  sync: Collaboration;
  documentId: string;
  runId: string;
  generation: () => number;
  assertCurrent: () => unknown;
  passages: ChatPassage[];
}) {
  const inspectedBlocks = new Map<
    string,
    { generation: number; fingerprint: string }
  >();
  const inspectedPassages = new Map<
    string,
    { generation: number; fingerprint: string }
  >();
  const passageFor = (passageId: string) => {
    const passage = passages.find(
      (item) =>
        item.id === passageId &&
        item.documentId === documentId &&
        item.generation === generation(),
    );
    if (!passage)
      throw new Error(
        'Passage reference not available for this document version',
      );
    return passage;
  };
  return {
    readDocument: tool({
      description:
        'Read the live document as Markdown source, including per-block Markdown and stable IDs. Retains the inspected block fingerprints internally for safe replacements. ' +
        documentSourceInstructions,
      inputSchema: z.object({}),
      execute: async () => {
        assertCurrent();
        const document = await sync.read(documentId, generation());
        inspectedBlocks.clear();
        for (const block of document.blocks)
          inspectedBlocks.set(String(block.id), {
            generation: generation(),
            fingerprint: fingerprint(block),
          });
        return {
          sourceFormat: 'markdown' as const,
          revision: document.revision,
          markdown: document.markdown,
          blocks: sourceBlocks(document.blocks),
        };
      },
    }),
    editDocument: tool({
      description:
        'Append Markdown source or replace exactly one block using its ID from readDocument. Automatically checks that the inspected block is unchanged; do not calculate or copy hashes. Supports links, images, formatting, and supported embeds. Never replace the entire document implicitly. ' +
        documentSourceInstructions,
      inputSchema: z.object({
        mode: z.enum(['append', 'replace']),
        blockId: z.string().min(1).optional(),
        markdown: z.string().max(80000),
      }),
      execute: async (input, { toolCallId }) => {
        assertCurrent();
        const inspected = input.blockId
          ? inspectedBlocks.get(input.blockId)
          : undefined;
        if (
          input.mode === 'replace' &&
          (!inspected || inspected.generation !== generation())
        )
          throw new Error(
            'Read the current document before replacing this block',
          );
        const result = await sync.edit({
          ...input,
          expectedFingerprint: inspected?.fingerprint,
          id: documentId,
          generation: generation(),
          operationId: `${runId}:${toolCallId}`,
        });
        return result.blocks
          ? {
              ...result,
              sourceFormat: 'markdown' as const,
              retryable: true,
              message:
                'The block changed since it was read. ReadDocument again, re-evaluate the requested edit against the current Markdown, and retry using its current block ID. Do not overwrite concurrent changes or require the author to attach a passage.',
              blocks: sourceBlocks(result.blocks),
            }
          : result;
      },
    }),
    readPassage: tool({
      description:
        'Read an attached passage as Markdown source and surrounding Markdown. Retains its inspected fingerprint internally. Use the reference ID from the user message before editing that selection.',
      inputSchema: z.object({ passageId: z.string() }),
      execute: async ({ passageId }) => {
        assertCurrent();
        const passage = await sync.readPassage(passageFor(passageId));
        inspectedPassages.set(passageId, {
          generation: generation(),
          fingerprint: passage.fingerprint,
        });
        return passage;
      },
    }),
    editPassage: tool({
      description:
        'Replace only an attached passage with Markdown source after readPassage. Automatically checks its inspected fingerprint. Supports links, images, formatting, and supported embeds. Preserves content outside the selection and rejects changed selections. ' +
        documentSourceInstructions,
      inputSchema: z.object({
        passageId: z.string(),
        markdown: z.string().max(20000),
      }),
      execute: async ({ passageId, markdown }, { toolCallId }) => {
        assertCurrent();
        const inspected = inspectedPassages.get(passageId);
        if (!inspected || inspected.generation !== generation())
          throw new Error('Read the current passage before editing it');
        return sync.editPassage(
          passageFor(passageId),
          markdown,
          `${runId}:${toolCallId}`,
          inspected.fingerprint,
        );
      },
    }),
  };
}
