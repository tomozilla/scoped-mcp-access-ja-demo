// AI connection inventory: write down each AI tool (MCP) connection as one row and judge "how far it reaches" from the sign-in type and the URL.
// Nothing is sent to any server. Input is stored only in this browser's localStorage.
const KEY = 'mcp-inventory-v1';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RANK = { green: 0, amber: 1, red: 2 };
const LABEL = { green: 'OK', amber: 'Check', red: 'Risky' };
const REF = /^[a-z]{20}$/;
// Token-like strings (personal access token sbp_…, secret key sb_secret_…, JWT) are never stored
const TOKENISH = /(sbp_[A-Za-z0-9]{8,}|sb_secret_[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/;

let list = load();
let selected = null;

function load() { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } }
function save() { localStorage.setItem(KEY, JSON.stringify(list)); }
function msg(el, text, kind = '') { el.textContent = text; el.className = 'msg ' + kind; }

// The dashboard shows a COMMAND (claude mcp add ... "https://..."), not a URL, so take the URL out of whatever was pasted
function extractUrl(raw) {
  const m = String(raw ?? '').match(/https?:\/\/[^\s"'<>`]+/);
  return m ? m[0] : String(raw ?? '').trim();
}

// Read the MCP URL. Unknown values stay "unknown"; never guess in either direction
function parseUrl(raw) {
  const out = { ok: false, official: false, ref: null, refBad: false, readOnly: 'off', features: null, skip: [] };
  const text = extractUrl(raw);
  if (!text) return out;
  let u; try { u = new URL(text); } catch { return out; }
  out.ok = true;
  out.official = u.protocol === 'https:' && u.hostname === 'mcp.supabase.com';
  const p = u.searchParams;
  if (p.has('project_ref')) { out.ref = p.get('project_ref'); out.refBad = !REF.test(out.ref); }
  if (p.has('read_only')) out.readOnly = p.get('read_only') === 'true' ? 'on' : 'unknown';
  if (p.has('features')) out.features = p.get('features').split(',').map((s) => s.trim()).filter(Boolean);
  if (p.has('skip_elicitations')) out.skip = p.get('skip_elicitations').split(',').map((s) => s.trim()).filter(Boolean);
  return out;
}

function today() { return new Date().toISOString().slice(0, 10); }
function daysBetween(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }

// Judge one connection: return the value of each column and the list of findings
function assess(c) {
  const u = parseUrl(c.url);
  const f = [];   // [level, text]
  const projects = (c.projects || '').split(',').map((s) => s.trim()).filter(Boolean);
  let reach;
  if (c.auth === 'legacy') {
    reach = ['red', 'Every org you belong to'];
    f.push(['red', 'A legacy token reaches every organization and project you belong to, with your own permissions. Replace it with a scoped token.']);
  } else if (c.auth === 'scoped') {
    if (!projects.length) { reach = ['amber', '(projects not filled in)']; f.push(['amber', 'Write down the projects chosen for the token, so the page can check that the project_ref in the URL matches.']); }
    else { reach = [projects.length === 1 ? 'green' : 'amber', `${projects.length} chosen project${projects.length === 1 ? '' : 's'}`]; f.push(['green', `The token reaches only the ${projects.length} chosen project${projects.length === 1 ? '' : 's'} (the reach of the key itself).`]); }
    if (u.ref && projects.length && !projects.includes(u.ref)) f.push(['red', `The project_ref in the URL (${u.ref}) is not one of the projects chosen for the token. Either it cannot connect, or it is a typo.`]);
  } else {
    reach = ['amber', `Every project in "${c.org || '?'}"`];
    f.push(['amber', 'A login (OAuth) approval is per organization. It reaches every project in that organization, including production if production lives there.']);
    if (u.ref) f.push(['amber', `The project_ref in the URL (${u.ref}) only narrows the tools to one project; the key still reaches the whole organization (per the docs).`]);
  }
  if (!u.ok) {
    // When the URL cannot be read, say nothing about writes, confirmations or tools (do not claim "can write")
    f.push(['red', 'The MCP URL cannot be read. Paste the URL (or the command) from the dashboard under Connect → MCP.']);
    const unknown = ['amber', 'Unknown'];
    const worst0 = [reach, ...f].reduce((w, x) => (RANK[x[0]] > RANK[w] ? x[0] : w), 'green');
    return { u, reach, writes: unknown, confirm: unknown, life: unknown, worst: worst0, findings: f.sort((a, b) => RANK[b[0]] - RANK[a[0]]) };
  }
  {
    if (!u.official) f.push(['amber', 'This is not an mcp.supabase.com URL. If it is an MCP server you run yourself, the judgments on this page do not apply.']);
    if (!u.ref) f.push([c.auth === 'scoped' ? 'amber' : 'red', 'No project_ref. The AI can also use account tools, such as choosing or creating projects.']);
    if (u.refBad) f.push(['red', `project_ref "${u.ref}" is not 20 lowercase letters.`]);
  }
  let writes;
  if (u.readOnly === 'on') { writes = ['green', 'Read only']; f.push(['green', 'read_only=true: SQL runs as a read-only database user (per the docs; I did not test it).']); }
  else if (u.readOnly === 'unknown') { writes = ['red', 'Unclear value']; f.push(['red', 'read_only is not "true". The connection may not be read only.']); }
  else { writes = ['red', 'Can write']; f.push(['red', 'No read_only. The AI can change or delete data.']); }
  let confirm;
  if (u.skip.length) { confirm = ['red', `Skipped: ${u.skip.join(', ')}`]; f.push(['red', `skip_elicitations turns off the confirmation for ${u.skip.join(', ')}. It runs without anyone looking.`]); }
  else if (u.readOnly === 'on') confirm = ['green', '(read only)'];
  else { confirm = ['amber', 'Asks before risky SQL']; f.push(['amber', 'Risky SQL (DROP, TRUNCATE, DELETE without WHERE, ...) asks for confirmation first. But SQL assembled from strings inside a DO block ran with no confirmation (in my test). Do not rely on the confirmation alone.']); }
  const feats = u.features ?? null;
  if (feats === null) f.push(['amber', 'No features. Every tool group except Storage is available. Keep only what you need (e.g. database,docs).']);
  else {
    // With project_ref the account tools are disabled (per the docs), so do not count "account" then
    const risky = feats.filter((x) => ['account', 'functions', 'branching', 'storage', 'development'].includes(x) && !(x === 'account' && u.ref));
    if (risky.length) f.push(['amber', `The tools include ${risky.join(', ')}. Check whether you really need them.`]);
    else f.push(['green', `Only these tools: ${feats.join(', ')}.`]);
  }
  let life = ['green', '—'];
  if (c.auth !== 'oauth') {
    if (!c.expires) { life = ['red', 'Never expires']; f.push(['red', 'The token never expires. Recreate it with an expiry such as 7 or 30 days.']); }
    else {
      const d = daysBetween(today(), c.expires);
      if (d < 0) { life = ['red', `Expired (${-d} days ago)`]; f.push(['red', 'The token has expired. If nobody uses it, delete it in the dashboard.']); }
      else if (d <= 7) life = ['amber', `${d} days left`];
      else life = ['green', `${d} days left`];
    }
  }
  if (!c.reviewed) { if (RANK[life[0]] < 1) life = ['amber', 'Never reviewed']; f.push(['amber', 'No review date. Once a month, compare this table with the dashboard.']); }
  else if (daysBetween(c.reviewed, today()) > 30) { if (RANK[life[0]] < 1) life = ['amber', `Reviewed ${daysBetween(c.reviewed, today())} days ago`]; f.push(['amber', 'More than 30 days since the last review.']); }
  const worst = [reach, writes, confirm, life, ...f].reduce((w, x) => (RANK[x[0]] > RANK[w] ? x[0] : w), 'green');
  return { u, reach, writes, confirm, life, worst, findings: f.sort((a, b) => RANK[b[0]] - RANK[a[0]]) };
}

// Example command for a narrower connection (a placeholder when the project_ref is unknown)
function command(c, u) {
  const ref = u.ref && !u.refBad ? u.ref : (c.auth === 'scoped' && c.projects ? c.projects.split(',')[0].trim() : '<PROJECT_REF>');
  return `claude mcp add --scope project --transport http supabase "https://mcp.supabase.com/mcp?project_ref=${ref}&read_only=true&features=database,docs"`;
}

const pill = ([lv, text]) => `<span class="lv ${lv}">${esc(text)}</span>`;

function render() {
  $('empty').hidden = list.length > 0;
  $('rows').innerHTML = list.map((c, i) => {
    const a = assess(c);
    return `<tr class="pick${selected === i ? ' on' : ''}" data-i="${i}"><td>${esc(c.name)}<div class="muted">${esc({ oauth: 'Login (OAuth)', scoped: 'Scoped token', legacy: 'Legacy token' }[c.auth])}</div></td>`
      + `<td>${pill(a.reach)}</td><td>${pill(a.writes)}</td><td>${pill(a.confirm)}</td><td>${pill(a.life)}</td><td>${pill([a.worst, LABEL[a.worst]])}</td></tr>`;
  }).join('');
  showDetail();
}

function showDetail() {
  const c = list[selected];
  $('detail').hidden = !c;
  if (!c) return;
  const a = assess(c);
  $('dName').textContent = c.name;
  $('dFindings').innerHTML = a.findings.map(([lv, t]) => `<li>${pill([lv, LABEL[lv]])}<span>${esc(t)}</span></li>`).join('');
  $('dCmd').textContent = command(c, a.u);
  // Token rows get one extra line: the token decides the reach, not a login
  $('dTokenNote').hidden = c.auth === 'oauth';
}

$('rows').addEventListener('click', (ev) => {
  const tr = ev.target.closest('tr[data-i]'); if (!tr) return;
  selected = Number(tr.dataset.i); render();
});

$('auth').addEventListener('change', () => { $('projWrap').hidden = $('auth').value !== 'scoped'; });
$('projWrap').hidden = true;

$('form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const c = { name: $('name').value.trim(), auth: $('auth').value, org: $('org').value.trim(), projects: $('projects').value.trim(),
    url: extractUrl($('url').value), expires: $('expires').value, reviewed: $('reviewed').value };
  if (!c.name) { msg($('formMsg'), 'Enter a name', 'err'); return; }
  // Also check the text as pasted, before the URL is taken out (so a token is not dropped silently)
  if ([...Object.values(c), $('url').value, $('projects').value].some((v) => TOKENISH.test(v))) { msg($('formMsg'), 'This looks like it contains a token. Nothing was saved (enter only the URL and the projects).', 'err'); return; }
  if (c.auth !== 'scoped') c.projects = '';
  list.push(c); save(); selected = list.length - 1;
  $('form').reset(); $('projWrap').hidden = true;
  msg($('formMsg'), 'Added', 'good'); render();
});

$('del').addEventListener('click', () => {
  if (selected == null) return;
  list.splice(selected, 1); save(); selected = null; render();
});

$('sample').addEventListener('click', () => {
  const d = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  list.push(
    { name: 'My Claude Code (internal tools)', auth: 'oauth', org: 'Our organization', projects: '', url: 'https://mcp.supabase.com/mcp', expires: '', reviewed: d(-45) },
    { name: "Sato's Claude Code (client A staging)", auth: 'scoped', org: "Client A's organization", projects: 'abcdefghijklmnopqrst', url: 'https://mcp.supabase.com/mcp?project_ref=abcdefghijklmnopqrst&read_only=true&features=database,docs', expires: d(5), reviewed: d(-3) },
    { name: 'Old CI token', auth: 'legacy', org: '', projects: '', url: 'https://mcp.supabase.com/mcp?project_ref=bcdefghijklmnopqrstu&skip_elicitations=execute_sql', expires: '', reviewed: '' },
  );
  save(); render(); msg($('formMsg'), 'Added 3 samples', 'good');
});

$('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `mcp-inventory-${today()}.json`; a.click();
  URL.revokeObjectURL(a.href); msg($('ioMsg'), `Exported ${list.length} rows`, 'good');
});

