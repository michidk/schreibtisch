import { CornerDownLeft } from 'lucide-react';
import { PathApi } from 'platejs';
import {
  PlateElement,
  PlateLeaf,
  useReadOnly,
  type PlateElementProps,
  type PlateLeafProps,
} from 'platejs/react';
import { IconButton } from '../../components/icon-button';
import { SelectField } from '../../components/select-field';
import { codeLanguageOptions } from '../../modules/documents/code-blocks';

export function CodeBlock(props: PlateElementProps) {
  const readOnly = useReadOnly();
  const language =
    typeof props.element.lang === 'string' ? props.element.lang : 'plaintext';
  const options = codeLanguageOptions.some(
    (option) => option.value === language,
  )
    ? codeLanguageOptions
    : [...codeLanguageOptions, { value: language, label: language }];
  return (
    <PlateElement {...props} className="document-code-block">
      <div className="code-block-toolbar" contentEditable={false}>
        <label className="code-block-language">
          <span>Language</span>
          <SelectField
            aria-label="Code block language"
            value={language}
            options={options}
            disabled={readOnly}
            onValueChange={(lang) => {
              const path = props.editor.api.findPath(props.element);
              if (path) props.editor.tf.setNodes({ lang }, { at: path });
            }}
          />
        </label>
        <span className="code-block-help">Enter adds a line.</span>
        <IconButton
          aria-label="Continue writing after code block"
          description="Insert a normal paragraph below this code block."
          variant="ghost"
          size="icon-sm"
          disabled={readOnly}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            const path = props.editor.api.findPath(props.element);
            if (!path) return;
            props.editor.tf.insertNodes(
              { type: 'p', children: [{ text: '' }] },
              { at: PathApi.next(path), select: true },
            );
            props.editor.tf.focus();
          }}
        >
          <CornerDownLeft />
        </IconButton>
      </div>
      <pre spellCheck={false} autoCorrect="off" autoCapitalize="off">
        <code>{props.children}</code>
      </pre>
    </PlateElement>
  );
}

export function CodeLine(props: PlateElementProps) {
  return <PlateElement {...props} className="document-code-line" />;
}

export function CodeSyntaxLeaf(props: PlateLeafProps) {
  return (
    <PlateLeaf
      {...props}
      className={
        typeof props.leaf.className === 'string'
          ? props.leaf.className
          : undefined
      }
    />
  );
}
