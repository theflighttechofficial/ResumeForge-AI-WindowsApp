import { useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Check, Download, FileJson, FileText, FileType2, GripVertical, LayoutTemplate, ListOrdered, ShieldCheck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { normalizeLayout, SECTION_LABELS, TEMPLATE_LIST, TEMPLATES, type ResumeDocument, type SectionKey, type TemplateId } from '@resumeforge/shared';
import { apiFetchFile, errorMessage, saveFetchedFile, type FetchedFile } from '@/lib/api';
import { bridge } from '@/lib/bridge';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown';
import { Switch } from '@/components/ui/misc';
import type { Updater } from './ResumeEditor';

function SortableRow({ id, hidden, onToggle }: { id: SectionKey; hidden: boolean; onToggle: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn('flex items-center gap-2 rounded-lg border bg-card px-2 py-2', isDragging && 'z-10 shadow-lg')}>
      <button type="button" className="cursor-grab rounded p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing" aria-label={`Reorder ${SECTION_LABELS[id]}`} {...attributes} {...listeners}><GripVertical className="size-4" /></button>
      <span className={cn('flex-1 text-sm', hidden && 'text-muted-foreground line-through')}>{SECTION_LABELS[id]}</span>
      <Switch checked={!hidden} onCheckedChange={onToggle} aria-label={`Show ${SECTION_LABELS[id]}`} />
    </li>
  );
}

export function SectionOrderDialog({ doc, update }: { doc: ResumeDocument; update: Updater }) {
  const layout = normalizeLayout(doc.layout);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const from = layout.sectionOrder.indexOf(e.active.id as SectionKey);
    const to = layout.sectionOrder.indexOf(e.over.id as SectionKey);
    update((d) => { d.layout.sectionOrder = arrayMove(normalizeLayout(d.layout).sectionOrder, from, to); });
  };
  return (
    <Dialog>
      <DialogTrigger asChild><Button variant="outline" size="sm"><ListOrdered /> Sections</Button></DialogTrigger>
      <DialogContent title="Section order & visibility" description="Drag to reorder (or use the keyboard: focus a handle, press Space, then arrows). Hidden sections stay in your data but are excluded from this version.">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={layout.sectionOrder} strategy={verticalListSortingStrategy}>
            <ul className="grid gap-1.5">
              {layout.sectionOrder.map((k) => (
                <SortableRow key={k} id={k} hidden={layout.hiddenSections.includes(k)} onToggle={() => update((d) => {
                  const h = new Set(d.layout.hiddenSections);
                  if (h.has(k)) h.delete(k); else h.add(k);
                  d.layout.hiddenSections = [...h];
                })} />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
        <Button variant="ghost" size="sm" onClick={() => update((d) => { d.layout.sectionOrder = [...TEMPLATES[d.layout.template].defaultOrder]; })}>Use {TEMPLATES[layout.template].name} template’s recommended order</Button>
      </DialogContent>
    </Dialog>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
      <span>{label}</span>
      <div className="flex gap-1 rounded-lg bg-muted p-1 text-xs" role="radiogroup" aria-label={label}>
        {options.map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={cn('rounded-md px-3 py-1 cursor-pointer', value === v ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}>{l}</button>
        ))}
      </div>
    </div>
  );
}

export function TemplatePicker({ doc, update }: { doc: ResumeDocument; update: Updater }) {
  const [open, setOpen] = useState(false);
  const set = (id: TemplateId) => update((d) => { d.layout.template = id; });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button variant="outline" size="sm"><LayoutTemplate /> {TEMPLATES[doc.layout.template].name}</Button></DialogTrigger>
      <DialogContent wide title="Templates" description="Every template is single-column, text-only and uses standard fonts — no tables, text boxes, icons or graphics that confuse ATS parsers. Margins and font are ATS-safe too.">
        <div className="grid gap-3 sm:grid-cols-2">
          {TEMPLATE_LIST.map((t) => (
            <button key={t.id} type="button" onClick={() => { set(t.id); setOpen(false); }} className={cn('grid gap-2 rounded-xl border p-4 text-left transition-colors cursor-pointer hover:border-primary/60', doc.layout.template === t.id && 'border-primary ring-2 ring-primary/20')}>
              <div className="rounded-md border bg-white p-3" style={{ fontFamily: t.cssFont, color: '#111' }} aria-hidden>
                <div style={{ fontWeight: 700, fontSize: 13, textAlign: t.nameAlign }}>Alex Kumar</div>
                <div style={{ fontSize: 8, color: '#555', textAlign: t.nameAlign }}>alex@example.com | Chennai, India</div>
                <div style={{ marginTop: 6, fontSize: 8, fontWeight: 700, color: t.accent, letterSpacing: t.headingCase === 'upper' ? '0.06em' : 0, borderBottom: t.headingRule ? '1px solid #aaa' : 'none' }}>{t.headingCase === 'upper' ? 'EXPERIENCE' : 'Experience'}</div>
                <div style={{ fontSize: 7, marginTop: 2 }}><b>Software Intern</b> — XYZ Technologies</div>
                <div style={{ fontSize: 7, color: '#333' }}>• Built REST APIs with Node.js and PostgreSQL.</div>
              </div>
              <div className="flex items-center gap-2"><span className="font-medium">{t.name}</span>{doc.layout.template === t.id && <Check className="size-4 text-primary" />}</div>
              <p className="text-xs text-muted-foreground">{t.description}</p>
            </button>
          ))}
        </div>
        <div className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm">
          <span>Paper size</span>
          <div className="flex gap-1 rounded-lg bg-muted p-1 text-xs">
            {(['A4', 'LETTER'] as const).map((p) => (
              <button key={p} type="button" onClick={() => update((d) => { d.layout.paper = p; })} className={cn('rounded-md px-3 py-1 cursor-pointer', doc.layout.paper === p ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground')}>{p === 'A4' ? 'A4' : 'US Letter'}</button>
            ))}
          </div>
        </div>
        <Segmented label="Margins" value={doc.layout.margins} options={[['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']]} onChange={(v) => update((d) => { d.layout.margins = v; })} />
        <Segmented label="Font" value={doc.layout.font} options={[['template', 'Template'], ['sans', 'Sans-serif'], ['serif', 'Serif']]} onChange={(v) => update((d) => { d.layout.font = v; })} />
      </DialogContent>
    </Dialog>
  );
}

interface Validation { passed: boolean; pages: number; checks: Array<{ id: string; label: string; ok: boolean; detail: string }> }

export function ValidationList({ v }: { v: Validation }) {
  return (
    <ul className="grid gap-1.5 text-sm">
      {v.checks.map((c) => (
        <li key={c.id} className="flex items-start gap-2">
          {c.ok ? <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-label="Passed" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-danger" aria-label="Failed" />}
          <span><span className="font-medium">{c.label}</span> <span className="text-muted-foreground">— {c.detail}</span></span>
        </li>
      ))}
    </ul>
  );
}

export const PDF_NOT_SAFE = 'The exported PDF may not be ATS-safe. Fix formatting before downloading.';

function decodeValidation(raw: string | null): Validation | null {
  if (!raw) return null;
  try {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))) as Validation;
  } catch {
    return null;
  }
}

