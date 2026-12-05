import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, Trash2, Plus, Pencil } from 'lucide-react';
import { api, okSchema } from '../../../../../lib/api';
import {
  knowledgeSchema,
  type DocumentKnowledge,
} from '../../../../../modules/documents/knowledge';
import { Markdown } from '../../../../../components/markdown';
import { Button } from '../../../../../components/ui/button';
import { IconButton } from '../../../../../components/icon-button';
import { ScrollArea } from '../../../../../components/ui/scroll-area';

export function KnowledgePane({ documentId }: { documentId: string }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['knowledge', documentId],
    queryFn: () =>
      api(`/api/documents/${documentId}/knowledge`, knowledgeSchema),
    refetchInterval: (query) =>
      query.state.data?.status === 'running' ? 2000 : false,
  });
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (terms: DocumentKnowledge['terms']) => {
    if (!query.data) return;
    setBusy(true);
    setError('');
    try {
      client.setQueryData(
        ['knowledge', documentId],
        await api(`/api/documents/${documentId}/knowledge`, knowledgeSchema, {
          method: 'PUT',
          body: { terms, revision: query.data.revision },
        }),
      );
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save terms');
      throw error;
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollArea className="pane-scroll">
      <div className="knowledge-heading">
        <h2>Knowledge & terms</h2>
        <IconButton
          capability="ai"
          aria-label="Refresh document knowledge"
          description="Summarize the saved article, notes, and references and detect distinctive terms. Uses your Document knowledge model."
          disabled={busy || query.data?.status === 'running'}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await api(`/api/documents/${documentId}/knowledge`, okSchema, {
                method: 'POST',
                body: {},
              });
              await query.refetch();
            } catch (error) {
              setError(
                error instanceof Error
                  ? error.message
                  : 'Could not refresh knowledge',
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <RefreshCw />
        </IconButton>
      </div>
      <p className="pane-hint">
        Shared context for autocomplete, rewriting, chat, and voice refinement.
      </p>
      {(error || query.error || query.data?.error) && (
        <p role="alert" className="field-conflict">
          {error || query.error?.message || query.data?.error}
        </p>
      )}
      {query.isPending && <p>Loading knowledge…</p>}
      {query.data && (
        <>
          <p className="pane-hint" role="status">
            {query.data.status === 'running'
              ? 'Updating knowledge…'
              : query.data.updatedAt
                ? `Updated ${new Date(query.data.updatedAt).toLocaleString()}${query.data.stale ? ' · Changes since last summary' : ''}`
                : 'Refresh to build a summary of this document.'}
          </p>
          {query.data.summary && <Markdown>{query.data.summary}</Markdown>}
          <div className="pane-heading knowledge-terms-title">
            <h3>
              Special terms{' '}
              <span className="count">{query.data.terms.length}</span>
            </h3>
            <IconButton
              aria-label="Add special term"
              description="Set a preferred spelling, meaning, and spoken aliases."
              disabled={busy || adding}
              onClick={() => setAdding(true)}
            >
              <Plus />
            </IconButton>
          </div>
          <p className="pane-hint">
            Preferred spelling, meaning, and spoken aliases. Your edits are
            preserved when knowledge refreshes. Removed terms will not be added
            again automatically.
          </p>
          {adding && (
            <div className="new-term-form">
              <TermForm
                disabled={busy}
                onSave={async (term) => {
                  await save([...query.data!.terms, term]);
                  setAdding(false);
                }}
              />
              <Button
                size="xs"
                variant="ghost"
                disabled={busy}
                onClick={() => setAdding(false)}
              >
                Cancel
              </Button>
            </div>
          )}
          {!adding && !query.data.terms.length && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setAdding(true)}
            >
              <Plus /> Add your first term
            </Button>
          )}
          {query.data.terms.map((term) => (
            <TermCard
              key={term.id}
              term={term}
              disabled={busy}
              onSave={(updated) =>
                save(
                  query.data!.terms.map((item) =>
                    item.id === term.id ? updated : item,
                  ),
                )
              }
              onDelete={() =>
                save(query.data!.terms.filter((item) => item.id !== term.id))
              }
            />
          ))}
        </>
      )}
    </ScrollArea>
  );
}
function TermCard({
  term,
  disabled,
  onSave,
  onDelete,
}: {
  term: DocumentKnowledge['terms'][number];
  disabled: boolean;
  onSave: (term: DocumentKnowledge['terms'][number]) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [original, setOriginal] = useState(term);
  const changedElsewhere = JSON.stringify(original) !== JSON.stringify(term);
  const [removing, setRemoving] = useState(false);
  if (editing)
    return (
      <div className="knowledge-term-card">
        {changedElsewhere && (
          <p role="alert" className="field-conflict">
            This term changed elsewhere. Cancel and reopen it to use the latest
            version. Your unsaved text remains below.
          </p>
        )}
        <TermForm
          term={original}
          disabled={disabled || changedElsewhere}
          onSave={async (updated) => {
            if (changedElsewhere) return;
            await onSave(updated);
            setEditing(false);
          }}
        />
        <Button
          size="xs"
          variant="ghost"
          disabled={disabled}
          onClick={() => setEditing(false)}
        >
          Cancel
        </Button>
      </div>
    );
  return (
    <article className="knowledge-term-card">
      <div className="pane-heading">
        <strong>{term.term}</strong>
        <div className="pane-actions">
          <IconButton
            aria-label={`Edit ${term.term}`}
            disabled={disabled}
            onClick={() => {
              setOriginal(term);
              setEditing(true);
            }}
          >
            <Pencil />
          </IconButton>
          <IconButton
            aria-label={`Remove ${term.term}`}
            description="Remove the term and prevent automatic detection from adding it again."
            disabled={disabled}
            onClick={() => setRemoving(true)}
          >
            <Trash2 />
          </IconButton>
        </div>
      </div>
      {term.definition && <p>{term.definition}</p>}
      {term.aliases.length > 0 && (
        <p className="pane-hint">Spoken as: {term.aliases.join(', ')}</p>
      )}
      {removing && (
        <div className="pane-actions">
          <Button
            size="xs"
            variant="ghost"
            disabled={disabled}
            onClick={() => setRemoving(false)}
          >
            Cancel
          </Button>
          <Button
            size="xs"
            variant="destructive"
            disabled={disabled}
            onClick={() => void onDelete().catch(() => {})}
          >
            Remove term
          </Button>
        </div>
      )}
    </article>
  );
}
function TermForm({
  term,
  disabled,
  onSave,
}: {
  term?: DocumentKnowledge['terms'][number];
  disabled: boolean;
  onSave: (term: DocumentKnowledge['terms'][number]) => Promise<void>;
}) {
  const [name, setName] = useState(term?.term ?? '');
  const [definition, setDefinition] = useState(term?.definition ?? '');
  const [aliases, setAliases] = useState(term?.aliases.join(', ') ?? '');
  return (
    <form
      className="knowledge-term"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          id: term?.id ?? crypto.randomUUID(),
          term: name.trim(),
          definition,
          aliases: aliases
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
          source: 'user',
        })
          .then(() => {
            if (!term) {
              setName('');
              setDefinition('');
              setAliases('');
            }
          })
          .catch(() => {});
      }}
    >
      <label>
        {term ? 'Term' : 'Add a term'}
        <input
          className="field"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={150}
          required
          disabled={disabled}
        />
      </label>
      <label>
        Meaning
        <textarea
          className="field"
          value={definition}
          onChange={(event) => setDefinition(event.target.value)}
          maxLength={1500}
          rows={2}
          disabled={disabled}
        />
      </label>
      <label>
        Spoken aliases, separated by commas
        <input
          className="field"
          value={aliases}
          onChange={(event) => setAliases(event.target.value)}
          disabled={disabled}
        />
      </label>
      <div className="dialog-actions">
        {term?.source === 'detected' && (
          <span className="pane-hint">Detected from document</span>
        )}
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          disabled={disabled || !name.trim()}
        >
          {term ? 'Save term' : 'Add term'}
        </Button>
      </div>
    </form>
  );
}
