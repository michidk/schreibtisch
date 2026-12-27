import { ActionTooltip } from '../../components/action-tooltip';
import { Button } from '../../components/ui/button';
import type { TextHighlight } from '../../modules/documents/text-highlight';

export function TextHighlightCard({
  highlight,
  onReveal,
}: {
  highlight: TextHighlight;
  onReveal: (highlight: TextHighlight) => void;
}) {
  return (
    <div className="proposed-changes-card">
      <span>
        {highlight.passages.length === 1
          ? 'Located 1 passage'
          : `Located ${highlight.passages.length} passages`}
      </span>
      <ActionTooltip
        label="Show highlighted text"
        description="Scroll to the first passage and highlight the located text for 10 seconds without changing your document or cursor."
      >
        <Button
          size="sm"
          variant="secondary"
          onClick={() => onReveal(highlight)}
        >
          Show in document
        </Button>
      </ActionTooltip>
    </div>
  );
}
