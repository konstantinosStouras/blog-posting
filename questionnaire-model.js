// One immutable response per canvas, student and phase. A response carries the
// exact prompts and choices shown, even if the instructor later revises them.
export const phases = ['preBlog', 'postBlog'];
export const phaseName = phase => phase === 'preBlog' ? 'Pre-blog' : 'Post-blog';
export const maxQuestions = 16;
export const scale = '1\n2\n3\n4\n5';
export const agreement = '1 · Strongly disagree\n2 · Disagree\n3 · Neither agree nor disagree\n4 · Agree\n5 · Strongly agree';
export const yesNo = 'Yes\nNo';
export const optionsOf = q => q.choices ? q.choices.split('\n') : [];
export const hasAnswer = value => typeof value === 'string' && /[^\s\p{Z}\p{Cf}]/u.test(value);
export const responseId = (phase, uid) => phase + '_' + uid;

export function checkQuestions(questions) {
  if (!Array.isArray(questions) || !questions.length || questions.length > maxQuestions)
    throw Error(`Add between 1 and ${maxQuestions} questions.`);
  questions.forEach(({prompt, choices, section = ''}, i) => {
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 3000)
      throw Error(`Enter a question of up to 3,000 characters for question ${i + 1}.`);
    if (typeof section !== 'string' || section.length > 400 || typeof choices !== 'string')
      throw Error(`Check the section and choices for question ${i + 1}.`);
    const options = optionsOf({choices});
    if (options.length && (options.length < 2 || options.length > 10 || options.some(x => !x.trim() || x.length > 100)
        || new Set(options.map(x => x.trim().toLowerCase())).size !== options.length))
      throw Error(`Give question ${i + 1} between 2 and 10 distinct choices, up to 100 characters each.`);
  });
  return questions;
}

export function validateResponse(forms, phase, {questions, answers, introduction = ''}) {
  const form = forms?.[phase];
  if (!phases.includes(phase) || !form?.enabled || form.questions.length !== questions.length ||
      (form.introduction || '') !== introduction ||
      form.questions.some((q, i) => q.prompt !== questions[i]?.prompt || q.choices !== questions[i]?.choices || q.section !== questions[i]?.section))
    throw Error('The questionnaire has changed. Close it and open the latest version.');
  checkQuestions(questions);
  if (!Array.isArray(answers) || answers.length !== questions.length) throw Error('Answer each question.');
  questions.forEach((q, i) => {
    const a = answers[i];
    if (!hasAnswer(a) || a.length > 4000 || (q.choices && !optionsOf(q).includes(a)))
      throw Error(`Check your answer to question ${i + 1}.`);
  });
  return {phase, questions, answers, introduction};
}

export function responseRows(modules, responses, members) {
  const byId = new Map(members.map(m => [m.uid, m]));
  return responses.flatMap(r => {
    const member = byId.get(r.uid);
    const name = [member?.firstName, member?.lastName].filter(Boolean).join(' ') || member?.penName || r.uid;
    let section = '';
    return r.questions.map((q, i) => {
      if (q.section) section = q.section.split('\n')[0];
      return {
        module: modules.find(m=>m.id===r.moduleId)?.code || r.moduleId, name, studentId: member?.studentId || '', uid: r.uid,
        phase: phaseName(r.phase), submitted: new Date(r.createdAt).toISOString(),
        number: i + 1, prompt: q.prompt, choices: q.choices, answer: r.answers[i], postId: r.postId || '',
        section, score: q.choices === agreement && r.answers[i] ? r.answers[i][0] : ''
      };
    });
  });
}
