import { ActionTooltip } from './action-tooltip';
import { useTheme } from 'next-themes';
import { Monitor, Moon, Sun } from 'lucide-react';
import { Button } from './ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from './ui/dropdown-menu';

export function AppearanceMenu() {
  const { theme, setTheme } = useTheme();
  return (
    <DropdownMenu>
      <ActionTooltip
        label="Appearance"
        description="Choose light mode, dark mode, or follow your system."
      >
        <DropdownMenuTrigger
          render={
            <Button variant="ghost" size="icon-sm" aria-label="Appearance" />
          }
        >
          <Sun className="dark:hidden" />
          <Moon className="hidden dark:block" />
        </DropdownMenuTrigger>
      </ActionTooltip>
      <DropdownMenuContent align="end" className="min-w-36">
        <DropdownMenuRadioGroup
          value={theme ?? 'system'}
          onValueChange={setTheme}
        >
          <DropdownMenuRadioItem value="light">
            <Sun />
            Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <Moon />
            Dark
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <Monitor />
            System
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
