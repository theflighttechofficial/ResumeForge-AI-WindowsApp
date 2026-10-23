import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Check, Copy, ExternalLink, GraduationCap, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import type { ResumeDocument } from '@resumeforge/shared';
import { buildPrompt, PROMPT_TITLES, redactPII, type PromptContext, type PromptKind } from '@/lib/prompts';
import { EXTERNAL_LINKS, openExternal } from '@/lib/bridge';
import { Button, type ButtonProps } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/misc';

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // clipboard API unavailable: fall back to a temporary textarea
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

/**
 * "Learn More with ChatGPT": shows a ready-made prompt the user can copy into an
 * assistant of their choice. ResumeForge never sends it anywhere.
 */
export function LearnMoreButton({
  kind,
  context,
  doc,
  label = 'Learn More with ChatGPT',
  trigger,
  size = 'xs',
  variant = 'ghost',
}: {
  kind: PromptKind;
  context: PromptContext;
  /** the resume the context came from — used to redact personal details */
  doc?: Pick<ResumeDocument, 'personal'> | null;
  label?: string;
  trigger?: ReactNode;
  size?: ButtonProps['size'];
  variant?: ButtonProps['variant'];
}) {
  const [open, setOpen] = useState(false);
  const [includePersonal, setIncludePersonal] = useState(false);
  const generated = useMemo(() => {
    const raw = buildPrompt(kind, context);
    return includePersonal ? raw : redactPII(raw, doc);
  }, [kind, context, doc, includePersonal]);
  const [text, setText] = useState(generated);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setText(generated); }, [generated]);

  const copy = async () => {
    if (await copyText(text)) {
      setCopied(true);
      toast.success('Prompt copied. Paste it into the assistant of your choice.');
      setTimeout(() => setCopied(false), 1800);
    } else toast.error('Could not copy. Select the text and press Ctrl+C.');
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger ?? <Button size={size} variant={variant}><GraduationCap /> {label}</Button>}</DialogTrigger>
      <DialogContent wide title={PROMPT_TITLES[kind]} description="Copy this prompt into ChatGPT or any assistant you trust. ResumeForge does not send it anywhere.">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} aria-label="Generated prompt" className="font-mono text-xs" />
        <label className="flex items-start gap-2 text-sm">
          <Switch checked={includePersonal} onCheckedChange={setIncludePersonal} aria-label="Include my personal details" />
          <span>
            Include my personal details
            <span className="block text-xs text-muted-foreground">Off by default: names, email, phone, location and links are replaced with [NAME], [EMAIL], [PHONE], [LOCATION] and [LINK].</span>
          </span>
        </label>
        <div className="flex items-center gap-1.5 rounded-lg bg-success/10 px-3 py-2 text-xs text-success"><ShieldCheck className="size-3.5" /> Nothing is shared automatically — you decide what to paste and where.</div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => void openExternal(EXTERNAL_LINKS.chatgpt)}><ExternalLink /> Open ChatGPT</Button>
          <Button onClick={copy}>{copied ? <Check /> : <Copy />} Copy prompt</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
