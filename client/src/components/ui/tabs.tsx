import * as React from 'react';
import * as T from '@radix-ui/react-tabs';
import { cn } from '@/lib/utils';

/** Fluent selector bar: plain labels with an accent pill under the selected one. */
export const Tabs = T.Root;
export function TabsList({ className, ...p }: React.ComponentProps<typeof T.List>) {
  return <T.List className={cn('inline-flex h-9 max-w-full items-center gap-0.5 overflow-x-auto text-muted-foreground', className)} {...p} />;
}
export function TabsTrigger({ className, ...p }: React.ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        'relative inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-sm transition-colors cursor-default hover:bg-[var(--nav-hover)] hover:text-foreground data-[state=active]:font-semibold data-[state=active]:text-foreground [&_svg]:size-3.5',
        "after:absolute after:bottom-0 after:left-1/2 after:h-[3px] after:w-0 after:-translate-x-1/2 after:rounded-full after:bg-primary after:transition-[width] after:duration-300 after:ease-[var(--ease-fluent)] after:content-[''] data-[state=active]:after:w-4",
        className,
      )}
      {...p}
    />
  );
}
export function TabsContent({ className, ...p }: React.ComponentProps<typeof T.Content>) {
  return <T.Content className={cn('mt-4 focus-visible:outline-none data-[state=active]:animate-enter', className)} {...p} />;
}
