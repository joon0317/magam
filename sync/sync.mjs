#!/usr/bin/env node
// 과제 동기화: KLMS 캘린더(iCal)와 메일에서 뽑은 할 일을 data/tasks.js로 합칩니다.
//
//   node sync/sync.mjs                  KLMS 캘린더를 가져와 KLMS 항목을 새로 고침
//   node sync/sync.mjs --mail mail.json 메일에서 뽑은 할 일(JSON 배열)로 메일 항목을 새로 고침
//   node sync/sync.mjs --ics file.ics   URL 대신 내려받은 .ics 파일로 시험
//   node sync/sync.mjs --ci             깃허브 Actions용: 환경변수 KLMS_ICAL_URL·SITE_PASSWORD만 쓰고,
//                                       공개된 암호 파일을 풀어 메일 항목은 그대로 둔 채 KLMS 항목만 바꿉니다.
//
// KLMS 캘린더 주소는 환경변수 KLMS_ICAL_URL 또는 sync/config.json의 klmsIcalUrl에 둡니다.
// 이 주소에는 개인 토큰이 들어 있으니 절대 공개 저장소에 올리지 마세요(config.json은 .gitignore에 있음).
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { webcrypto } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'data', 'tasks.js');
const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
// 윈도우 메모장 등이 붙이는 BOM을 떼고 읽습니다
const readText = async f => (await readFile(f, 'utf8')).replace(/^\uFEFF/, '');

const CONFIG = path.join(root, 'sync', 'config.json');
async function loadConfig() {
  let c = {};
  try { c = JSON.parse(await readText(CONFIG)); } catch {}
  // 공개 사이트용 잠금: sitePassword가 있으면 과제 목록을 암호화해 data/tasks.enc.js로도 씁니다.
  // salt는 처음 한 번 만들어 config.json에 저장합니다(바뀌면 기기에 기억된 잠금 해제가 풀림).
  if (c.sitePassword && !c.siteSalt) {
    c.siteSalt = Buffer.from(webcrypto.getRandomValues(new Uint8Array(16))).toString('base64');
    await writeFile(CONFIG, JSON.stringify(c, null, 2), 'utf8');
  }
  return { klms: process.env.KLMS_ICAL_URL || c.klmsIcalUrl || '', password: c.sitePassword || '', salt: c.siteSalt || '' };
}

const CI = args.includes('--ci');
const ENC = path.join(root, 'data', 'tasks.enc.js');
async function readEnc() { const s = await readText(ENC); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); }
// 깃허브 Actions: config.json도 data/tasks.js도 없으니, 공개된 암호 파일을 비밀번호로 풀어 지금 목록을 얻습니다.
async function loadCI() {
  const password = process.env.SITE_PASSWORD || '';
  if (!password) { console.error('SITE_PASSWORD 비밀값이 없어요.'); process.exit(1); }
  const E = await readEnc();
  const cfg = { klms: process.env.KLMS_ICAL_URL || '', password, salt: E.salt };
  if (E.kid !== await keyId(cfg)) { console.error('SITE_PASSWORD가 사이트에 쓰인 비밀번호와 달라요. 저장소 Secrets를 새 비밀번호로 바꿔 주세요.'); process.exit(1); }
  // (컴퓨터 쪽 3시간 동기화가 비밀번호 변경을 알아채면 이 비밀값도 자동으로 바꿉니다.)
  const base = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await webcrypto.subtle.deriveKey({ name: 'PBKDF2', salt: Buffer.from(E.salt, 'base64'), iterations: E.iter, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const pt = await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(E.iv, 'base64') }, key, Buffer.from(E.ct, 'base64'));
  return { cfg, data: JSON.parse(new TextDecoder().decode(pt)) };
}

