import { z } from 'zod';
import { YjsEditor } from '@slate-yjs/core';
import {
  TextApi,
  ElementApi,
  RangeApi,
  type NodeEntry,
  type SlateEditor,
  type TRange,
} from 'platejs';
import {
  captureChatPassage,
  chatPassageSchema,
  resolveChatPassage,
} from './chat-passage';

export const highlightTextInputSchema = z.object({
  targets: z
    .array(
      z.object({
        text: z
          .string()
          .min(1)
          .max(10000)
          .refine((text) => !!text.trim()),
        blockId: z.string().min(1).optional(),
      }),
    )
    .min(1)
    .max(5),
});

export const textHighlightSchema = z.object({
  documentId: z.string(),
  generation: z.number().int().positive(),
  passages: z.array(chatPassageSchema).min(1).max(5),
});
export type TextHighlight = z.infer<typeof textHighlightSchema>;

export function locateHighlightText(
  editor: SlateEditor,
  targets: z.infer<typeof highlightTextInputSchema>['targets'],
) {
  const paragraphs = new Map<
    string,
    {
      text: string;
      blockIds: string[];
      segments: { path: number[]; start: number; end: number }[];
    }
  >();
  for (const [node, path] of editor.api.nodes({
    at: [],
    match: TextApi.isText,
  })) {
    if (!TextApi.isText(node) || !node.text) continue;
    if (
      editor.api.above({
        at: path,
        match: (ancestor) =>
          ElementApi.isElement(ancestor) && editor.api.isVoid(ancestor),
      })
    )
      continue;
    const block = editor.api.block({ at: path });
    if (!block) continue;
    const key = JSON.stringify(block[1]);
    let paragraph = paragraphs.get(key);
    if (!paragraph) {
      const blockIds: string[] = [];
      for (let depth = 1; depth <= block[1].length; depth++) {
        const ancestor = editor.api.node(block[1].slice(0, depth))?.[0];
        if (typeof ancestor?.id === 'string') blockIds.push(ancestor.id);
      }
      paragraph = { text: '', blockIds, segments: [] };
      paragraphs.set(key, paragraph);
    }
    paragraph.segments.push({
      path,
      start: paragraph.text.length,
      end: paragraph.text.length + node.text.length,
    });
    paragraph.text += node.text;
  }
  return targets.map((target) => {
    const matches: TRange[] = [];
    for (const paragraph of paragraphs.values()) {
      if (target.blockId && !paragraph.blockIds.includes(target.blockId))
        continue;
      let offset = paragraph.text.indexOf(target.text);
      while (offset !== -1) {
        const end = offset + target.text.length;
        const first = paragraph.segments.find(
          (segment) => segment.start <= offset && offset < segment.end,
        )!;
        const last = paragraph.segments.find(
          (segment) => segment.start < end && end <= segment.end,
        )!;
        matches.push({
          anchor: { path: first.path, offset: offset - first.start },
          focus: { path: last.path, offset: end - last.start },
        });
        if (matches.length > 1)
          throw new Error(
            'Text occurs more than once. Supply a blockId or a longer exact quote.',
          );
        offset = paragraph.text.indexOf(target.text, offset + 1);
      }
    }
    if (!matches.length)
      throw new Error(
        'Text was not found. Read the current document and quote text within one paragraph.',
      );
    return matches[0]!;
  });
}

export function captureTextHighlight(
  editor: SlateEditor,
  documentId: string,
  generation: number,
  targets: z.infer<typeof highlightTextInputSchema>['targets'],
): TextHighlight {
  return {
    documentId,
    generation,
    passages: locateHighlightText(editor, targets).map((range) =>
      captureChatPassage(editor, documentId, generation, range),
    ),
  };
}

const highlightResultSchema = z.object({
  name: z.literal('highlightText'),
  result: textHighlightSchema,
});
export function readTextHighlight(content: string): TextHighlight | null {
  try {
    return highlightResultSchema.parse(JSON.parse(content)).result;
  } catch {
    return null;
  }
}

export function createTextHighlightReceiver() {
  let request: { conversation: string; since: number } | null = null;
  let shown: string | null = null;
  return {
    arm(conversation: string, since = Date.now()) {
      request = { conversation, since };
    },
    reset() {
      request = null;
      shown = null;
    },
    receive(
      conversation: string | null,
      messages: {
        id: string;
        role: string;
        content: string;
        createdAt: number;
      }[],
    ) {
      const pending = request;
      if (!pending || pending.conversation !== conversation) return null;
      const latest = messages
        .filter(
          (message) =>
            message.role === 'tool' &&
            message.createdAt >= pending.since &&
            readTextHighlight(message.content),
        )
        .at(-1);
      if (!latest || latest.id === shown) return null;
      shown = latest.id;
      return readTextHighlight(latest.content);
    },
  };
}

export function createTemporaryHighlight(
  editor: SlateEditor,
  options: {
    documentId: string;
    generation: number;
    onChange: (count: number) => void;
    durationMs?: number;
  },
) {
  let active: {
    text: string;
    range: ReturnType<SlateEditor['api']['rangeRef']>;
  }[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    clearTimeout(timer);
    timer = undefined;
    active.forEach((item) => item.range.unref());
    active = [];
  };
  const clear = () => {
    release();
    options.onChange(0);
  };
  return {
    show(highlight: TextHighlight) {
      textHighlightSchema.parse(highlight);
      if (
        highlight.documentId !== options.documentId ||
        highlight.generation !== options.generation ||
        highlight.passages.some(
          (passage) =>
            passage.documentId !== options.documentId ||
            passage.generation !== options.generation,
        )
      )
        throw new Error('This highlight belongs to another document version.');
      if (YjsEditor.isYjsEditor(editor)) editor.flushLocalChanges();
      const ranges = highlight.passages.map((passage) => ({
        text: passage.text,
        range: resolveChatPassage(editor, passage),
      }));
      release();
      active = ranges.map((item) => ({
        text: item.text,
        range: editor.api.rangeRef(item.range, { affinity: 'inward' }),
      }));
      timer = setTimeout(clear, options.durationMs ?? 10000);
      options.onChange(active.length);
      return ranges[0]!.range;
    },
    decorations(entry: NodeEntry): (TRange & { chatHighlight: boolean })[] {
      if (!TextApi.isText(entry[0])) return [];
      const [node, path] = entry;
      return active.flatMap((item) => {
        const range = item.range.current;
        if (!range || editor.api.string(range) !== item.text) return [];
        const intersection = RangeApi.intersection(range, {
          anchor: { path, offset: 0 },
          focus: { path, offset: TextApi.isText(node) ? node.text.length : 0 },
        });
        return intersection && RangeApi.isExpanded(intersection)
          ? [{ ...intersection, chatHighlight: true }]
          : [];
      });
    },
    clear,
    dispose: release,
  };
}

export function scrollToTextHighlight(
  editor: SlateEditor,
  range: TRange,
  reducedMotion: boolean,
) {
  const element = editor.api.toDOMRange(range)?.startContainer.parentElement;
  element?.scrollIntoView({
    block: 'center',
    inline: 'nearest',
    behavior: reducedMotion ? 'instant' : 'smooth',
  });
}
