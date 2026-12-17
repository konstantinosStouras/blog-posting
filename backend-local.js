// LOCAL MODE backend: everything lives in this browser's localStorage, seeded with
// sample content. Same API surface as backend-firebase.js so the pages never know.
// Blogs (public canvases with their exercise), modules (cohorts attached to a blog),
// memberships, posts and comments are all here, so the design can be checked with
// `?local` on a dev server without touching the live database.
import {SEED_USERS, SEED_POSTS, SEED_COMMENTS, SEED_BLOGS, SEED_MODULES, SEED_MEMBERSHIPS, DEFAULT_SETTINGS, EMPTY_EXERCISE} from './seed.js';
import {newId, slugify, wordCount, excerptOf, isReservedUrlName, academicYearOf} from './util.js';
import {reviewId, reviewerRelease, roundOpen, scheduledYear, scheduledDraw} from './peer-review-model.js';
import {JOIN_CITIES, normalizeCode, isJoinCity, cityLabel, STANDING_EXPIRY} from './invitation-codes.js';

import {gradingKeys} from './ai-providers.js';
import {can} from './permissions.js';
import {validateResponse} from './questionnaire-model.js';

const KEY = 'ucd-blog.v2', VIEW = 'ucd-blog.viewAs';
let state, listeners = new Set();

function fresh() {
  return {users: structuredClone(SEED_USERS), blogs: structuredClone(SEED_BLOGS), modules: structuredClone(SEED_MODULES), memberships: structuredClone(SEED_MEMBERSHIPS), posts: structuredClone(SEED_POSTS), comments: structuredClone(SEED_COMMENTS), likes: [{postId: 'p1', uid: 'u-s2'}, {postId: 'p1', uid: 'u-s3'}, {postId: 'p6', uid: 'u-s1'}], settings: structuredClone(DEFAULT_SETTINGS), grader: null, aiReviews: {}};
}
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.posts) && Array.isArray(s.blogs)) return {...fresh(), ...s, settings: {...DEFAULT_SETTINGS, ...s.settings}}; } catch {}
  return fresh();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { console.warn('localStorage unavailable; changes last for this session only.'); }
  listeners.forEach(fn => fn());
}
const delay = v => new Promise(r => setTimeout(() => r(v), 30)); // keeps the pages honest about async
const me = () => local.currentUser();
const staff = u => u && ['admin', 'lecturer'].includes(u.role);
const teaches = (u, x) => u && (u.role === 'admin' || (x.teacherIds || []).includes(u.uid));
const answered = (bid, phase) => (state.responses || []).some(r => r.blogId === bid && r.phase === phase && r.uid === me()?.uid);
function addResponse(m, phase, data, postId = '') {
  if (!m || m.submissionsOpen === false || !state.memberships.some(x => x.uid === me()?.uid && x.moduleId === m.id))
    throw Error('Open module membership required.');
  if (answered(m.blogId, phase)) throw Error('You already submitted this questionnaire.');
  const row = validateResponse(state.questionnaires?.[m.blogId], phase, data);
  (state.responses ||= []).push(structuredClone({...row, uid:me().uid, moduleId:m.id, blogId:m.blogId, postId, createdAt:Date.now()}));
}

function localGrader() {
  const u = me();
  if (u?.role === 'admin') return state;
  if (u?.role !== 'lecturer' || !u.aiGrading) throw Error('Access required.');
  const spaces = state.instructorGraders ||= {};
  return spaces[u.uid] ||= {};
}
function drawDueRounds() {
  let changed = false;
  for (const module of state.modules) {
    const year = scheduledYear(module, state.peerRounds?.[module.id]);
    if (!year || !state.users.some(u=>module.teacherIds.includes(u.uid) && (u.role==='admin' || (u.role==='lecturer' && u.peerAccess)))) continue;
    const members = new Set(state.memberships.filter(m => m.moduleId === module.id).map(m => m.uid));
    const draw = scheduledDraw(module, year, state.posts.filter(p => p.moduleId === module.id), members);
    if (!draw) continue;
    const now = Date.now();
    const rounds = state.peerRounds ||= {}, reviews = state.peerReviews ||= {};
    for (const row of draw.assignments) {
      const id = reviewId(module.id, row.postId, row.reviewerUid);
      reviews[id] = {id, ...row, moduleId:module.id, blogId:module.blogId, assignedAt:now, updatedAt:now, grade:null, assessment:'', submittedAt:null};
    }
    rounds[module.id] = {moduleId:module.id, blogId:module.blogId, academicYear:year, status:'open', perStudent:4, seed:draw.seed, assignedBy:'scheduler', assignedAt:now};
    changed = true;
  }
  if (changed) save();
}