const ITER = 250000;
// 비밀번호 지문: 비밀번호가 바뀌었는지 알아보려고 암호 파일에 같이 적어 둡니다.
// (암호문 자체로도 비밀번호 대입 시도는 가능하므로 이 값이 새로 드러내는 건 없습니다.)
async function keyId(cfg) {
  const h = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(cfg.salt + '|' + cfg.password));
  return Buffer.from(h).toString('hex').slice(0, 16);
}
async function passwordChanged(cfg) {
  if (!cfg.password) return false;
  try {
    const s = await readText(path.join(root, 'data', 'tasks.enc.js'));
    const e = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
    return e.kid !== await keyId(cfg) || e.salt !== cfg.salt;
  } catch { return true; }
}
async function writeEncrypted(out, cfg) {
  if (!cfg.password) return false;
  const te = new TextEncoder();
  const base = await webcrypto.subtle.importKey('raw', te.encode(cfg.password), 'PBKDF2', false, ['deriveKey']);
  const key = await webcrypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: Buffer.from(cfg.salt, 'base64'), iterations: ITER, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = await webcrypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(out)));
  const enc = { v: 1, iter: ITER, salt: cfg.salt, kid: await keyId(cfg), iv: Buffer.from(iv).toString('base64'), ct: Buffer.from(ct).toString('base64') };
  await writeFile(path.join(root, 'data', 'tasks.enc.js'),
    `// 자동 생성 파일: 공개 사이트용으로 암호화한 과제 목록입니다. 비밀번호 없이는 읽을 수 없어요.\nwindow.TASKS_ENC = ${JSON.stringify(enc)};\n`, 'utf8');
  return true;
}

async function loadData() {
  try {
    const s = await readText(OUT);
    return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  } catch { return { items: [] }; }
}

// 공개해도 되는 값만 담는 상태 파일: 과제가 그대로여도 언제 확인했는지 사이트에 보여 줍니다.
const STATUS = path.join(root, 'data', 'status.js');
async function markChecked(kind) {
  let st = {};
  try { const s = await readText(STATUS); st = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); } catch {}
  st[kind] = new Date().toISOString();
  await writeFile(STATUS, `// 자동 생성 파일: 마지막으로 확인한 시각\nwindow.SYNC_STATUS = ${JSON.stringify(st)};\n`, 'utf8');
}

// KLMS가 잠깐 응답하지 않을 때가 있어 간격을 늘려 가며 네 번까지 시도합니다. (오류에 주소·토큰은 찍지 않음)
async function fetchKlms(url) {
  const waits = [10, 30, 60];
  for (let i = 0; ; i++) {
    let why;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'magam-sync' }, signal: AbortSignal.timeout(30000) });
      if (res.ok) return await res.text();
      why = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) i = waits.length; // 주소·토큰 문제는 다시 해도 같음
    } catch (e) { why = e.cause?.code || e.name; }
    if (i >= waits.length) { console.error(`KLMS 캘린더를 받지 못했어요 (${why}).`); process.exit(1); }
    console.log(`KLMS 접속 실패 (${why}). ${waits[i]}초 뒤 다시 시도해요.`);
    await new Promise(r => setTimeout(r, waits[i] * 1000));
  }
}

/* ---- iCal 파싱 ---- */
const unfold = txt => txt.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
const unesc = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1').trim();

function parseDate(val) {
  const m = (val || '').match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
  if (!m) return null;
  const [, y, mo, d, h = '23', mi = '59', s = '00', z] = m;
  if (z) return new Date(Date.UTC(+y, mo - 1, +d, +h, +mi, +s)).toISOString();
  return `${y}-${mo}-${d}T${h}:${mi}:${s}+09:00`; // 시간대 표시가 없으면 한국 시간으로 봅니다
}

