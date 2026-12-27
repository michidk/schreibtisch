import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { parseHTML } from 'linkedom';
import { CodeBlockPlugin } from '@platejs/code-block/react';
import { createPlateEditor, Plate, PlateContent } from 'platejs/react';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { codeBlockOptions } from '../src/modules/documents/code-blocks';
import {
  CodeBlock,
  CodeLine,
  CodeSyntaxLeaf,
} from '../src/routes/-components/code-block';

test('code blocks render separate editable lines, syntax colors, and language controls', () => {
  const editor = createPlateEditor({
    plugins: [CodeBlockPlugin.configure({ options: codeBlockOptions })],
    override: {
      components: {
        code_block: CodeBlock,
        code_line: CodeLine,
        code_syntax: CodeSyntaxLeaf,
      },
    },
    value: [
      {
        type: 'code_block',
        lang: 'javascript',
        children: [
          { type: 'code_line', children: [{ text: 'const answer = 42;' }] },
          { type: 'code_line', children: [{ text: '' }] },
          { type: 'code_line', children: [{ text: 'console.log(answer);' }] },
        ],
      },
    ],
  });
  const html = renderToStaticMarkup(
    <TooltipProvider>
      <Plate editor={editor}>
        <PlateContent />
      </Plate>
    </TooltipProvider>,
  );
  const document = parseHTML(`<html><body>${html}</body></html>`).document;
  expect(document.querySelector('.document-code-block')?.tagName).toBe('DIV');
  expect(
    document.querySelectorAll('pre code .document-code-line'),
  ).toHaveLength(3);
  expect(document.querySelector('.hljs-keyword')?.textContent).toBe('const');
  expect(document.querySelector('pre')?.getAttribute('spellCheck')).toBe(
    'false',
  );
  expect(
    document.querySelector('[aria-label="Code block language"]'),
  ).not.toBeNull();
  expect(
    document
      .querySelector('.code-block-toolbar')
      ?.getAttribute('contentEditable'),
  ).toBe('false');
  expect(document.querySelector('pre button, pre select')).toBeNull();
  expect(
    document.querySelector('[aria-label="Continue writing after code block"]'),
  ).not.toBeNull();
});
