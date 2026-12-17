import {esc, fmtDateTime, toast} from './util.js';
import {phases, phaseName, scale, agreement, yesNo, optionsOf, hasAnswer, checkQuestions, maxQuestions, responseRows} from './questionnaire-model.js';
import {store} from './store.js';

function groupsOf(questions) {
  const groups = [];
  questions.forEach((q,i) => {
    if (!i || q.section) groups.push({section:q.section || '', items:[]});
    groups.at(-1).items.push({q,i});
  });
  return groups;
}

function heading(section) {
  const [title, ...lines] = section.split('\n');
  return title ? `<h3>${esc(title)}</h3>${lines.map(s=>`<p>${esc(s)}</p>`).join('')}` : '';
}

function reviewList(questions, answers, editable=false) {
  return groupsOf(questions).map(({section,items},index)=>`<section class="survey-group">
    ${editable && section ? `<button type="button" class="linkish" data-jump="${index}">Edit section</button>` : ''}
    ${heading(section)}<ol start="${items[0].i+1}" class="survey-review">${items.map(({q,i}) => `<li>
      <strong>${esc(q.prompt.split('\n')[0])}</strong>
      <p>${esc(answers[i])}</p></li>`).join('')}</ol></section>`).join('');
}

// Keep all instructor text plain. Blank lines make paragraphs, • starts a guide item.
function instructions(lines) {
  const content = lines.join('\n').trim().split(/\n\n+/).filter(Boolean);
  return content.map(block => block.startsWith('•') ?
    `<ul>${block.split('\n').map(s=>`<li>${esc(s.replace(/^•\s*/,''))}</li>`).join('')}</ul>` :
    `<p>${esc(block)}</p>`).join('');
}

function answerField(q,i) {
  const options = optionsOf(q);
  const [prompt,...lines] = q.prompt.split('\n');
  const title = `<span class="survey-number">${i+1}</span>${esc(prompt)}`;
  if (!options.length) return `<div class="survey-question"><label for="survey-q${i}">${title}</label>
    <div class="survey-context" id="survey-help${i}">${instructions(lines)}</div>
    <textarea id="survey-q${i}" aria-describedby="survey-help${i}" name="q${i}" maxlength="4000" rows="${lines.length ? 7 : 3}" placeholder="Write your answer…" required></textarea>
    <small class="survey-words">0 words</small></div>`;
  const agree = q.choices === agreement;
  return `<fieldset class="survey-question"><legend>${title}</legend>
    <div class="survey-context">${instructions(lines)}</div>
    <div class="survey-options ${agree || q.choices === scale ? 'is-scale' : q.choices === yesNo ? 'is-pair' : ''}">
    ${options.map(o => `<label title="${esc(o)}"><input type="radio" name="q${i}" required aria-label="${esc(o)}" value="${esc(o)}"><span>${esc(agree ? o[0] : o)}</span></label>`).join('')}</div>
    ${agree ? '<div class="survey-ends"><span>Strongly disagree</span><span>Strongly agree</span></div>' : ''}</fieldset>`;
}

