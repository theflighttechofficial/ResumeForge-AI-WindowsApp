import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  // Fluent buttons: 4px corners, a darker bottom edge, quick colour transitions, a subtle press state
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-normal transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-out disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0 cursor-default select-none active:scale-[0.985]',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-[inset_0_-1px_0_rgba(0,0,0,0.22),inset_0_0_0_1px_rgba(255,255,255,0.08)] hover:bg-primary/90 active:bg-primary/80 active:text-primary-foreground/80',
        secondary: 'bg-secondary text-secondary-foreground border border-border shadow-[inset_0_-1px_0_var(--stroke-strong)] hover:bg-[var(--control-hover)] active:bg-[var(--control-pressed)] active:text-foreground/70',
        outline: 'bg-background/70 border border-border shadow-[inset_0_-1px_0_var(--stroke-strong)] hover:bg-[var(--control-hover)] active:bg-[var(--control-pressed)] active:text-foreground/70',
        ghost: 'text-foreground hover:bg-[var(--nav-hover)] active:bg-[var(--nav-selected)]',
        destructive: 'bg-destructive text-white dark:text-black shadow-[inset_0_-1px_0_rgba(0,0,0,0.22)] hover:bg-destructive/90 active:bg-destructive/80',
        link: 'text-primary underline-offset-4 hover:underline px-0 h-auto active:scale-100',
        success: 'bg-success text-white dark:text-black shadow-[inset_0_-1px_0_rgba(0,0,0,0.22)] hover:bg-success/90',
      },
      size: {
        default: 'h-8 px-3.5',
        sm: 'h-7 px-2.5 text-[13px]',
        xs: 'h-6 px-2 text-xs [&_svg]:size-3.5',
        lg: 'h-10 px-5 text-[15px]',
        icon: 'size-8',
        'icon-sm': 'size-7',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, loading, children, disabled, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || loading} {...props}>
      {asChild ? children : (<>{loading && <Loader2 className="animate-spin" aria-hidden />}{children}</>)}
    </Comp>
  );
});
Button.displayName = 'Button';
