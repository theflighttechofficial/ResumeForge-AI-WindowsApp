import { Router } from 'express';
import type { z } from 'zod';
import {
  ChangePasswordRequest,
  CreateAccountRequest,
  DeleteAccountRequest,
  RecoverAccountRequest,
  SignInRequest,
  UpdateAccountRequest,
  type AccountsOverview,
  type SignInResult,
} from '@resumeforge/shared';
import {
  accountsEnabled,
  changePassword,
  createAccount,
  currentAccount,
  deleteCurrentAccount,
  hasLegacyData,
  listAccounts,
  recoverAccount,
  signIn,
  signOut,
  updateCurrentAccount,
} from '../core/accounts';
import { badRequest } from '../lib/errors';
import { pid, validateBody } from '../middleware';

/** Local accounts (desktop edition). Works without an account session — this is how you get one. */
export const accountsRouter = Router();

accountsRouter.use((_req, _res, next) => (accountsEnabled() ? next() : next(badRequest('Accounts are not used in this edition.'))));
accountsRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

accountsRouter.get('/', (_req, res) => {
  const out: AccountsOverview = { enabled: true, accounts: listAccounts(), current: currentAccount(), legacyData: hasLegacyData() };
  res.json(out);
});

accountsRouter.post('/', validateBody(CreateAccountRequest), async (req, res) => {
  const r = await createAccount(req.body as z.infer<typeof CreateAccountRequest>);
  const out: SignInResult = { account: r.account, session: r.session, recoveryCode: r.recoveryCode, importedExistingData: r.importedExistingData };
  res.status(201).json(out);
});

accountsRouter.post('/sign-out', async (_req, res) => {
  await signOut();
  res.status(204).end();
});

accountsRouter.put('/current', validateBody(UpdateAccountRequest), (req, res) => {
  res.json({ account: updateCurrentAccount(req.body as z.infer<typeof UpdateAccountRequest>) });
});

accountsRouter.post('/current/password', validateBody(ChangePasswordRequest), async (req, res) => {
  const b = req.body as z.infer<typeof ChangePasswordRequest>;
  res.json(await changePassword(b.currentPassword, b.newPassword));
});

accountsRouter.delete('/current', validateBody(DeleteAccountRequest), async (req, res) => {
  await deleteCurrentAccount((req.body as z.infer<typeof DeleteAccountRequest>).password);
  res.status(204).end();
});

accountsRouter.post('/:id/sign-in', validateBody(SignInRequest), async (req, res) => {
  const out: SignInResult = await signIn(pid(req), (req.body as z.infer<typeof SignInRequest>).password);
  res.json(out);
});

accountsRouter.post('/:id/recover', validateBody(RecoverAccountRequest), async (req, res) => {
  const b = req.body as z.infer<typeof RecoverAccountRequest>;
  const out: SignInResult = await recoverAccount(pid(req), b.recoveryCode, b.newPassword);
  res.json(out);
});
