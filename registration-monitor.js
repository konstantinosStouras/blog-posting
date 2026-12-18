// Only the account key, module key and these fixed categories go to Firestore.
// In particular, never persist a provider's message, link, form data or invitation.
export const DAY = 86400000;
export const WINDOW = 30 * DAY;
export const failureStages = {
  profile: 'Registration profile', send: 'Send verification email',
  resend: 'Resend verification email', refresh: 'Check verification', join: 'Join module'
};
export const reasons = {
  throttled: 'Too many requests', network: 'Network unavailable', denied: 'Access denied',
  expired: 'Session or code expired', invalid: 'Invalid account or code', other: 'Other error'
};

function reason(code) {
  switch (code) {
    case 'auth/too-many-requests': case 'auth/quota-exceeded': case 'resource-exhausted': return 'throttled';
    case 'auth/network-request-failed': case 'unavailable': case 'deadline-exceeded': return 'network';
    case 'permission-denied': case 'auth/operation-not-allowed': case 'auth/user-disabled': return 'denied';
    case 'auth/expired-action-code': case 'auth/user-token-expired': case 'unauthenticated': return 'expired';
    case 'auth/invalid-email': case 'auth/invalid-action-code': case 'invalid-invite': return 'invalid';
    default: return 'other';
  }
}

// Neither a pending write nor a failure to report may hold up registration.
export function recordRegistration(write, uid, stage, moduleId = '', error) {
  if (!uid) return;
  const row = {uid, stage, moduleId, reason: Object.hasOwn(failureStages, stage) ? reason(error?.code) : ''};
  void (async () => write(row))().catch(() => console.warn('Registration monitoring unavailable'));
}

// One outstanding enrolment per account and module, even after retries. A successful
// join closes the attempt permanently, including if staff remove the member later.
export async function registrationReport(events, lookup, now = Date.now()) {
  const pending = new Map(), failures = [];
  for (const e of events.filter(e => e.at >= now - WINDOW).sort((a,b) => a.at - b.at)) {
    if (Object.hasOwn(failureStages, e.stage)) failures.unshift(e);
    if (!e.moduleId) continue;
    const key = JSON.stringify([e.uid, e.moduleId]);
    if (e.stage === 'joined') pending.delete(key);
    else if (['start','profile','join','send'].includes(e.stage) && !pending.has(key)) pending.set(key, e);
  }
  // Confirm unresolved attempts against the live roster even if the browser closed
  // before the join receipt was recorded. Bound concurrent reads for busy cohorts.
  const waiting = [], rows = [...pending.values()];
  for (let i = 0; i < rows.length; i += 12) {
    const batch = await Promise.all(rows.slice(i,i+12).map(async e => {
      const state = await lookup(e.uid, e.moduleId);
      if (!state || state.joined) return null;
      return {...e, ...state, overdue: now - e.at >= DAY};
    }));
    waiting.push(...batch.filter(Boolean));
  }
  const verification = failures.filter(e => ['send','resend','refresh'].includes(e.stage)).length;
  return {failures, verification, waiting, incomplete: waiting.filter(e => e.overdue).length};
}
