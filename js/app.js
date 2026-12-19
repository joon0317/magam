// 마감표 — 일정 게시판 + 일기장
// 데이터: data/tasks.js(자동 동기화된 과제), localStorage(완료 표시·직접 추가한 일·일기)
{
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const WD = ['일','월','화','수','목','금','토'];
const WDL = ['일요일','월요일','화요일','수요일','목요일','금요일','토요일'];
const key = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const fromKey = k => { const [y,m,d] = k.split('-').map(Number); return new Date(y, m-1, d); };
const day0 = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ddiff = d => Math.round((day0(d) - day0(new Date())) / 864e5);
const safeUrl = u => /^https?:\/\//i.test(u || '') ? u : '';

const store = {
  get(k, f) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : f; } catch { return f; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
};
const K = { done: 'mg.done', manual: 'mg.manual', diary: 'mg.diary' };

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke-width="3" stroke-linecap="square"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const XICON = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="square"><path d="M6 6l12 12M18 6L6 18"/></svg>';

/* ---------- 토스트 + 되돌리기 ---------- */
let undoFn = null, toastT = 0;
function toast(msg, undo) {
  const el = $('#toast');
  el.querySelector('span').textContent = msg;
  $('#undo').hidden = !undo;
  undoFn = undo || null;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; undoFn = null; }, 6000);
}
$('#undo').addEventListener('click', () => { if (undoFn) undoFn(); undoFn = null; $('#toast').hidden = true; });

/* ---------- 일정 게시판 ---------- */
let data = window.TASKS || { items: [] };
// 공개 사이트에서는 과제 목록이 암호화돼(data/tasks.enc.js) 비밀번호로 엽니다.
let locked = !window.TASKS && !!window.TASKS_ENC;
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const unb64 = a => btoa(String.fromCharCode(...new Uint8Array(a)));
async function decryptWith(key) {
  const E = window.TASKS_ENC;
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(E.iv) }, key, b64(E.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
async function unlock(pass) {
  const E = window.TASKS_ENC;
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(E.salt), iterations: E.iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
  data = await decryptWith(key); // 비밀번호가 틀리면 여기서 실패
  locked = false;
  store.set('mg.key', { salt: E.salt, k: unb64(await crypto.subtle.exportKey('raw', key)) });
}
async function unlockSaved() {
  const s = store.get('mg.key', null), E = window.TASKS_ENC;
  if (!locked || !s || s.salt !== E.salt) return false;
  try {
    const key = await crypto.subtle.importKey('raw', b64(s.k), 'AES-GCM', false, ['decrypt']);
    data = await decryptWith(key); locked = false; return true;
  } catch { return false; }
}
let done = new Set(store.get(K.done, []));
let manual = store.get(K.manual, []);
let filter = 'all', query = '';
const SRC = { klms: 'KLMS', mail: '메일', manual: '직접' };

// 반복 일정: repeat가 "weekly"인 항목은 due를 첫 회차로 보고 앞으로 2주 안의 회차를 만듭니다.
// 회차마다 id가 "원래id@날짜"라서 따로 완료 표시할 수 있어요. until(선택)이 지나면 멈춥니다.
function expand(t) {
  const first = new Date(t.due);
  if (t.repeat !== 'weekly' || isNaN(first)) return [{ ...t, dueD: first }];
  const now = new Date(), end = new Date(now.getTime() + 14 * 864e5);
  const until = t.until ? new Date(t.until) : null;
  const out = [];
  for (let d = new Date(first); d <= end; d.setDate(d.getDate() + 7)) {
    if (until && d > until) break;
    if (d < now) continue;
    out.push({ ...t, id: `${t.id}@${key(d)}`, dueD: new Date(d), due: d.toISOString() });
  }
  return out;
}
function all() {
  return [...(data.items || []), ...manual.map(t => ({ ...t, source: 'manual' }))]
    .flatMap(expand)
    .filter(t => !isNaN(t.dueD))
    .sort((a, b) => a.dueD - b.dueD);
}
const dlabel = n => n === 0 ? 'D-day' : n > 0 ? `D-${n}` : `D+${-n}`;
const fmt = (d, time = true) => `${d.getMonth()+1}.${pad(d.getDate())} (${WD[d.getDay()]})` + (time ? ` ${pad(d.getHours())}:${pad(d.getMinutes())}` : '');
function left(d) {
  const h = (d - new Date()) / 36e5;
  if (h < 0) return '마감 지남';
  if (h < 1) return '1시간 안에 마감';
  if (h < 48) return `${Math.floor(h)}시간 남음`;
  return `${Math.floor(h / 24)}일 ${Math.floor(h % 24)}시간 남음`;
}
function groupOf(t) {
  if (t.dueD < new Date()) return 'over';
  const n = ddiff(t.dueD);
  return n === 0 ? 'today' : n === 1 ? 'tmr' : n <= 7 ? 'week' : 'later';
}
const GROUPS = [['over','지난 마감'],['today','오늘'],['tmr','내일'],['week','이번 주'],['later','그 이후']];

function row(t, isDone) {
  const n = ddiff(t.dueD), hot = !isDone && (t.dueD < new Date() || n <= 1);
  const url = safeUrl(t.url);
  const title = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(t.title)}</a>` : `<b>${esc(t.title)}</b>`;
  return `<div class="row${hot ? ' hot' : ''}${isDone ? ' isdone' : ''}" data-id="${esc(t.id)}">
    <div class="d">${dlabel(n)}</div>
    <div class="t">${title}<span>${esc(t.course || '')}${t.repeat === 'weekly' ? ` · 매주 ${WD[t.dueD.getDay()]}요일` : ''}</span></div>
    <span class="src ${esc(t.source)}">${esc(SRC[t.source] || t.source)}</span>
    <time datetime="${esc(t.due)}">${fmt(t.dueD)}</time>
    <button class="chk" data-act="done" aria-pressed="${isDone}" aria-label="${isDone ? '완료 취소' : '완료로 표시'}">${CHECK}</button>
    ${t.source === 'manual' ? `<button class="del" data-act="del" aria-label="삭제">${XICON}</button>` : '<span></span>'}
  </div>`;
}

function renderNext(open) {
  const now = new Date();
  const nx = open.find(t => t.dueD >= now);
  const el = $('#next');
  if (locked) {
    el.className = 'next';
    el.innerHTML = `<p class="lbl">다음 마감</p><div class="dnum">잠김</div><h1>비밀번호를 넣으면 과제가 보여요</h1><p class="meta">직접 추가한 일과 일기는 잠그지 않아요.</p>`;
    return;
  }
  if (!nx) {
    el.className = 'next';
    el.innerHTML = `<p class="lbl">다음 마감</p><div class="dnum">없음</div><h1>남은 마감이 없어요</h1><p class="meta">새 과제가 올라오면 여기에 먼저 보여요.</p>`;
    return;
  }
  const n = ddiff(nx.dueD), url = safeUrl(nx.url);
  el.className = 'next' + (n <= 1 ? ' hot' : '');
  el.innerHTML = `<p class="lbl">다음 마감</p>
    <div class="dnum">${dlabel(n)}</div>
    <h1>${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(nx.title)}</a>` : esc(nx.title)}</h1>
    <p class="meta">${nx.course ? `<span>${esc(nx.course)}</span>` : ''}<span>${esc(SRC[nx.source] || nx.source)}</span><b>${fmt(nx.dueD)}</b><b class="left">${left(nx.dueD)}</b></p>`;
}

