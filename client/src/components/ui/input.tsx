import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      // Fluent text box: control fill, hairline border, a stronger bottom edge that turns into a 2px accent line on focus
      'flex h-8 w-full rounded-md border border-input bg-background/80 px-2.5 py-1 text-sm shadow-[inset_0_-1px_0_var(--input-bottom)] transition-[background-color,box-shadow] duration-150 placeholder:text-muted-foreground/80 hover:bg-[var(--control-hover)] focus-visible:outline-none focus-visible:bg-background focus-visible:shadow-[inset_0_-2px_0_var(--color-primary)] disabled:opacity-50 aria-[invalid=true]:shadow-[inset_0_-2px_0_var(--color-danger)]',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'flex min-h-[72px] w-full rounded-md border border-input bg-background/80 px-2.5 py-2 text-sm shadow-[inset_0_-1px_0_var(--input-bottom)] transition-[background-color,box-shadow] duration-150 placeholder:text-muted-foreground/80 hover:bg-[var(--control-hover)] focus-visible:outline-none focus-visible:bg-background focus-visible:shadow-[inset_0_-2px_0_var(--color-primary)] disabled:opacity-50 resize-y',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] text-foreground', className)} {...props} />;
}

/**
 * Label + control. The label is linked to the control automatically (generated id),
 * so screen readers announce it and clicking the label focuses the control.
 */
export function Field({ label, hint, children, className, htmlFor }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string; htmlFor?: string }) {
  const auto = React.useId();
  let id = htmlFor;
  let control = children;
  if (!id && React.isValidElement(children)) {
    const el = children as React.ReactElement<{ id?: string; ariaLabel?: string }>;
    const props = el.props;
    // native inputs/textareas get an id; components that take ariaLabel (e.g. Select) keep theirs
    if (typeof el.type === 'string' || (el.type as { displayName?: string })?.displayName === 'Input' || (el.type as { displayName?: string })?.displayName === 'Textarea') {
      id = props.id ?? auto;
      control = React.cloneElement(el, { id });
    }
  }
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {control}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
