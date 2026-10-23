import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Encryption for secrets the user gives the app (the Gemini API key).
 *
 * - Desktop: the Electron main process supplies an "os" cipher backed by
 *   safeStorage (Windows DPAPI), so the key can only be decrypted by this Windows user.
 * - Otherwise: AES-256-GCM with a random key kept in a separate file (0600) next to the
 *   database, so a copied database alone does not reveal the API key.
 */
export interface SecretCipher {
  kind: 'os' | 'file';
  encrypt(plain: string): string;
  /** null when the value cannot be decrypted (e.g. copied from another computer) */
  decrypt(stored: string): string | null;
}

export function fileCipher(keyFile: string): SecretCipher {
  const loadKey = (): Buffer => {
    if (existsSync(keyFile)) {
      const k = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64');
      if (k.length === 32) return k;
    }
    mkdirSync(path.dirname(keyFile), { recursive: true });
    const k = randomBytes(32);
    writeFileSync(keyFile, k.toString('base64'), { mode: 0o600 });
    try { chmodSync(keyFile, 0o600); } catch { /* not supported on this file system */ }
    return k;
  };
  return {
    kind: 'file',
    encrypt(plain) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', loadKey(), iv);
      const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
      return `v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
    },
    decrypt(stored) {
      try {
        const [v, iv, tag, data] = stored.split(':');
        if (v !== 'v1') return null;
        const d = createDecipheriv('aes-256-gcm', loadKey(), Buffer.from(iv, 'base64'));
        d.setAuthTag(Buffer.from(tag, 'base64'));
        return Buffer.concat([d.update(Buffer.from(data, 'base64')), d.final()]).toString('utf8');
      } catch {
        return null;
      }
    },
  };
}

let override: SecretCipher | null = null;

/** Used by the desktop shell to supply OS-level encryption (Electron safeStorage). */
export function setSecretCipher(c: SecretCipher | null) {
  override = c;
}

export function secretCipher(defaultKeyFile: string): SecretCipher {
  return override ?? fileCipher(defaultKeyFile);
}