function renderStrip(items) {
  const start = day0(new Date());
  const cols = [];
  for (let i = 0; i < 14; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const k = key(d);
    const ts = items.filter(t => key(t.dueD) === k);
    const bars = ts.map(t => `<i class="${t.source === 'klms' ? 'k' : t.source === 'mail' ? 'm' : 'u'}${done.has(t.id) ? ' x' : ''}" title="${esc(t.title)}"></i>`).join('');
    cols.push(`<div class="sd${i === 0 ? ' now' : ''}${d.getDay() % 6 === 0 ? ' we' : ''}" aria-label="${d.getMonth()+1}월 ${d.getDate()}일 ${ts.length}건">
      <span class="w">${WD[d.getDay()]}</span><span class="n">${d.getDate()}</span>${bars}</div>`);
  }
  $('#strip').innerHTML = cols.join('') + `<div class="skey"><span><i></i>KLMS</span><span><i class="m"></i>메일</span><span><i class="u"></i>직접 추가</span></div>`;
}

function renderSync() {
  if (locked) {
    $('#sync').innerHTML = `<form class="lock" id="lockf"><span>자동으로 모은 과제는 잠겨 있어요.</span>
      <input id="lockPw" type="password" autocomplete="current-password" placeholder="사이트 비밀번호" aria-label="사이트 비밀번호" required>
      <button class="solid" type="submit">열기</button><span class="lockmsg" id="lockMsg"></span></form>`;
    return;
  }
  const s = data.sources || {};
  const parts = [];
  if (data.updated) { const u = new Date(data.updated); if (!isNaN(u)) parts.push(`목록 갱신 <b>${fmt(u)}</b>`); }
  for (const [k, label] of [['klms', 'KLMS'], ['mail', '메일']]) if (s[k]) parts.push(`${label} ${Number(s[k].count) || 0}건`);
  let html = parts.join(' · ');
  if (data.sample) html += `${html ? ' · ' : ''}<span class="smp">지금은 예시 과제예요. 동기화를 연결하면 실제 과제로 바뀝니다.</span>`;
  $('#sync').innerHTML = html;
}

