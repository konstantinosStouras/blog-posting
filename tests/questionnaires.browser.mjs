// Run via firebase emulators:exec --only auth,firestore --project demo-ucd-blog
// after building dist/hosting, with Playwright available on NODE_PATH.
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
const {chromium} = createRequire(import.meta.url)('playwright');
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST, dbHost = process.env.FIRESTORE_EMULATOR_HOST;
for (const host of [authHost,dbHost]) assert.match(host || '', /^(localhost|127\.0\.0\.1):\d+$/);
const projectId = 'demo-ucd-blog';
initializeApp({projectId});
const db = getFirestore(), auth = getAuth();
const pw = 'LocalTestOnly42!';
const profile = {firstName:'Test',lastName:'Instructor',affiliation:'Example University',registrationKind:'teacher',studentId:'',contactEmail:'staff@example.org',penName:'Test Instructor'};
await auth.createUser({uid:'teacher',email:profile.contactEmail,emailVerified:true,password:pw});
await db.doc('profiles/teacher').set(profile);
await db.doc('roles/teacher').set({role:'lecturer'});
const output = '.firebase/qa/questionnaires/';
await mkdir(output,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.QA_CHROME || undefined});
const index = await readFile('dist/hosting/index.html');
const server = createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/html'});res.end(index);});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:'+server.address().port;
const errors = [];
let page;
async function session() {
  const ctx=await browser.newContext({viewport:{width:1250,height:860}});
  ctx.setDefaultTimeout(10500);
  ctx.on('page',p=>{
    p.on('dialog', d=>d.accept());
    p.on('pageerror', e=>errors.push(e.message));
    p.on('console',m=>{if (m.type()==='error' && !m.text().includes('ERR_FAILED')) console.log('Browser',m.text().slice(0,250));});
  });
  // Serve the production build and the installed SDK entirely offline.
  await ctx.route('**/*',async r=>{
    const url = new URL(r.request().url());
    if ([authHost,dbHost].includes(url.host)) return r.continue();
    if (url.host==='www.gstatic.com' && url.pathname.includes('/firebasejs/')) {
      const file=url.pathname.split('/').pop();
      const body=(await readFile('node_modules/firebase/'+file,'utf8')).replaceAll(/firebasejs\/[0-9.]+\//g,'firebasejs/13.0.0/');
      return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
    }
    if (url.origin !== origin) return r.abort();
    if (r.request().isNavigationRequest()) return r.continue();
    const file = url.pathname.includes('.') ? url.pathname.slice(1) : 'index.html';
    const path = 'dist/hosting/'+file;
    if (file !== 'backend-firebase.js') return r.fulfill({path});
    const code = await readFile(path,'utf8');
    const init = /app = appM\.initializeApp\(firebaseConfig\);\s*auth = A\.getAuth\(app\);\s*db = F\.getFirestore\(app\);/;
    assert.match(code,init);
    const body = code.replace(init,`app = appM.initializeApp({apiKey:'demo',projectId:'${projectId}',authDomain:'localhost'});
      auth=A.getAuth(app); db=F.getFirestore(app);
      A.connectAuthEmulator(auth,'http://${authHost}',{disableWarnings:true});
      F.connectFirestoreEmulator(db,'${dbHost.split(':')[0]}',${dbHost.split(':')[1]});`);
    return r.fulfill({contentType:'text/javascript',body});
  });
  return ctx.newPage();
}
const go = route=>page.goto(origin+route);
const find = selector=>page.locator(selector);
const snap = name=>page.screenshot({path:output+name+'.png'});
const responseCollection = db.collection('blogs/new-project-blog/questionnaireResponses');
const count = async n=>assert.equal((await responseCollection.get()).size,n);
const mobile = {width:375,height:720};
const desktop = {width:1250,height:860};
const review = ()=>find('.survey-dialog [type=submit]').click();
const disabled = async (value=true)=>assert.equal(await find('.survey-dialog [type=submit]').isDisabled(),value);
const assertFits = async () => assert.equal(await find('.survey-dialog').evaluate(d=>{
  const box=d.getBoundingClientRect();
  return box.x>=0 && box.right<=innerWidth && box.y>=0 && box.bottom<=innerHeight+1 && d.scrollWidth===d.clientWidth &&
    ![...d.querySelectorAll('div,footer,form')].some(x=>x.scrollWidth>x.clientWidth+1);
}),true);
try {
  const teacher=page=await session();
  await go('/');
  await find('#signin-btn').click();
  await find('.auth-form [name=email]').fill(profile.contactEmail);
  await find('.auth-form [name=password]').fill(pw);
  await find('.auth-form [value=submit]').click();
  await find('#account .account-menu').waitFor();
  await go('/modules/new');
  await find('[name=code]').fill('BMGT101');
  await find('[name=title]').fill('Managing Innovative Projects');
  await find('[name=blogTitle]').fill('New project blog');
  assert.equal(await find('#questionnaires').count(),0);
  await find('#module-form .actions .primary').click();
  await page.waitForURL('**/blogs/edit/new-project-blog');
  const pre = find('[data-phase=preBlog]'), post = find('[data-phase=postBlog]');
  await pre.locator('.survey-switch input').check();
  await find('#blog-form .actions .primary').click();
  await pre.locator('[role=alert]').waitFor();
  await pre.locator('.survey-prompt').fill('What do you hope to learn from this assignment?');
  await pre.locator('[data-action=add]').click();
  await pre.locator('select').last().selectOption('scale');
  await pre.locator('.survey-prompt').last().fill('How confident are you about writing a post? (1 = unsure, 5 = very confident)');
  await post.locator('.survey-switch input').check();
  await post.locator('.survey-prompt').fill('Which part of writing helped you the most?');
  await post.locator('select').selectOption('choice');
  await post.locator('.survey-choices').fill('Research\nWriting a draft\nRevising');
  await post.locator('[data-action=preview]').click();
  await disabled();
  assert.equal(await find('.survey-kicker').innerText().then(x=>x.toLowerCase()),'preview · post-blog questionnaire');
  await find('.survey-dialog input[value=Research]').check();
  await review(); await review();
  await find('.survey-dialog').waitFor({state:'detached'});
  await count(0);
  await find('#questionnaires').screenshot({path:output+'builder.png'});
  await find('#blog-form .actions .primary').click();
  await page.waitForURL('**/new-project-blog');
  await go('/blogs/edit/new-project-blog');
  await post.locator('.survey-edit > summary').click();
  await find('[data-phase=postBlog] [data-action=add]').click();
  await find('[data-phase=postBlog] .survey-prompt').last().fill('What would you do differently next time?');
  await find('#blog-form .actions .primary').click();
  await page.waitForURL('**/new-project-blog');
  await go('/my-modules');
  await find('a[href="/blogs/responses/new-project-blog"]').waitFor();
  await go('/modules/invite/bmgt101');
  await find('[name=city]').selectOption('dublin');
  await find('#city-form button').click();
  await find('#revoke-student-invite').waitFor();
  console.log('PASS new module, new canvas, preview, edit and invitation');
  const student=page=await session();
  // A retried profile creation can leave a perfectly valid profile after a 409.
  // Check the actual commit responses as well as the final registration details.
  const profileCommits=[];
  student.on('response',response=>{
    const url=new URL(response.url()), request=response.request();
    if(url.host!==dbHost || !url.pathname.endsWith('/documents:commit') || request.method()!=='POST') return;
    for (const write of request.postDataJSON().writes || []) {
      if (/\/documents\/profiles\/[^/]+$/.test(write.update?.name)) profileCommits.push(response.status());
    }
  });
  await go('/new-project-blog/join/dublin');
  await find('#instructor-register').click();
  for (const [key,value] of Object.entries({firstName:'Anna',lastName:'Example',affiliation:'Example University',studentId:'00123',universityEmail:'student@example.org',password:pw}))
    await find('.auth-form [name='+key+']').fill(value);
  await find('.auth-form [value=submit]').click();
  await find('#accept-invite').waitFor();
  await find('#accept-invite').click();
  await find('main .auth-msg').filter({hasText:'Verify'}).waitFor();
  // A refresh while still waiting is normal. Fail one resend, then let the
  // student verify with the original email. All traffic stays on the emulators.
  await find('#refresh-verification').evaluate(el=>el.click());
  await find('#toast').filter({hasText:'Open the verification link'}).waitFor();
  const resendUrl = /accounts:sendOobCode/;
  await page.route(resendUrl,r=>r.fulfill({status:400,contentType:'application/json',
    headers:{'Access-Control-Allow-Origin':'*'},json:{error:{message:'TOO_MANY_ATTEMPTS_TRY_LATER'}}}));
  const failed = page.waitForResponse(resendUrl);
  await find('#resend-verification').evaluate(el=>el.click());
  assert.equal((await failed).status(),400);
  await page.unroute(resendUrl);
  const verification = await fetch('http://'+authHost+'/emulator/v1/projects/'+projectId+'/oobCodes').then(r=>r.json());
  const code = verification.oobCodes.find(c=>c.email==='student@example.org').oobCode;
  const verified=await fetch('http://'+authHost+'/identitytoolkit.googleapis.com/v1/accounts:update?key=demo',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({oobCode:code})});
  assert.ok(verified.ok);
  await find('#refresh-verification').evaluate(el=>el.click());
  await find('#refresh-verification').waitFor({state:'detached'});
  // An invitation can be retired while its page is open. The failed join
  // remains in history after the student successfully retries.
  const inviteId=(await db.doc('registrationCodes/dublin').get()).data().inviteId;
  const inviteRef=db.doc('moduleInvites/'+inviteId);
  await inviteRef.update({revoked:true});
  await find('#accept-invite').click();
  await find('main .auth-msg').filter({hasText:'expired or is not valid'}).waitFor();
  await inviteRef.update({revoked:false});
  await find('#accept-invite').click();
  await find('#blog-write a').waitFor();
  assert.deepEqual(profileCommits,[200],'Registration should create the profile in one successful commit');
  const account=await auth.getUserByEmail('student@example.org');
  const registered=(await db.doc('profiles/'+account.uid).get()).data();
  assert.equal(registered.contactEmail,account.email);
  assert.equal(registered.studentId,'00123');
  assert.equal(registered.firstName,'Anna');
  const events=db.collection('registrationEvents');
  const checkpoints=(await events.where('uid','==',account.uid).get()).docs.map(doc=>doc.data());
  assert.ok(checkpoints.some(row=>row.stage==='start' && row.moduleId==='bmgt101'));
  assert.ok(checkpoints.some(row=>row.stage==='joined' && row.moduleId==='bmgt101'));
  assert.deepEqual(checkpoints.filter(row=>row.reason).map(row=>[row.stage,row.reason]).sort(),[['join','invalid'],['resend','throttled']]);
  for (const row of checkpoints) assert.deepEqual(Object.keys(row).sort(),['at','moduleId','reason','stage','uid']);
  console.log('PASS one profile commit, saved student details, verification and enrolment');
  const [writer]=await Promise.all([page.waitForEvent('popup'),find('#blog-write a').click()]);
  page=writer;
  await find('.survey-dialog').waitFor();
  assert.equal(await find('#editor').count(),0);
  await disabled();
  await find('.survey-dialog form').evaluate(f=>f.requestSubmit());
  assert.equal(await find('.is-review').count(),0);
  await page.keyboard.press('Escape');
  await page.waitForURL('**/new-project-blog');
  await count(0);
  await go('/write/bmgt101');
  await find('.survey-dialog').waitFor();
  await assertFits(); await snap('pre');
  await find('.survey-dialog textarea').fill('Initial thoughts');
  await disabled();
  await find('.survey-dialog input[value="4"]').check();
  await disabled(false);
  await review();
  await count(0);
  await find('.survey-back').click();
  assert.equal(await find('.survey-dialog textarea').inputValue(),'Initial thoughts');
  await find('.survey-dialog textarea').fill('A revised answer <example> & notes');
  await review(); await snap('review'); await review();
  await find('#title').waitFor();
  await count(1);
  await page.reload();
  await find('#title').fill('A look at project management');
  await find('.surface').fill('A test post about managing projects.');
  await find('#continue').click();
  await find('#publish').click();
  await find('#status-line').filter({hasText:'image'}).waitFor();
  await find('#image-file').setInputFiles('icon-192.png');
  await find('#thumb').waitFor();
  await find('#industry-pick').selectOption({index:1});
  await find('#tags').fill('project management');
  await find('#publish').click();
  await find('.survey-dialog').waitFor();
  await page.setViewportSize(mobile);
  await assertFits(); await snap('post-mobile');
  await page.keyboard.press('Escape');
  await count(1);
  await find('#sheet').waitFor();
  assert.equal((await db.collection('posts').get()).docs[0].data().status,'draft');
  await page.reload();
  await find('#continue').click();
  await find('#publish').click();
  await find('.survey-dialog input[value="Research"]').check();
  await disabled();
  await find('.survey-dialog textarea').fill('I would plan the sections first.');
  await review(); await count(1);
  await assertFits(); await snap('review-mobile'); await review();
  await find('.post-actions .published').waitFor();
  await count(2);
  const postDoc = (await db.collection('posts').get()).docs[0];
  assert.equal(postDoc.data().status,'published');
  assert.ok(!JSON.stringify(postDoc.data()).includes('plan the sections'));
  // Use the enrolled student's real permission scope for the mobile discussion.
  const composer = find('#comments > form.reply');
  for (const text of ['First comment', 'Second comment']) {
    await composer.locator('textarea').fill(text);
    await composer.locator('[type=submit]').click();
    await find('.c-body').filter({hasText:text}).waitFor();
  }
  const thread = find('#comment-list > .comment').first();
  await thread.locator('[data-reply-to]').click();
  await thread.locator('textarea').fill('Thread reply');
  await thread.locator('[type=submit]').click();
  await thread.locator('.is-reply').waitFor();
  await thread.locator('[data-bookmark-comment]').last().click();
  await thread.locator('[data-bookmark-comment][aria-pressed=true]').waitFor();
  await thread.locator('[data-like-comment]').last().click();
  await thread.locator('[data-like-comment][aria-pressed=true]').waitFor();
  await thread.locator('[data-edit-comment]').last().click();
  await thread.locator('form.edit textarea').fill('Updated reply');
  await thread.locator('form.edit [type=submit]').click();
  await thread.locator('.is-reply .edited').waitFor();
  assert.equal(await thread.locator('[data-bookmark-comment]').last().getAttribute('aria-pressed'),'true');
  await thread.locator('[data-del-comment]').first().click();
  await find('#comment-count').filter({hasText:'1 comment'}).waitFor();
  assert.deepEqual((await db.collection('comments').get()).docs.map(d=>d.data().body),['Second comment']);
  console.log('PASS mobile repeat posting, reply, save, like, edit and scoped thread deletion');
  await page.setViewportSize(desktop);
  await go('/edit/'+postDoc.id);
  await find('#title').fill('An updated post');
  await find('#continue').click(); await find('#publish').click();
  await find('.post-actions .published').waitFor();
  assert.equal((await postDoc.ref.get()).data().title,'An updated post');
  await count(2);
  await go('/blogs/responses/new-project-blog');
  await find('main').filter({hasText:'instructor access required'}).waitFor();
  console.log('PASS required steps, cancel, review, edit answers, autosave, reload, publication, later edits, private responses');
  page=teacher;
  await go('/blogs/responses/new-project-blog');
  await find('.survey-report details').last().waitFor();
  assert.equal(await find('details.survey-results, .survey-results details').count(),2);
  await find('.survey-results summary').last().click();
  await find('.survey-results details[open]').filter({hasText:'A revised answer <example> & notes'}).waitFor();
  await find('.survey-report select').selectOption('preBlog');
  const [download]=await Promise.all([page.waitForEvent('download'),find('.survey-report button').click()]);
  const wb=new ExcelJS.Workbook();
  await wb.xlsx.readFile(await download.path());
  const sheet=wb.worksheets[0];
  assert.equal(sheet.rowCount,3);
  assert.equal(sheet.getCell('C2').value,'00123');
  assert.equal(sheet.getCell('I2').value,'A revised answer <example> & notes');
  await go('/blogs/edit/new-project-blog');
  await find('[data-phase=preBlog] .survey-switch input').uncheck();
  await find('#blog-form .actions .primary').click();
  await page.waitForURL('**/new-project-blog');
  await go('/my-modules');
  await count(2);
  console.log('PASS instructor report, filtered Excel, retained responses on disable');
  if (process.env.QA_QUESTIONNAIRES) await testCanvasForms(teacher,writer);
  page=student;
  await go('/admin/registrations');
  await find('main').filter({hasText:'Admin access required'}).waitFor();
  page=teacher;
  await db.doc('roles/teacher').set({role:'admin'});
  const pending=await events.add({at:new Date(Date.now()-25*3600000),uid:'demo-pending',moduleId:'bmgt101',stage:'start',reason:''});
  await db.doc('userDirectory/demo-pending').set({emailVerified:false,penName:'demo-alias-123'});
  await go('/admin/registrations');
  await find('.registration-report').filter({hasText:'Resend verification email'}).waitFor();
  assert.deepEqual(await find('.registration-report .stat b').allTextContents(),['1','1','1','0']);
  await find('.registration-report tr').filter({hasText:'demo-alias-123'}).filter({hasText:'Verify email'}).waitFor();
  await page.setViewportSize(mobile);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:output+'registration-report.png',fullPage:true});
  await pending.delete();
  await find('.area-body button').filter({hasText:'Refresh'}).click();
  await find('.registration-report').filter({hasText:'No outstanding enrolments'}).waitFor();
  console.log('PASS failed resend, verification, failed and resolved enrolment, admin access and overdue queue');
  assert.deepEqual(errors,[]);
} catch (error) {
  console.error('At',page?.url(), (await page?.locator('body').innerText()).slice(-900),errors);
  await snap('failed');
  throw error;
} finally { server.close(); await browser.close(); await db.terminate(); }

