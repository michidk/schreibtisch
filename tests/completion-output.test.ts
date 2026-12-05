import { expect, test } from 'bun:test';
import { completionText } from '../src/modules/documents/completion-output';

test('autocomplete exposes only continuation text throughout a streamed response', () => {
  const response =
    'Here is the result: <completion> a useful next thought.</completion> Extra commentary';
  let previous = '';
  for (let index = 0; index <= response.length; index++) {
    const text = completionText(response.slice(0, index));
    expect(' a useful next thought.'.startsWith(text)).toBe(true);
    expect(text.startsWith(previous)).toBe(true);
    previous = text;
  }
  expect(previous).toBe(' a useful next thought.');
});

test('commentary and abstentions produce no ghost text', () => {
  expect(completionText('I notice structural issues in the prefix.')).toBe('');
  expect(completionText('<completion></completion>')).toBe('');
});
