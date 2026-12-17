import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkQuestions, responseRows, scale, validateResponse} from '../questionnaire-model.js';
import {local} from '../backend-local.js';

const questions = [{prompt:'Why?',choices:''},{prompt:'Confidence?',choices:scale}];
const form = {enabled:true,questions}, data = {questions,answers:['A reason','4']};
test('form limits and required answers for both types',()=>{
  assert.equal(checkQuestions(questions),questions);
  for (const q of [[],Array(17).fill(questions[0]),[{prompt:' ',choices:''}],
    [{prompt:'Choose',choices:'yes\nyes'}],[{prompt:'Choose',choices:'one'}],
    [{prompt:'Q'.repeat(3001),choices:''}]]) assert.throws(()=>checkQuestions(q));
  const canvas={preBlog:form};
  assert.deepEqual(validateResponse(canvas,'preBlog',data).answers,data.answers);
  for (const answers of [['','2'],['\u200b','2'],['ok',''],[' ','2'],['ok','6'],['a'.repeat(4001),'1'],['x'],[2,'5']])
    assert.throws(()=>validateResponse(canvas,'preBlog',{questions,answers}));
  assert.throws(()=>validateResponse(canvas,'postBlog',data));
  assert.throws(()=>validateResponse(canvas,'preBlog',{...data,questions:questions.slice().reverse()}));
});
test('report keeps the recorded wording and answers, including for former members',()=>{
  const rows=responseRows([{id:'one',code:'COURSE'}],[{...data,phase:'postBlog',uid:'a',createdAt:100,postId:'abc'}],[]);
  assert.equal(rows[1].name,'a');
  assert.equal(rows[1].answer,'4');
  assert.equal(rows[1].prompt,'Confidence?');
  assert.equal(rows[1].postId,'abc');
});
test('shared canvas, separate modules, immutable responses and no second prompt on post updates',async()=>{
  const storage=new Map();
  // The local backend invokes the browser word counter for this plain text fixture.
  globalThis.window = {};
  globalThis.document = {createElement:()=>({querySelectorAll:()=>[],get textContent(){return this.innerHTML;}})};
  globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
  await local.init();
  local.viewAs('u-admin');
  const id='bmgt45540-2026-27', other='bmgt46260-2026-27';
  const bid='project-management',blog=await local.getBlog(bid);
  await local.saveBlog({...blog,questionnaires:{preBlog:form,postBlog:form}});
  local.viewAs('u-s1');
  const student=local.currentUser();
  const post={moduleId:id,title:'Title',body:'Text',status:'draft'};
  await assert.rejects(local.savePost(post,student),/pre-blog/);
  await local.submitPreBlog(id,bid,data);
  assert.equal(await local.hasResponse('operations','preBlog'),false);
  await assert.rejects(local.submitPreBlog(id,bid,data),/already/);
  const draft=await local.savePost(post,student);
  const publish={...draft,status:'published'};
  await assert.rejects(local.savePost(publish,student),/post-blog/);
  await assert.rejects(local.savePost(publish,student,{...data,answers:['a','8']}));
  assert.equal((await local.getPost(draft.id)).status,'draft');
  assert.equal(await local.hasResponse(bid,'postBlog'),false);
  const published=await local.savePost(publish,student,data);
  await local.savePost({...published,title:'Updated'},student);
  await assert.rejects(local.listResponses(bid));
  local.viewAs('u-s3');
  await assert.rejects(local.savePost({...post,moduleId:other},local.currentUser()),/pre-blog/);
  await assert.rejects(local.submitPreBlog(id,bid,data));
  local.viewAs('u-admin');
  await local.saveBlog({...blog,questionnaires:{preBlog:{enabled:false,questions:[{prompt:'Replacement',choices:''}]}}});
  const rows=await local.listResponses(bid);
  assert.equal(rows.length,2);
  assert.deepEqual(rows[0].questions,questions);
  assert.equal(rows[1].postId,published.id);
  assert.deepEqual(await local.listResponses('operations'),[]);
});