function parseICS(txt) {
  const out = []; let ev = null;
  for (const line of unfold(txt)) {
    if (line === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (line === 'END:VEVENT') { if (ev) out.push(ev); ev = null; continue; }
    if (!ev) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const name = line.slice(0, i).split(';')[0].toUpperCase();
    ev[name] = line.slice(i + 1);
  }
  return out;
}

function klmsItems(ics) {
  const now = Date.now();
  return parseICS(ics).map(e => {
    const due = parseDate(e.DTSTART) || parseDate(e.DTEND);
    if (!due) return null;
    const t = new Date(due).getTime();
    if (t < now - 14 * 864e5 || t > now + 200 * 864e5) return null;
    const title = unesc(e.SUMMARY || '제목 없음').replace(/\s*(is due|마감|마감일|종료)$/i, '');
    return {
      id: 'klms:' + (e.UID || title + due),
      source: 'klms',
      title,
      // "EE.20009_2026_3" → "EE.20009" (연도·학기 꼬리 제거)
      course: unesc(e.CATEGORIES || '').replace(/_\d{4}_\d+$/, ''),
      due,
      // iCal에 링크가 없으면 KLMS 캘린더의 그날 화면으로
      url: /^https?:/i.test(e.URL || '') ? e.URL : `https://klms.kaist.ac.kr/calendar/view.php?view=day&time=${Math.floor(t / 1000)}`
    };
  }).filter(Boolean);
}

function mailItems(list) {
  if (!Array.isArray(list)) throw new Error('메일 파일은 JSON 배열이어야 해요.');
  return list.filter(x => x && x.title && x.due && !isNaN(new Date(x.due))).map((x, i) => ({
    id: 'mail:' + (x.id || x.title + x.due),
    source: 'mail',
    title: String(x.title),
    course: String(x.course || x.from || ''),
    due: x.due,
    url: /^https?:/i.test(x.url || '') ? x.url : '',
    // 반복 일정: "weekly"면 due가 첫 회차, until까지 매주 반복
    ...(x.repeat === 'weekly' ? { repeat: 'weekly', ...(x.until ? { until: x.until } : {}) } : {})
  }));
}

/* ---- 합치기 ---- */
const ci = CI ? await loadCI() : null;
const data = ci ? ci.data : await loadData();
let items = data.sample ? [] : (data.items || []);
const sources = data.sample ? {} : (data.sources || {});
let changed = [];

const cfg = ci ? ci.cfg : await loadConfig();
const icsFile = opt('--ics'), mailFile = opt('--mail');
if (args.includes('--encrypt')) {
  // 과제는 그대로 두고 암호화 파일만 다시 만듦
} else if (mailFile) {
  const next = mailItems(JSON.parse(await readText(mailFile)));
  items = [...items.filter(t => t.source !== 'mail'), ...next];
  sources.mail = { count: next.length };
  changed.push(`메일 ${next.length}건`);
  await markChecked('mail');
} else {
  let ics;
  if (icsFile) ics = await readText(icsFile);
  else if (cfg.klms) {
    ics = await fetchKlms(cfg.klms);
    if (!ics.includes('BEGIN:VCALENDAR')) throw new Error('받은 내용이 캘린더 파일이 아니에요. 주소나 로그인 토큰을 확인하세요.');
  } else {
    console.error('KLMS 캘린더 주소가 없어요. sync/config.json에 klmsIcalUrl을 넣거나 KLMS_ICAL_URL 환경변수를 설정하세요.');
    process.exit(1);
  }
  const next = klmsItems(ics);
  items = [...items.filter(t => t.source !== 'klms'), ...next];
  sources.klms = { count: next.length };
  changed.push(`KLMS ${next.length}건`);
  if (!icsFile) await markChecked('klms');
}

items.sort((a, b) => new Date(a.due) - new Date(b.due));
const same = !data.sample && JSON.stringify(items) === JSON.stringify(data.items || []);
const pwChanged = !CI && await passwordChanged(cfg);
const force = args.includes('--encrypt') || pwChanged;
if (pwChanged) console.log('사이트 비밀번호가 바뀌어 다시 암호화해요.');
if (same && !force) { console.log('바뀐 과제가 없어요.'); process.exit(0); }

const out = same ? data : { updated: new Date().toISOString(), sample: false, sources, items };
if (!same && !CI) {
  await writeFile(OUT, `// 자동 생성 파일: sync/sync.mjs가 덮어씁니다. 직접 고치지 마세요.\nwindow.TASKS = ${JSON.stringify(out, null, 2)};\n`, 'utf8');
  console.log(`data/tasks.js 갱신: ${changed.join(', ')} (전체 ${items.length}건)`);
}
if (await writeEncrypted(out, cfg)) console.log('data/tasks.enc.js 갱신 (공개 사이트용 암호화)');