export function ExportMenu({ versionId, flush, size = 'sm' }: { versionId: string; flush?: () => Promise<void>; size?: 'sm' | 'default' }) {
  const [validation, setValidation] = useState<Validation | null>(null);
  const [pending, setPending] = useState<FetchedFile | null>(null);

  const save = async (f: FetchedFile, note?: string) => {
    const r = await saveFetchedFile(f);
    if (!r.saved) return;
    const where = r.path ? ` to ${r.path}` : '';
    toast.success(`${note ?? f.name} saved${where}`, r.path && bridge().showItemInFolder ? { action: { label: 'Show in folder', onClick: () => void bridge().showItemInFolder!(r.path!) } } : undefined);
  };

  const run = async (kind: 'pdf' | 'docx' | 'json') => {
    const t = toast.loading(`Preparing ${kind.toUpperCase()}…`);
    try {
      await flush?.();
      const f = await apiFetchFile(`/export/${versionId}/${kind}`, `resume.${kind}`);
      toast.dismiss(t);
      if (kind === 'pdf') {
        // Every exported PDF is re-read the way an ATS would before it is saved.
        const v = decodeValidation(f.headers.get('X-ATS-Validation'));
        setValidation(v);
        if (v && !v.passed) {
          setPending(f);
          return;
        }
        await save(f, v ? `PDF passed ${v.checks.length}/${v.checks.length} ATS checks —` : undefined);
        return;
      }
      await save(f);
    } catch (e) {
      toast.dismiss(t);
      toast.error(errorMessage(e));
    }
  };
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button size={size}><Download /> Export</Button></DropdownMenuTrigger>
        <DropdownMenuContent className="w-60">
          <DropdownMenuLabel>Save as</DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => void run('pdf')}><FileText /> <div><div>PDF</div><div className="text-xs text-muted-foreground">ATS-safe, re-validated after export</div></div></DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void run('docx')}><FileType2 /> <div><div>DOCX</div><div className="text-xs text-muted-foreground">Editable Word document</div></div></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void run('json')}><FileJson /> <div><div>JSON</div><div className="text-xs text-muted-foreground">Structured resume data</div></div></DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={Boolean(pending)} onOpenChange={(o) => { if (!o) setPending(null); }}>
        {pending && validation && (
          <DialogContent title="PDF validation found issues" description={PDF_NOT_SAFE}>
            <ValidationList v={validation} />
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" onClick={async () => { const f = pending; setPending(null); await save(f); }}>Save anyway</Button>
              <Button onClick={() => setPending(null)}>Fix formatting</Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
