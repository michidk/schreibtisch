import { useState, useRef, useEffect } from 'react';
import {
  Plate,
  PlateContent,
  PlateElement,
  PlateLeaf,
  usePlateEditor,
  type PlateElementProps,
  type PlateLeafProps,
} from 'platejs/react';
import {
  BasicBlocksPlugin,
  BasicMarksPlugin,
} from '@platejs/basic-nodes/react';
import { LinkPlugin } from '@platejs/link/react';
import { ListPlugin } from '@platejs/list/react';
import { CodeBlockPlugin } from '@platejs/code-block/react';
import { ImagePlugin } from '@platejs/media/react';
import { MarkdownPlugin } from '@platejs/markdown';
import { ContextMenu } from '@base-ui/react/context-menu';
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code,
  Link as LinkIcon,
  List,
  ListOrdered,
  Quote,
  Undo2,
  Redo2,
  WandSparkles,
} from 'lucide-react';
import type { Value } from 'platejs';
import {
  formatSelection,
  type FormattingCommand,
} from '../src/modules/documents/editor-commands';
import { captureLink } from '../src/modules/documents/links';
import { toMarkdown } from '../src/modules/documents/schema';
import { LinkDialog } from '../src/routes/-components/link-dialog';
import { ScrollArea } from '../src/components/ui/scroll-area';
import { IconButton } from '../src/components/icon-button';
import { Button } from '../src/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '../src/components/ui/dropdown-menu';
import { AIUnavailable } from './ai-unavailable';
import { aiActions, type DemoDocument } from './model';