// Native modal focus management, explicit review, and no write until the
// second action. Closing or navigating away never resolves as a confirmation.
export function askQuestionnaire(phase, config, commit, finalLabel) {
  const {questions, introduction = ''} = config;
  const groups = groupsOf(questions);
  const preview = !commit;
  const dialog = document.createElement('dialog');
  dialog.className = 'survey-dialog';
  dialog.setAttribute('aria-labelledby','survey-title');
  dialog.setAttribute('aria-describedby','survey-note');
  const label = phaseName(phase) + ' questionnaire';
  dialog.innerHTML = `<form autocomplete="off" novalidate>
    <div class="survey-scroll">
      <header><div class="survey-kicker">${preview ? 'Preview · ' : ''}${label}</div>
        <button type="button" class="survey-close" aria-label="Close questionnaire">×</button>
        <h2 tabindex="-1" id="survey-title"></h2>
        <div class="survey-progress">${'<span></span>'.repeat(groups.length+1)}</div>
        <p id="survey-note"></p>
      </header>
      <div class="survey-fields">${groups.map(({section,items})=>`<section class="survey-group">
        ${heading(section)}
        ${items.some(({q})=>q.choices===agreement) ? `<div class="survey-key">${agreement.split('\n').map(s=>`<span><b>${s[0]}</b> ${s.slice(4)}</span>`).join('')}</div>` : ''}
        ${items.map(({q,i})=>answerField(q,i)).join('')}</section>`).join('')}</div><div class="survey-summary" hidden></div>
    </div>
    <footer><p class="survey-alert" role="alert"></p>
      <div class="survey-privacy"><svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
        <span>Private to you, your blog and module instructors and the site admin. Your answers are linked to your account.</span></div>
      <div class="survey-actions"><button type="button" class="btn survey-back"></button><small class="survey-position"></small><button type="submit" class="btn primary" disabled></button></div>
    </footer></form>`;
  document.body.append(dialog);
  const find = s => dialog.querySelector(s);
  const form = find('form'), back = find('.survey-back'), submit = find('[type=submit]'), close = find('.survey-close');
  const alert = find('.survey-alert'), title = find('h2'), fields = find('.survey-fields');
  const summary = find('.survey-summary');
  let reviewing = false, busy = false, answers, page = 0;
  function updateButton() {
    const through = reviewing ? questions.length : groups[page].items.at(-1).i + 1;
    submit.disabled = busy || questions.slice(0,through).some((_,i)=>!hasAnswer(form.elements.namedItem('q'+i).value));
  }
  function show(review, next = page) {
    page = next;
    reviewing = review;
    alert.textContent = '';
    dialog.classList.toggle('is-review',review);
    title.textContent = review ? 'Review your answers' : phase === 'preBlog' ? 'Before writing your blog post' : 'After writing your blog post';
    find('.survey-position').textContent = groups.length === 1 || review ? '' : (page+1)+' / '+groups.length;
    dialog.querySelectorAll('.survey-progress span').forEach((el,i)=>el.classList.toggle('filled',review || i<=page));
    find('#survey-note').textContent = review ? (preview ? 'In the live form, students confirm here. This preview saves nothing.'
      : 'Double-check your answers. After you submit, your answers cannot be edited or withdrawn.')
      : [preview && 'Preview only. Nothing will be saved.', !page && introduction].filter(Boolean).join('\n');
    fields.hidden = review;
    [...fields.children].forEach((el,i)=>el.hidden = i!==page);
    summary.hidden = !review;
    if (review) summary.innerHTML = reviewList(questions, answers, true);
    back.textContent = review ? 'Edit answers' : page ? 'Back' : preview ? 'Close preview' : 'Cancel';
    submit.textContent = review ? (preview ? 'Finish preview' : finalLabel) : page < groups.length-1 ? 'Next section →' : 'Review answers →';
    updateButton();
    dialog.scrollTop = find('.survey-scroll').scrollTop = 0;
    title.focus({preventScroll:true});
  }
  return new Promise(resolve => {
    const leave = () => dialog.close();
    window.addEventListener('routechange',leave,{once:true});
    dialog.onclose = () => {
      window.removeEventListener('routechange',leave);
      dialog.remove();
      resolve(dialog.returnValue === 'confirmed');
    };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    back.onclick = () => reviewing ? show(false,0) : page ? show(false,page-1) : leave();
    summary.onclick = e => { if (!busy && e.target.hasAttribute('data-jump')) show(false,Number(e.target.dataset.jump)); };
    submit.onclick = e => { if (e.detail > 1) e.preventDefault(); };
    close.onclick = leave;
    form.oninput = e => {
      const el = e.target;
      if (el.matches('textarea')) {
        const n = el.value.match(/\S+/g)?.length || 0;
        el.nextElementSibling.textContent = n + (n===1 ? ' word' : ' words');
      }
      updateButton();
    };
    form.onsubmit = async e => {
      e.preventDefault();
      updateButton();
      if (submit.disabled) return;
      if (!reviewing) {
        const d = new FormData(form);
        answers = questions.map((q,i) => String(d.get('q'+i) || '').trim());
        if (page < groups.length-1) return show(false,page+1);
        show(true);
        return;
      }
      if (preview) return leave();
      busy = back.disabled = close.disabled = submit.disabled = true;
      alert.textContent = '';
      submit.textContent = 'Submitting…';
      try {
        await commit({questions, answers, introduction});
        if (dialog.open) dialog.close('confirmed');
      } catch (error) {
        alert.textContent = error.code === 'permission-denied'
          ? 'Could not confirm your answers. Check whether the form changed, submissions closed or you already submitted in another tab.'
          : error.message;
        busy = back.disabled = close.disabled = submit.disabled = false;
        submit.textContent = finalLabel;
      }
    };
    dialog.showModal();
    show(false);
  });
}

