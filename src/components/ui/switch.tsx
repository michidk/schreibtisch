import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { cn } from 'cn';

export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      className={cn('settings-switch', className)}
      {...props}
    >
      <SwitchPrimitive.Thumb className="settings-switch-thumb" />
    </SwitchPrimitive.Root>
  );
}
