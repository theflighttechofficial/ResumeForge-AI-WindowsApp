import { useState } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import { errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import { Bloom } from './LockScreen';

/** Web edition: the site is private to its owner and unlocked with the access code set on the server. */
export default function SignIn() {
  const { signIn } = useApp();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signIn(code);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="dark relative flex h-dvh flex-col overflow-hidden bg-[#05070d] text-white">
      <Bloom />
      <div className="relative flex flex-1 items-center justify-center p-4">
        <div className="animate-enter w-full max-w-sm rounded-2xl border border-white/15 bg-white/8 p-6 shadow-[0_24px_64px_rgba(0,0,0,0.35)] backdrop-blur-2xl">
          <div className="grid gap-5">
            <Logo className="text-white" />
            <div>
              <h1 className="flex items-center gap-2 text-xl font-semibold"><Lock className="size-4" /> Private workspace</h1>
              <p className="mt-1 text-sm text-white/75">Enter the access code for this ResumeForge site.</p>
            </div>
            <form onSubmit={submit} className="grid gap-3">
              <label className="grid gap-1.5 text-sm">
                <span className="text-white/85">Access code</span>
                <input type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} autoFocus aria-label="Access code"
                  className="h-10 w-full rounded-md border border-white/25 bg-white/12 px-3 text-[15px] text-white outline-none backdrop-blur-xl placeholder:text-white/60 focus:bg-white/20 focus:shadow-[inset_0_-2px_0_var(--sys-accent)]" />
              </label>
              {error && <p className="text-sm text-[#ffb3bb]" role="alert">{error}</p>}
              <Button type="submit" loading={busy} disabled={!code} className="bg-[var(--sys-accent)] text-white hover:bg-[var(--sys-accent)]/90"><KeyRound /> Unlock</Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
