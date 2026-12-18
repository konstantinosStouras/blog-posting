import {store} from './store.js';
import {esc, fmtDateTime, pageHead} from './util.js';
import {failureStages, reasons} from './registration-monitor.js';

const cloud = 'https://console.cloud.google.com/monitoring/dashboards/builder/a29e62ab-c743-413d-b3d5-291b06ab7dd4?project=stouras-ucd-blog';
const stat = (title, count) => `<div class="stat"><b>${count}</b><span>${title}</span></div>`;
function table(headings, rows, empty) {
  if (!rows.length) return `<p class="muted small">${empty}</p>`;
  return `<table class="list"><thead><tr>${headings.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function summary({failures, verification, waiting, incomplete, truncated, now}) {
  return `<p class="small muted">Last checked ${fmtDateTime(now)} · Last 30 days</p>
    ${truncated ? '<p class="notice">Only the latest 1,000 events are shown. Some attempts may be missing or appear more recent.</p>' : ''}
    <div class="stats">
      ${stat('Profile or join failures', failures.length - verification)}
      ${stat('Email verification failures', verification)}
      ${stat('Incomplete after 24 hours', incomplete)}
      ${stat('Still in progress', waiting.length - incomplete)}
    </div>
    <h3>Pending student enrolments</h3>
    <p class="small muted">Each account appears once per module. Check the alias in <a href="/admin/people">People</a> before following up. Verification reflects the last status seen by the app.</p>
    ${table(['Started','Module','Alias','Status','Next step'], waiting.map(w => [
      fmtDateTime(w.at), w.module, w.alias || 'Unavailable', w.overdue ? 'Incomplete' : 'In progress',
      w.verified === true ? 'Join module' : w.verified === false ? 'Verify email' : 'Check profile'
    ]), 'No outstanding enrolments recorded.')}
    <h3>Reported failures</h3>
    <p class="small muted">Each failed attempt counts, even after a successful retry. Waiting for someone to click an email link does not count as a failure.</p>
    ${table(['When','Step','Module','Reason'], failures.map(f => [
      fmtDateTime(f.at), failureStages[f.stage], f.moduleId || '—', reasons[f.reason]
    ]), 'No failures reported by signed-in accounts.')}
  `;
}

export async function renderRegistrations(area) {
  area.innerHTML = pageHead('Registrations', 'Track account setup, email verification and module enrolment.', true);
  if (store.mode !== 'firebase') {
    area.insertAdjacentHTML('beforeend', '<p class="notice">Registration monitoring is available on the live platform.</p>');
    return;
  }
  area.insertAdjacentHTML('beforeend', `<div class="actions"><button class="btn" type="button">Refresh</button>
    <a target="_blank" rel="noopener noreferrer" href="${cloud}">Account creation errors in Google Cloud ↗</a></div>
    <p class="small muted">Before sign-in, Firebase counts failed sign-ups in Google Cloud (project access required). This report starts after sign-in. It cannot confirm inbox delivery or capture every offline attempt.</p>
    <div class="registration-report" aria-live="polite"></div>`);
  const report = area.querySelector('.registration-report'), refresh = area.querySelector('button');
  async function load() {
    refresh.disabled = true;
    report.textContent = 'Checking enrolments…';
    try { report.innerHTML = summary(await store.registrationReport()); }
    catch { report.innerHTML = '<p class="notice" role="alert">Could not load registration records. Check your connection and admin access, then refresh.</p>'; }
    finally { refresh.disabled = false; }
  }
  refresh.onclick = load;
  await load();
}
