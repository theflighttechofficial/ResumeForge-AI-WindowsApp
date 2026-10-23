import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, PencilLine, Printer, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { TEMPLATE_LIST } from '@resumeforge/shared';
import { useResumeEditor } from '@/hooks/useResumeEditor';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/misc';
import { ResumePreview } from '@/components/resume/ResumePreview';
import { ExportMenu, ValidationList } from '@/components/resume/LayoutControls';

interface Validation { passed: boolean; pages: number; checks: Array<{ id: string; label: string; ok: boolean; detail: string }> }

export default function Preview() {
  const { id } = useParams();
  const ed = useResumeEditor(id);
  const [validation, setValidation] = useState<Validation | null>(null);
  const [validating, setValidating] = useState(false);
  if (!ed.doc || !ed.version) return <Skeleton className="mx-auto h-[80vh] max-w-3xl" />;
  const doc = ed.doc;

  const validate = async () => {
    setValidating(true);
    try {
      await ed.flush();
      setValidation((await api<{ validation: Validation }>(`/export/${ed.version!.id}/pdf/validate`)).validation);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-[1400px] gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        <div className="mb-4 flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" asChild><Link to={`/resumes/${ed.version.id}/edit`} aria-label="Back to builder"><ArrowLeft /></Link></Button>
          <h1 className="truncate text-lg font-semibold">{ed.version.name}</h1>
        </div>
        <div className="rounded-xl bg-muted/50 p-4 sm:p-8"><ResumePreview doc={doc} /></div>
      </div>
      <div className="grid content-start gap-4 lg:sticky lg:top-6">
        <Card>
          <CardHeader><CardTitle>Export</CardTitle><CardDescription>PDF is validated by re-reading it like an ATS.</CardDescription></CardHeader>
          <CardContent className="grid gap-2">
            <ExportMenu versionId={ed.version.id} flush={ed.flush} size="default" />
            <Button variant="outline" onClick={() => window.print()}><Printer /> Print</Button>
            <Button variant="ghost" asChild><Link to={`/resumes/${ed.version.id}/edit`}><PencilLine /> Edit content</Link></Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Template</CardTitle></CardHeader>
          <CardContent className="grid gap-1.5">
            {TEMPLATE_LIST.map((t) => (
              <button key={t.id} onClick={() => ed.update((d) => { d.layout.template = t.id; })} className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm cursor-pointer hover:bg-muted', doc.layout.template === t.id && 'border-primary bg-accent/40')}>
                <span className="flex-1"><span className="font-medium">{t.name}</span><span className="block text-xs text-muted-foreground">{t.description}</span></span>
                {doc.layout.template === t.id && <Check className="size-4 text-primary" />}
              </button>
            ))}
            <div className="mt-2 flex gap-1 rounded-lg bg-muted p-1 text-xs">
              {(['A4', 'LETTER'] as const).map((p) => <button key={p} onClick={() => ed.update((d) => { d.layout.paper = p; })} className={cn('flex-1 rounded-md py-1 cursor-pointer', doc.layout.paper === p ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}>{p === 'A4' ? 'A4' : 'US Letter'}</button>)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-4 text-success" /> ATS export check</CardTitle><CardDescription>Generates the PDF and parses it back to verify text, headings and structure.</CardDescription></CardHeader>
          <CardContent className="grid gap-3">
            {validation && <ValidationList v={validation} />}
            <Button variant="secondary" onClick={validate} loading={validating}>{validation ? 'Re-run check' : 'Run check'}</Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
