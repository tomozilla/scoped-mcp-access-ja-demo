// AI接続の棚卸し表：AIツール（MCP）の接続を1行ずつ書き出し、URLと認証のしかたから「どこまで届くか」を判定する。
// サーバーには何も送りません。入力はこのブラウザの localStorage にだけ保存します。
const KEY = 'mcp-inventory-v1';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const RANK = { green: 0, amber: 1, red: 2 };
const LABEL = { green: 'OK', amber: '注意', red: '危ない' };
const REF = /^[a-z]{20}$/;
// トークンらしき文字列（個人のアクセストークン sbp_…、secret key sb_secret_…、JWT）は保存しない
const TOKENISH = /(sbp_[A-Za-z0-9]{8,}|sb_secret_[A-Za-z0-9_-]{8,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/;

let list = load();
let selected = null;

function load() { try { return JSON.parse(localStorage.getItem(KEY)) ?? []; } catch { return []; } }
function save() { localStorage.setItem(KEY, JSON.stringify(list)); }
function msg(el, text, kind = '') { el.textContent = text; el.className = 'msg ' + kind; }

// ダッシュボードは URL ではなく「claude mcp add ... "https://..."」というコマンドを見せるので、貼られた文からURLだけを取り出す
function extractUrl(raw) {
  const m = String(raw ?? '').match(/https?:\/\/[^\s"'<>`]+/);
  return m ? m[0] : String(raw ?? '').trim();
}

// MCPのURLを読む。分からない値は「分からない」として扱い、安全側には倒さない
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

// 1つの接続を判定して、列ごとの結果と、詳しい指摘の一覧を返す
function assess(c) {
  const u = parseUrl(c.url);
  const f = [];   // [level, 文]
  const projects = (c.projects || '').split(',').map((s) => s.trim()).filter(Boolean);
  let reach;
  if (c.auth === 'legacy') {
    reach = ['red', 'あなたが入っている全組織'];
    f.push(['red', 'レガシートークンは、あなたが入っているすべての組織・プロジェクトに、あなたと同じ権限で届きます。スコープ付きトークンに作り直してください。']);
  } else if (c.auth === 'scoped') {
    if (!projects.length) { reach = ['amber', '（プロジェクト未記入）']; f.push(['amber', 'トークンで選んだプロジェクトを書いておくと、URLの project_ref と食い違っていないか確かめられます。']); }
    else { reach = [projects.length === 1 ? 'green' : 'amber', `選んだ${projects.length}プロジェクト`]; f.push(['green', `トークンが届くのは、選んだ${projects.length}つのプロジェクトだけです（鍵そのものの範囲）。`]); }
    if (u.ref && projects.length && !projects.includes(u.ref)) f.push(['red', `URLの project_ref（${u.ref}）が、トークンで選んだプロジェクトに入っていません。つながらないか、書き間違いです。`]);
  } else {
    reach = ['amber', `組織「${c.org || '？'}」の全プロジェクト`];
    f.push(['amber', 'ログイン（OAuth）での許可は組織ごとです。その組織のプロジェクトすべてに届きます。本番のプロジェクトが同じ組織にあれば、それも含みます。']);
    if (u.ref) f.push(['amber', `URLの project_ref（${u.ref}）はツールを1つのプロジェクトに絞るだけで、鍵の範囲は組織のままです（ドキュメントより）。`]);
  }
  if (!u.ok) {
    // URLが読めないときは、書き込み・確認・ツールについて何も言わない（「書ける」と断定しない）
    f.push(['red', 'MCPのURLが読めません。ダッシュボードの Connect → MCP に出るURL（またはコマンド）を貼ってください。']);
    const unknown = ['amber', '不明'];
    const worst0 = [reach, ...f].reduce((w, x) => (RANK[x[0]] > RANK[w] ? x[0] : w), 'green');
    return { u, reach, writes: unknown, confirm: unknown, life: unknown, worst: worst0, findings: f.sort((a, b) => RANK[b[0]] - RANK[a[0]]) };
  }
  {
    if (!u.official) f.push(['amber', 'mcp.supabase.com 以外のURLです。自分で動かしているMCPサーバーなら、この表の判定は当てはまりません。']);
    if (!u.ref) f.push([c.auth === 'scoped' ? 'amber' : 'red', 'project_ref がありません。AIがプロジェクトを選んだり、作ったりする「アカウントの操作」も使えます。']);
    if (u.refBad) f.push(['red', `project_ref「${u.ref}」は、英小文字20文字の形ではありません。`]);
  }
  let writes;
  if (u.readOnly === 'on') { writes = ['green', '読むだけ']; f.push(['green', 'read_only=true：SQLは読み取り専用のユーザーで実行されます（ドキュメントより。私は試していません）。']); }
  else if (u.readOnly === 'unknown') { writes = ['red', '値が不明']; f.push(['red', 'read_only の値が true ではありません。読むだけになっていない可能性があります。']); }
  else { writes = ['red', '書ける']; f.push(['red', 'read_only がありません。AIがデータを書き換えたり消したりできます。']); }
  let confirm;
  if (u.skip.length) { confirm = ['red', `飛ばす：${u.skip.join(', ')}`]; f.push(['red', `skip_elicitations で ${u.skip.join(', ')} の確認を飛ばしています。人が見ないまま実行されます。`]); }
  else if (u.readOnly === 'on') confirm = ['green', '（読むだけ）'];
  else { confirm = ['amber', '危ないSQLは確認あり']; f.push(['amber', '危ないSQL（DROP・TRUNCATE・条件なしのDELETEなど）の前には確認が出ます。ただし、DOブロックの中で文字列から組み立てたSQLは、確認なしで実行されました（私の環境）。確認だけに頼らないでください。']); }
  const feats = u.features ?? null;
  if (feats === null) f.push(['amber', 'features がありません。Storage以外のツールが全部使えます。必要なものだけにしましょう（例：database,docs）。']);
  else {
    // project_ref があると account のツールは使えなくなる（ドキュメントより）ので、そのときは数えない
    const risky = feats.filter((x) => ['account', 'functions', 'branching', 'storage', 'development'].includes(x) && !(x === 'account' && u.ref));
    if (risky.length) f.push(['amber', `使えるツールに ${risky.join(', ')} が入っています。本当に必要か見直してください。`]);
    else f.push(['green', `使えるツールは ${feats.join(', ')} だけです。`]);
  }
  let life = ['green', '—'];
  if (c.auth !== 'oauth') {
    if (!c.expires) { life = ['red', '期限なし']; f.push(['red', 'トークンに期限がありません。7日・30日など、期限つきで作り直してください。']); }
    else {
      const d = daysBetween(today(), c.expires);
      if (d < 0) { life = ['red', `期限切れ（${-d}日前）`]; f.push(['red', 'トークンの期限が切れています。使っていないなら、ダッシュボードから削除してください。']); }
      else if (d <= 7) life = ['amber', `あと${d}日`];
      else life = ['green', `あと${d}日`];
    }
  }
  if (!c.reviewed) { if (RANK[life[0]] < 1) life = ['amber', '未見直し']; f.push(['amber', '見直した日がありません。月に1回は、この表とダッシュボードを見比べてください。']); }
  else if (daysBetween(c.reviewed, today()) > 30) { if (RANK[life[0]] < 1) life = ['amber', `見直し${daysBetween(c.reviewed, today())}日前`]; f.push(['amber', '最後の見直しから30日以上たっています。']); }
  const worst = [reach, writes, confirm, life, ...f].reduce((w, x) => (RANK[x[0]] > RANK[w] ? x[0] : w), 'green');
  return { u, reach, writes, confirm, life, worst, findings: f.sort((a, b) => RANK[b[0]] - RANK[a[0]]) };
}

// 絞った接続にするコマンドの例（project_ref が分からなければ置き換え用の文字を入れる）
function command(c, u) {
  const ref = u.ref && !u.refBad ? u.ref : (c.auth === 'scoped' && c.projects ? c.projects.split(',')[0].trim() : '<PROJECT_REF>');
  return `claude mcp add --scope project --transport http supabase "https://mcp.supabase.com/mcp?project_ref=${ref}&read_only=true&features=database,docs"`;
}

const pill = ([lv, text]) => `<span class="lv ${lv}">${esc(text)}</span>`;

function render() {
  $('empty').hidden = list.length > 0;
  $('rows').innerHTML = list.map((c, i) => {
    const a = assess(c);
    return `<tr class="pick${selected === i ? ' on' : ''}" data-i="${i}"><td>${esc(c.name)}<div class="muted">${esc({ oauth: 'ログイン（OAuth）', scoped: 'スコープ付きトークン', legacy: 'レガシートークン' }[c.auth])}</div></td>`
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
  // トークンの行には1行足す：届く範囲を決めるのはログインではなくトークン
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
  if (!c.name) { msg($('formMsg'), '名前を入れてください', 'err'); return; }
  // URLを取り出す前の、貼られたままの文も確かめる（取り出しでトークンが黙って消えないように）
  if ([...Object.values(c), $('url').value, $('projects').value].some((v) => TOKENISH.test(v))) { msg($('formMsg'), 'トークンらしき文字列が入っています。保存しませんでした（URLとプロジェクトだけを書いてください）', 'err'); return; }
  if (c.auth !== 'scoped') c.projects = '';
  list.push(c); save(); selected = list.length - 1;
  $('form').reset(); $('projWrap').hidden = true;
  msg($('formMsg'), '追加しました', 'good'); render();
});

$('del').addEventListener('click', () => {
  if (selected == null) return;
  list.splice(selected, 1); save(); selected = null; render();
});

$('sample').addEventListener('click', () => {
  const d = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  list.push(
    { name: '自分のClaude Code（社内ツール）', auth: 'oauth', org: '自社の組織', projects: '', url: 'https://mcp.supabase.com/mcp', expires: '', reviewed: d(-45) },
    { name: '佐藤さんのClaude Code（顧客Aの検証用）', auth: 'scoped', org: '顧客Aの組織', projects: 'abcdefghijklmnopqrst', url: 'https://mcp.supabase.com/mcp?project_ref=abcdefghijklmnopqrst&read_only=true&features=database,docs', expires: d(5), reviewed: d(-3) },
    { name: '古いCI用トークン', auth: 'legacy', org: '', projects: '', url: 'https://mcp.supabase.com/mcp?project_ref=bcdefghijklmnopqrstu&skip_elicitations=execute_sql', expires: '', reviewed: '' },
  );
  save(); render(); msg($('formMsg'), 'サンプルを3件入れました', 'good');
});

$('export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `mcp-inventory-${today()}.json`; a.click();
  URL.revokeObjectURL(a.href); msg($('ioMsg'), `${list.length}件を書き出しました`, 'good');
});

$('import').addEventListener('change', async (ev) => {
  const file = ev.target.files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data)) throw new Error('配列ではありません');
    const keep = data.filter((c) => c && typeof c.name === 'string' && ['oauth', 'scoped', 'legacy'].includes(c.auth) && !Object.values(c).some((v) => TOKENISH.test(String(v))));
    // いまの表に「足す」。置き換えると、読み込む前の行が黙って消えてしまう。名前とURLが同じ行は重複として足さない
    const same = (a, b) => a.name === b.name && a.url === b.url;
    const add = keep.map((c) => ({ name: c.name, auth: c.auth, org: c.org ?? '', projects: c.projects ?? '', url: extractUrl(c.url ?? ''), expires: c.expires ?? '', reviewed: c.reviewed ?? '' }))
      .filter((c) => !list.some((x) => same(x, c)));
    list = list.concat(add);
    save(); selected = null; render();
    const notes = [];
    if (keep.length - add.length) notes.push(`${keep.length - add.length}件は同じ行がすでにあるので足していません`);
    if (data.length - keep.length) notes.push(`${data.length - keep.length}件は形が違うかトークンらしき文字列があったので除外`);
    msg($('ioMsg'), `${add.length}件を追加しました（全部で${list.length}件）` + (notes.length ? `。${notes.join('。')}` : ''), data.length - keep.length ? 'err' : 'good');
  } catch (e) { msg($('ioMsg'), '読み込めませんでした：' + e.message, 'err'); }
  ev.target.value = '';
});

render();