function questionEditor(q = {prompt:'', choices:''}) {
  const type = !q.choices ? 'text' : q.choices === scale ? 'scale' : q.choices === agreement ? 'agree' : q.choices === yesNo ? 'yes' : 'choice';
  return `<div class="survey-item">
    <div class="survey-row"><b></b>
      <select aria-label="Answer type">${[['text','Written answer'],['scale','Scale of 1–5'],['agree','Agreement (1–5)'],['yes','Yes or no'],['choice','Single choice']].map(([value,label]) =>
        `<option value="${value}" ${value === type ? 'selected' : ''}>${label}</option>`).join('')}</select>
      <button type="button" class="linkish danger" data-action="remove">Remove</button>
    </div>
    <details ${q.section ? 'open' : ''}><summary>Start a new section here</summary>
      <textarea class="survey-section" rows="2" maxlength="400" aria-label="Section heading and instructions" placeholder="Heading on the first line, then optional instructions">${esc(q.section)}</textarea></details>
    <textarea rows="${q.prompt.length > 300 ? 10 : 2}" class="survey-prompt" maxlength="3000" aria-label="Question" placeholder="What would you like to ask?">${esc(q.prompt)}</textarea>
    <label class="field" ${type === 'choice' ? '' : 'hidden'}>Choices · one per line (2–10)
      <textarea class="survey-choices" maxlength="1009" rows="3" placeholder="First choice&#10;Second choice">${type === 'choice' ? esc(q.choices) : ''}</textarea></label>
    <p class="hint" ${type === 'scale' ? '' : 'hidden'}>Explain in your question what 1 and 5 mean.</p>
  </div>`;
}

export function mountQuestionnaires(form, blog) {
  const root = form.querySelector('#questionnaires');
  root.innerHTML = `<div class="survey-row"><h2>Blog questionnaires</h2>${blog ? `<a href="/blogs/responses/${esc(blog.id)}">View responses</a>` : ''}</div>
    <p>Each student submits once per blog, across all modules on this canvas. Edits apply to students who have yet to respond. Turning a form off keeps its questions and past responses.</p>
    ${phases.map(phase => {
      const current = blog?.[phase];
      return `<section class="survey-builder" data-phase="${phase}">
        <label class="survey-switch"><input type="checkbox" ${current?.enabled ? 'checked' : ''}><span><strong>${phaseName(phase)} questionnaire</strong>
        <small>${phase === 'preBlog' ? 'Before the editor opens' : 'When the student submits their post'}</small></span></label>
        <div class="survey-tools" ${current?.enabled ? '' : 'hidden'}>
          <div class="survey-row"><span class="hint">Review the student view before saving.</span>
          <button type="button" class="btn small" data-action="preview">Preview form</button></div>
          <details class="survey-edit" ${current ? '' : 'open'}><summary>Edit questions <span></span></summary>
          <label class="field">Introduction (optional)<textarea class="survey-intro" maxlength="500" rows="3">${esc(current?.introduction)}</textarea></label>
          <div class="survey-items">${current ? current.questions.map(questionEditor).join('') : questionEditor()}</div>
          <div class="survey-row"><button type="button" class="btn small" data-action="add">+ Add question</button>
          <span class="hint">Up to ${maxQuestions} questions</span></div></details>
        </div><p class="survey-alert" role="alert"></p></section>`;
    }).join('')}`;

  function read(section) {
    const phase = section.dataset.phase;
    const enabled = section.querySelector('input').checked;
    const items = [...section.querySelectorAll('.survey-item')];
    const questions = items.map(el => {
      const type = el.querySelector('select').value;
      const choices = type === 'choice' ? el.querySelector('.survey-choices').value.split('\n').map(s=>s.trim()).filter(Boolean).join('\n')
        : type === 'scale' ? scale : type === 'agree' ? agreement : type === 'yes' ? yesNo : '';
      if (type === 'choice' && !choices) throw Error('Enter at least two choices.');
      const section = el.querySelector('.survey-section').value.trim();
      return {prompt:el.querySelector('.survey-prompt').value.trim(),choices,...(section ? {section} : {})};
    });
    if (!enabled && !blog?.[phase] && questions.every(q=>!q.prompt)) return;
    return {enabled,
      introduction:section.querySelector('.survey-intro').value.trim(), questions:checkQuestions(questions)};
  }
  const builders = [...root.querySelectorAll('.survey-builder')];
  for (const section of builders) {
    const items = section.querySelector('.survey-items');
    const sync = () => {
      section.querySelector('.survey-tools').hidden = !section.querySelector('input').checked;
      const rows = [...items.children];
      section.querySelector('.survey-edit summary span').textContent = '(' + rows.length + ')';
      rows.forEach((row,i) => {
        row.querySelector('b').textContent = 'Question ' + (i+1);
        row.querySelector('button').hidden = rows.length === 1;
        row.querySelector('label').hidden = row.querySelector('select').value !== 'choice';
        row.querySelector('.hint').hidden = row.querySelector('select').value !== 'scale';
      });
      section.querySelector('[data-action=add]').disabled = rows.length >= maxQuestions;
    };
    section.onchange = sync;
    section.oninput = () => section.querySelector('.survey-alert').textContent = '';
    section.onclick = e => {
      const action = e.target.closest('button')?.dataset.action;
      if (!action) return;
      if (action === 'add') {
        items.insertAdjacentHTML('beforeend',questionEditor());
        items.lastElementChild.querySelector('.survey-prompt').focus();
      } else if (action === 'remove') e.target.closest('.survey-item').remove();
      else if (action === 'preview') {
        try {
          void askQuestionnaire(section.dataset.phase,read(section));
        } catch (err) { section.querySelector('.survey-alert').textContent = err.message; }
      }
      sync();
    };
    sync();
  }
  return () => {
    const settings = {};
    for (const section of builders) {
      const phase = section.dataset.phase;
      try {
        const config = read(section);
        if (config) settings[phase] = config;
      } catch (err) {
        if (!section.querySelector('input').checked) {
          if (blog?.[phase]) settings[phase] = {...blog[phase],enabled:false};
          continue;
        }
        section.querySelector('.survey-alert').textContent = err.message;
        section.scrollIntoView({block:'center'});
        throw Error(phaseName(phase) + ' questionnaire · ' + err.message);
      }
    }
    return settings;
  };
}

