import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationProfile, shareProfileRequests} from '../registration.js';
import {DAY, WINDOW, recordRegistration, registrationReport} from '../registration-monitor.js';

test('monitoring reports only fixed categories and never waits on the write', async () => {
  const rows = [], pending = new Promise(() => {});
  const write = row => { rows.push(row); return pending; };
  const error = {code:'auth/too-many-requests',message:'private@example.org',credential:'secret'};
  assert.equal(recordRegistration(write,'account','send','one',error), undefined);
  recordRegistration(write,'account','refresh','',{code:'private@example.org'});
  recordRegistration(write,null,'profile','one',error);
  assert.deepEqual(rows,[
    {uid:'account',stage:'send',moduleId:'one',reason:'throttled'},
    {uid:'account',stage:'refresh',moduleId:'',reason:'other'}
  ]);
});

test('only outstanding student attempts count, per module, with a 24-hour grace period', async () => {
  const now = 40 * DAY;
  const event = (moduleId, stage, age) => ({uid:'a', moduleId, stage, at:now-age});
  const report = await registrationReport([
    event('one','start',100),event('one','send',200),event('one','start',DAY),
    event('two','join',DAY-1),event('','refresh',50),event('','resend',20),
    event('three','start',2*DAY),event('three','joined',DAY),
    event('four','start',3*DAY),event('old','profile',WINDOW+1),
    event('','profile',100),event('removed','start',DAY)
  ], async (uid,id) => {
    assert.ok(['one','two','four','removed'].includes(id));
    return id==='removed' ? null : {joined:id==='four',verified:id==='two'};
  }, now);
  assert.deepEqual(report.waiting.map(r=>[r.moduleId,r.overdue,r.verified]),[['one',true,false],['two',false,true]]);
  assert.equal(report.incomplete,1);
  assert.equal(report.verification,3);
  assert.deepEqual(report.failures.map(e=>e.stage),['resend','refresh','profile','send','join']);
});

test('a later attempt can reopen enrolment, and an unavailable roster is never reported as empty', async () => {
  const events=['start','joined','start'].map((stage,at)=>({uid:'a',moduleId:'one',stage,at}));
  const report=await registrationReport(events,async()=>({verified:true}),DAY);
  assert.equal(report.waiting[0].at,2);
  assert.equal(report.incomplete,0);
  await assert.rejects(registrationReport(events,async()=>{throw Error('offline');},DAY),/offline/);
});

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
