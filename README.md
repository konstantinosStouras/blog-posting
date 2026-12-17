# UCD blog

Click a student’s module writing-time total to open a private breakdown of their posts and expandable sessions. It uses the complete authorised student/module report, independent of page search, and retains the roster’s sorting and Excel export.

Staff reports include “Student totals by module”: one row per student/module, summing recorded active time across all their current posts (all statuses), with zero rows for enrolled students who have no posts. The Excel download includes a “Student module totals” worksheet. The report uses the same private module scope as rosters and session history; module and student searches filter the totals without reducing them to a subset of posts.

Private per-post session history appears in People & invitations and module rosters and in the Excel “Writing sessions” sheet. Each active period records start, last edit/checkpoint, end and active seconds, with UTC timestamps and pause reasons. Idle pauses or returning to a post start new periods. New `writingHistory` records are write-only for the student and readable only by the admin / module instructor. Legacy `writingSessions` totals remain available, with unavailable historical timestamps left blank. Session checkpoints saved locally are retried after reopening the same post.

Writing activity counts intervals between actual content changes up to two seconds apart, with no active tail after the last change. Title, subtitle and body changes count. Pauses, previews and the details form end a session. The two-second threshold is an estimate of continuous editing.

Analytics use creation through first publication, or the current time until publication. Sessions are clipped to that window and overlapping intervals count once. Active plus idle equals elapsed time, and utilisation is active divided by elapsed. Incomplete older counters yield blank metrics. Time away is an estimate from signed-in presence heartbeats, combined with editing as evidence of presence. Missing coverage yields blank values. Suspended tabs start a new visit when they resume, and sign-out sends a final heartbeat. Browser closure, connection loss and device sleep cannot establish an exact authentication end time.

Admins have a private walkthrough at `/admin/guide` and searchable user and invitation records at `/admin/people`. Instructors use `/instructor` for their assigned modules only. Both records views export `.xlsx` files with bold column headings, normal body text, frozen headings and text-formatted university IDs. Filters apply to downloads. A module's invitation row shows its city and how many students joined through it, without inventing recipient identities (the named, per-email invitations of before 3 November 2026 are no longer offered; their records keep their status). The guide content is stored in the admin-only Firestore document `adminContent/guide`. Every admin page (`/admin/guide`, `/admin/people`, `/admin/grading`, `/admin/feedback`, `/admin/modules`, `/admin/settings`, `/admin/data`) is drawn under one head with the admin tab strip, and the instructor area is one page at `/instructor` (since 4 November 2026: the counts, posts by module and academic year, what the blog stores for the admin, and the roster and invitation records of the modules in scope; the old `/review` address and its tabs, `/review/posts`, `/review/queue`, `/review/comments` and `/review/roster`, redirect to it, and the posts table, the review queue, the comments list and the CSV export are gone). `/admin/people` is the one place for people: everyone who has signed in with a role selector, the Invite an instructor form, every invitation with who sent it, and the writing-time records; `/admin/users`, `/admin/invite` and the old `/invitations` lead there. Instructors never see another instructor's invitations: `peopleReport` and the Firestore rules scope module invitations to the modules they teach. Staff previews (View as Instructor X, View as Student) are described under Implementation.

Every row of the four People tables ends in a **Delete** column, which asks before it acts and then removes the record from the site (`people.js`; the backend methods `deleteAccount`, `removeMember`, `deleteModuleInvite`, `deleteTeacherInvite` and `deletePost`). In Registered users the admin deletes the account: its profile, directory row, registration mark, role and every module and blog membership go, and so do its unpublished posts, while its published posts stay on the blog with their comments (the sign-in itself cannot be removed from the browser, so the person may sign in again, arrives as a new account and must enter a module's invitation code before writing); an instructor's Registered users are their modules' members, and Delete there removes the student from those modules (the module and blog memberships), keeping the account and the posts. In Invitations it deletes the invitation together with its registration code (unless the city has since been given to another invitation; revoking, which keeps the record, is still done from the module's Invite students page); an instructor's invitation is the admin's alone. In Student totals by module it removes the student from that module, and in Blog posting analytics it deletes the post with its comments, likes, votes and bookmarks. The admin cannot delete their own row. The Firestore rules let a module's staff delete its invitations and codes, a student's memberships and its posts, and the admin alone delete profiles, directory rows, roles and instructor invitations.

