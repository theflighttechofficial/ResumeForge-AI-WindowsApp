import { useNavigate } from 'react-router-dom';
import * as Popover from '@radix-ui/react-popover';
import { HardDrive, Lock, Monitor, Moon, Settings, Sun, UserRound, Users } from 'lucide-react';
import { useApp } from '@/lib/app';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { Avatar } from './Avatar';

/** Title-bar account button: who is signed in, lock, switch account, theme. */
export function AccountMenu() {
  const { account, config, lock, signOut } = useApp();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const web = config?.edition === 'web';
  const person = account ?? { name: 'You', initials: '', avatar: 7 };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="app-no-drag flex h-8 items-center gap-2 rounded-md px-1.5 transition-colors hover:bg-[var(--nav-hover)] active:bg-[var(--nav-selected)]" aria-label={account ? `Account: ${account.name}` : 'Account and appearance'}>
          {account ? <Avatar account={account} size="xs" /> : <span className="flex size-6 items-center justify-center rounded-full bg-muted"><UserRound className="size-3.5" /></span>}
          {account && <span className="hidden max-w-28 truncate text-xs lg:inline">{account.name}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} className="acrylic animate-flyout z-50 w-72 overflow-hidden rounded-xl border text-popover-foreground shadow-[var(--shadow-flyout)]">
          {account && (
            <div className="flex items-center gap-3 border-b bg-background/40 p-4">
              <Avatar account={person} size="md" />
              <div className="min-w-0">
                <div className="truncate font-semibold">{account.name}</div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground"><HardDrive className="size-3" /> Local account on this PC</div>
              </div>
            </div>
          )}
          <div className="grid gap-0.5 p-1.5">
            <div className="px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Theme</div>
            <div className="mx-1 mb-1 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1" role="radiogroup" aria-label="Theme">
              {([['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Monitor, 'System']] as const).map(([t, Icon, label]) => (
                <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => setTheme(t)}
                  className={cn('flex h-8 items-center justify-center gap-1.5 rounded-md text-xs transition-all', theme === t ? 'bg-background font-semibold shadow-[var(--shadow-card)]' : 'text-muted-foreground hover:text-foreground')}>
                  <Icon className="size-3.5" /> {label}
                </button>
              ))}
            </div>
            <Popover.Close asChild>
              <button type="button" onClick={() => navigate(account ? '/settings?tab=account' : '/settings')} className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-[var(--nav-hover)]">
                <Settings className="size-4 text-muted-foreground" /> {account ? 'Account settings' : 'Settings'}
              </button>
            </Popover.Close>
            {account && (
              <>
                <Popover.Close asChild>
                  <button type="button" onClick={() => void lock({ chooseAccount: true })} className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-[var(--nav-hover)]">
                    <Users className="size-4 text-muted-foreground" /> Switch account
                  </button>
                </Popover.Close>
                <Popover.Close asChild>
                  <button type="button" onClick={() => void lock()} className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-[var(--nav-hover)]">
                    <Lock className="size-4 text-muted-foreground" /> <span className="flex-1 text-left">Lock</span> <kbd className="rounded border bg-muted px-1.5 text-[10px] text-muted-foreground">Ctrl L</kbd>
                  </button>
                </Popover.Close>
              </>
            )}
            {web && (
              <Popover.Close asChild>
                <button type="button" onClick={signOut} className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-[var(--nav-hover)]">
                  <Lock className="size-4 text-muted-foreground" /> Sign out of this browser
                </button>
              </Popover.Close>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
