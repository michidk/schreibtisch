import { useState, useRef, useCallback, useEffect } from 'react';
import { ResponsivePanel } from '../src/components/responsive-panel';
import { useMobileLayout } from '../src/lib/use-mobile-layout';
import {
  Feather,
  Plus,
  Search,
  Download,
  Moon,
  Sun,
  Menu,
  MessageSquare,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { Value } from 'platejs';
import { Button } from '../src/components/ui/button';
import { IconButton } from '../src/components/icon-button';
import { TooltipProvider } from '../src/components/ui/tooltip';
import { ScrollArea } from '../src/components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '../src/components/ui/dialog';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Textarea } from '../src/components/ui/textarea';
import { CommandPalette } from '../src/components/command-palette';
import { useHotkey } from '@tanstack/react-hotkeys';
import { documentStatistics } from '../src/modules/documents/statistics';
import { DemoEditor } from './editor';
import {
  sampleDocuments,
  newDocument,
  type DemoDocuments,
  type DemoNote,
} from './model';

export function DemoApp() {
  const mobile = useMobileLayout();
  const [documents, setDocuments] = useState<DemoDocuments>(sampleDocuments);
  const [active, setActive] = useState(() => documents[0].id);
  const [dark, setDark] = useState(
    () => matchMedia('(prefers-color-scheme: dark)').matches,
  );
  const [left, setLeft] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);
  const [right, setRight] = useState(false);
  const [command, setCommand] = useState(false);
  const [reset, setReset] = useState(false);
  const [note, setNote] = useState<DemoNote | null>(null);
  const markdown = useRef<(() => string) | null>(null);
  const current = documents.find((item) => item.id === active) ?? documents[0];
  const statistics = documentStatistics(current.body);
  const patch = (change: {
    title?: string;
    body?: Value;
    notes?: DemoNote[];
  }) =>
    setDocuments((items) => [
      items[0].id === current.id ? { ...items[0], ...change } : items[0],
      ...items
        .slice(1)
        .map((item) =>
          item.id === current.id ? { ...item, ...change } : item,
        ),
    ]);
  const create = () => {
    const item = newDocument();
    setDocuments((items) => [...items, item]);
    setActive(item.id);
    setLeft(false);
  };
  const select = (id: string) => {
    markdown.current = null;
    setActive(id);
    setLeft(false);
  };
  const exportDocument = () => {
    if (!markdown.current) return;
    const url = URL.createObjectURL(
      new Blob([markdown.current()], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = window.document.createElement('a');
    anchor.href = url;
    anchor.download = `${current.title.replace(/[^\p{L}\p{N}\s_-]/gu, '').trim() || 'document'}.md`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const onExportReady = useCallback((getMarkdown: () => string) => {
    markdown.current = getMarkdown;
  }, []);
  useHotkey('Mod+K', () => setCommand((value) => !value), {
    ignoreInputs: false,
    requireReset: true,
  });
  return (
    <>
      <TooltipProvider>
        <div className="demo-shell">
          <div className="demo-banner" role="status">
            <strong>Demo mode</strong>
            <span>
              Nothing is saved. Try editing; reloading resets everything. AI
              features are unavailable.
            </span>
            <a
              href="https://github.com/michidk/schreibtisch"
              target="_blank"
              rel="noreferrer"
            >
              Get Schreibtisch
            </a>
          </div>
          <div className="writing-app demo-writing-app">
            <ResponsivePanel
              open={!mobile || left}
              onOpenChange={setLeft}
              side="left"
              label="Documents"
              className="document-sidebar demo-document-sidebar"
            >
              <div className="brand">
                <Feather size={19} />
                <span>Schreibtisch</span>
              </div>
              <Button
                variant="outline"
                className="demo-search"
                onClick={() => {
                  setLeft(false);
                  setCommand(true);
                }}
              >
                <Search size={15} />
                Find a document <kbd>⌘K</kbd>
              </Button>
              <div className="demo-project-heading">
                <span>Try it out</span>
                <IconButton aria-label="New document" onClick={create}>
                  <Plus />
                </IconButton>
              </div>
              <ScrollArea className="demo-document-list">
                {documents.map((item) => (
                  <button
                    key={item.id}
                    className={`document-item ${current.id === item.id ? 'active' : ''}`}
                    onClick={() => select(item.id)}
                  >
                    {item.title || 'Untitled document'}
                  </button>
                ))}
              </ScrollArea>
              <div className="demo-sidebar-footer">
                <Button variant="ghost" onClick={() => setReset(true)}>
                  <RotateCcw size={14} />
                  Reset demo
                </Button>
              </div>
            </ResponsivePanel>
            <section className="writing-area">
              <header className="topbar">
                <div className="topbar-left">
                  <IconButton
                    className="demo-mobile-menu"
                    aria-label="Show documents"
                    onClick={() => {
                      setLeft((value) => !value);
                      setRight(false);
                    }}
                  >
                    <Menu />
                  </IconButton>
                  <span>Try it out</span>
                </div>
                <div className="topbar-actions">
                  <IconButton
                    aria-label="Export Markdown"
                    onClick={exportDocument}
                  >
                    <Download />
                  </IconButton>
                  <IconButton
                    aria-label={dark ? 'Use light theme' : 'Use dark theme'}
                    onClick={() => setDark((value) => !value)}
                  >
                    {dark ? <Sun /> : <Moon />}
                  </IconButton>
                  <IconButton
                    aria-label={right ? 'Hide notes' : 'Show notes'}
                    onClick={() => {
                      setRight((value) => !value);
                      setLeft(false);
                    }}
                  >
                    <MessageSquare />
                  </IconButton>
                </div>
              </header>
              <div className="document-title">
                <input
                  aria-label="Document title"
                  value={current.title}
                  placeholder="Untitled document"
                  onChange={(event) => patch({ title: event.target.value })}
                />
                <div className="demo-document-label">
                  <span className="tag-badge">
                    <span className="tag-dot" />
                    draft
                  </span>
                </div>
              </div>
              <DemoEditor
                key={current.id}
                document={current}
                onChange={(body) => patch({ body })}
                onExportReady={onExportReady}
                onNote={(quote) => {
                  setNote({ id: crypto.randomUUID(), text: '', quote });
                  setRight(false);
                }}
              />
              <footer className="document-statistics">
                <span>{statistics.words} words</span>
                <span>{statistics.sentences} sentences</span>
                <span>{statistics.paragraphs} paragraphs</span>
                <span>{statistics.links} links</span>
              </footer>
            </section>
            <ResponsivePanel
              open={right}
              onOpenChange={setRight}
              side="right"
              label="Notes"
              className="context-sidebar demo-notes"
            >
              <div className="demo-notes-heading">
                <h2>Notes</h2>
                <IconButton
                  aria-label="Add note"
                  onClick={() =>
                    setNote({ id: crypto.randomUUID(), text: '', quote: '' })
                  }
                >
                  <Plus />
                </IconButton>
              </div>
              <ScrollArea className="demo-note-list">
                {current.notes.length === 0 && !note && (
                  <p className="pane-hint">
                    Select text and add a note, or create one here.
                  </p>
                )}
                {current.notes.map((item) => (
                  <article className="demo-note" key={item.id}>
                    {item.quote && <blockquote>{item.quote}</blockquote>}
                    <div className="markdown-content">
                      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>
                        {item.text}
                      </ReactMarkdown>
                    </div>
                    <IconButton
                      size="icon-xs"
                      aria-label="Delete note"
                      onClick={() =>
                        patch({
                          notes: current.notes.filter(
                            (entry) => entry.id !== item.id,
                          ),
                        })
                      }
                    >
                      <Trash2 />
                    </IconButton>
                  </article>
                ))}
              </ScrollArea>
            </ResponsivePanel>
          </div>
        </div>
        <Dialog
          open={note !== null}
          onOpenChange={(open) => {
            if (!open) setNote(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>New note</DialogTitle>
            </DialogHeader>
            {note?.quote && <blockquote>{note.quote}</blockquote>}
            <Textarea
              aria-label="Note text"
              value={note?.text ?? ''}
              autoFocus
              onChange={(event) =>
                setNote(
                  (current) =>
                    current && { ...current, text: event.target.value },
                )
              }
            />
            <div className="dialog-actions">
              <Button variant="ghost" onClick={() => setNote(null)}>
                Cancel
              </Button>
              <Button
                disabled={!note?.text.trim()}
                onClick={() => {
                  if (note) patch({ notes: [...current.notes, note] });
                  setNote(null);
                }}
              >
                Add note
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        <Dialog open={reset} onOpenChange={setReset}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Reset demo?</DialogTitle>
            </DialogHeader>
            <p>
              This discards your changes and restores the sample documents.
              Export your writing first if you want to keep it.
            </p>
            <div className="dialog-actions">
              <Button variant="ghost" onClick={() => setReset(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  const samples = sampleDocuments();
                  setDocuments(samples);
                  select(samples[0].id);
                  setReset(false);
                }}
              >
                Reset demo
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        <CommandPalette
          open={command}
          onOpenChange={setCommand}
          commands={[
            { id: 'new', label: 'New document', group: 'Actions', run: create },
            {
              id: 'export',
              label: 'Export Markdown',
              group: 'Actions',
              run: exportDocument,
            },
            {
              id: 'notes',
              label: 'Show notes',
              group: 'Actions',
              run: () => setRight(true),
            },
            {
              id: 'reset',
              label: 'Reset demo',
              group: 'Actions',
              run: () => setReset(true),
            },
            ...documents.map((item) => ({
              id: item.id,
              label: item.title || 'Untitled document',
              group: 'Documents',
              run: () => select(item.id),
            })),
          ]}
        />
      </TooltipProvider>
    </>
  );
}