The platform admin has an **AI grading** assistant at `/admin/grading`. Approved instructors use the same assistant at `/instructor/grading`, with settings and reviews in their own `instructorGraders/{uid}` space. The admin saves their own API keys for Anthropic, OpenAI, Google and xAI in memory for the current tab until reload or sign-out, picks one of each lab's top models or types any model id, and a reasoning effort. The grader persona, the grading instructions and the feedback-polishing prompt (the prompts from the old grading spreadsheet, with each blog's brief inserted as `{brief}`) are edited on the page and stored in the admin-only document `adminContent/grader`. Grading sends the post text, the brief and the persona from the browser straight to the chosen lab; the reply (grade out of 10, summary, feedback) is stored per post in the admin-only `aiReviews` collection beside the admin's own final grade and feedback, which can be polished with the same model. The table covers the modules the admin teaches, with the student's name, university ID and email, and downloads as Excel in the layout of the old sheet. Request building and reply parsing live in `ai-providers.js` and `ai-grading-model.js` and are unit-tested; the local prototype has a demo grader that needs no key.
Peer review is optional per module on every blog. An instructor with the peer-review grant enables it in module settings and sets the writing deadline. The scheduled GitHub Actions draw checks twice hourly after the end of the deadline day in Ireland. Within each module and academic year, the latest on-time published post per student enters the draw. At least five distinct student authors are needed. Each receives four other posts in My modules, and each post receives four distinct reviewers. The round and assignments are committed atomically. The instructor sees submission counts in module settings, and the platform admin has additional tools at /admin/peer. Each assignment is one document in `peerReviews` (`moduleId_postId_reviewerUid`); the round's state is `peerRounds/{moduleId}`. A student sees "Peer review: 2 of 4 assessments submitted" on their module card, the list at `/peer-review`, and on each assigned post a **Submit blog assessment** button in the side column that opens a sheet with the guide's questions, a whole-number rating from 1 to 10 and constructive feedback of any length; they may edit it until the round closes (or the module's peer-review deadline passes). The author never sees who reviewed them. The dashboard shows, by post, the grades received with the mean, a leniency-adjusted mean (each grade less its reviewer's own average, plus the class mean) and a flag when reviewers disagree by three points or more, and, by reviewer, what each student submitted. With the model and key chosen on the AI grading page, the admin merges the peer reviews with the AI review into one feedback for the author ("4+1", stored on the post's `aiReviews` document) and scores each student's reviewing ("review the reviewer", stored in `peerReviewerNotes`, the 10% component); both prompts are editable and stored in `adminContent/peer`. Releasing a post writes `peerSummaries/{postId}` (average, final feedback, the anonymous reviews), which the author then sees beside their post; releasing a reviewer's grade and note shows them on the student's list page. After the draw the admin notifies the students from their own mail program: an Email button on each reviewer's row opens the letter filled in (the old mail-merge letter, adapted: assessments are entered on the site, no Google form), Copy copies it, and a mail-merge sheet carries the same merge fields for Word; the template is editable and stored with the prompts in `adminContent/peer`. The site can also send the letters itself from the admin's own mailbox (`mail.js`, the pure parts in `mail-model.js`): the Microsoft 365 account, so they come from the UCD address, through Microsoft Graph, or the Google account through the Gmail API, each after a sign-in popup that grants the send permission for about an hour and is never stored; one Send button per reviewer or one batch with a Stop, a test to oneself, an optional "Send as" alias, and the date on the reviewer's note (`noticeSentAt`, `noticeTo`). The Microsoft route needs the site registered once in Microsoft Entra (`MICROSOFT_CLIENT_ID` in `firebase-config.js`); the Google route needs the Gmail API enabled once in the site's Google Cloud project. Both tables download as Excel, and so do the assignments themselves (one row per reviewer: student ID, name, email, then the author's name and the link of each assigned post). The arithmetic, the prompts and the sheets are in `peer-review-model.js` and unit-tested; the rules for the four collections are in `firestore.rules` with their tests.

Live platform: https://ucd-blog.web.app/

UCD blog hosts public **blogs**, each written on by one or more **modules**.

- A **blog** is a public canvas plus the exercise written on it: the brief, the
  category list (for example the six megatrends), the organisation field, the
  word target, an outline the student can insert, a pre-publish checklist and
  whether comments are open. Blogs are owned by instructors. Address:
  `/<url-name>`, directly under the site: `/ucd-blog/project-management`.
  Blog settings displays the rich-text toolbar directly above the editable brief. **Save blog** saves the brief with the other settings. **Edit the brief** on the brief page also opens a dedicated editor. Both enforce the 60,000-character limit.
- A **module** is one cohort: code, title, academic year (e.g. 2026/27),
  roster, invitations, deadline and whether student posts need approval. When
  an instructor creates a module they either create a new, separate blog for it
  or attach it to one of their existing blogs, so several modules can share one
  canvas (the maintainer's project-management modules do; BMGT41040 has its own
  Operations blog).
- Every post carries its module, its blog and the module's academic year, so
  the instructor area lists posts by blog, module and year, and the canvas
  offers the same facets to readers.

Anyone with a canvas link can read its published posts. Visitors can search that
blog and browse its recent posts and monthly archives from the footer. The same
view applies to signed-in readers visiting a blog outside their memberships.
Elsewhere the signed-in directory, search and recent posts follow the reader's
modules and canvases. The admin can browse all canvases. Briefs, drafts, discussions and rosters have separate
membership and staff permissions. Writing,
commenting and liking require a verified account and an invitation-based
membership in a module. A student who signs in lands on the blog of their
module and reads and comments on their own module's posts. Every page of a
blog (its canvas, its brief and each of its posts) draws the blog's action row
under its masthead: **Write your blog post** and **The brief**, plus **Blog
settings** and **Review posts** for the blog's instructors. There is no Write
button beside the avatar: the account menu holds everything personal.

## Accounts and invitations

- The verified Google account `kstouras@gmail.com` is the platform admin.
- Admin → Invite instructor generates an email-bound instructor invitation, a
  code and a link which prefills it. Instructor invitations expire
  after seven days and are single-use. Select **Allow peer review** or **Allow AI grading** independently when creating the invitation. Both start unchecked. The instructor verifies their sign-in email and selects **Activate instructor access**. Admins can change either grant later in **People → Registered users**. Instructors with AI grading use their own tab-session keys, grader settings and private review records.
- Instructors create several modules from My modules → Create module, and
  delete one they teach from its Settings page (the admin, any module): the
  roster and the blog memberships it brought go with it and its invitation
  code is retired; the blog stays. A module with posts is not deleted until
  its posts are deleted from Review posts.
- Each public canvas has a stable `/module/<url-name>` address.
- My modules → Invite students gives the module its invitation: one of eight
  fixed cities (madrid, dublin, paris, berlin, athens, seattle, singapore,
  milano; `JOIN_CITIES` in `invitation-codes.js`). The link is the blog's
  address plus the city, `https://www.stouras.com/ucd-blog/project-management/join/madrid`,
  and the code is the city, `madrid`. It is standing: the same link serves every
  year's cohort until the instructor chooses another city (which retires the old
  link at once) or retires it without replacement. A city serves one module at a
  time across the platform, so the code alone names the module and two modules
  writing on the same blog have different cities; the picker greys out the cities
  in use, and a revoked city may be taken over by any module. The link's blog
  must be the module's own, or the page refuses it. Existing members remain
  enrolled after a change. The codes handed out before 3 November 2026 (a random
  city and three digits behind a link with a UUID) are retired: they no longer
  resolve, the old `/join/…` links say so, the rosters list them as "Retired",
  and choosing a city revokes them.
- Students write and comment under an **alias** generated at random when their
  account is created (adjective-noun-number, `aliases.js`). It is shown on posts
  and comments with the publication date, cannot be edited by the student, and
  the rules reject any other pen name on a student profile. Instructors keep an
  editable pen name and see the real name behind each alias in the roster.
- Each blog's canvas (`/project-management`) and its published posts are
  public: a visitor with the link sees the masthead, a Home menu, Log in and
  the canvas of the blog's published posts, and may open and read any of them;
  a signed-in student sees the same whole canvas whatever module they belong
  to. Which module a post was written in, and that several modules may share
  one canvas, is shown to the module's instructors, the blog's owners and the
  admin only (the module facet, the module on a card and on a post). The brief,
  the comments, drafts and everything else are for the module's members and
  instructors once they log in. Elsewhere visitors see a
  single **Log in** button; the dialog offers *Register with your
  invitation code* for first-time users, and a first Google sign-in without a
  profile is asked for the code as well. Registration requires an invitation code. Instructors enter name, school or
  university, university email, and optionally Gmail. Students also enter their
  university ID. Email/password and Google sign-in are supported.
- University email is not restricted to UCD. When Google is used, its verified
  sign-in email is separate from the university contact email supplied in the form.
- Invitation links are generated for the admin/instructor to share; no invitation
  email is sent automatically.

Invitation codes are convenient shared secrets, not passwords: a city is easy
to pass on, and the instructor switches city when a link has travelled too far.
Instructor invitations keep a random city and three digits, expire after a week
and additionally require the invited verified email. The code index
(`registrationCodes/{code}`) holds routing data only, is read one code at a time
and never listed, and names the module's blog so a link can be checked against it. Private profiles
and module rosters are not public. Instructors access only assigned modules.

## Blog questionnaires

Open **Blog settings → Blog questionnaires** to enable the pre-blog form, the post-blog form, or both. Each form allows up to 16 questions with section headings, instructions, written answers, agreement scales, numerical scales, yes/no or custom single choices. Every question in an enabled questionnaire requires an answer before the student can continue. Preview either form without creating a response. Save with **Save blog**.

All current and future modules writing on that canvas share these settings. A verified, enrolled student confirms each form once per canvas. The pre-blog form precedes a new or resumed draft. The post-blog form follows the usual submission checks. Cancelling leaves the draft intact. Selecting **Review answers** opens an editable review before final confirmation. The final post-blog answers and the submitted post are written together. Existing pending and published posts retain their editing rules.

**View responses** in Blog settings opens the private report. Instructors can also use **Questionnaire responses** under the blog in My modules. Canvas instructors and the admin see all responses on that blog. Other instructors see responses submitted through their modules. The Excel download reflects the active filters. Each response records its originating module, user ID, server time and original questions. Changes to forms never reopen a confirmed response.

Firestore stores definitions under `blogs/{blogId}/questionnaires/{preBlog|postBlog}` and immutable answers under `blogs/{blogId}/questionnaireResponses/{phase}_{uid}`. The student can read their own response. These records are separate from public blog and post data. There is no module configuration or migration. A canvas without a form skips that step.

For questionnaire tests use Java 21+, `npx playwright install --only-shell chromium` and `npm run test:questionnaires`. The test uses only demo Auth and Firestore emulators. Set `QA_CHROME` for a custom browser executable and `QA_QUESTIONNAIRES` for an optional local pair of course forms. Keep those fixtures outside the public build.

## Writing

The writer is laid out like Substack's post editor: back and a Saved chip on the
left, **Preview** and **Continue** on the right, one formatting toolbar (undo,
Style, bold, italic, strikethrough, code, link, image, quote, lists, More), then
a centred column with Title, subtitle, byline and the text in Spectral. Drafts
autosave two seconds after a change and the chip flashes green. Preview shows the
post as readers see it on a phone or a desktop, with Share and Done. Continue
opens the details step (featured image, category, organisation, tags, word
target, checklist) whose button is Publish, or Submit for review when the module
requires approval. Published posts are not edited live: changes wait for Update.

Beyond text formatting (headings, bold, italic, strikethrough, inline code, text
colour, highlight, superscript and subscript, links, images with a legend, block
and pull quotes, callouts, bulleted and numbered lists, alignment), the **More**
menu inserts rich blocks: a code block with a language picker (highlight.js), a
divider, a live **financial chart** (TradingView embed by symbol and interval),
**footnotes** collected at the end of the post, **LaTeX** with a live preview
(KaTeX), and a **poll** readers vote on (one vote per account, optional time
limit, optional hidden counts). Blocks are stored as plain HTML with their source
in data attributes and rendered by `blocks.js` on the post page, in the preview
and in the writer; the libraries load from cdnjs only when a page needs them.
Tables are not built in the writer: bring them as images with a legend. The ⓘ
button at the bottom left shows characters, words, sentences, reading and
speaking time.

## Canvas filters

Every canvas (a module's public page, All posts, an author or month archive) is
drawn by `canvas.js`: cards plus facets for megatrend, organisation, year, tags
and, across modules, the module itself, with free-text search and sorting. Facet
counts follow the other active filters. The state lives in the hash query, so a
filtered view is a shareable link, for example
`/module/managing-innovative-projects?trend=sustainability&org=Ryanair&year=2026&tag=ESG`.
Filtering happens in the browser on the published posts already fetched; no
Firestore index is involved. Old `/category/…`, `/tag/…` and `/search/…`
links redirect into `/posts?…`. Hovering a card (or tabbing into it) lifts it
on a white sheet edged with a blue line inside a soft blue halo, over a
blue-tinted shadow, zooms its cover image slowly under a soft gradient, slides a
"Read the post" ribbon up over the image and draws a blue underline under the
title; a card without an image colours its top rule orange instead. The effect
is CSS alone (styles.css, the card's hover), so visitors get it as well as
members; readers who asked their system for less motion keep the colours, the
shadow and the ribbon without the movement, and select mode keeps its outline.
The grid stands 36px below the tag cloud (`.canvas-grid`, 22px of padding over
the cloud's margin) so a hovered card's halo, which reaches 24px above the
card, never touches the tags.
The blog cards on Explore blogs (and a student's My blogs) light up the same
way: the whole card opens the blog, and on hover it rises with a blue border
and halo while the title's underline draws itself (styles.css,
`.module-card.linked`).

To check the design against the sample posts without touching the live
database, start `python dev-server.py 8787` (the `ucd-blog-local` launch
configuration) and open `http://127.0.0.1:8787/?local`. The router keeps the
`?local` flag on every address it navigates to, so reloads stay on the sample
data; a link opened in a new tab without it uses the live database.

## Implementation

Plain HTML and ES modules, with Firebase Authentication and Firestore.
`platform.js` contains module and invitation pages; `auth.js` contains sign-in
and registration; `registration.js` validates profile details. The real access
controls live in `firestore.rules`.

### Addresses

Every page has a clean path, with no `#`: `/project-management`,
`/2026/10/my-post`, `/admin/feedback`. `router.js` owns this. The code speaks
only in those app routes and writes links root-relative; the router reads where
the app is mounted from its own URL (`/ucd-blog/` on stouras.com, `/` on a dev
server), prefixes links as they enter the page, intercepts clicks and uses
`history.pushState`. In-page anchors (`#comments`, footnotes) keep working.

A static host has no file at `/ucd-blog/project-management`. GitHub Pages serves the root
`404.html` of the stouras.com repository instead, and that page sends the
browser to `/ucd-blog/?redirect=<path>`; the router restores the path before
the app starts, so a reload or a typed deep link lands on the right page.
`dev-server.py` does the same locally. Old `/…` addresses, in bookmarks or in
links shared before this change, are rewritten to the clean path on load.

### Previews: View as Instructor X, View as Student

As in a learning platform, the account menu lets staff see the site as someone
else. The admin gets **View as Instructor X** for every instructor; on a blog's
pages, an instructor gets **View as Student** for each of their modules writing
on it, the admin for every module on the blog (named when there are several,
*View as Student of BMGT45540*, since each module's students see their own
module's posts alone). The header then shows the person's own name with *as Student* or
*as X* under it, the menu opens with "Viewing as …" and a × that returns to
their own view. A preview is a view of that browser tab only: the backend still
acts as the real account, so every write is refused until the preview is closed
(`store.js`), and nothing is recorded in the writer.

### Who is shown where

The account control at the top right shows the signed-in person's own name and,
after a Google sign-in, their Google picture. A student's random alias appears
only where their writing does: the byline of posts and comments, the writer's
byline and the My posts page.

Firebase project: `stouras-ucd-blog` (display name **UCD blog**), database `eur3`.
The public web configuration is in `firebase-config.js`. See `_SETUP-FIREBASE.md`.

## Feedback button

The signed-out welcome page ends with just the site credits. On other pages,
visitors and signed-in readers can find **Feedback** beside **Back to top** in
the footer at every screen size.
The dialog takes any mix of three inputs:
a written note, up to five **screenshots** (dropped, browsed or pasted with
Ctrl+V; downscaled and JPEG-compressed in the browser) and one **voice note**
recorded with the microphone (MediaRecorder: Opus/WebM in Chrome and Firefox,
AAC/MP4 in Safari; it stops itself at three minutes or at the size limit). Name
and e-mail are optional and prefilled for a signed-in account. Each submission
gets a ticket such as `BLOG-261031-K3QP`, shown on the thank-you panel.

Storage is Firestore only, no Storage bucket: `feedback/{id}` holds the text,
ticket, who, page, browser and counts; each screenshot or voice note is its own
data-URL document in `feedback/{id}/attachments/{n}`, so nothing approaches
the 1 MB document limit. The rules let anyone create one bounded submission
(a signed-in submitter may record only their own uid) and let the admin alone
read, close, reopen or delete. The admin reads them at `/admin/feedback`:
newest first by day, Open / Closed / All, thumbnails that enlarge, inline audio
players, **Mark complete & reply** (records the resolution, closes the ticket
and opens a pre-composed e-mail when the submitter left an address),
**Download .md** (the layout of the private lit-feedback-log mirror, for handing
a ticket to an assistant) and Delete. Limits, validation and the ticket format
live in `feedback-model.js` and are unit-tested; the widget and inbox are in
`feedback.js`. Deploy `firestore.rules` after pulling this change.

## Validation

Install development dependencies, then run `npm test`. With Java 21 or newer,
`npm run test:rules` runs isolated Firestore permission tests on a demo project.
`tests/preview-server.mjs` is an optional emulator-only browser QA server.
Test libraries recommend Node 24.12 or newer. They are not served by the app.

### Mobile and tablet checks

Run `npm ci` on a fresh checkout. On Linux, install the browser system libraries
with `npx playwright install-deps chromium webkit`. After editing site files, run
`npm run stamp` and then `npm run test:responsive`. This builds `dist/hosting`,
installs the pinned browsers if needed and checks the build with local sample data.
It requires no Firebase credentials, Java or running server.

Chromium and WebKit check widths from 280 to 1440 pixels, including landscape,
nested comments, action labels, touch targets, editor resizing and previews.
Chromium also checks the footer and public, member and staff views.
On failure, look for the screen width and affected control in the log and
screenshots in `dist/responsive-failures/`.

GitHub Actions runs **Responsive layout** on pushes and pull requests and
keeps failure screenshots for seven days. The Firebase Hosting predeploy hook
runs the same command before uploading the blog, including when deploying from
a workstation. Fix any failed check and rerun the deployment. The separate
legacy GitHub Pages build runs independently.

## Publish

Run `npm run stamp`, then `firebase deploy --only hosting --project stouras-ucd-blog`. The hosting build includes the current social preview metadata. Verify the public canvases and signed-out directory redirects. For legacy link changes, push this repository, then update only the `ucd-blog` submodule pointer on the
`master` branch of `konstantinosStouras.github.io`. GitHub Pages serves that site
at stouras.com. For the private-record rollout, first deploy the updated rules,
then use project-scoped Application Default Credentials to dry-run
`node tools/migrate-blog-briefs.mjs` and `node tools/migrate-reviewer-releases.mjs`.
Run each again with `--apply`, then publish the updated browser app. Existing
inline briefs stay publicly readable until their migration completes.
Always pass `--project stouras-ucd-blog` when deploying rules.

Every module and the stylesheet are addressed with `?v=<stamp>` in `index.html`, a
hash of their contents (`tools/stamp.mjs`). The pre-commit hook in `.githooks`
(switched on by `npm install`) writes it into each commit, and the Cache stamp
workflow adds it to any commit made without the hook, so a browser that kept old
files from a previous visit never runs them beside new ones. `npm run stamp` by hand.

The live site waits for Firebase to confirm the account and authorise database reads before displaying content. Repeated reads are reused briefly in memory for the same account. Local demo data is available through the local preview.

## First-time blog setup

The one-off walkthrough for creating the Project Management and Operations
blogs and attaching the five modules on the live site is in `_SETUP-BLOGS.md`.
