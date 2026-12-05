import { LoaderCircle } from 'lucide-react';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from './ui/dialog';

type Alternative = { id: string; label: string; text: string };

export function AlternativesDialog({
  title,
  original,
  loadingMessage,
  options,
  error,
  applying = false,
  onApply,
  onRegenerate,
  onClose,
}: {
  title: string;
  original: string;
  loadingMessage: string;
  options: Alternative[];
  error: string;
  applying?: boolean;
  onApply: (text: string) => void;
  onRegenerate: () => void;
  onClose: () => void;
}) {
  const hasResults = options.length > 0;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !applying) onClose();
      }}
    >
      <DialogContent
        className="alternative-wording-dialog"
        showCloseButton={!applying}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <blockquote className="alternative-original">{original}</blockquote>
        {!hasResults && !error && (
          <div className="alternative-loading" role="status">
            <LoaderCircle aria-hidden="true" /> {loadingMessage}
          </div>
        )}
        {error && (
          <p role="alert" className="field-conflict">
            {error}
          </p>
        )}
        {options.map((option) => (
          <article key={option.id} className="alternative-wording-option">
            <div className="alternative-wording-heading">
              <h3>{option.label}</h3>
              <Button
                size="sm"
                variant="secondary"
                disabled={applying}
                aria-label={`Apply ${option.label}`}
                onClick={() => onApply(option.text)}
              >
                Apply
              </Button>
            </div>
            <p>{option.text}</p>
          </article>
        ))}
        <div className="dialog-actions">
          <Button variant="ghost" disabled={applying} onClick={onClose}>
            {hasResults ? 'Close' : 'Cancel'}
          </Button>
          {(hasResults || error) && (
            <Button
              variant="secondary"
              disabled={applying}
              onClick={onRegenerate}
            >
              {hasResults ? 'Generate again' : 'Try again'}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
