import { ChevronDown } from 'lucide-react';
import { tagKinds, tagKindLabels, type TagKind } from '../modules/tags/schema';
import { Button } from './ui/button';
import { ActionTooltip } from './action-tooltip';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
} from './ui/dropdown-menu';

export function TagUsageSelect({
  value,
  onChange,
  disabled,
  label = 'Use on',
}: {
  value: TagKind[];
  onChange: (value: TagKind[]) => void;
  disabled?: boolean;
  label?: string;
}) {
  const summary =
    value.length === tagKinds.length
      ? 'Everything'
      : value.length === 1
        ? value.map((kind) => tagKindLabels[kind]).join(', ')
        : `${value.length} types`;
  return (
    <DropdownMenu>
      <ActionTooltip
        label="Tag usage"
        description="Choose which types of items can use this tag. Removing a type also removes its existing tag assignments."
      >
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              aria-label={`${label}: ${value.map((kind) => tagKindLabels[kind]).join(', ')}`}
            />
          }
        >
          {label}: {summary}
          <ChevronDown size={14} />
        </DropdownMenuTrigger>
      </ActionTooltip>
      <DropdownMenuContent align="start">
        {tagKinds.map((kind) => (
          <DropdownMenuCheckboxItem
            key={kind}
            checked={value.includes(kind)}
            disabled={disabled || (value.length === 1 && value.includes(kind))}
            closeOnClick={false}
            onCheckedChange={(checked) =>
              onChange(
                checked
                  ? [...value, kind]
                  : value.filter((item) => item !== kind),
              )
            }
          >
            {tagKindLabels[kind]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
