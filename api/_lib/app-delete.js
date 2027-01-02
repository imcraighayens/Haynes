// Ledger: an admin deletes a TEST application (Craig, 4 Dec 2026: "allow admin to delete
// application with the code needed before deleting"; "we only deleting test applications not
// the real ones from the public those we keep under declined").
//
// Rules:
// - A named Ledger admin only. The machine key carries no person and is refused.
// - The manager code (LEDGER_MANAGER_PIN) is checked on the server before any read or write.
// - Only an application that is still new or declined. One that was approved or became a loan stays.
// - The admin must state that it is a test, and give a reason.
// - The row is not erased: its status becomes "deleted", with who, when and why kept on the row,
//   and the Ledger logbook gets an entry. The Ledger hides deleted applications everywhere.
import { randomBytes } from 'node:crypto';
import { HttpError } from './http.js';
import { verifyManagerPin } from './auth.js';
import { selectOne, patchWhere, insert, eq } from './supabase.js';
import { createLimiter } from './ratelimit.js';

export const DELETABLE_STATUS = new Set(['new', 'declined']);
// Five tries at the code per admin in 15 minutes.
export const deleteCodeLimiter = createLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });

export async function deleteTestApplication(req, body) {
  const staff = req && req.staffUser;
  if (!staff || !staff.email || staff.role !== 'admin') throw new HttpError(403, 'Only a Ledger admin can delete an application');
  const id = body && typeof body.id === 'string' ? body.id.trim().slice(0, 80) : '';
  const reason = body && typeof body.reason === 'string' ? body.reason.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
  if (!id) throw new HttpError(400, 'Application id required');
  if (!body || body.isTest !== true) throw new HttpError(400, 'Confirm that this is a test application');
  if (reason.length < 5) throw new HttpError(400, 'Say why this application is being deleted');

  const hit = deleteCodeLimiter.check('app-delete|' + staff.email);
  if (!hit.ok) throw new HttpError(429, 'Too many tries. Wait 15 minutes and try again.');
  try { verifyManagerPin(body.code); }
  catch (e) {
    if (e && e.status === 503) throw new HttpError(503, 'The delete code is not set up yet');
    throw new HttpError(401, 'That code is not right');
  }

  const app = await selectOne('applications', { select: 'id,ref,name,status,loan_id,amount,meta', id: eq(id) });
  if (!app) throw new HttpError(404, 'Application not found');
  if (app.loan_id || !DELETABLE_STATUS.has(String(app.status))) {
    throw new HttpError(409, 'Only a new or declined application can be deleted. This one stays on record.');
  }
  const at = new Date().toISOString();
  const meta = Object.assign({}, app.meta && typeof app.meta === 'object' ? app.meta : {}, {
    deleted: { by: staff.displayName || staff.email, email: staff.email, at, reason, was: String(app.status), test: true }
  });
  // The status in the filter means a decision made a moment ago is never overwritten.
  const out = await patchWhere('applications', { id: eq(id), status: eq(app.status) }, { status: 'deleted', meta, updated_at: at, updated_by: staff.email });
  if (!out.length) throw new HttpError(409, 'This application changed a moment ago. Refresh and try again.');
  try {
    await insert('audit_log', [{
      id: 'aud_appdel_' + randomBytes(6).toString('hex'),
      at, type: 'APPLICATION DELETED',
      ref: String(app.ref || '—').slice(0, 60),
      customer: String(app.name || '—').slice(0, 120),
      amount: Number(app.amount) || 0,
      by: String(staff.displayName || staff.email).slice(0, 80),
      comment: ('Test application. ' + reason).slice(0, 300)
    }], { returning: false });
  } catch { /* the row itself carries who, when and why */ }
  return { deleted: true, id, ref: app.ref };
}
