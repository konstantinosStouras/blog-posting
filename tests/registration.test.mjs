import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationProfile, shareProfileRequests} from '../registration.js';

test('registration and the auth listener share one request only while it is pending', async () => {
  let calls = 0;
  const load = shareProfileRequests(async account => ({uid: account.uid, revision: ++calls}));
  const listener = load({uid: 'student-a'});
  const form = load({uid: 'student-a'});
  assert.equal(listener, form);
  const other = load({uid: 'student-b'});
  assert.equal(calls, 2);
  assert.equal(await listener, await form);
  assert.equal((await other).uid, 'student-b');
  assert.equal((await load({uid: 'student-a'})).revision, 3);
});

test('a failed profile request is shared and the next attempt can retry', async () => {
  let calls = 0;
  const load = shareProfileRequests(async () => {
    if (++calls === 1) throw Error('Temporary failure');
    return {penName: 'quiet-heron-482'};
  });
  const account = {uid: 'student'};
  const first = load(account);
  assert.equal(load(account), first);
  await assert.rejects(first, /Temporary failure/);
  assert.equal((await load(account)).penName, 'quiet-heron-482');
  assert.equal(calls, 2);
});

const student={firstName:' Jane ',lastName:' Doe ',universityEmail:' Jane.Doe@EXAMPLE.EDU ',affiliation:' Example University ',studentId:' 12345678 '};
test('student registration requires and normalizes UCD details',()=>{
  assert.deepEqual(registrationProfile(student),{firstName:'Jane',lastName:'Doe',contactEmail:'jane.doe@example.edu',affiliation:'Example University',studentId:'12345678',registrationKind:'student'});
  assert.throws(()=>registrationProfile({...student,studentId:''}),/university ID/);
  assert.throws(()=>registrationProfile({...student,universityEmail:'invalid'}),/university email/);
  assert.throws(()=>registrationProfile({...student,affiliation:''}),/school or university/);
  assert.throws(()=>registrationProfile({...student,lastName:' '}),/last name/);
});
test('teacher registration omits student ID without granting a role',()=>{
  const p=registrationProfile({...student,universityEmail:'instructor@another.edu',studentId:''},true);
  assert.equal(p.studentId,'');assert.equal(p.registrationKind,'instructor');assert.equal(p.role,undefined);
});