export async function showResponses(target, blog, modules) {
  const [responses, ...rosters] = await Promise.all([store.listResponses(blog.id,modules.map(m=>m.id)), ...modules.map(m=>store.listUsers(m.id))]);
  const members = rosters.flat();
  responses.sort((a,b)=>b.createdAt-a.createdAt);
  const rows = responseRows(modules,responses,members);
  const people = new Map(rows.map(r=>[r.uid,r]));
  target.innerHTML = `<div class="guide survey-report">
    <p class="page-sub"><a href="/my-modules">My modules</a> / <a href="/blogs/edit/${esc(blog.id)}">${esc(blog.title)}</a></p>
    <h1 class="page-title">Questionnaire responses</h1>
    <p>${esc(blog.title)} · ${phases.map(phase=>`${responses.filter(r=>r.phase===phase).length} ${phaseName(phase).toLowerCase()}`).join(' · ')}</p>
    ${responses.length ? `<div class="survey-row"><input type="search" aria-label="Find a student" placeholder="Name or student number">
      <select aria-label="Questionnaire"><option value="">Both forms</option><option value="preBlog">Pre-blog</option><option value="postBlog">Post-blog</option></select>
      <button class="btn primary">Download Excel</button></div><div class="survey-results"></div>`
    : '<p class="empty">No confirmed responses yet.</p>'}</div>`;
  if (!responses.length) return;
  const root = target.querySelector('.survey-report');
  const button = root.querySelector('button');
  function draw() {
    const term = root.querySelector('input').value.trim().toLowerCase();
    const phase = root.querySelector('select').value;
    const match = r => (!phase || phase === r.phase) && [r.name,r.studentId,r.uid].join(' ').toLowerCase().includes(term);
    const filtered = responses.filter(r=>match({...people.get(r.uid),phase:r.phase}));
    root.querySelector('.survey-results').innerHTML = filtered.map(r => {
      const {name,studentId} = people.get(r.uid);
      return `<details><summary><strong>${esc(name)}</strong> ${esc(studentId)} <span>${esc(modules.find(m=>m.id===r.moduleId)?.code || r.moduleId)} · ${phaseName(r.phase)} · ${esc(fmtDateTime(r.createdAt))}</span></summary>${reviewList(r.questions,r.answers)}</details>`;
    }).join('') || '<p class="empty">No matching responses.</p>';
    button.disabled = !filtered.length;
    button.onclick = async () => {
      try {
        const {downloadExcelSheet} = await import('./roster-export.js');
        await downloadExcelSheet('Questionnaires',[
          ['Module','module',20],['Student','name',26],['University ID','studentId',18],['Form','phase',14],
          ['Submitted (UTC)','submitted',28],['No.','number',8],['Question','prompt',50],['Choices','choices',30],
          ['Answer','answer',60],['Agreement score','score',18],['Section','section',38],['User ID','uid',32],['Post ID','postId',36]
        ],responseRows(modules,filtered,members),blog.id+'-questionnaires.xlsx');
      } catch (err) { toast(err.message,'error'); }
    };
  }
  root.oninput = draw;
  draw();
}
