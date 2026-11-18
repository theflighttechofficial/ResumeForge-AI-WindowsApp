import { Component, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { reportClientError } from '@/lib/api';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    console.error('UI error', error.message);
    reportClientError(`page ${window.location.hash || window.location.pathname}`, Object.assign(error, { stack: `${error.stack ?? ''}
${info.componentStack ?? ''}` }));
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 p-8 text-center">
        <div className="flex size-12 items-center justify-center rounded-xl bg-danger/10"><AlertTriangle className="size-6 text-danger" /></div>
        <div>
          <h2 className="text-lg font-semibold">Something went wrong on this page</h2>
          <p className="mt-1 text-sm text-muted-foreground">Your saved work is safe. Try reloading the page.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => this.setState({ error: null })}>Try again</Button>
          <Button onClick={() => window.location.reload()}>Reload</Button>
        </div>
      </div>
    );
  }
}
