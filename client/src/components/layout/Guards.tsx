import { Loader2, RefreshCw, ServerCrash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useApp } from '@/lib/app';
import { TitleBar } from './TitleBar';

/** Every full-window state keeps the title bar, so the window can always be moved and closed. */
export function FullPageSpinner() {
  return (
    <div className="flex h-dvh flex-col">
      <TitleBar />
      <div className="flex flex-1 items-center justify-center"><Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Loading" /></div>
    </div>
  );
}

/** Shown when the local ResumeForge engine (started by the desktop app) does not answer. */
export function CoreUnavailable() {
  const { retry } = useApp();
  return (
    <div className="flex h-dvh flex-col">
      <TitleBar />
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="animate-enter max-w-md text-center">
          <ServerCrash className="mx-auto mb-3 size-8 text-muted-foreground" />
          <h1 className="text-lg font-semibold">ResumeForge could not start its local engine</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your resumes and settings are safe on this computer. Try again — if this keeps happening, close ResumeForge completely and open it again.
          </p>
          <div className="mt-4 flex justify-center"><Button variant="outline" onClick={retry}><RefreshCw /> Try again</Button></div>
        </div>
      </div>
    </div>
  );
}
