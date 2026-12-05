import { NodeApi, TextApi, type Value, type Descendant } from 'platejs';

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' });
const hasWords = (text: string) =>
  Array.from(words.segment(text)).some((part) => part.isWordLike);

export function documentStatistics(value: Value) {
  const paragraphs: string[] = [];
  let links = 0;
  const visit = (node: Descendant) => {
    if (TextApi.isText(node)) return;
    if (node.type === 'a') links++;
    if (node.type === 'img') return;
    const blocks = node.children.filter(
      (child) => !TextApi.isText(child) && child.type !== 'a',
    );
    if (blocks.length) {
      for (const child of node.children) visit(child);
    } else if (node.type !== 'a') {
      const text = NodeApi.string(node).replaceAll('\u200b', '');
      if (text.trim()) paragraphs.push(text);
      for (const child of node.children) visit(child);
    }
  };
  for (const node of value) visit(node);
  return {
    words: paragraphs.reduce(
      (count, text) =>
        count +
        Array.from(words.segment(text)).filter((part) => part.isWordLike)
          .length,
      0,
    ),
    sentences: paragraphs.reduce(
      (count, text) =>
        count +
        Array.from(sentences.segment(text)).filter((part) =>
          hasWords(part.segment),
        ).length,
      0,
    ),
    paragraphs: paragraphs.length,
    links,
    characters: paragraphs.reduce(
      (count, text) => count + Array.from(characters.segment(text)).length,
      0,
    ),
  };
}