// Optional local fixture. No student work or course questionnaires are in the public build.
async function testCanvasForms(teacher,writer) {
  const forms=JSON.parse(await readFile(process.env.QA_QUESTIONNAIRES,'utf8'));
  const student=await auth.getUserByEmail('student@example.org'), uid=student.uid;
  const member=(await db.doc('modules/bmgt101/members/'+uid).get()).data();
  const base=(await db.doc('blogs/new-project-blog').get()).data();
  const cohort=(await db.doc('modules/bmgt101').get()).data();
  for (const [bid,mids] of [['project-management',['bmgt2017d','managing-innovative-projects']],['oim-blog',['bmgt41040']]]) {
    const ref=db.doc('blogs/'+bid);
    await ref.set({...base,title:bid==='oim-blog'?'UCD OIM blog':'UCD Project Management Blog'});
    for (const [key,form] of Object.entries(forms)) await ref.collection('questionnaires').doc(key).set(form);
    for (const mid of mids) {
      await db.doc('modules/'+mid).set({...cohort,blogId:bid,code:mid==='managing-innovative-projects'?'BMGT45540':mid.toUpperCase()});
      await db.doc('modules/'+mid+'/members/'+uid).set(member);
    }
    await ref.collection('members').doc(uid).set({uid,moduleId:mids[0],joinedAt:Date.now()});
    page=teacher;
    await go('/blogs/edit/'+bid);
    await find('#questionnaires .survey-switch').first().waitFor();
    assert.equal(await find('[data-phase=preBlog] .survey-item').count(),11);
    assert.equal(await find('[data-phase=postBlog] .survey-item').count(),16);
    await find('#questionnaires').screenshot({path:output+'settings-'+bid+'.png'});
    await find('#blog-form .actions .primary').click();
    await page.waitForURL('**/'+bid);
    for (const [key,form] of Object.entries(forms)) assert.deepEqual((await ref.collection('questionnaires').doc(key).get()).data(),form);
    page=writer;
    await go('/write/'+mids[0]);
    const responses = {};
    async function complete(phase) {
      const {questions}=forms[phase], n=questions.filter(q=>q.section).length;
      const expected=questions.map((q,i)=>q.choices
        ? q.choices.split('\n')[(i+(phase==='preBlog'?1:3))%5]
        : `${bid} · ${phase} · ${i+1}\nI would collect more evidence & compare costs < 10%. Αθήνα.`);
      let index=0;
      const visible=find('.survey-fields .survey-group:not([hidden])');
      await visible.waitFor();
      assert.doesNotMatch(await find('.survey-dialog').textContent(),/BMGT|skip|mandatory|all questions are required|leave a statement blank/i);
      for (let i=0;i<n;i++) {
        await page.setViewportSize(desktop);
        await assertFits();
        if (!i || i===n-1) await snap(phase+'-'+i);
        await page.setViewportSize(mobile);
        await assertFits();
        if (!i || i===n-1) await snap(phase+'-mobile-'+i);
        if (i===n-1) assert.ok((await visible.innerText()).includes(phase==='preBlog'?'retailer':'Amazon'));
        const items=await visible.locator('.survey-question').all();
        for (const item of items) {
          await disabled();
          if (questions[index].choices) {
            await item.locator('input').nth(0).check();
            await item.locator('input[aria-label="'+expected[index]+'"]').check();
          } else {
            await item.locator('textarea').fill(' \n\u200b ');
            await disabled();
            await item.locator('textarea').fill(expected[index]);
          }
          index++;
        }
        await disabled(false);
        await review();
      }
      await find('.survey-dialog.is-review').waitFor();
      assert.deepEqual(await find('.survey-summary ol li p').allTextContents(),expected);
      await find('.survey-summary [data-jump]').last().click();
      assert.ok((await visible.locator('textarea').first().inputValue()).includes('evidence'));
      const last=visible.locator('textarea').last();
      await last.fill('');
      await disabled();
      expected[expected.length-1]+='\nFinal revision after review.';
      await last.fill(expected.at(-1));
      await disabled(false);
      await review();
      assert.deepEqual(await find('.survey-summary ol li p').allTextContents(),expected);
      await page.setViewportSize(desktop);
      await snap(phase+'-review');
      const before=(await ref.collection('questionnaireResponses').get()).size;
      assert.equal(before,phase==='preBlog'?0:1);
      await review();
      await find('.survey-dialog').waitFor({state:'detached'});
      const stored=(await ref.collection('questionnaireResponses').doc(phase+'_'+uid).get()).data();
      assert.deepEqual(stored.questions,questions);
      assert.deepEqual(stored.answers,expected);
      assert.equal(stored.introduction,forms[phase].introduction);
      assert.ok(stored.createdAt.toMillis()>0);
      assert.equal(stored.uid,uid);
      assert.equal(stored.phase,phase);
      if (phase==='postBlog') assert.equal((await db.doc('posts/'+stored.postId).get()).data().authorId,uid);
      else assert.equal(stored.postId,'');
      assert.equal(stored.moduleId,mids[0]);
      responses[phase]=stored;
    }
    await complete('preBlog');
    await find('#title').fill('Writing on '+bid);
    await find('.surface').fill('Text for '+bid);
    await find('#continue').click();
    await find('#image-file').setInputFiles('icon-192.png');
    await find('#thumb').waitFor();
    await find('#industry-pick').selectOption({index:1});
    await find('#tags').fill('research');
    await find('#publish').click();
    await complete('postBlog');
    await find('.post-actions .published').waitFor();
    await go('/write/'+mids.at(-1));
    await find('#title').waitFor();
    assert.equal(await find('.survey-dialog').count(),0);
    page=teacher;
    await go('/blogs/responses/'+bid);
    await find('.survey-results summary').first().waitFor();
    assert.equal(await find('.survey-results summary').count(),2);
    for (const [phase,stored] of Object.entries(responses)) {
      await find('.survey-report select').selectOption(phase);
      await find('.survey-results summary').click();
      assert.deepEqual(await find('.survey-results .survey-review p').allTextContents(),stored.answers);
      const [download]=await Promise.all([page.waitForEvent('download'),find('.survey-report button').click()]);
      const wb=new ExcelJS.Workbook();
      await wb.xlsx.readFile(await download.path());
      const sheet=wb.worksheets[0];
      assert.equal(sheet.rowCount,stored.answers.length+1);
      let section='';
      stored.questions.forEach((q,i)=>{
        if (q.section) section=q.section.split('\n')[0];
        const cell=col=>sheet.getCell(col+(i+2)).value || '';
        assert.equal(cell('A'),mids[0]==='managing-innovative-projects'?'BMGT45540':mids[0].toUpperCase());
        assert.equal(cell('C'),'00123');
        assert.equal(cell('D'),phase==='preBlog'?'Pre-blog':'Post-blog');
        assert.equal(cell('E'),stored.createdAt.toDate().toISOString());
        assert.equal(cell('F'),String(i+1));
        assert.equal(cell('G'),q.prompt);
        assert.equal(cell('H'),q.choices);
        assert.equal(cell('I'),stored.answers[i]);
        assert.equal(cell('J'),q.choices?stored.answers[i][0]:'');
        assert.equal(cell('K'),section);
        assert.equal(cell('L'),uid);
        assert.equal(cell('M'),stored.postId);
      });
    }
    console.log('PASS all 27 answers, review, persistence, instructor view and Excel on',bid,mids);
  }
}
