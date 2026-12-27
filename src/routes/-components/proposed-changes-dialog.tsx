import { diffWordsWithSpace } from 'diff';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import type { ReviewSuggestion } from '../../modules/documents/document-review';

export function ProposedChangesDialog({
  open,
  suggestions,
  isStale,
  onAccept,
  onDiscard,
  onAcceptAll,
  onDiscardAll,
  onClose,
}: {
  open: boolean;
  suggestions: ReviewSuggestion[];
  isStale: (suggestion: ReviewSuggestion) => boolean;
  onAccept: (id: string) => void;
  onDiscard: (id: string) => void;
  onAcceptAll: () => void;
  onDiscardAll: () => void;
  onClose: () => void;
}) {
  const many = suggestions.length > 1;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="alternative-wording-dialog">
        <DialogHeader>
          <DialogTitle>
            {many
              ? `${suggestions.length} proposed changes`
              : 'Proposed change'}
          </DialogTitle>
          <DialogDescription>
            Nothing changes in your document until you accept. Closing this
            window discards what is left; you can reopen it from the chat.
          </DialogDescription>
        </DialogHeader>
        {suggestions.map((item) => {
          const stale = isStale(item);
          return (
            <article key={item.id} className="alternative-wording-option">
              <div className="alternative-wording-heading">
                <h3>{item.reason}</h3>
              </div>
              <p className="proposed-change-diff">
                {diffWordsWithSpace(item.original, item.replacement).map(
                  (part, index) =>
                    part.added ? (
                      <ins key={index} className="revision-added">
                        {part.value}
                      </ins>
                    ) : part.removed ? (
                      <del key={index} className="revision-removed">
                        {part.value}
                      </del>
                    ) : (
                      part.value
                    ),
                )}
              </p>
              {stale && (
                <p className="field-conflict">
                  This passage changed since the proposal. Discard it and ask
                  again.
                </p>
              )}
              <div className="dialog-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onDiscard(item.id)}
                >
                  Discard
                </Button>
                <Button
                  size="sm"
                  disabled={stale}
                  onClick={() => onAccept(item.id)}
                >
                  Accept
                </Button>
              </div>
            </article>
          );
        })}
        {many && (
          <div className="dialog-actions proposed-changes-all">
            <Button variant="ghost" onClick={onDiscardAll}>
              Discard all
            </Button>
            <Button onClick={onAcceptAll}>Accept all</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