let lastRows = [];
function renderBoard() {
  const items = all();
  const open = items.filter(t => !done.has(t.id));
  const finished = items.filter(t => done.has(t.id)).reverse();
  const match = t => (filter === 'all' || t.source === filter) &&
    (!query || `${t.title} ${t.course || ''}`.toLowerCase().includes(query));
  const vis = open.filter(match);

  renderNext(open);
  renderStrip(items);
  renderSync();

  const html = GROUPS.map(([g, label]) => {
    const ts = vis.filter(t => groupOf(t) === g);
    if (!ts.length) return '';
    return `<h3 class="grp ${g}">${label} <span>${ts.length}</span></h3>` + ts.map(t => row(t, false)).join('');
  }).join('');
  $('#list').innerHTML = html || `<p class="empty">${query || filter !== 'all' ? '조건에 맞는 일이 없어요.' : '남은 일이 없어요. 잘했어요.'}</p>`;

  const fin = finished.filter(match);
  $('#doneN').textContent = fin.length;
  $('#doneBox').hidden = !fin.length;
  $('#doneList').innerHTML = fin.map(t => row(t, true)).join('');

  lastRows = [...vis, ...fin].map(t => ({
    '마감': fmt(t.dueD), '할 일': t.title, '과목': t.course || '', '출처': SRC[t.source] || t.source,
    '상태': done.has(t.id) ? '완료' : dlabel(ddiff(t.dueD)), '링크': safeUrl(t.url)
  }));
}
addEventListener('claude:export', e => e.detail?.setRows?.('#list', lastRows));

$('#sync').addEventListener('submit', async e => {
  e.preventDefault();
  const pw = $('#lockPw'), msg = $('#lockMsg');
  msg.textContent = '여는 중…';
  try { await unlock(pw.value); renderBoard(); toast('과제 목록을 열었어요. 이 기기에서는 다음부터 자동으로 열려요.'); }
  catch { msg.textContent = '비밀번호가 맞지 않아요.'; pw.select(); }
});

function onListClick(e) {
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  const id = b.closest('.row').dataset.id;
  if (b.dataset.act === 'done') {
    const was = done.has(id);
    was ? done.delete(id) : done.add(id);
    store.set(K.done, [...done]);
    renderBoard();
    toast(was ? '완료를 취소했어요' : '완료했어요', () => {
      was ? done.add(id) : done.delete(id);
      store.set(K.done, [...done]); renderBoard();
    });
  } else if (b.dataset.act === 'del') {
    const i = manual.findIndex(t => t.id === id);
    if (i < 0) return;
    const [gone] = manual.splice(i, 1);
    store.set(K.manual, manual);
    renderBoard();
    toast('삭제했어요', () => { manual.splice(i, 0, gone); store.set(K.manual, manual); renderBoard(); });
  }
}
$('#list').addEventListener('click', onListClick);
$('#doneList').addEventListener('click', onListClick);

$('#chips').addEventListener('click', e => {
  const b = e.target.closest('button[data-f]');
  if (!b) return;
  filter = b.dataset.f;
  for (const c of $('#chips').children) c.setAttribute('aria-pressed', c === b);
  renderBoard();
});
$('#q').addEventListener('input', e => { query = e.target.value.trim().toLowerCase(); renderBoard(); });

const addf = $('#addf');
$('#addBtn').addEventListener('click', () => {
  addf.hidden = !addf.hidden;
  if (!addf.hidden) { if (!$('#fDate').value) $('#fDate').value = key(new Date()); $('#fTitle').focus(); }
});
$('#fCancel').addEventListener('click', () => { addf.hidden = true; });
addf.addEventListener('submit', e => {
  e.preventDefault();
  const title = $('#fTitle').value.trim();
  if (!title || !$('#fDate').value) return;
  const t = {
    id: 'm' + Date.now().toString(36),
    title, course: $('#fCourse').value.trim(),
    due: `${$('#fDate').value}T${$('#fTime').value || '23:59'}:00`,
    created: new Date().toISOString()
  };
  manual.push(t);
  store.set(K.manual, manual);
  addf.reset(); $('#fTime').value = '23:59'; addf.hidden = true;
  renderBoard();
  toast('추가했어요', () => { manual = manual.filter(x => x.id !== t.id); store.set(K.manual, manual); renderBoard(); });
});

