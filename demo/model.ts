import type { Value } from 'platejs';
import { fromMarkdown } from '../src/modules/documents/schema';

export type DemoNote = { id: string; text: string; quote: string };
export type DemoDocument = {
  id: string;
  title: string;
  body: Value;
  notes: DemoNote[];
};
export const unavailableMessage =
  'This AI feature cannot be used in demo mode. Run the self-hosted app to connect an AI provider.';
export const aiActions = [
  'Ask AI',
  'Rewrite selection',
  'Alternative wording',
  'Correct grammar',
  'Review document',
  'Autocomplete',
  'Generate titles',
  'Generate image',
  'Learn writing style',
  'Voice input',
] as const;
export function newDocument(
  title = 'Untitled document',
  markdown = '',
): DemoDocument {
  return {
    id: crypto.randomUUID(),
    title,
    body: fromMarkdown(markdown),
    notes: [],
  };
}
export type DemoDocuments = [DemoDocument, ...DemoDocument[]];
export function sampleDocuments(): DemoDocuments {
  return [
    newDocument(
      'A place for your next idea',
      `## Start with a sentence\n\nThe first version does not have to be the final one. Start typing here, or create a new document in the sidebar.\n\nSelect some text to try **bold**, *italic*, lists, and links. Right-click a selection to add a note or see the AI writing actions.\n\n### A small writing ritual\n\n- Write down the idea before polishing it.\n- Give the reader one concrete example.\n- Leave yourself a note about what comes next.\n\n> A rough paragraph is something you can work with. An empty page is still waiting.\n\nThis demo runs entirely in your browser. Nothing is saved: reloading restores these examples. You can export your writing as Markdown before leaving.\n\nLearn more on [GitHub](https://github.com/michidk/schreibtisch).`,
    ),
    newDocument(
      'Turning notes into a story',
      `## What is the piece really about?\n\nI collect more ideas than I finish. A useful question is not “What else could I add?” but “Which idea would I miss if I removed it?”\n\nPick one claim. Give it an example. Let the next paragraph follow from that example.\n\n### Questions for the next pass\n\n1. Is the opening specific enough?\n2. Does each section move the idea forward?\n3. Where would a reader want a source?\n\nTry adding your own ending below.`,
    ),
  ];
}
