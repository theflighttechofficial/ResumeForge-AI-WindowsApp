import * as React from 'react';
import * as M from '@radix-ui/react-dropdown-menu';
import { cn } from '@/lib/utils';

export const DropdownMenu = M.Root;
export const DropdownMenuTrigger = M.Trigger;
export function DropdownMenuContent({ className, align = 'end', ...p }: React.ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={6} className={cn('acrylic animate-flyout z-50 min-w-48 rounded-xl border p-1 text-popover-foreground shadow-[var(--shadow-flyout)]', className)} {...p} />
    </M.Portal>
  );
}
export function DropdownMenuItem({ className, ...p }: React.ComponentProps<typeof M.Item>) {
  return <M.Item className={cn('flex h-8 cursor-default select-none items-center gap-2.5 rounded-md px-2.5 text-sm outline-none transition-colors data-[highlighted]:bg-[var(--nav-hover)] data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground', className)} {...p} />;
}
export function DropdownMenuLabel({ className, ...p }: React.ComponentProps<typeof M.Label>) {
  return <M.Label className={cn('px-2 py-1.5 text-xs font-medium text-muted-foreground', className)} {...p} />;
}
export function DropdownMenuSeparator({ className, ...p }: React.ComponentProps<typeof M.Separator>) {
  return <M.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...p} />;
}