/* ---------- 일기 ---------- */
const MOODS = ['최고', '좋음', '보통', '별로', '힘듦'];
let diary = store.get(K.diary, {});
const nowY = new Date().getFullYear();
let year = Math.max(2027, nowY);
let sel = key(new Date());
const written = k => !!(diary[k] && (diary[k].text || '').trim());

function streaks(y) {
  // 연속 기록: 오늘(아직 안 썼으면 어제)부터 거꾸로
  let cur = 0, d = day0(new Date());
  if (!written(key(d))) d.setDate(d.getDate() - 1);
  while (written(key(d))) { cur++; d.setDate(d.getDate() - 1); }
  let best = 0, run = 0;
  for (let x = new Date(y, 0, 1); x.getFullYear() === y; x.setDate(x.getDate() + 1)) {
    run = written(key(x)) ? run + 1 : 0; best = Math.max(best, run);
  }
  return { cur, best };
}

function renderDiaryHead() {
  $('#dTitle').textContent = year;
  const days = (new Date(year + 1, 0, 1) - new Date(year, 0, 1)) / 864e5;
  const count = Object.keys(diary).filter(k => k.startsWith(year + '-') && written(k)).length;
  const { cur, best } = streaks(year);
  const until = Math.round((new Date(year, 0, 1) - day0(new Date())) / 864e5);
  $('#dSub').innerHTML = until > 0
    ? `${year}년 1월 1일까지 <b>${until}일</b>. 매일 한 칸씩 채우기.`
    : `${year}년 365칸 중 <b>${count}칸</b>을 채웠어요.`;
  $('#stats').innerHTML = [
    ['쓴 날', count, `/${days}`], ['연속', cur, '일'], ['최장 연속', best, '일']
  ].map(([l, v, s]) => `<div><dt>${l}</dt><dd>${v}<small>${s}</small></dd></div>`).join('');
}

function renderYear() {
  const today = key(new Date());
  let h = '<span></span>';
  for (let d = 1; d <= 31; d++) h += `<span class="hd">${d === 1 || d % 5 === 0 ? d : ''}</span>`;
  for (let m = 0; m < 12; m++) {
    h += `<span class="ml">${m + 1}월</span>`;
    const dim = new Date(year, m + 1, 0).getDate();
    for (let d = 1; d <= 31; d++) {
      if (d > dim) { h += '<i></i>'; continue; }
      const k = `${year}-${pad(m + 1)}-${pad(d)}`;
      const c = [written(k) && 'w', k === today && 't', k === sel && 's'].filter(Boolean).join(' ');
      h += `<button class="${c}" data-k="${k}" aria-label="${m + 1}월 ${d}일${written(k) ? ', 작성함' : ''}"></button>`;
    }
  }
  $('#year').innerHTML = h;
}

function renderRecent() {
  const ks = Object.keys(diary).filter(written).sort().reverse().slice(0, 6);
  $('#recent').innerHTML = ks.length ? ks.map(k => {
    const d = fromKey(k), e = diary[k];
    return `<li><button data-k="${k}"><b>${d.getFullYear()}.${fmt(d, false)}${e.mood ? ' · ' + esc(e.mood) : ''}</b><span>${esc(e.text.trim().split('\n')[0].slice(0, 60))}</span></button></li>`;
  }).join('') : '<li class="none">아직 쓴 일기가 없어요. 오늘부터 한 줄이면 충분해요.</li>';
}