$('import').addEventListener('change', async (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data)) throw new Error('not an array');
    const keep = data.filter((c) => c && typeof c.name === 'string' && ['oauth', 'scoped', 'legacy'].includes(c.auth) && !Object.values(c).some((v) => TOKENISH.test(String(v))));
    // ADD to the current table. Replacing it would silently drop the rows that were there. Rows with the same name and URL are duplicates and are not added
    const same = (a, b) => a.name === b.name && a.url === b.url;
    const add = keep.map((c) => ({ name: c.name, auth: c.auth, org: c.org ?? '', projects: c.projects ?? '', url: extractUrl(c.url ?? ''), expires: c.expires ?? '', reviewed: c.reviewed ?? '' }))
      .filter((c) => !list.some((x) => same(x, c)));
    list = list.concat(add);
    save(); selected = null; render();
    const notes = [];
    if (keep.length - add.length) notes.push(`${keep.length - add.length} already in the table, not added`);
    if (data.length - keep.length) notes.push(`${data.length - keep.length} skipped (wrong shape or token-like text)`);
    msg($('ioMsg'), `Added ${add.length} (${list.length} in total)` + (notes.length ? `. ${notes.join('. ')}` : ''), data.length - keep.length ? 'err' : 'good');
  } catch (e) { msg($('ioMsg'), 'Could not import: ' + e.message, 'err'); }
  ev.target.value = '';
});

render();
