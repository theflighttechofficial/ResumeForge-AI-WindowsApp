import { useCallback, useEffect, useRef, useState } from 'react';
import { produce } from 'immer';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ResumeDocument, ResumeVersionRecord } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { qk } from '@/lib/queries';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/**
 * Local-first editor state with debounced autosave. Edits apply instantly to the
 * preview; the server is written ~1s after the user stops typing (never per keystroke).
 */
export function useResumeEditor(id: string | undefined) {
  // always start from the server's current copy (never a cached one that another page may have changed)
  const q = useQuery({
    queryKey: qk.resume(id ?? ''),
    queryFn: () => api<{ resume: ResumeVersionRecord }>(`/resumes/${id}`).then((r) => r.resume),
    enabled: Boolean(id),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const qc = useQueryClient();
  const [doc, setDoc] = useState<ResumeDocument | null>(null);
  const [state, setState] = useState<SaveState>('idle');
  const [error, setError] = useState<string | null>(null);
  const rev = useRef(0);
  const savedRev = useRef(0);
  const latest = useRef<ResumeDocument | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (q.data && !q.isFetching && q.data.id === id && loadedFor.current !== q.data.id) {
      loadedFor.current = q.data.id;
      setDoc(q.data.document);
      latest.current = q.data.document;
      rev.current = savedRev.current = 0;
      setState('idle');
    }
  }, [q.data, q.isFetching, id]);

  const save = useCallback(async () => {
    // only ever save the document that was loaded for THIS resume
    if (!id || !latest.current || rev.current === savedRev.current || loadedFor.current !== id) return;
    if (inflight.current) await inflight.current;
    const target = rev.current;
    const body = latest.current;
    setState('saving');
    const p = (async () => {
      try {
        const r = await api<{ resume: ResumeVersionRecord }>(`/resumes/${id}`, { method: 'PUT', body: { document: body } });
        savedRev.current = Math.max(savedRev.current, target);
        // keep every other page (preview, analysis, lists) in sync with what was just saved
        qc.setQueryData(qk.resume(id), (old: ResumeVersionRecord | undefined) => (old ? { ...old, document: body, updatedAt: r.resume.updatedAt } : old));
        void qc.invalidateQueries({ queryKey: qk.resumes });
        setState(rev.current === savedRev.current ? 'saved' : 'dirty');
        setError(null);
      } catch (e) {
        setState('error');
        setError(errorMessage(e));
      }
    })();
    inflight.current = p;
    await p;
    inflight.current = null;
  }, [id, qc]);

  useEffect(() => {
    if (state !== 'dirty') return;
    const t = setTimeout(() => void save(), 1000);
    return () => clearTimeout(t);
  }, [state, doc, save]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (rev.current !== savedRev.current) { e.preventDefault(); } };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); void save(); };
  }, [save]);

  const update = useCallback((recipe: (d: ResumeDocument) => void) => {
    if (loadedFor.current !== id) return; // still loading this resume
    setDoc((cur) => {
      if (!cur) return cur;
      const next = produce(cur, recipe);
      latest.current = next;
      return next;
    });
    rev.current++;
    setState('dirty');
  }, [id]);

  const replace = useCallback((next: ResumeDocument) => {
    setDoc(next);
    latest.current = next;
    rev.current++;
    setState('dirty');
  }, []);

  const flush = useCallback(async () => { await save(); }, [save]);

  const ready = Boolean(doc) && loadedFor.current === id;
  return { version: q.data, loading: q.isLoading || !ready, loadError: q.error, doc: ready ? doc : null, update, replace, state, error, flush };
}
