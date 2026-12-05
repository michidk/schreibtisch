import { MoreHorizontal, Settings2 } from 'lucide-react';
import { ActionTooltip } from '../../components/action-tooltip';
import { IconButton } from '../../components/icon-button';
import { Button } from '../../components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuSeparator,
  DropdownMenuItem,
  DropdownMenuRadioItem,
} from '../../components/ui/dropdown-menu';

export const primaryContextTabs = ['Chat', 'Notes', 'References'] as const;
export const documentContextTabs = ['History', 'Links', 'Images'] as const;
export const contextTabs = [
  ...primaryContextTabs,
  ...documentContextTabs,
] as const;
export type ContextTab = (typeof contextTabs)[number];

export function ContextNavigation({
  tab,
  onSelect,
  missingAlt,
  onSettings,
  onKnowledge,
  disabled,
}: {
  tab: ContextTab;
  onSelect: (tab: ContextTab) => void;
  missingAlt: number;
  onSettings: () => void;
  onKnowledge: () => void;
  disabled: boolean;
}) {
  const secondary = documentContextTabs.some((item) => item === tab);
  return (
    <nav
      className="context-tabs compact-context-tabs"
      aria-label="Document context"
    >
      {primaryContextTabs.map((item) => (
        <button
          key={item}
          type="button"
          className={tab === item ? 'active' : ''}
          aria-pressed={tab === item}
          onClick={() => onSelect(item)}
        >
          {item}
        </button>
      ))}
      <DropdownMenu>
        <ActionTooltip
          label="Document tools"
          description={
            secondary
              ? `Currently showing ${tab.toLowerCase()}.`
              : 'Browse history, links, images, or open Knowledge & terms.'
          }
        >
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className={`context-menu-action ${secondary ? 'active' : ''}`}
                aria-label="Document tools"
                disabled={disabled}
              />
            }
          >
            <MoreHorizontal />
            {missingAlt > 0 && (
              <span
                className="context-alert-dot"
                aria-label={`${missingAlt} images missing alt text`}
              />
            )}
          </DropdownMenuTrigger>
        </ActionTooltip>
        <DropdownMenuContent align="end">
          <DropdownMenuRadioGroup value={tab}>
            {documentContextTabs.map((item) => (
              <DropdownMenuRadioItem
                key={item}
                value={item}
                onClick={() => onSelect(item)}
              >
                {item}
                {item === 'Images' && missingAlt > 0 && (
                  <span
                    className="missing-alt-badge"
                    aria-label={`${missingAlt} images missing alt text`}
                  >
                    {missingAlt}
                  </span>
                )}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={onKnowledge}>
            Knowledge & terms
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <IconButton
        className="context-menu-action"
        aria-label="Document settings"
        description="Edit document instructions, writing style, and metadata."
        disabled={disabled}
        onClick={onSettings}
      >
        <Settings2 />
      </IconButton>
    </nav>
  );
}
