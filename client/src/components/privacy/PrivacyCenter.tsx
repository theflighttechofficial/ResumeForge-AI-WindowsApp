import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Cloud, Download, FolderOpen, Lock, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { PrivacyInfo } from '@resumeforge/shared';
import { api, apiDownload, errorMessage } from '@/lib/api';
import { bridge } from '@/lib/bridge';
import { useApp } from '@/lib/app';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/misc';

const bytes = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

export const usePrivacy = () => useQuery({ queryKey: ['privacy'], queryFn: () => api<PrivacyInfo>('/privacy') });

export function PrivacyCenter() {
  const privacy = usePrivacy();
  const qc = useQueryClient();
  const { refreshAI, config } = useApp();
  const perAccount = Boolean(config?.accounts.enabled);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const b = bridge();
  const p = privacy.data;

  const web = p?.edition === 'web';
  const rows: Array<[string, string, boolean]> = [
    ['AI processing', p?.ai === 'cloud' ? `Online — ${p.cloudVendor ?? 'your provider'} with your API key` : 'Local (Ollama on this computer)', p?.ai !== 'cloud'],
    ['Cloud AI', p?.cloudLLM === 'enabled' ? 'Enabled by you (Online mode). Switch to Local AI in Settings → AI to turn it off.' : 'Off — nothing is sent to any AI service', p?.cloudLLM !== 'enabled'],
    ['Uploaded files', web ? 'Processed on your ResumeForge server' : p?.cloudLLM === 'enabled' ? 'Read on this computer; a PDF that cannot be read cleanly may be sent to your online AI provider (if enabled)' : 'Processed on this computer', true],
    ['Storage', web ? 'Database on your own ResumeForge server' : 'Local database on this computer', true],
    ['Internet required', p?.internetRequired ? 'Yes, for Online AI requests' : 'No (only to install Ollama and download a model)', !p?.internetRequired],
    ['Telemetry', 'Off — nothing is sent anywhere', true],
  ];

  const wipe = async () => {
    setDeleting(true);
    try {
      await api('/me/data', { method: 'DELETE', body: { confirm: 'DELETE' } });
      // every cached page (resumes, jobs, analyses, career…) is now stale
      await qc.invalidateQueries();
      qc.removeQueries({ type: 'inactive' });
      await refreshAI();
      setConfirmOpen(false);
      setConfirmText('');
      toast.success('All local data was deleted.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };

  const exportAll = async () => {
    try {
      const r = await apiDownload('/me/export', 'resumeforge-data-export.json');
      if (r.saved.saved) toast.success(r.saved.path ? `Saved to ${r.saved.path}` : 'Export saved.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Lock className="size-4 text-success" /> Privacy Center</CardTitle>
          <CardDescription>{p?.cloudLLM === 'enabled' ? `Online mode is on: AI requests go to ${p.cloudVendor ?? 'your provider'} with your key. Storage, scoring and exports stay where they are.` : 'ResumeForge is offline-first. Your resumes, job descriptions and AI requests stay on this computer.'}</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-2 text-sm">
            {rows.map(([k, v, local]) => (
              <div key={k} className="grid grid-cols-[20px_150px_1fr] items-start gap-2 rounded-lg border p-2.5">
                {local ? <CheckCircle2 className="mt-0.5 size-4 text-success" /> : <Cloud className="mt-0.5 size-4 text-info" />}
                <dt className="font-medium">{k}</dt>
                <dd className="text-muted-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{web ? 'Your data on your server' : 'Your data on this computer'}</CardTitle><CardDescription>{web ? 'Stored in the data folder of your ResumeForge deployment.' : perAccount ? 'Stored in your account’s own folder in your Windows user profile (AppData), behind your account password.' : 'Stored in your Windows user profile (AppData). Only you can read it.'}</CardDescription></CardHeader>
        <CardContent className="grid gap-4 text-sm">
          {!p ? <Skeleton className="h-24" /> : (
            <>
              {!web && <div className="rounded-lg bg-muted px-3 py-2 font-mono text-xs break-all">{b.dataFolderPath ?? p.storage.dataDir}</div>}
              {!web && b.store && <p className="text-muted-foreground">Uninstalling removes your data — use Export all data first.</p>}
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
                <dt className="text-muted-foreground">Database</dt><dd>{bytes(p.storage.databaseBytes)}</dd>
                <dt className="text-muted-foreground">Resumes</dt><dd>{p.storage.resumes} ({p.storage.versions} versions)</dd>
                <dt className="text-muted-foreground">Jobs</dt><dd>{p.storage.jobs} ({p.storage.applications} applied)</dd>
                <dt className="text-muted-foreground">Analyses</dt><dd>{p.storage.analyses}</dd>
                <dt className="text-muted-foreground">Uploaded files</dt><dd>{p.storage.storedFiles}</dd>
                <dt className="text-muted-foreground">Exports</dt><dd>{p.storage.exportFiles}</dd>
              </dl>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {b.openDataFolder && <Button variant="outline" onClick={() => void b.openDataFolder!()}><FolderOpen /> Open data folder</Button>}
            <Button variant="outline" onClick={exportAll}><Download /> Export all data (JSON)</Button>
            <Button variant="destructive" onClick={() => setConfirmOpen(true)}><Trash2 /> {perAccount ? 'Delete all data in this account' : 'Delete All Local Data'}</Button>
          </div>
        </CardContent>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent title={perAccount ? 'Delete all data in this account?' : 'Delete all local data?'} description={`Every resume, version, job, application, analysis, uploaded file, export and cached AI result ${perAccount ? 'in this account' : 'on this computer'} will be permanently deleted. This cannot be undone.${perAccount ? ' Other accounts on this PC are not affected.' : ''} Downloaded AI models (in Ollama) are not affected.`}>
          <Field label='Type "DELETE" to confirm'><Input value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoFocus /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={confirmText !== 'DELETE'} loading={deleting} onClick={wipe}>Delete everything</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
