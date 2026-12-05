import { useRef } from 'react';
import { TextDictation } from './text-dictation';
import type { ComponentProps, ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Textarea } from './ui/textarea';

export function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown-content">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{
          img: ({ src, alt, title }) =>
            src ? (
              <img
                src={src}
                alt={alt ?? ''}
                title={title}
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            ) : null,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

export function MarkdownEditor({
  onChange,
  value,
  documentId,
  actions,
  ...props
}: Omit<ComponentProps<'textarea'>, 'onChange' | 'value'> & {
  value: string;
  documentId?: string;
  actions?: ReactNode;
  onChange: (value: string) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  return (
    <div
      className={`markdown-editor${documentId || actions ? ' has-toolbar' : ''}${actions ? '' : ' voice-only'}`}
    >
      <Textarea
        {...props}
        ref={input}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {(documentId || actions) && (
        <div className="markdown-editor-toolbar">
          <div className="markdown-editor-actions">{actions}</div>
          {documentId && (
            <div className="markdown-voice">
              <TextDictation
                documentId={documentId}
                target="note"
                input={input}
                value={value}
                onChange={onChange}
                disabled={props.disabled}
                maxLength={props.maxLength}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
