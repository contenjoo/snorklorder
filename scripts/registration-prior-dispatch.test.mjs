import assert from 'node:assert/strict';
import test from 'node:test';
import { moduleLoader } from './processing-mail-loader.mjs';

const prior = { id: 1, email: 'prior@example.test', approvedBy: 'prior_dispatch', verificationStatus: 'approved', status: 'sent' };
const usual = { id: 2, email: 'new@example.test', approvedBy: null, verificationStatus: 'unverified', status: 'pending' };

// Separate select/insert results can model another transaction winning an insert.
function harness({ reads, inserts = [] }) {
  const schema = { schools: { id: 'id' }, teachers: {}, emailVerificationTokens: {} };
  const verificationAttempts = [];
  const db = {
    select: () => ({ from: table => ({
      where: () => table === schema.schools ? [{ id: 5, name: 'School' }] : reads.shift(),
    }) }),
    insert: () => ({ values: () => ({ onConflictDoNothing: () => ({ returning: () => inserts.shift() }) }) }),
  };
  const load = moduleLoader({
    '@/db': { db },
    '@/db/schema': schema,
    '@/lib/email': {},
    '@/lib/security': {
      checkRateLimit: () => ({ ok: true }),
      isValidEmail: () => true,
      checkEmailSendLimit: (_request, email) => { verificationAttempts.push(email); return { status: 429 }; },
    },
    'next/server': { NextResponse: Response },
  });
  async function post(json, batch = false) {
    const route = load(batch ? '@/app/api/register/batch/route' : '@/app/api/register/route');
    const response = await route.POST(new Request('https://example.test/api/register', {
      method: 'POST', body: JSON.stringify({ schoolId: 5, ...json }),
    }));
    assert.equal(response.status, 200);
    return response.json();
  }
  return { post, verificationAttempts };
}

test('a new prior-dispatch registration returns its existing dispatch immediately', async () => {
  const h = harness({ reads: [[]], inserts: [[prior]] });
  const result = await h.post({ email: prior.email, name: 'Teacher' });
  assert.equal(result.status, 'approved');
  assert.equal(result.mailStatus, 'prior_dispatch');
  assert.equal(result.duplicate, false);
  assert.deepEqual(h.verificationAttempts, []);
});

test('a concurrent registration recovers the receipt from the winning insert', async () => {
  const h = harness({ reads: [[], [prior]], inserts: [[]] });
  const result = await h.post({ email: prior.email, name: 'Teacher' });
  assert.equal(result.duplicate, true);
  assert.equal(result.mailStatus, 'prior_dispatch');
  assert.deepEqual(h.verificationAttempts, []);
});

test('prior dispatch requires the approval source, the approved state and a sent or upgraded account', async () => {
  for (const [teacher, expected] of [
    [{ ...prior, status: 'upgraded' }, 'prior_dispatch'],
    [{ ...prior, approvedBy: 'hq' }, 'already_registered'],
    [{ ...prior, verificationStatus: 'rejected' }, 'already_registered'],
    [{ ...prior, status: 'pending' }, 'already_registered'],
  ]) {
    const h = harness({ reads: [[teacher]] });
    const result = await h.post({ email: teacher.email, name: 'Teacher' });
    assert.equal(result.mailStatus, expected);
    assert.equal(result.duplicate, true);
    assert.deepEqual(h.verificationAttempts, []);
  }
});

test('mixed batches report each address separately and only attempt verification for ordinary registrations', async () => {
  const h = harness({ reads: [[], [], [{ ...prior, email: 'repeated@example.test' }]], inserts: [[prior], [usual]] });
  const result = await h.post({ emails: [prior.email, usual.email, 'repeated@example.test'] }, true);
  assert.equal(result.approved, 1);
  assert.equal(result.pendingVerification, 1);
  assert.equal(result.duplicates, 1);
  assert.deepEqual(result.results.map(item => item.mailStatus), ['prior_dispatch', 'limited', 'prior_dispatch']);
  assert.deepEqual(h.verificationAttempts, [usual.email]);
});