function renderEditor() {
  const d = fromKey(sel), e = diary[sel] || {};
  $('#edDate').textContent = `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WDL[d.getDay()]}`;
  $('#entry').value = e.text || '';
  $('#moods').innerHTML = MOODS.map(m => `<button role="radio" aria-checked="${e.mood === m}" data-m="${m}">${m}</button>`).join('');
  $('#saved').textContent = e.updated ? `저장됨 · ${stamp(new Date(e.updated))}` : '쓰는 대로 자동 저장돼요.';
  $('#dDel').hidden = !diary[sel];
}
const stamp = d => `${d.getMonth() + 1}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

function renderDiary() { renderDiaryHead(); renderYear(); renderEditor(); renderRecent(); }

function saveEntry(patch) {
  const e = { ...(diary[sel] || {}), ...patch, updated: new Date().toISOString() };
  if (!(e.text || '').trim() && !e.mood) delete diary[sel]; else diary[sel] = e;
  const ok = store.set(K.diary, diary);
  $('#saved').textContent = ok ? (diary[sel] ? `저장됨 · ${stamp(new Date())}` : '비어 있어요.') : '저장하지 못했어요. 브라우저 저장공간을 확인하세요.';
  $('#dDel').hidden = !diary[sel];
}
let typeT = 0;
$('#entry').addEventListener('input', () => {
  $('#saved').textContent = '쓰는 중…';
  clearTimeout(typeT);
  typeT = setTimeout(() => { saveEntry({ text: $('#entry').value }); renderDiaryHead(); renderYear(); renderRecent(); }, 500);
});
$('#moods').addEventListener('click', e => {
  const b = e.target.closest('button[data-m]');
  if (!b) return;
  const m = (diary[sel] || {}).mood === b.dataset.m ? '' : b.dataset.m;
  saveEntry({ mood: m, text: $('#entry').value });
  renderEditor(); renderRecent();
});
function pick(k) {
  clearTimeout(typeT);
  if ($('#entry').value !== ((diary[sel] || {}).text || '')) saveEntry({ text: $('#entry').value });
  sel = k;
  const y = fromKey(k).getFullYear();
  if (y !== year && y >= 2000) year = y;
  renderDiary();
}
$('#year').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) pick(b.dataset.k); });
$('#recent').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) pick(b.dataset.k); });
const shift = n => { const d = fromKey(sel); d.setDate(d.getDate() + n); pick(key(d)); };
$('#dPrev').addEventListener('click', () => shift(-1));
$('#dNext').addEventListener('click', () => shift(1));
$('#dToday').addEventListener('click', () => pick(key(new Date())));
$('#yPrev').addEventListener('click', () => { year--; renderDiaryHead(); renderYear(); });
$('#yNext').addEventListener('click', () => { year++; renderDiaryHead(); renderYear(); });
$('#dDel').addEventListener('click', () => {
  const k = sel, old = diary[k];
  if (!old) return;
  delete diary[k]; store.set(K.diary, diary); renderDiary();
  toast('이 날 일기를 지웠어요', () => { diary[k] = old; store.set(K.diary, diary); renderDiary(); });
});

/* ---------- 백업 ---------- */
$('#bOut').addEventListener('click', async () => {
  const json = JSON.stringify({ app: 'magam', version: 1, exported: new Date().toISOString(), done: [...done], manual, diary }, null, 2);
  if (window.self !== window.top) {
    // 미리보기 창 안에서는 다운로드가 막혀 있어 복사로 대신합니다.
    try { await navigator.clipboard.writeText(json); toast('백업 내용을 복사했어요. 메모장에 붙여 .json으로 저장하세요.'); }
    catch { toast('여기서는 저장할 수 없어요. 사이트 주소에서 다시 시도하세요.'); }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  a.download = `magam-backup-${key(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#bIn').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const b = JSON.parse(await f.text());
    if (b.app !== 'magam') throw 0;
    const prev = { done: [...done], manual: [...manual], diary: { ...diary } };
    diary = { ...diary, ...(b.diary || {}) };
    const ids = new Set(manual.map(t => t.id));
    manual = [...manual, ...(b.manual || []).filter(t => !ids.has(t.id))];
    done = new Set([...done, ...(b.done || [])]);
    store.set(K.diary, diary); store.set(K.manual, manual); store.set(K.done, [...done]);
    renderDiary(); renderBoard();
    toast(`백업을 불러왔어요 (일기 ${Object.keys(b.diary || {}).length}개)`, () => {
      diary = prev.diary; manual = prev.manual; done = new Set(prev.done);
      store.set(K.diary, diary); store.set(K.manual, manual); store.set(K.done, [...done]);
      renderDiary(); renderBoard();
    });
  } catch { toast('백업 파일을 읽지 못했어요.'); }
});

/* ---------- 화면 전환 ---------- */
function route() {
  const v = location.hash === '#diary' ? 'diary' : 'board';
  $('#board').hidden = v !== 'board';
  $('#diary').hidden = v !== 'diary';
  for (const a of document.querySelectorAll('.top nav a')) {
    if (a.dataset.v === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  if (v === 'diary') renderDiary(); else renderBoard();
}
addEventListener('hashchange', route);

const t = new Date();
$('#today').textContent = `${t.getFullYear()}.${pad(t.getMonth() + 1)}.${pad(t.getDate())} ${WD[t.getDay()]}`;
route();
unlockSaved().then(ok => { if (ok && !$('#board').hidden) renderBoard(); });
// 열어 둔 채로 시간이 지나도 D-day가 맞도록 1분마다 갱신
setInterval(() => { if (!$('#board').hidden && addf.hidden) renderBoard(); }, 60000);
}