export const local = {
  mode: 'local',
  async init() {
    state = load();
    if (!state.peerReviewerReleases) {
      state.peerReviewerReleases = Object.fromEntries(Object.entries(state.peerReviewerNotes || {})
        .filter(([, note]) => note.releasedAt).map(([id, note]) => [id, reviewerRelease(note)]));
    }
    return state.settings;
  },
  settings: () => state.settings,
  onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },

  // ---- auth stand-in: "View as" ----
  currentUser() {
    const uid = localStorage.getItem(VIEW), u = state.users.find(x => x.uid === uid);
    if (!u) return null;
    return {...u, emailVerified: true, managedModuleIds: state.modules.filter(m => m.teacherIds.includes(uid)).map(m => m.id), managedBlogIds: state.blogs.filter(b => b.teacherIds.includes(uid)).map(b => b.id)};
  },
  viewAs(uid) { gradingKeys(uid); if (uid) localStorage.setItem(VIEW, uid); else localStorage.removeItem(VIEW); listeners.forEach(fn => fn()); },
  users: () => state.users,

  // ---- blogs: a public canvas plus the exercise written on it ----
  async listBlogs() { return delay(structuredClone(state.blogs).sort((a, b) => a.title.localeCompare(b.title))); },
  async getBlog(id) { return delay(structuredClone(state.blogs.find(b => b.id === id) || null)); },
  async listMyBlogs() { const u = me(); return delay(structuredClone(state.blogs.filter(b => teaches(u, b)))); },
  async saveBlog(data) {
    const u = me(); if (!staff(u)) throw Error('Instructor access required.');
    const id = data.id || slugify(data.urlName || data.title);
    if (!/^[a-z0-9][a-z0-9-]{1,79}$/.test(id)) throw Error('Choose a URL name of 2–80 lowercase letters, numbers or hyphens.');
    if (!data.id && isReservedUrlName(id)) throw Error('That URL name is taken by a page of the site. Choose another.');
    const existing = state.blogs.find(b => b.id === id);
    if (!data.id && existing) throw Error('That blog URL already exists. Choose another.');
    if (existing && !teaches(u, existing)) throw Error('You cannot edit this blog.');
    const doc = {...EMPTY_EXERCISE, ...(existing || {createdBy: u.uid, createdAt: Date.now(), teacherIds: [u.uid], allowComments: true}), ...data, id, updatedAt: Date.now()};
    delete doc.urlName; delete doc.questionnaires;
    if (!doc.title) throw Error('Enter a blog title.');
    if (data.questionnaires) {
      const byBlog = state.questionnaires ||= {};
      byBlog[id] = {...byBlog[id],...structuredClone(data.questionnaires)};
    }
    if (existing) Object.assign(existing, doc); else state.blogs.push(doc);
    save(); return structuredClone(doc);
  },

  // ---- modules: cohorts with a roster, attached to one blog ----
  async listModules() { return delay(structuredClone(state.modules).sort((a, b) => a.title.localeCompare(b.title))); },
  async getModule(id) { return delay(structuredClone(state.modules.find(m => m.id === id) || null)); },
  async getQuestionnaires(id) { return structuredClone(state.questionnaires?.[id] || {}); },
  async saveModule(data) {
    const u = me(); if (!staff(u)) throw Error('Instructor access required.');
    const existing = data.id ? state.modules.find(m => m.id === data.id) : null;
    if (data.id && !existing) throw Error('Module not found.');
    if (existing && !teaches(u, existing)) throw Error('You cannot manage this module.');
    if (data.peerReview && u.role !== 'admin' && !u.peerAccess) throw Error('Peer review access required.');
    let blogId = data.blogId;
    if (data.newBlog) blogId = (await this.saveBlog({title: data.newBlog.title, urlName: data.newBlog.urlName, description: data.description || ''})).id;
    const blog = state.blogs.find(b => b.id === blogId);
    if (!blog || !teaches(u, blog)) throw Error('Choose one of your own blogs for this module, or create a new one.');
    if (!existing && data.code && state.modules.some(m => m.code.toLowerCase() === String(data.code).trim().toLowerCase())) throw Error('A module with this code already exists. Open it from My modules instead: one module serves every academic year.');
    const id = existing?.id || uniqueId(state.modules, slugify(data.code || data.title));
    const doc = {...(existing || {createdBy: u.uid, createdAt: Date.now(), teacherIds: [u.uid], teacherName: [u.firstName, u.lastName].filter(Boolean).join(' ')}), id, title: String(data.title || '').trim(), code: String(data.code || '').trim(), description: String(data.description || '').trim(), blogId, submissionsOpen: data.submissionsOpen !== false, requireApproval: !!data.requireApproval, deadline: data.deadline || '', brightspaceUrl: String(data.brightspaceUrl || '').trim(), peerReview: 'peerReview' in data ? !!data.peerReview : !!existing?.peerReview, peerDeadline: 'peerDeadline' in data ? (data.peerDeadline || '') : (existing?.peerDeadline || ''), updatedAt: Date.now()};
    if (!doc.title) throw Error('Enter a module title.');
    if (existing) Object.assign(existing, doc); else state.modules.push(doc);
    save(); return structuredClone(doc);
  },
  async deleteModule(id) {
    const u = me(); if (!staff(u)) throw Error('Instructor access required.');
    const m = state.modules.find(x => x.id === id); if (!m) throw Error('Module not found.');
    if (!teaches(u, m)) throw Error('You cannot manage this module.');
    const posts = state.posts.filter(p => p.moduleId === id).length;
    if (posts) throw Error(`This module has ${posts} post${posts === 1 ? '' : 's'}. Delete them from Review posts first, or keep the module and reuse it next year.`);
    for (const i of state.moduleInvites || []) if (i.moduleId === id) i.revoked = true;
    state.memberships = state.memberships.filter(x => x.moduleId !== id);
    state.modules = state.modules.filter(x => x.id !== id);
    for (const k of ['peerReviews', 'peerReviewerNotes', 'peerReviewerReleases', 'peerSummaries']) state[k] = Object.fromEntries(Object.entries(state[k] || {}).filter(([, r]) => r.moduleId !== id));
    delete (state.peerRounds || {})[id];
    save();
  },
  async listMyModules() {
    const u = me(); if (!u) return [];
    return delay(structuredClone(state.modules.filter(m => teaches(u, m) || state.memberships.some(x => x.uid === u.uid && x.moduleId === m.id)).map(m => ({...m, teaching: teaches(u, m)}))));
  },
  async joinModule(id) { const u = me(); if (!u) throw Error('Sign in to join a module.'); if (!state.memberships.some(x => x.uid === u.uid && x.moduleId === id)) { state.memberships.push({uid: u.uid, moduleId: id}); save(); } },
  // Student invitation codes (one of eight cities per module) work here too, so the invite
  // page and the join page can be tried on the sample data; sign-in itself does not.
  async resolveRegistrationCode(code) {
    const key = normalizeCode(code), i = (state.moduleInvites || []).find(x => x.code === key && !x.revoked);
    if (!i) throw Error('That registration code is invalid, revoked or expired.');
    return delay({kind: 'student', inviteId: i.id, moduleId: i.moduleId, blogId: i.blogId, code: key, expiresAt: i.expiresAt, revoked: false});
  },
  async joinCityStatus() { return delay(Object.fromEntries(JOIN_CITIES.map(c => { const i = (state.moduleInvites || []).find(x => x.code === c && !x.revoked); return [c, i ? {kind: 'student', inviteId: i.id, moduleId: i.moduleId, blogId: i.blogId, code: c} : null]; }))); },
  // Sign-in exists only on the live platform; here "View as" stands in for it.
  async signIn() { throw Error('Sign-in exists only on the live platform. Use "View as" at the top right.'); },
  async register() { throw Error('Registration exists only on the live platform. Use "View as" at the top right.'); },
  async completeRegistration(data) { const u = me(); if (u) Object.assign(state.users.find(x => x.uid === u.uid), data); save(); return data; },
  async resetPassword() { throw Error('Password reset exists only on the live platform.'); },
  async resendVerification() {}, async refreshVerification() { return true; },
  async signOut() { this.viewAs(''); },
  async acceptTeacherInvite() { throw Error('Invitations exist only on the live platform.'); },
  async listModuleInvites(moduleId) { return delay(structuredClone((state.moduleInvites || []).filter(i => i.moduleId === moduleId).sort((a, b) => b.createdAt - a.createdAt))); },
  async createModuleInvite(moduleId, city) {
    const u = me(), code = normalizeCode(city), m = state.modules.find(x => x.id === moduleId);
    if (!m || !teaches(u, m)) throw Error('Only the module’s instructor can invite students.');
    if (!isJoinCity(code)) throw Error('Choose one of the invitation cities.');
    const invites = state.moduleInvites || (state.moduleInvites = []);
    const same = invites.find(i => i.moduleId === moduleId && i.code === code && !i.revoked); if (same) return structuredClone(same);
    if (invites.some(i => i.code === code && !i.revoked)) throw Error(`${cityLabel(code)} is the invitation code of another module. Choose a different city.`);
    invites.filter(i => i.moduleId === moduleId).forEach(i => { i.revoked = true; });
    const doc = {id: newId(), moduleId, blogId: m.blogId || '', code, createdBy: u.uid, createdAt: Date.now(), expiresAt: STANDING_EXPIRY, revoked: false};
    invites.push(doc); save(); return structuredClone(doc);
  },
  async revokeModuleInvite(id) { const i = (state.moduleInvites || []).find(x => x.id === id); if (i) { i.revoked = true; save(); } },
  async listTeacherInvites() { return []; },
  async createTeacherInvite() { throw Error('Invitations exist only on the live platform.'); },
  async revokeTeacherInvite() {},

  // ---- posts ----
  async listPosts(f = {}) {
    let p = state.posts;
    if (f.status) p = p.filter(x => x.status === f.status);
    if (f.authorId) p = p.filter(x => x.authorId === f.authorId);
    if (f.moduleId) p = p.filter(x => x.moduleId === f.moduleId);
    if (f.blogId) p = p.filter(x => x.blogId === f.blogId);
    return delay(structuredClone(p));
  },
  async listAllPosts() { const u = me(); return delay(structuredClone(state.posts.filter(p => u?.role === 'admin' || u?.managedModuleIds.includes(p.moduleId) || u?.managedBlogIds.includes(p.blogId)))); },
  async getPost(id) { return delay(structuredClone(state.posts.find(p => p.id === id) || null)); },
  async getPostBySlug(slug) { return delay(structuredClone(state.posts.find(p => p.slug === slug) || null)); },
  // The prototype keeps each post's text in the post itself, so nothing is ever "unsplit" here.
  async storageUsage() { const size = rows => JSON.stringify(rows || []).length; return {count: state.posts.length, inline: 0, posts: size(state.posts), images: state.posts.reduce((s, p) => s + (p.featuredImage || '').length, 0), comments: size(state.comments), writing: size(state.aiReviews)}; },
  async slimPosts() { return {done: 0, failed: 0}; },
  async hasResponse(bid, phase) { return answered(bid, phase); },
  async submitPreBlog(mid, bid, data) {
    addResponse(state.modules.find(m => m.id === mid && m.blogId === bid), 'preBlog', data);
    save();
  },
  async listResponses(bid, moduleIds=[]) {
    const blog = state.blogs.find(b => b.id === bid), u = me();
    if (!blog || !staff(u)) throw Error('Instructor access required.');
    return structuredClone((state.responses || []).filter(r => r.blogId === bid &&
      (teaches(u,blog) || (moduleIds.includes(r.moduleId) && u.managedModuleIds.includes(r.moduleId)))));
  },
  async savePost(post, user, postResponse) {
    const now = Date.now();
    let existing = post.id ? state.posts.find(p => p.id === post.id) : null;
    const module = state.modules.find(m => m.id === (post.moduleId || existing?.moduleId));
    if (!module) throw Error('Choose a module before saving.');
    const doc = {...(existing || {createdAt: now, authorId: user.uid}), ...post, id: existing?.id || post.id || newId(), moduleId: module.id, blogId: module.blogId, updatedAt: now};
    doc.authorName = state.users.find(u => u.uid === doc.authorId)?.penName || doc.authorName || 'anonymous';
    doc.slug = uniqueSlug(existing?.publishedAt ? existing.slug : slugify(doc.title), doc.id);
    doc.wordCount = wordCount(doc.body); doc.excerpt = String(doc.excerpt || '').trim();
    if (doc.status === 'published' && !doc.publishedAt) doc.publishedAt = now;
    if (doc.status !== 'published') doc.publishedAt = existing?.status === 'published' ? existing.publishedAt : doc.publishedAt || null;
    doc.academicYear = existing?.publishedAt && existing.academicYear ? existing.academicYear : academicYearOf(doc.publishedAt || now);   // the cohort is the year the post went live in
    const blog = state.blogs.find(b => b.id === module.blogId);
    const forms = state.questionnaires?.[module.blogId];
    if (!teaches(user,module) && !teaches(user,blog) && (!existing || existing.status === 'draft')) {
      if (forms?.preBlog?.enabled && !answered(module.blogId,'preBlog')) throw Error('Complete the pre-blog questionnaire first.');
      if (doc.status !== 'draft' && forms?.postBlog?.enabled && !answered(module.blogId,'postBlog') && !postResponse)
        throw Error('Complete the post-blog questionnaire first.');
    }
    if (postResponse) {
      if (doc.status === 'draft' || doc.authorId !== me().uid) throw Error('Submit your own post with these answers.');
      addResponse(module, 'postBlog', postResponse, doc.id);
    }
    if (existing) Object.assign(existing, doc); else state.posts.unshift(doc);
    save(); return structuredClone(doc);
  },
  async deletePost(id) { return this.deletePosts([id]); },
  async deletePosts(ids) { const gone = new Set(ids); state.posts = state.posts.filter(p => !gone.has(p.id)); state.comments = state.comments.filter(c => !gone.has(c.postId)); state.likes = (state.likes || []).filter(l => !gone.has(l.postId)); state.votes = (state.votes || []).filter(v => !gone.has(v.postId)); state.bookmarks = (state.bookmarks || []).filter(b => !gone.has(b.postId)); save(); return []; },
  async pollVotes(postId, pollId, u) {
    const rows = (state.votes || []).filter(v => v.postId === postId && v.pollId === pollId), counts = {};
    for (const v of rows) counts[v.option] = (counts[v.option] || 0) + 1;
    return {counts, mine: rows.find(v => v.uid === u?.uid)?.option ?? null, total: rows.length};
  },
  async votePoll(postId, pollId, option, u) {
    state.votes = (state.votes || []).filter(v => !(v.postId === postId && v.pollId === pollId && v.uid === u.uid));
    state.votes.push({postId, pollId, uid: u.uid, option, t: Date.now()}); save();
    return this.pollVotes(postId, pollId, u);
  },
  async listLikes(postId) { return [...new Set((state.likes || []).filter(l => l.postId === postId).map(l => l.uid))]; },
  async setPostLike(postId, u, liked) {
    state.likes = (state.likes || []).filter(l => l.postId !== postId || l.uid !== u.uid);
    if (liked) state.likes.push({postId, uid: u.uid});
    save();
  },

  // ---- bookmarks: two id lists on the reader's own profile, plus a marker per reader on the post for the count ----
  async listBookmarks(postId) { return (state.bookmarks || []).filter(b => b.postId === postId).map(b => b.uid); },
  async toggleBookmark(kind, id) {
    const u = me(); if (!u) throw Error('Sign in to bookmark.');
    const row = state.users.find(x => x.uid === u.uid), key = kind === 'comment' ? 'bookmarkedComments' : 'bookmarkedPosts';
    row[key] = row[key] || []; const i = row[key].indexOf(id);
    if (i >= 0) row[key].splice(i, 1); else row[key].push(id);
    let count = row[key].length;
    if (kind !== 'comment') {
      state.bookmarks = (state.bookmarks || []).filter(b => !(b.postId === id && b.uid === u.uid));
      if (i < 0) state.bookmarks.push({postId: id, uid: u.uid});
      count = state.bookmarks.filter(b => b.postId === id).length;
    }
    save(); return {on: i < 0, count};
  },

  // ---- comments ----
  async getComment(id) { return delay(structuredClone(state.comments.find(c => c.id === id) || null)); },
  async listComments(postId) { return delay(structuredClone(state.comments.filter(c => c.postId === postId).sort((a, b) => a.createdAt - b.createdAt))); },
  async recentComments(n = 5) { return delay(structuredClone([...state.comments].sort((a, b) => b.createdAt - a.createdAt).slice(0, n))); },
  // A reply names its parent (one level: a reply to a reply joins the same thread).
  async addComment({postId, body, parentId = ''}, user) {
    const post = state.posts.find(p => p.id === postId);
    const c = {id: newId(), postId, parentId: parentId || '', moduleId: post?.moduleId || '', blogId: post?.blogId || '', body, authorId: user.uid, authorName: user.penName, createdAt: Date.now(), likedBy: []};
    state.comments.push(c); save(); return c;
  },
  async deleteComment(id, post) {
    const actor = me();
    state.comments = state.comments.filter(c => c.postId !== post.id || (c.id !== id && c.parentId !== id) || !can(actor, 'deleteComment', c));
    save();
  },
  async editComment(id, body, u) {
    const c = state.comments.find(x => x.id === id); if (!c) throw Error('Comment not found.');
    if (c.authorId !== u.uid) throw Error('You can only edit your own comments.');
    c.body = body; c.editedAt = Date.now(); save(); return structuredClone(c);
  },
  async toggleCommentLike(id, u) {
    const c = state.comments.find(x => x.id === id); if (!c) throw Error('Comment not found.');
    c.likedBy = c.likedBy || []; const i = c.likedBy.indexOf(u.uid);
    if (i >= 0) c.likedBy.splice(i, 1); else c.likedBy.push(u.uid);
    save(); return {liked: i < 0, count: c.likedBy.length};
  },

  // ---- people ----
  async listUsers(moduleId = '') {
    const viewer = me();
    if (viewer?.role === 'admin' && !moduleId) return delay(structuredClone(state.users));
    const ids = viewer?.role === 'admin' ? [moduleId] : (viewer?.managedModuleIds || []).filter(id => !moduleId || id === moduleId);
    const members = new Set(state.memberships.filter(x => ids.includes(x.moduleId)).map(x => x.uid));
    return delay(structuredClone(state.users.filter(u => members.has(u.uid))));
  },
  async getProfile(uid) { return delay(structuredClone(state.users.find(u => u.uid === uid) || null)); },
  async saveProfile(uid, patch) {
    const u = state.users.find(x => x.uid === uid); if (!u) throw Error('No such user.');
    Object.assign(u, patch);
    state.posts.forEach(p => { if (p.authorId === uid) p.authorName = u.penName; });
    state.comments.forEach(c => { if (c.authorId === uid) c.authorName = u.penName; });
    save(); return structuredClone(u);
  },
  async setInstructorGrant(uid, field, enabled) {
    const instructor = state.users.find(x=>x.uid===uid && x.role==='lecturer');
    if (me()?.role !== 'admin' || !instructor || !['aiGrading','peerAccess'].includes(field)) throw Error('Admin access required.');
    instructor[field] = enabled; save();
  },
  async setRole(uid, role) { const u = state.users.find(x => x.uid === uid); if (u) { u.role = role; u.aiGrading = false; u.peerAccess = false; save(); } },
  // The Delete column of the People tables: a student leaves a module, an invitation goes, an account goes (its published posts stay).
  async removeMember(moduleId, uid) { const u = me(), m = state.modules.find(x => x.id === moduleId); if (!m || !teaches(u, m)) throw Error('You cannot manage this module.'); state.memberships = state.memberships.filter(x => !(x.uid === uid && x.moduleId === moduleId)); save(); },
  async deleteModuleInvite(id) { const i = (state.moduleInvites || []).find(x => x.id === id); if (!i) return; const m = state.modules.find(x => x.id === i.moduleId); if (!m || !teaches(me(), m)) throw Error('You cannot manage this module.'); state.moduleInvites = state.moduleInvites.filter(x => x.id !== id); save(); },
  async deleteTeacherInvite() {},
  async deleteAccount(uid) { const u = me(); if (u?.role !== 'admin') throw Error('Admin access required.'); if (uid === u.uid) throw Error('You cannot delete your own account.'); state.users = state.users.filter(x => x.uid !== uid); state.memberships = state.memberships.filter(x => x.uid !== uid); state.posts = state.posts.filter(p => !(p.authorId === uid && p.status !== 'published')); save(); },

  // ---- AI grading assistant (admin only) ----
  async getGraderConfig() { return delay(structuredClone(localGrader().grader || null)); },
  async saveGraderConfig(cfg) {
    const space = localGrader();
    space.grader = {...cfg,updatedAt:Date.now(),updatedBy:me().uid}; save(); return structuredClone(space.grader);
  },
  async listAiReviews(moduleId='') {
    const u=me();
    return delay(structuredClone(Object.values(localGrader().aiReviews || {}).filter(r=>(!moduleId || r.moduleId===moduleId) && (u.role==='admin' || u.managedModuleIds.includes(r.moduleId)))));
  },
  async saveAiReview(postId,patch) {
    const space=localGrader(), u=me(), post=state.posts.find(p=>p.id===postId);
    if (!post || (u.role!=='admin' && (!u.managedModuleIds.includes(post.moduleId) || post.moduleId!==patch.moduleId))) throw Error('Module access required.');
    const reviews=space.aiReviews ||= {};
    reviews[postId]={...reviews[postId],...patch,postId,updatedAt:Date.now()}; save(); return structuredClone(reviews[postId]);
  },
  // ---- peer review (study guide 5.3): rounds, assignments, the reviews written on them, notes and released summaries ----
  async googleAccessToken() { const u = me(); if (!u) throw Error('Sign in first.'); return delay({accessToken: 'demo', email: u.email || '', name: [u.firstName, u.lastName].filter(Boolean).join(' ')}); },   // nothing is sent in the prototype
  async getPeerPrompts() { if (me()?.role !== 'admin') return null; return delay(structuredClone(state.peerPrompts || null)); },
  async savePeerPrompts(cfg) { const u = me(); if (u?.role !== 'admin') throw Error('Admin access required.'); state.peerPrompts = {synthesis: String(cfg.synthesis || ''), reviewer: String(cfg.reviewer || ''), noticeSubject: String(cfg.noticeSubject || ''), noticeBody: String(cfg.noticeBody || ''), updatedAt: Date.now(), updatedBy: u.uid}; save(); return structuredClone(state.peerPrompts); },
  async getPeerRound(moduleId) { return delay(structuredClone((state.peerRounds || {})[moduleId] || null)); },
  async savePeerRound(moduleId, patch) { const u = me(); if (u?.role !== 'admin') throw Error('Admin access required.'); state.peerRounds = state.peerRounds || {}; state.peerRounds[moduleId] = {...(state.peerRounds[moduleId] || {}), ...patch, id: moduleId, moduleId, updatedAt: Date.now(), updatedBy: u.uid}; save(); return structuredClone(state.peerRounds[moduleId]); },
  async assignPeerReviews(moduleId, rows) { const u = me(); if (u?.role !== 'admin') throw Error('Admin access required.'); state.peerReviews = state.peerReviews || {}; const now = Date.now(); for (const r of rows) { const id = reviewId(moduleId, r.postId, r.reviewerUid); state.peerReviews[id] = {id, moduleId, blogId: r.blogId || '', postId: r.postId, authorId: r.authorId, reviewerUid: r.reviewerUid, reviewerName: r.reviewerName || '', order: r.order || 0, assignedAt: now, grade: null, assessment: '', submittedAt: null, updatedAt: now}; } save(); },
  async listPeerReviews(moduleId) { drawDueRounds(); if (!staff(me()) || !teaches(me(),state.modules.find(m => m.id === moduleId))) return []; return delay(structuredClone(Object.values(state.peerReviews || {}).filter(r => r.moduleId === moduleId))); },
  async listMyPeerReviews() { drawDueRounds(); const u = me(); if (!u) return []; return delay(structuredClone(Object.values(state.peerReviews || {}).filter(r => r.reviewerUid === u.uid))); },
  async getPeerReview(id) { const u = me(), r = (state.peerReviews || {})[id]; return delay(r && u && (r.reviewerUid === u.uid || u.role === 'admin') ? structuredClone(r) : null); },
  async submitPeerReview(id, {grade, assessment}) { const u = me(), r = (state.peerReviews || {})[id]; if (!u || !r || r.reviewerUid !== u.uid) throw Error('This post is not assigned to you.'); const module = state.modules.find(m => m.id === r.moduleId); if (!module?.peerReview || !roundOpen(state.peerRounds?.[r.moduleId], module)) throw Error('The review round is closed.'); Object.assign(r, {grade, assessment, submittedAt: Date.now(), updatedAt: Date.now()}); save(); return structuredClone(r); },
  async savePeerReview(id, patch) { if (me()?.role !== 'admin') throw Error('Admin access required.'); const r = (state.peerReviews || {})[id]; if (!r) throw Error('Review not found.'); Object.assign(r, patch, {updatedAt: Date.now()}); save(); return structuredClone(r); },
  async deletePeerRound(moduleId) { if (me()?.role !== 'admin') throw Error('Admin access required.'); for (const k of ['peerReviews', 'peerReviewerNotes', 'peerReviewerReleases', 'peerSummaries']) state[k] = Object.fromEntries(Object.entries(state[k] || {}).filter(([, r]) => r.moduleId !== moduleId)); delete (state.peerRounds || {})[moduleId]; save(); },
  async savePeerReviewerNote(moduleId, reviewerUid, patch) {
    if (me()?.role !== 'admin') throw Error('Admin access required.');
    const notes = state.peerReviewerNotes ||= {}, id = `${moduleId}_${reviewerUid}`;
    if (patch.releasedAt && !notes[id]) throw Error('Save a grade or note before releasing it.');
    notes[id] = {...notes[id], ...patch, id, moduleId, reviewerUid, updatedAt: Date.now()};
    if (patch.releasedAt) (state.peerReviewerReleases ||= {})[id] = reviewerRelease(notes[id]);
    save();
    return structuredClone(notes[id]);
  },
  async listPeerReviewerNotes(moduleId) { if (me()?.role !== 'admin') return []; return delay(structuredClone(Object.values(state.peerReviewerNotes || {}).filter(n => n.moduleId === moduleId))); },
  async getMyPeerReviewerNote(moduleId) { const u = me(); if (!u) return null; return delay(structuredClone((state.peerReviewerReleases || {})[`${moduleId}_${u.uid}`] || null)); },
  async releasePeerSummaries(rows) { const u=me(); if (u?.role !== 'admin' && !(u?.role==='lecturer' && u.peerAccess && rows.every(r=>u.managedModuleIds.includes(r.moduleId)))) throw Error('Admin access required.'); state.peerSummaries = state.peerSummaries || {}; const now = Date.now(); for (const r of rows) state.peerSummaries[r.postId] = {...r, id: r.postId, releasedAt: now, updatedAt: now}; save(); },
  async listPeerSummaries(moduleId) { if (me()?.role !== 'admin') return []; return delay(structuredClone(Object.values(state.peerSummaries || {}).filter(s => s.moduleId === moduleId))); },
  async getPeerSummary(postId) { const u = me(), s = (state.peerSummaries || {})[postId]; return delay(s && u && (s.authorId === u.uid || u.role === 'admin') ? structuredClone(s) : null); },

  // ---- feedback button (anyone submits; the admin reads) ----
  async submitFeedback(doc, attachments = []) { const id = newId(); state.feedback = state.feedback || []; state.feedback.push({id, ...doc, attachments: attachments.map((a, i) => ({id: String(i), ...a}))}); save(); return delay({id, ticket: doc.ticket}); },
  async listFeedback() { if (me()?.role !== 'admin') return []; return delay((state.feedback || []).map(({attachments, ...f}) => structuredClone(f)).sort((a, b) => b.createdAt - a.createdAt)); },
  async listFeedbackAttachments(id) { if (me()?.role !== 'admin') return []; return delay(structuredClone((state.feedback || []).find(f => f.id === id)?.attachments || [])); },
  async updateFeedback(id, patch) { if (me()?.role !== 'admin') throw Error('Admin access required.'); const f = (state.feedback || []).find(x => x.id === id); if (!f) throw Error('Not found.'); Object.assign(f, patch); save(); },
  async deleteFeedback(id) { if (me()?.role !== 'admin') throw Error('Admin access required.'); state.feedback = (state.feedback || []).filter(f => f.id !== id); save(); },

  // ---- site ----
  async saveSettings(patch) { Object.assign(state.settings, patch); save(); return state.settings; },
  async exportAll() { return structuredClone(state); },
  async resetDemo() { state = fresh(); localStorage.removeItem(VIEW); save(); },
};

function uniqueSlug(base, id) {
  let s = base, n = 2;
  while (state.posts.some(p => p.slug === s && p.id !== id)) s = base + '-' + n++;
  return s;
}
function uniqueId(list, base) {
  let s = base || 'module', n = 2;
  while (list.some(x => x.id === s)) s = base + '-' + n++;
  return s;
}
