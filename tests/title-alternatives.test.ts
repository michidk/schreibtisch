import { expect, test } from 'bun:test';
import { titleAlternativesSchema } from '../src/modules/documents/title-alternatives';

test('title proposals require five distinct, nonempty, single-line titles within the document title limit', () => {
  const alternatives = {
    direct: 'Reverse engineering old games',
    curious: 'What makes an old game portable?',
    opinionated: 'Porting starts with understanding',
    playful: 'Old games, new tricks',
    unexpected: 'Following the code back home',
  };
  expect(titleAlternativesSchema.parse({ alternatives }).alternatives).toEqual(
    alternatives,
  );
  for (const broken of [
    { ...alternatives, unexpected: alternatives.direct.toUpperCase() },
    { ...alternatives, unexpected: ' ' },
    { ...alternatives, unexpected: 'x'.repeat(301) },
    { ...alternatives, unexpected: 'Two\nlines' },
    { direct: alternatives.direct },
  ])
    expect(
      titleAlternativesSchema.safeParse({ alternatives: broken }).success,
    ).toBe(false);
});
