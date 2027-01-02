// EcoLoans website client portal API. See _lib/portal-auth.js for where it answers.
import { isProductionDeployment } from './_lib/quik1-flags.js';
import { wrap, json, readBody, pathParts, requireEnv, HttpError, PUBLIC_BODY_CAP } from './_lib/http.js';
import { clientIp } from './_lib/ratelimit.js';
import { sessionSecret } from './_lib/quik1-session.js';
import { hmacKey, maskCell } from './_lib/sa-id.js';
import { padSignIn } from './_lib/signin.js';
import { requestPinReset } from './_lib/pin-reset.js';
import { borrowerBook, createWithdrawal, acceptContract } from './_lib/borrower-book.js';
import { changeBorrowerPin } from './_lib/borrower.js';
import { assertPortalOpen, assertPost, startSignIn, resendCode, finishSignIn, requirePortal, confirmPin, confirmedSession, signOut, requestsOpen } from './_lib/portal-auth.js';
import { portalDocuments, openDocument, addDocument, contractToSign, signContract, portalProfile } from './_lib/portal-docs.js';

const UPLOAD_CAP = Math.ceil(4.4 * 1024 * 1024);
const mask = (v, keep) => { const s = String(v || ''); return s ? '•••• ' + s.slice(-keep) : ''; };
const maskEmail = v => { const m = /^(.)[^@]*(@.+)$/.exec(String(v || '')); return m ? m[1] + '•••' + m[2] : ''; };

async function me(req) {
  const who = await requirePortal(req);
  const [book, docs, c] = await Promise.all([borrowerBook(who.as), portalDocuments(who.client), portalProfile(who.client)]);
  return {
    account: book.account, requests: book.applications, canRequest: requestsOpen(), hasBank: !!(book.payout.verified || book.payout.pending), ...docs,
    profile: {
      name: c.name || '', idMasked: book.profile.idMasked || mask(c.id_number, 4), phone: maskCell(c.phone) || '', email: maskEmail(c.email),
      address: [c.address, c.city, c.province].filter(Boolean).join(', '), employer: c.employer || '', jobTitle: c.job_title || '',
      bank: c.bank || '', account: mask(c.account_no, 4), since: c.created_at || null
    }
  };
}

export default wrap('portal', async (req, res) => {
  assertPortalOpen(req);
  requireEnv(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  const [head, id, ...rest] = pathParts(req, 'portal');
  if (rest.length) throw new HttpError(404, 'Not found');
  const get = req.method === 'GET' || req.method === 'HEAD';

  if (head === 'status' && !id && get) return json(res, 200, { ready: !!sessionSecret(), idLookup: !!hmacKey(), test: !isProductionDeployment(req) }, req);
  if (head === 'me' && !id && get) return json(res, 200, await me(req), req);
  if (head === 'documents' && id && get) return json(res, 200, await openDocument((await requirePortal(req)).client, id), req);

  assertPost(req);
  const body = await readBody(req, head === 'documents' ? UPLOAD_CAP : PUBLIC_BODY_CAP);
  if (head === 'signin' && !id) {
    const started = Date.now();
    let out;
    try { out = await startSignIn(req, res, body); } finally { await padSignIn(started); }
    res.setHeader('Set-Cookie', out.cookie);
    return json(res, 200, out.body, req);
  }
  if (head === 'signin' && id === 'resend') {
    const out = await resendCode(req, res);
    res.setHeader('Set-Cookie', out.cookie);
    return json(res, 200, out.body, req);
  }
  if (head === 'signin' && id === 'code') {
    const out = await finishSignIn(req, res, body);
    res.setHeader('Set-Cookie', out.cookies);
    return json(res, 200, out.body, req);
  }
  if (head === 'signout' && !id) {
    res.setHeader('Set-Cookie', await signOut(req));
    return json(res, 200, { ok: true }, req);
  }
  if (head === 'forgot' && !id) {
    const started = Date.now();
    try { await requestPinReset(req, { idNumber: body && body.idNumber }); } finally { await padSignIn(started); }
    return json(res, 200, { ok: true }, req);
  }
  if (head === 'pin' && !id) {
    const who = await requirePortal(req, { choosingPin: true });
    return json(res, 200, await changeBorrowerPin(who.as, body, res), req);
  }
  if (head === 'documents' && !id) return json(res, 201, await addDocument((await requirePortal(req)).client, body), req);
  if (head === 'contracts' && id) {
    const who = await requirePortal(req);
    if (!body || body.agree !== true) throw new HttpError(400, 'Tick the box to agree first');
    const job = await contractToSign(who.client, id);
    await confirmPin(req, res, who, body.pin);
    if (!job.text) return json(res, 200, await signContract(who, job, body, clientIp(req)), req);
    const fresh = await confirmedSession(req, who);
    res.setHeader('Set-Cookie', fresh.cookie);
    await acceptContract(fresh.who.as, job.text.id, body, clientIp(req), new Date(), { website: true });
    return json(res, 200, { ok: true }, req);
  }
  if (head === 'requests' && !id) {
    const who = await requirePortal(req);
    if (!requestsOpen()) throw new HttpError(403, 'Money requests on the website aren’t open yet. Please contact EcoLoans.', { code: 'requests_closed' });
    await confirmPin(req, res, who, body && body.pin);
    const fresh = await confirmedSession(req, who);
    res.setHeader('Set-Cookie', fresh.cookie);
    return json(res, 201, await createWithdrawal(fresh.who.as, body, { website: true }), req);
  }
  throw new HttpError(404, 'Not found');
});