const markComponents = {
  bold: (props: PlateLeafProps) => <PlateLeaf {...props} as="strong" />,
  italic: (props: PlateLeafProps) => <PlateLeaf {...props} as="em" />,
  underline: (props: PlateLeafProps) => <PlateLeaf {...props} as="u" />,
  strikethrough: (props: PlateLeafProps) => <PlateLeaf {...props} as="s" />,
  code: (props: PlateLeafProps) => <PlateLeaf {...props} as="code" />,
};
function LinkElement(props: PlateElementProps) {
  const url = String(props.element.url ?? '');
  return (
    <PlateElement
      {...props}
      as="a"
      attributes={{
        ...props.attributes,
        href: /^(https?:|mailto:|\/|#)/i.test(url) ? url : undefined,
      }}
    />
  );
}
const components = {
  ...markComponents,
  p: (props: PlateElementProps) => <PlateElement {...props} as="p" />,
  h1: (props: PlateElementProps) => <PlateElement {...props} as="h1" />,
  h2: (props: PlateElementProps) => <PlateElement {...props} as="h2" />,
  h3: (props: PlateElementProps) => <PlateElement {...props} as="h3" />,
  blockquote: (props: PlateElementProps) => (
    <PlateElement {...props} as="blockquote" />
  ),
  code_block: (props: PlateElementProps) => (
    <PlateElement {...props} as="pre" />
  ),
  a: LinkElement,
};
const formatting = [
  { id: 'bold', label: 'Bold', icon: Bold },
  { id: 'italic', label: 'Italic', icon: Italic },
  { id: 'underline', label: 'Underline', icon: Underline },
  { id: 'strikethrough', label: 'Strikethrough', icon: Strikethrough },
  { id: 'code', label: 'Inline code', icon: Code },
  { id: 'bullets', label: 'Bullet list', icon: List },
  { id: 'numbered', label: 'Numbered list', icon: ListOrdered },
  { id: 'quote', label: 'Block quote', icon: Quote },
] satisfies { id: FormattingCommand; label: string; icon: typeof Bold }[];

export function DemoEditor({
  document,
  onChange,
  onNote,
  onExportReady,
}: {
  document: DemoDocument;
  onChange: (body: Value) => void;
  onNote: (quote: string) => void;
  onExportReady: (getMarkdown: () => string) => void;
}) {
  const editor = usePlateEditor({
    plugins: [
      BasicBlocksPlugin,
      BasicMarksPlugin,
      LinkPlugin,
      ListPlugin,
      CodeBlockPlugin,
      ImagePlugin,
      MarkdownPlugin,
    ],
    value: document.body,
    override: { components },
  });
  const [link, setLink] = useState<ReturnType<typeof captureLink>>(null);
  const selection = useRef<ReturnType<typeof editor.api.rangeRef> | null>(null);
  useEffect(() => {
    onExportReady(() => toMarkdown(editor));
    return () => {
      selection.current?.unref();
    };
  }, [editor, onExportReady]);
  useEffect(
    () => () => {
      link?.range.unref();
    },
    [link],
  );
  const remember = () => {
    selection.current?.unref();
    selection.current = editor.selection
      ? editor.api.rangeRef(editor.selection)
      : null;
  };
  const restore = () => {
    const range = selection.current?.current;
    if (range) editor.tf.select(range);
  };
  const openLink = () => {
    restore();
    setLink(captureLink(editor));
  };
  const addNote = () => {
    restore();
    onNote(editor.selection ? editor.api.string(editor.selection) : '');
  };
  const history = (name: 'undo' | 'redo') => {
    if (name === 'undo') editor.undo();
    else editor.redo();
  };
  return (
    <Plate editor={editor} onValueChange={() => onChange(editor.children)}>
      <div className="editor-area">
        <ScrollArea
          className="editor-toolbar"
          style={{ position: 'sticky', top: 0 }}
          contentClassName="editor-toolbar-items"
          contentStyle={{ width: 'max-content', minWidth: '100%' }}
          role="toolbar"
          aria-label="Formatting"
        >
          <DropdownMenu
            onOpenChange={(open) => {
              if (open) remember();
            }}
          >
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Text style"
                  onPointerDown={remember}
                />
              }
            >
              Text
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {(
                [
                  { id: 'p', label: 'Text' },
                  { id: 'h1', label: 'Heading 1' },
                  { id: 'h2', label: 'Heading 2' },
                  { id: 'h3', label: 'Heading 3' },
                ] satisfies { id: FormattingCommand; label: string }[]
              ).map((item) => (
                <DropdownMenuItem
                  key={item.id}
                  onClick={() => {
                    restore();
                    formatSelection(editor, item.id);
                  }}
                >
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="toolbar-divider" />
          {formatting.map((item) => (
            <IconButton
              key={item.id}
              aria-label={item.label}
              size="icon-sm"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => formatSelection(editor, item.id)}
            >
              <item.icon />
            </IconButton>
          ))}
          <IconButton
            aria-label="Insert or edit link"
            size="icon-sm"
            onPointerDown={remember}
            onClick={openLink}
          >
            <LinkIcon />
          </IconButton>
          <span className="toolbar-divider" />
          <IconButton
            aria-label="Undo"
            size="icon-sm"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => history('undo')}
          >
            <Undo2 />
          </IconButton>
          <IconButton
            aria-label="Redo"
            size="icon-sm"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => history('redo')}
          >
            <Redo2 />
          </IconButton>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" size="sm" aria-label="AI actions" />
              }
            >
              <WandSparkles size={16} />
              AI
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {aiActions.map((label) => (
                <AIUnavailable key={label} label={label}>
                  <DropdownMenuItem disabled>
                    <s>{label}</s>
                  </DropdownMenuItem>
                </AIUnavailable>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </ScrollArea>
        <ContextMenu.Root
          onOpenChange={(open, details) => {
            if (!open) return;
            if (!editor.selection || !editor.api.isExpanded()) {
              details.cancel();
              return;
            }
            remember();
          }}
        >
          <ContextMenu.Trigger className="demo-editor-surface">
            <PlateContent
              className="document-content"
              aria-label="Document content"
              spellCheck
              autoCorrect="on"
              autoCapitalize="sentences"
            />
          </ContextMenu.Trigger>
          <ContextMenu.Portal>
            <ContextMenu.Positioner className="z-50">
              <ContextMenu.Popup className="selection-menu">
                <ContextMenu.Item onClick={openLink}>
                  Insert / edit link…
                </ContextMenu.Item>
                <ContextMenu.Item onClick={addNote}>Add note</ContextMenu.Item>
                <ContextMenu.Separator className="selection-menu-separator" />
                {aiActions.slice(0, 5).map((label) => (
                  <AIUnavailable key={label} label={label}>
                    <ContextMenu.Item disabled>
                      <s>{label}</s>
                    </ContextMenu.Item>
                  </AIUnavailable>
                ))}
              </ContextMenu.Popup>
            </ContextMenu.Positioner>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      </div>
      {link && (
        <LinkDialog
          editor={editor}
          passage={link}
          onClose={() => setLink(null)}
        />
      )}
    </Plate>
  );
}
