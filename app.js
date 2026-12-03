// 제자의 삶 반 관리 — app.js v4
// v4 (2026-12-03): 소감문 파일 이름·크기를 출석부 화면에 바로 표시, 앱 안 미리보기(PDF·사진·워드·한글 hwpx·텍스트),
//   소감문 전체를 한 번에 압축(zip)해서 내려받기.
// v3 (2026-12-03): 관제탑 통계 단추를 ⚙ 서랍(관리자 칸)에도 둠(관제탑 주인에게만 보임).
// v2 (2026-12-03): 넓은 화면 여러 칸 배치(홈·수강생·출석·일정), 출석부 미리보기 화면 폭 자동 맞춤,
//   서랍 단추 줄바꿈 정리, 소감문 파일 보관(수강생별 올리기·내려받기·지우기) 추가.
// v1 (2026-12-02): 첫 버전. 화면 5개(홈·수강생·출석·일정·출석부), 구글 로그인, Firestore 저장,
//   타임머신(문서당 최근 15개), 오류 알림판, 출석부·명단 PDF(인쇄), 구글 캘린더 보내기, JSON 가져오기.

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, addDoc, deleteDoc, collection, query, where, orderBy, limit, getDocs } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const CONFIG_READY = !!window.FIREBASE_CONFIG && !String(window.FIREBASE_CONFIG.apiKey || '').startsWith('여기에');
if (!CONFIG_READY) {
  document.getElementById('loading').hidden = true; document.getElementById('login').hidden = false;
  document.getElementById('btnLogin').disabled = true;
  document.querySelector('#login .muted').textContent = 'Firebase 설정이 아직 없어요. firebase-config.js 에 값을 넣어 주세요.';
}
const fbApp = initializeApp(CONFIG_READY ? window.FIREBASE_CONFIG : { apiKey: 'x', projectId: 'x', appId: 'x' });
const auth = getAuth(fbApp);
const db = getFirestore(fbApp);

/* ───────── 상태 ───────── */
const S = {
  user: null, isAdmin: false, prefs: { theme: 'system', scale: 1, includePhone: false, lastCourse: null },
  courses: [], course: null, courseId: null, lastSavedJSON: null,
  tab: 'home', week: null, stuFilter: '전체', reportKind: 'attend', saveTimer: null
};
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 10);
const TINTS = ['#F2C9B8', '#EBD8C3', '#E9C7CF', '#F0D9B5', '#E3CFC5', '#F4D3C4', '#E8D5BE'];
const DOW = ['일', '월', '화', '수', '목', '금', '토'];

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200); }

/* ───────── 오류 알림판 (입력한 자료는 보내지 않음) ───────── */
function reportError(message, where = '') {
  if (!S.user) return;
  addDoc(collection(db, 'errors'), { message: String(message).slice(0, 300), where: String(where).slice(0, 200), ua: navigator.userAgent.slice(0, 150), at: new Date().toISOString(), uid: S.user.uid }).catch(() => {});
}
window.addEventListener('error', (e) => reportError(e.message, `${e.filename}:${e.lineno}`));
window.addEventListener('unhandledrejection', (e) => reportError(e.reason?.message || e.reason, 'promise'));

/* ───────── 날짜·주차 ───────── */
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const md = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
const mdK = (s) => { const d = parse(s); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${DOW[d.getDay()]}요일`; };

function weeks(c = S.course) {
  if (!c?.startDate) return [];
  const out = []; const off = new Set(c.offDates || []);
  let d = parse(c.startDate); let guard = 0;
  while (out.length < (c.totalWeeks || 12) && guard++ < 60) {
    const s = ymd(d);
    if (!off.has(s)) out.push({ no: out.length + 1, date: s });
    d.setDate(d.getDate() + 7);
  }
  const n = out.length;
  out.forEach((w) => { w.title = `${w.no}주차${w.no === 1 ? ' · 개강' : ''}${w.no === n ? ' · 종강' : ''}`; });
  return out;
}
function currentWeek() {
  const ws = weeks(); if (!ws.length) return 1;
  const today = ymd(new Date()); let cur = 1;
  ws.forEach((w) => { if (w.date <= today) cur = w.no; });
  return cur;
}

/* ───────── 집계 ───────── */
const rec = (sid, w) => (S.course.rec?.[sid]?.[w]) || {};
function activeStudents() { return (S.course?.students || []).filter((s) => !s.dropped); }
function stats(upTo) {
  const ws = weeks().filter((w) => upTo == null || w.no <= upTo);
  let O = 0, L = 0, X = 0, H = 0, slots = 0;
  activeStudents().forEach((s) => ws.forEach((w) => {
    const r = rec(s.id, w.no); slots++;
    if (r.a === 'O') O++; if (r.a === 'L') L++; if (r.a === 'X') X++; if (r.h === 'O') H++;
  }));
  return { O, L, X, H, slots, weeks: ws.length };
}
function personStats(sid) {
  let L = 0, X = 0, H = 0; const lateDates = [], absDates = [];
  weeks().forEach((w) => { const r = rec(sid, w.no); if (r.a === 'L') { L++; lateDates.push(md(w.date)); } if (r.a === 'X') { X++; absDates.push(md(w.date)); } if (r.h === 'O') H++; });
  return { L, X, H, lateDates, absDates };
}
function isDone(sid) {
  const v = S.course.done?.[sid];
  if (v === true || v === false) return v;
  const p = personStats(sid);
  return p.X <= (S.course.maxAbsent ?? 2) && !!S.course.essay?.[sid];
}

/* ───────── 저장 (타임머신 포함) ───────── */
function scheduleSave() { clearTimeout(S.saveTimer); S.saveTimer = setTimeout(saveCourse, 1200); }
async function saveCourse() {
  if (!S.course) return;
  const json = JSON.stringify(S.course);
  if (json === S.lastSavedJSON) return;
  try {
    if (S.lastSavedJSON) {
      await addDoc(collection(db, 'courses', S.courseId, 'history'), { at: new Date().toISOString(), by: S.user.email, data: S.lastSavedJSON });
      pruneHistory();
    }
    S.course.updatedAt = new Date().toISOString();
    await setDoc(doc(db, 'courses', S.courseId), S.course);
    S.lastSavedJSON = JSON.stringify(S.course);
  } catch (e) { toast('저장하지 못했어요. 인터넷 연결을 확인해 주세요.'); reportError(e.message, 'saveCourse'); }
}
async function pruneHistory() {
  const snap = await getDocs(query(collection(db, 'courses', S.courseId, 'history'), orderBy('at', 'desc')));
  snap.docs.slice(15).forEach((d) => deleteDoc(d.ref));
}
function change(fn) { fn(S.course); scheduleSave(); render(); }

/* ───────── 설정 ───────── */
function applyPrefs() {
  const t = S.prefs.theme === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : S.prefs.theme;
  document.documentElement.dataset.theme = t;
  document.documentElement.style.setProperty('--scale', S.prefs.scale || 1);
}
async function savePrefs() { applyPrefs(); if (S.user) await setDoc(doc(db, 'users', S.user.uid), { prefs: S.prefs }, { merge: true }).catch(() => {}); }
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyPrefs);

/* ───────── 로그인 ───────── */
$('#btnLogin').onclick = async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { toast('로그인하지 못했어요: ' + (e.code || e.message)); }
};
onAuthStateChanged(auth, async (user) => {
  if (!CONFIG_READY) return;
  S.user = user; $('#loading').hidden = true;
  if (!user) { $('#login').hidden = false; $('#app').hidden = true; return; }
  $('#login').hidden = true; $('#app').hidden = false;
  try {
    const u = await getDoc(doc(db, 'users', user.uid));
    if (u.exists() && u.data().prefs) Object.assign(S.prefs, u.data().prefs);
    applyPrefs();
    const a = await getDoc(doc(db, 'config', 'admins')).catch(() => null);
    S.isAdmin = !!a?.exists() && (a.data().emails || []).includes(user.email);
    await loadCourses();
  } catch (e) { toast('자료를 불러오지 못했어요.'); reportError(e.message, 'boot'); }
  render();
});

async function loadCourses() {
  const q = S.isAdmin ? collection(db, 'courses') : query(collection(db, 'courses'), where('instructorEmails', 'array-contains', S.user.email));
  const snap = await getDocs(q);
  S.courses = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  const pick = S.courses.find((c) => c.id === S.prefs.lastCourse) || S.courses[0];
  if (pick) openCourse(pick.id, false);
}
function openCourse(id, persist = true) {
  S.calMonth = null;
  const c = S.courses.find((x) => x.id === id); if (!c) return;
  const { id: _omit, ...data } = c;
  S.courseId = id; S.course = data; S.lastSavedJSON = JSON.stringify(data); S.week = currentWeek();
  S.essayIdx = null; loadEssayIndex();
  if (persist) { S.prefs.lastCourse = id; savePrefs(); }
}

/* ───────── 화면 그리기 ───────── */
const TABS = { home: ['home', '홈'], students: ['group', '수강생'], attend: ['how_to_reg', '출석·과제'], schedule: ['calendar_month', '일정'], report: ['description', '출석부'] };
function render() {
  if (!S.user) return;
  const [icon, title] = TABS[S.tab];
  $('#topIcon').textContent = icon; $('#topTitle').textContent = title;
  document.querySelectorAll('#tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  const v = $('#view');
  if (!S.course) { v.innerHTML = viewNoCourse(); return; }
  v.innerHTML = ({ home: viewHome, students: viewStudents, attend: viewAttend, schedule: viewSchedule, report: viewReport })[S.tab]();
  fitPapers();
}
document.getElementById('tabbar').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  S.tab = b.dataset.tab; render(); window.scrollTo({ top: 0 });
});

function viewNoCourse() {
  return `<div class="empty" style="padding-top:60px"><span class="sym">menu_book</span>
    <p style="font-family:var(--display);font-size:22px;color:var(--text);margin-bottom:6px">아직 기수가 없어요</p>
    <p>새 기수를 만들거나, 받은 자료 파일(JSON)을 가져와 시작하세요.</p></div>
    <div class="stack" style="max-width:320px;margin:0 auto">
      <button class="btn btn-primary btn-lg" data-act="newCourse"><span class="sym">add</span>새 기수 만들기</button>
      <button class="btn btn-lg" data-act="importJSON"><span class="sym">upload_file</span>자료 파일 가져오기</button>
    </div>`;
}

function archHead(sub, bigNum, bigWord, foot, extra = '') {
  return `<section class="arch"><p class="sub">${sub}</p><p class="big">${bigNum}<small>${bigWord}</small></p><p class="sub">${foot}</p>${extra}</section>`;
}
function weekArches(cur) {
  return `<div class="week-arches" aria-label="${weeks().length}주 중 ${cur}주차">${weeks().map((w) => `<span class="${w.no < cur ? 'done' : w.no === cur ? 'cur' : ''}"></span>`).join('')}</div>`;
}
function avatar(s, i) { return `<span class="avatar" style="background:${TINTS[i % TINTS.length]}">${esc((s.name || '?').slice(1, 2) || s.name[0])}</span>`; }
function snackNames(w) {
  const ids = S.course.snack?.[w] || [];
  return ids.map((id) => id === 'T' ? (S.course.instructor || '강사') : (S.course.students.find((s) => s.id === id)?.name || '')).filter(Boolean).join(' · ');
}

function viewHome() {
  const c = S.course; const ws = weeks(); const cur = currentWeek(); const w = ws.find((x) => x.no === cur);
  const before = stats(cur - 1); const att = before.slots ? Math.round(((before.O + before.L) / before.slots) * 100) : 0;
  const hw = before.slots ? Math.round((before.H / before.slots) * 100) : 0;
  const today = ymd(new Date());
  const upcoming = [
    ...ws.filter((x) => x.date >= today).map((x) => ({ date: x.date, title: x.title, sub: `${DOW[parse(x.date).getDay()]} ${c.time || ''}${snackNames(x.no) ? ' · 간식 ' + snackNames(x.no) : ''}` })),
    ...(c.events || []).filter((e) => e.date >= today).map((e) => ({ date: e.date, title: e.title, sub: e.note || '행사' }))
  ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  return `<div class="split wide-left"><div class="stack">
    ${archHead(w ? `${mdK(w.date)} · ${esc(c.time || '')}` : '', cur, '주차', `${esc(c.name)} ${esc(c.team)} · ${activeStudents().length}명`,
      `<a href="#" class="btn btn-pill" style="margin-top:14px;height:44px;background:var(--on-accent);color:var(--accent-ink);border:0" data-act="goAttend">출석 체크하기</a>`)}
    </div><div class="stack">
    <div class="grid2">
      <div class="card row"><div class="ring" style="--p:${att}"><b>${att}%</b></div><div><p class="small muted">누적 출석</p><p class="small muted">${before.weeks}주 · 지각 ${before.L} · 결석 ${before.X}</p></div></div>
      <div class="card row"><div class="ring" style="--p:${hw}"><b>${hw}%</b></div><div><p class="small muted">누적 과제</p><p class="small muted">${before.H}/${before.slots}</p></div></div>
    </div>
    <div class="card row"><span class="avatar" style="background:var(--rose)"><span class="sym" style="font-size:20px">bakery_dining</span></span>
      <div style="flex:1"><p class="small muted">이번 주 간식 섬김</p><b>${esc(snackNames(cur)) || '아직 안 정했어요'}</b></div></div>
    <div class="card"><p style="font-weight:700;margin-bottom:6px">다가오는 일정</p>
      ${upcoming.length ? upcoming.map((u) => `<div class="row" style="padding:8px 0;border-top:1px solid var(--line)"><span class="ev-badge" style="border-radius:23px 23px 10px 10px;background:var(--bg);color:var(--text)">${md(u.date)}</span><div><b>${esc(u.title)}</b><p class="small muted">${esc(u.sub)}</p></div></div>`).join('') : '<p class="muted small">남은 일정이 없어요. 수고 많으셨어요!</p>'}
    </div>
  </div></div>`;
}

function viewStudents() {
  const list = S.course.students || [];
  const cells = [...new Set(list.map((s) => s.cell).filter(Boolean))].sort();
  const shown = list.filter((s) => S.stuFilter === '전체' || s.cell === S.stuFilter);
  const leaders = new Set(list.map((s) => s.leader).filter(Boolean));
  return `<div class="row" style="justify-content:space-between;margin:4px 4px 8px">
      <p style="font-family:var(--display);font-size:30px;font-weight:700">${activeStudents().length}명 <span class="small muted" style="font-family:var(--font)">· 셀 ${cells.length}곳 · 셀리더 ${leaders.size}명</span></p>
      <button class="btn btn-primary btn-pill" data-act="addStudent"><span class="sym">add</span>추가</button></div>
    <div class="row" style="flex-wrap:wrap;gap:6px;margin-bottom:10px">
      ${['전체', ...cells].map((c) => `<button class="chip ${S.stuFilter === c ? 'on' : ''}" data-act="stuFilter" data-v="${esc(c)}">${esc(c)}</button>`).join('')}
      <button class="chip" data-act="pasteStudents"><span class="sym" style="font-size:16px">content_paste</span>붙여넣기</button>
    </div>
    <div class="auto-grid">${shown.length ? shown.map((s) => `
      <div class="person square" style="${s.dropped ? 'opacity:.55' : ''}">${avatar(s, list.indexOf(s))}
        <div class="who"><b>${esc(s.name)} <span class="tag">${esc(s.cell || '셀 없음')}</span>${s.dropped ? ' <span class="tag">중도</span>' : ''}</b>
          <span>셀리더 ${esc(s.leader || '—')} · 후원자 ${esc(s.sponsor || '—')}${S.course.essay?.[s.id] ? ' · 소감문 제출' : ''}</span></div>
        <button class="icon-btn" data-act="essays" data-id="${s.id}" aria-label="${esc(s.name)} 소감문 파일"><span class="sym" style="color:var(--accent-ink)">draft</span></button>
        ${s.phone ? `<a class="icon-btn" href="tel:${esc(s.phone)}" aria-label="${esc(s.name)}에게 전화"><span class="sym" style="color:var(--accent-ink)">call</span></a>` : ''}
        <button class="icon-btn" data-act="editStudent" data-id="${s.id}" aria-label="${esc(s.name)} 고치기"><span class="sym">edit</span></button>
      </div>`).join('') : `<div class="empty"><span class="sym">person_add</span>수강생을 추가해 주세요.</div>`}</div>`;
}

function viewAttend() {
  const ws = weeks(); const w = ws.find((x) => x.no === S.week) || ws[0]; if (!w) return '';
  const list = activeStudents();
  let O = 0, L = 0, X = 0, H = 0; list.forEach((s) => { const r = rec(s.id, w.no); if (r.a === 'O') O++; if (r.a === 'L') L++; if (r.a === 'X') X++; if (r.h === 'O') H++; });
  const snack = new Set(S.course.snack?.[w.no] || []);
  return `<div class="weektabs" role="tablist">${ws.map((x) => `<button role="tab" class="${x.no === w.no ? 'on' : ''}" data-act="week" data-w="${x.no}">${x.no}주</button>`).join('')}</div>
    <div class="stack">
    ${archHead(`${mdK(w.date)} · ${esc(S.course.time || '')}`, w.no, '주차', `${esc(S.course.team)} · ${esc(S.course.instructor || '')} 강사`, weekArches(w.no))}
    <div class="row" style="justify-content:center;gap:16px;flex-wrap:wrap" class="small">
      <span class="small muted">출석 <b style="color:var(--accent-ink);font-size:17px">${O}</b></span>
      <span class="small muted">지각 <b style="color:var(--late);font-size:17px">${L}</b></span>
      <span class="small muted">결석 <b style="color:var(--abs);font-size:17px">${X}</b></span>
      <span class="small muted">과제 <b style="color:var(--text);font-size:17px">${H}/${list.length}</b></span>
      <button class="btn btn-sm btn-pill" data-act="allPresent">모두 출석</button>
    </div>
    <div class="auto-grid">${list.map((s, i) => { const r = rec(s.id, w.no); return `
      <div class="attend-card">
        <div class="row">${avatar(s, i)}<div class="who" style="flex:1;min-width:0"><b>${esc(s.name)}</b><span class="small muted">${esc(s.cell || '')}</span></div>
          <div class="seg" role="group" aria-label="${esc(s.name)} 출석">
            ${[['O', '출석'], ['L', '지각'], ['X', '결석']].map(([k, t]) => `<button class="${r.a === k ? 'on-' + k : ''}" data-act="att" data-id="${s.id}" data-v="${k}">${t}</button>`).join('')}
          </div></div>
        <div class="line2">
          <label class="small muted" style="display:flex;align-items:center;gap:6px">도착 <input type="time" class="time-in" value="${esc(r.t || '')}" data-act="time" data-id="${s.id}"></label>
          <span class="small muted">과제</span>
          <div class="seg" role="group" aria-label="${esc(s.name)} 과제">
            ${[['O', '다 함'], ['P', '일부'], ['X', '안 함']].map(([k, t]) => `<button class="${r.h === k ? (k === 'O' ? 'on-O' : k === 'P' ? 'on-L' : 'on-X') : ''}" data-act="hw" data-id="${s.id}" data-v="${k}">${t}</button>`).join('')}
          </div>
        </div>
      </div>`; }).join('')}</div>
    <div class="card"><p style="font-weight:700;margin-bottom:8px">간식 섬김 · ${w.no}주차</p>
      <div class="row" style="flex-wrap:wrap;gap:6px">
        <button class="chip ${snack.has('T') ? 'on' : ''}" data-act="snack" data-id="T">${esc(S.course.instructor || '강사')}</button>
        ${list.map((s) => `<button class="chip ${snack.has(s.id) ? 'on' : ''}" data-act="snack" data-id="${s.id}">${esc(s.name)}</button>`).join('')}
      </div></div>
    <p class="small muted" style="text-align:center">도착 시각이 ${esc(S.course.lateAfter || S.course.time)} 이후면 지각으로 바뀌어요. 바꾼 내용은 바로 저장돼요.</p>
    </div>`;
}

function viewSchedule() {
  const c = S.course; const ws = weeks(); if (!ws.length) return '';
  const months = []; const first = parse(ws[0].date); const last = parse(ws[ws.length - 1].date);
  for (let d = new Date(first.getFullYear(), first.getMonth(), 1); d <= last; d.setMonth(d.getMonth() + 1)) months.push(new Date(d));
  if (S.calMonth == null) {
    const t = new Date(); const idx = months.findIndex((m) => m.getFullYear() === t.getFullYear() && m.getMonth() === t.getMonth());
    S.calMonth = idx >= 0 ? idx : (t > last ? months.length - 1 : 0);
  }
  S.calMonth = Math.max(0, Math.min(months.length - 1, S.calMonth));
  const m = months[S.calMonth]; const clsSet = new Set(ws.map((w) => w.date)); const offSet = new Set(c.offDates || []);
  const evSet = new Set((c.events || []).map((e) => e.date)); const today = ymd(new Date());
  const startPad = new Date(m.getFullYear(), m.getMonth(), 1).getDay(); const dim = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  let cells = DOW.map((d) => `<span class="dow">${d}</span>`).join('') + '<span></span>'.repeat(startPad);
  for (let i = 1; i <= dim; i++) {
    const s = ymd(new Date(m.getFullYear(), m.getMonth(), i));
    cells += `<span class="d ${clsSet.has(s) ? 'cls' : ''} ${s === today ? 'today' : ''} ${evSet.has(s) ? 'ev' : ''} ${offSet.has(s) ? 'off' : ''}">${i}</span>`;
  }
  const wsInMonth = ws.filter((w) => parse(w.date).getMonth() === m.getMonth());
  const all = [...ws.map((w) => ({ date: w.date, title: w.title, sub: c.time || '', kind: 'w' })),
    ...(c.offDates || []).map((d) => ({ date: d, title: '모임 없음', sub: '쉬는 주', kind: 'off' })),
    ...(c.events || []).map((e) => ({ date: e.date, title: e.title, sub: e.note || (e.end ? `~ ${md(e.end)}` : '행사'), kind: 'e', id: e.id }))].sort((a, b) => a.date.localeCompare(b.date));
  const gReady = !!window.GOOGLE_CLIENT_ID;
  return `<div class="row" style="justify-content:space-between;margin:4px 4px 10px">
      <div class="row"><button class="icon-btn" data-act="calPrev" aria-label="이전 달"><span class="sym">chevron_left</span></button>
      <p style="font-family:var(--display);font-size:30px;font-weight:700">${m.getMonth() + 1}월</p>
      <button class="icon-btn" data-act="calNext" aria-label="다음 달"><span class="sym">chevron_right</span></button></div>
      <span class="small muted">${wsInMonth.length ? `${wsInMonth[0].no}주차 ~ ${wsInMonth[wsInMonth.length - 1].no}주차` : ''}</span></div>
    <div class="split"><div>
    <div class="card"><div class="cal">${cells}</div></div>
    <div class="btn-row" style="margin-top:12px">
      <button class="btn btn-pill" data-act="addEvent"><span class="sym">add</span>행사 추가</button>
      <button class="btn btn-pill" data-act="addOff"><span class="sym">event_busy</span>쉬는 주 추가</button>
      <button class="btn btn-pill btn-dark" data-act="gcal" ${gReady ? '' : 'disabled title="설정에서 구글 클라이언트 ID가 필요해요"'}><span class="sym">sync</span>구글 캘린더로 보내기</button>
    </div>
    ${c.gcal?.syncedAt ? `<p class="small muted" style="margin:8px 4px 0">마지막 보낸 때: ${new Date(c.gcal.syncedAt).toLocaleString('ko-KR')}</p>` : ''}
    </div><div>
    <p class="section-title" style="margin-top:4px">이번 기수 일정</p>
    <div class="stack">${all.map((e) => `<div class="ev-row"><span class="ev-badge" style="${e.kind === 'off' ? 'background:var(--surface2);color:var(--muted)' : e.kind === 'e' ? 'background:var(--late-soft);color:var(--text)' : ''}">${md(e.date)}</span>
      <b style="flex:1">${esc(e.title)}</b><span class="small muted">${esc(e.sub)}</span>
      ${e.kind === 'e' ? `<button class="icon-btn" data-act="delEvent" data-id="${e.id}" aria-label="행사 지우기"><span class="sym">close</span></button>` : ''}
      ${e.kind === 'off' ? `<button class="icon-btn" data-act="delOff" data-v="${e.date}" aria-label="쉬는 주 취소"><span class="sym">close</span></button>` : ''}</div>`).join('')}</div></div></div>`;
}

/* ───────── 출석부 문서 ───────── */
function attendSheetHTML() {
  const c = S.course; const ws = weeks(); const list = activeStudents(); const ph = S.prefs.includePhone;
  const hasHaman = (c.events || []).some((e) => /하만수/.test(e.title));
  const st = stats(); const doneN = list.filter((s) => isDone(s.id)).length;
  const sym = { O: 'O', L: '지각', X: '결석' }; const hsym = { O: 'O', P: '△', X: 'X' };
  return `<div class="paper">
    <div class="p-head"><div><p class="p-kicker">제자의 삶 · ${esc(c.name)} · 최종 출석부</p><h1>${esc(c.title || c.team)}</h1></div>
      <p class="p-meta">${DOW[parse(c.startDate).getDay()]}요일 ${esc(c.time || '')} · ${esc(c.instructor || '')} 강사<br>${c.startDate.replaceAll('-', '. ')} 개강 — ${ws.length ? ws[ws.length - 1].date.replaceAll('-', '. ') : ''} 종강 (${ws.length}주)</p></div>
    <table><thead>
      <tr><th rowspan="2" style="width:30px">No.</th><th rowspan="2" style="width:70px">성명</th><th rowspan="2" style="width:34px">성별</th><th rowspan="2" style="width:44px">셀</th>${ph ? '<th rowspan="2" style="width:96px">연락처</th>' : ''}
        ${ws.map((w) => `<th colspan="2">${w.no}주<br>${md(w.date)}</th>`).join('')}
        ${hasHaman ? '<th rowspan="2" style="width:44px;background:#F3E6C8">하만수</th>' : ''}<th rowspan="2" style="width:44px">소감문</th><th rowspan="2" style="width:40px">수료</th></tr>
      <tr>${ws.map(() => '<th class="sub">출석</th><th class="sub">과제</th>').join('')}</tr></thead>
      <tbody>${list.map((s, i) => `<tr><td>${i + 1}</td><td class="name">${esc(s.name)}</td><td>${esc(s.gender || '')}</td><td>${esc(s.cell || '')}</td>${ph ? `<td>${esc(s.phone || '')}</td>` : ''}
        ${ws.map((w) => { const r = rec(s.id, w.no); return `<td class="att ${r.a === 'L' || r.a === 'X' ? r.a : ''}">${sym[r.a] || ''}</td><td>${hsym[r.h] || ''}</td>`; }).join('')}
        ${hasHaman ? `<td style="background:#FBF6EA">${c.hamansu?.[s.id] ? 'O' : ''}</td>` : ''}<td>${c.essay?.[s.id] ? 'O' : ''}</td><td style="font-weight:700;color:#9C4422">${isDone(s.id) ? 'O' : 'X'}</td></tr>`).join('')}</tbody></table>
    <div class="p-foot"><div><b>합계 — 출석 ${st.O} · 지각 ${st.L} · 결석 ${st.X} (${st.slots}회 중) · 과제 ${st.H}/${st.slots} · 수료 ${doneN}/${list.length}</b><br>
      O 출석·과제 완료 | △ 과제 일부 | 지각·결석은 글자로 표시${(c.offDates || []).length ? ' | 쉬는 주: ' + c.offDates.map(md).join(', ') : ''}${ph ? '' : ' | 연락처는 인쇄에서 숨김'}</div>
      <b>강사 확인 &nbsp;______________</b></div></div>`;
}
function rosterHTML() {
  const c = S.course; const ws = weeks(); const list = activeStudents(); const st = stats(); const ph = S.prefs.includePhone;
  const doneN = list.filter((s) => isDone(s.id)).length;
  const lates = [], abss = [];
  list.forEach((s) => { const p = personStats(s.id); p.lateDates.forEach((d) => lates.push(`${s.name} ${d}`)); p.absDates.forEach((d) => abss.push(`${s.name} ${d}`)); });
  const evs = [...(c.events || []).map((e) => [e.date, e.title, e.note || '']), ...(c.offDates || []).map((d) => [d, '모임 없음', '쉬는 주'])].sort((a, b) => a[0].localeCompare(b[0]));
  return `<div class="paper portrait">
    <div class="p-head"><div><p class="p-kicker">제자의 삶 · ${esc(c.name)} · 반 운영 보고</p><h1>${esc(c.team)}반</h1></div>
      <p class="p-meta">${DOW[parse(c.startDate).getDay()]}요일 ${esc(c.time || '')} · ${esc(c.instructor || '')} 강사<br>${c.startDate.replaceAll('-', '. ')} — ${ws.length ? ws[ws.length - 1].date.replaceAll('-', '. ') : ''} (${ws.length}주)</p></div>
    <div class="cards"><div>수강생<strong>${list.length}명</strong></div><div>수료<strong style="color:#9C4422">${doneN}/${list.length}</strong></div>
      <div>출석 (${st.slots}회)<strong>${st.O + st.L}</strong><span>지각 ${st.L} · 결석 ${st.X}</span></div><div>과제<strong>${st.slots ? Math.round((st.H / st.slots) * 100) : 0}%</strong></div></div>
    <h3>1. 수강생 명단</h3>
    <table><thead><tr><th>No.</th><th>성명</th><th>성별</th><th>셀</th><th>셀리더</th><th>후원자</th>${ph ? '<th>연락처</th>' : ''}<th>지각</th><th>결석</th><th>수료</th></tr></thead>
      <tbody>${list.map((s, i) => { const p = personStats(s.id); return `<tr><td>${i + 1}</td><td class="name">${esc(s.name)}</td><td>${esc(s.gender || '')}</td><td>${esc(s.cell || '')}</td><td>${esc(s.leader || '')}</td><td>${esc(s.sponsor || '')}</td>${ph ? `<td>${esc(s.phone || '')}</td>` : ''}<td>${p.L}</td><td>${p.X}</td><td style="font-weight:700;color:#9C4422">${isDone(s.id) ? 'O' : 'X'}</td></tr>`; }).join('')}</tbody></table>
    <div style="display:grid;grid-template-columns:1.25fr 1fr;gap:16px">
      <div><h3>2. 행사·일정 기록</h3><table><tbody>${evs.length ? evs.map((e) => `<tr><td style="width:70px;font-weight:600">${md(e[0])}</td><td style="text-align:left;padding-left:10px">${esc(e[1])}</td><td style="color:#6B4A3C">${esc(e[2])}</td></tr>`).join('') : '<tr><td>기록 없음</td></tr>'}</tbody></table></div>
      <div><h3>3. 간식 섬김</h3><table><tbody>${ws.map((w) => `<tr><td style="width:64px;color:#6B4A3C;height:24px">${w.no}주차</td><td style="text-align:left;padding-left:10px;height:24px">${esc(snackNames(w.no))}</td></tr>`).join('')}</tbody></table></div>
    </div>
    <div class="p-foot"><div>지각 내역 — ${esc(lates.join(' · ') || '없음')}<br>결석 내역 — ${esc(abss.join(' · ') || '없음')}${ph ? '' : ' · 연락처는 인쇄에서 숨김'}</div><b>강사 확인 &nbsp;______________</b></div></div>`;
}
function viewReport() {
  const list = activeStudents(); const k = S.reportKind;
  return `<div class="row" style="flex-wrap:wrap;gap:6px;margin:4px 0 10px">
      <button class="chip ${k === 'attend' ? 'on' : ''}" data-act="rk" data-v="attend">최종 출석부 (A4 가로)</button>
      <button class="chip ${k === 'roster' ? 'on' : ''}" data-act="rk" data-v="roster">명단·행사 기록 (A4 세로)</button>
      <button class="chip ${k === 'blank' ? 'on' : ''}" data-act="rk" data-v="blank">빈 출석부</button></div>
    <div class="row" style="flex-wrap:wrap;gap:8px;margin-bottom:12px">
      <button class="btn btn-primary btn-pill" data-act="print"><span class="sym">picture_as_pdf</span>PDF로 저장 · 인쇄</button>
      <button class="btn btn-pill" data-act="essayZip"><span class="sym">folder_zip</span>소감문 전체 받기 (zip)${S.essayIdx ? ' · ' + Object.values(S.essayIdx).flat().length + '개' : ''}</button>
      <label class="chip" style="cursor:pointer"><input type="checkbox" data-act="phone" ${S.prefs.includePhone ? 'checked' : ''}> 연락처 포함</label>
    </div>
    ${k !== 'blank' ? `<details class="box"><summary><span class="sym">verified</span>하만수 · 소감문 · 수료<span class="state">수료 ${list.filter((s) => isDone(s.id)).length}/${list.length}</span></summary><div class="inner">
      ${list.map((s) => `<div class="row" style="flex-wrap:wrap"><b style="width:70px">${esc(s.name)}</b>
        <button class="chip ${S.course.hamansu?.[s.id] ? 'on' : ''}" data-act="flag" data-f="hamansu" data-id="${s.id}">하만수</button>
        <button class="chip ${S.course.essay?.[s.id] ? 'on' : ''}" data-act="flag" data-f="essay" data-id="${s.id}">소감문</button>
        ${essayChips(s.id)}<button class="chip" data-act="essays" data-id="${s.id}"><span class="sym" style="font-size:16px">${(S.essayIdx?.[s.id] || []).length ? 'folder_open' : 'upload_file'}</span>${(S.essayIdx?.[s.id] || []).length ? '파일 관리' : '파일 올리기'}</button>
        <button class="chip ${isDone(s.id) ? 'on' : ''}" data-act="done" data-id="${s.id}">수료 ${isDone(s.id) ? 'O' : 'X'}</button></div>`).join('')}
      <p class="small muted">수료는 결석 ${S.course.maxAbsent ?? 2}번 이하 + 소감문 제출이면 자동으로 O가 돼요. 단추를 누르면 직접 정할 수 있어요.</p></div></details>` : ''}
    <div class="paper-wrap" id="paperWrap">${k === 'attend' ? attendSheetHTML() : k === 'roster' ? rosterHTML() : blankSheetHTML()}</div>`;
}
function blankSheetHTML() {
  const c = S.course; const ws = weeks(); const w = ws.find((x) => x.no === currentWeek()) || ws[0];
  return `<div class="paper portrait"><div class="p-head"><div><p class="p-kicker">제자의 삶 · ${esc(c.name)} · 출석부</p><h1>${esc(c.title || c.team)}</h1></div>
    <p class="p-meta">${w ? `${w.no}주차 · ${mdK(w.date)}` : ''}<br>${esc(c.time || '')} · ${esc(c.instructor || '')} 강사</p></div>
    <table><thead><tr><th style="width:36px">No.</th><th>성명</th><th>셀</th><th style="width:120px">도착 시각</th><th style="width:150px">과제 (다 함 · 일부 · 안 함)</th><th style="width:120px">서명</th></tr></thead>
    <tbody>${activeStudents().map((s, i) => `<tr><td style="height:46px">${i + 1}</td><td class="name">${esc(s.name)}</td><td>${esc(s.cell || '')}</td><td></td><td></td><td></td></tr>`).join('')}</tbody></table>
    <div class="p-foot"><div>도착한 시각과 과제를 직접 적어 주세요.</div><b>간식 섬김: ${esc(w ? snackNames(w.no) : '')}</b></div></div>`;
}
function doPrint() {
  const k = S.reportKind; const landscape = k === 'attend';
  let st = document.getElementById('pageStyle');
  if (!st) { st = document.createElement('style'); st.id = 'pageStyle'; document.head.appendChild(st); }
  st.textContent = `@page{size:A4 ${landscape ? 'landscape' : 'portrait'};margin:10mm}`;
  $('#printArea').innerHTML = $('#paperWrap').innerHTML;
  $('#printArea').querySelectorAll('.paper').forEach((p) => { p.style.zoom = ''; });
  const old = document.title; document.title = `${S.course.title || S.course.team}_${k === 'attend' ? '최종출석부' : k === 'roster' ? '명단행사기록' : '출석부'}`;
  setTimeout(() => { window.print(); document.title = old; }, 50);
}

/* ───────── 출석부 미리보기: 화면 폭에 맞춰 자동 크기 ───────── */
function fitPapers() {
  const wrap = document.getElementById('paperWrap'); if (!wrap) return;
  const p = wrap.querySelector('.paper'); if (!p) return;
  p.style.zoom = 1;
  const avail = wrap.clientWidth - 24; const natural = p.offsetWidth;
  p.style.zoom = natural > 0 ? Math.min(1.25, avail / natural) : 1;
}
let fitTimer; window.addEventListener('resize', () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitPapers, 120); });

/* ───────── 소감문 파일 보관 (Firestore에 조각으로 저장, 파일당 10MB) ───────── */
const ESSAY_MAX = 10 * 1024 * 1024; const PART = 700000;
const essayCol = () => collection(db, 'courses', S.courseId, 'essays');
const fileSize = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB';
const fileIcon = (name) => /\.(png|jpe?g|gif|heic|webp)$/i.test(name) ? 'image' : /\.pdf$/i.test(name) ? 'picture_as_pdf' : 'description';
function openEssays(sid) {
  const s = S.course.students.find((x) => x.id === sid); if (!s) return;
  modal(`<h2>${esc(s.name)} · 소감문</h2>
    <p class="small muted">받은 소감문 파일(한글·워드·PDF·사진 등)을 올려 두면 이 기수에 함께 보관돼요. 파일 하나에 10MB까지.</p>
    <div id="essayList" class="stack"><p class="small muted">불러오는 중…</p></div>
    <div class="btn-row"><button class="btn btn-primary" data-act="essayUpload" data-id="${sid}"><span class="sym">upload_file</span>파일 올리기</button><button class="btn" data-act="closeModal">닫기</button></div>`);
  loadEssayList(sid);
}
async function loadEssayList(sid) {
  const box = document.getElementById('essayList'); if (!box) return;
  try {
    const snap = await getDocs(query(essayCol(), where('sid', '==', sid)));
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    box.innerHTML = rows.length ? rows.map((f) => `<div class="file-row"><span class="sym" style="color:var(--accent-ink)">${fileIcon(f.name)}</span>
      <button class="meta link-btn" data-act="essayView" data-id="${f.id}"><b>${esc(f.name)}</b><span>${fileSize(f.size)} · ${new Date(f.at).toLocaleDateString('ko-KR')} · 눌러서 미리보기</span></button>
      <button class="icon-btn" data-act="essayView" data-id="${f.id}" aria-label="${esc(f.name)} 미리보기"><span class="sym">visibility</span></button>
      <button class="icon-btn" data-act="essayGet" data-id="${f.id}" aria-label="${esc(f.name)} 내려받기"><span class="sym">download</span></button>
      <button class="icon-btn" data-act="essayDel" data-id="${f.id}" data-v="${sid}" aria-label="${esc(f.name)} 지우기"><span class="sym">delete</span></button></div>`).join('')
      : '<div class="empty" style="padding:20px"><span class="sym">draft</span>아직 올린 파일이 없어요.</div>';
  } catch (e) { box.innerHTML = '<p class="small muted">목록을 불러오지 못했어요.</p>'; reportError(e.message, 'essayList'); }
}
function fileToB64(f) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(f); }); }
function essayUpload(sid) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true;
  inp.accept = '.hwp,.hwpx,.doc,.docx,.pdf,.txt,.rtf,.pages,image/*,application/pdf';
  inp.onchange = async () => {
    let n = 0;
    for (const f of inp.files) {
      if (f.size > ESSAY_MAX) { toast(`${f.name}: 10MB가 넘어서 올리지 못했어요.`); continue; }
      try {
        toast(`${f.name} 올리는 중…`);
        const b64 = await fileToB64(f); const parts = [];
        for (let i = 0; i < b64.length; i += PART) parts.push(b64.slice(i, i + PART));
        const ref = await addDoc(essayCol(), { sid, name: f.name, type: f.type || 'application/octet-stream', size: f.size, parts: parts.length, at: new Date().toISOString(), by: S.user.email });
        for (let i = 0; i < parts.length; i++) await setDoc(doc(db, 'courses', S.courseId, 'essays', ref.id, 'parts', String(i)), { d: parts[i] });
        n++;
      } catch (e) { toast(`${f.name}을(를) 올리지 못했어요.`); reportError(e.message, 'essayUpload'); }
    }
    if (n) { S.course.essay = S.course.essay || {}; S.course.essay[sid] = true; scheduleSave(); toast(`${n}개 파일을 보관했어요.`); }
    loadEssayList(sid); await loadEssayIndex();
  };
  inp.click();
}
/* 파일 조각을 모아 원래 파일로 */
const blobCache = new Map();
async function essayBlob(fid) {
  if (blobCache.has(fid)) return blobCache.get(fid);
  const meta = await getDoc(doc(db, 'courses', S.courseId, 'essays', fid)); const m = meta.data();
  let b64 = '';
  for (let i = 0; i < m.parts; i++) { const p = await getDoc(doc(db, 'courses', S.courseId, 'essays', fid, 'parts', String(i))); b64 += p.data().d; }
  const bin = atob(b64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const out = { blob: new Blob([bytes], { type: m.type }), meta: m };
  blobCache.set(fid, out); return out;
}
function saveBlob(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function essayGet(fid) {
  try { toast('파일을 여는 중…'); const { blob, meta } = await essayBlob(fid); saveBlob(blob, meta.name); }
  catch (e) { toast('파일을 열지 못했어요.'); reportError(e.message, 'essayGet'); }
}
/* 기수 전체 소감문 목록(이름·크기) — 출석부 화면 표시용 */
async function loadEssayIndex() {
  if (!S.courseId) return;
  try {
    const snap = await getDocs(essayCol()); const idx = {};
    snap.docs.forEach((d) => { const f = { id: d.id, ...d.data() }; (idx[f.sid] = idx[f.sid] || []).push(f); });
    Object.values(idx).forEach((a) => a.sort((x, y) => (y.at || '').localeCompare(x.at || '')));
    S.essayIdx = idx; if (S.tab === 'report' || S.tab === 'students') render();
  } catch (e) { reportError(e.message, 'essayIndex'); }
}
function essayChips(sid) {
  const files = S.essayIdx?.[sid] || [];
  return files.map((f) => `<button class="chip file-chip" data-act="essayView" data-id="${f.id}" title="${esc(f.name)} 미리보기"><span class="sym" style="font-size:16px">${fileIcon(f.name)}</span><span class="fname">${esc(f.name)}</span><span class="fsize">${fileSize(f.size)}</span></button>`).join('');
}
/* 외부 도구 불러오기 (필요할 때만) */
const libs = {};
function loadLib(src) {
  if (!libs[src]) libs[src] = new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('도구를 불러오지 못했어요')); document.head.appendChild(s); });
  return libs[src];
}
const JSZIP = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
const MAMMOTH = 'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.8.0/mammoth.browser.min.js';
/* 미리보기 */
let previewUrl = null;
async function essayView(fid) {
  const f = Object.values(S.essayIdx || {}).flat().find((x) => x.id === fid) || {};
  modal(`<div class="row"><h2 style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(f.name || '소감문')}</h2>
      <button class="icon-btn" data-act="essayGet" data-id="${fid}" aria-label="내려받기"><span class="sym">download</span></button>
      <button class="icon-btn" data-act="closeModal" aria-label="닫기"><span class="sym">close</span></button></div>
    <p class="small muted">${f.size ? fileSize(f.size) : ''}${f.at ? ' · ' + new Date(f.at).toLocaleDateString('ko-KR') : ''}</p>
    <div id="previewBox" class="preview-box"><p class="small muted">불러오는 중…</p></div>`);
  $('#modal').classList.add('wide');
  const box = $('#previewBox');
  try {
    const { blob, meta } = await essayBlob(fid);
    const name = meta.name.toLowerCase(); const type = meta.type || '';
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(blob);
    if (type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/.test(name)) {
      box.innerHTML = `<img src="${previewUrl}" alt="${esc(meta.name)}" style="max-width:100%;display:block;margin:0 auto;border-radius:12px">`;
    } else if (type === 'application/pdf' || name.endsWith('.pdf')) {
      box.innerHTML = `<iframe src="${previewUrl}" title="${esc(meta.name)}" style="width:100%;height:70vh;border:0;border-radius:12px;background:#fff"></iframe>`;
    } else if (type.startsWith('text/') || name.endsWith('.txt')) {
      box.innerHTML = `<div class="reading">${esc(await blob.text()).replace(/\n/g, '<br>')}</div>`;
    } else if (name.endsWith('.docx')) {
      await loadLib(MAMMOTH);
      const r = await window.mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
      box.innerHTML = `<div class="reading">${r.value || '<p>내용이 비어 있어요.</p>'}</div>`;
    } else if (name.endsWith('.hwpx')) {
      await loadLib(JSZIP);
      const zip = await window.JSZip.loadAsync(await blob.arrayBuffer());
      const secs = Object.keys(zip.files).filter((k) => /^Contents\/section\d+\.xml$/i.test(k)).sort();
      let html = '';
      for (const k of secs) {
        const xml = new DOMParser().parseFromString(await zip.file(k).async('string'), 'application/xml');
        [...xml.getElementsByTagName('*')].filter((n) => n.localName === 'p').forEach((p) => {
          const t = [...p.getElementsByTagName('*')].filter((n) => n.localName === 't').map((n) => n.textContent).join('');
          html += `<p>${esc(t) || '&nbsp;'}</p>`;
        });
      }
      box.innerHTML = `<div class="reading">${html || '<p>글자를 찾지 못했어요. 내려받아 한글에서 열어 주세요.</p>'}</div><p class="small muted">한글(hwpx) 파일은 글자만 보여 드려요. 표·그림은 내려받아 확인해 주세요.</p>`;
    } else {
      box.innerHTML = `<div class="empty"><span class="sym">description</span>이 파일 형식(${esc(meta.name.split('.').pop())})은 앱 안에서 미리 볼 수 없어요.<br>내려받아 열어 주세요.</div>
        <div class="btn-row"><button class="btn btn-primary" data-act="essayGet" data-id="${fid}"><span class="sym">download</span>내려받기</button></div>`;
    }
  } catch (e) { box.innerHTML = '<p class="small muted">미리보기를 열지 못했어요. 내려받아 확인해 주세요.</p>'; reportError(e.message, 'essayView'); }
}
/* 소감문 전체 압축 내려받기 */
async function essayZip() {
  const all = Object.entries(S.essayIdx || {}).flatMap(([sid, fs]) => fs.map((f) => ({ ...f, sid })));
  if (!all.length) { toast('보관된 소감문 파일이 없어요.'); return; }
  try {
    toast(`소감문 ${all.length}개를 묶는 중…`);
    await loadLib(JSZIP);
    const zip = new window.JSZip(); const used = new Set();
    for (const f of all) {
      const who = S.course.students.find((s) => s.id === f.sid)?.name || '이름없음';
      let fname = `${who}_${f.name}`.replace(/[\\/:*?"<>|]/g, '_'); let k = 2;
      while (used.has(fname)) { fname = fname.replace(/(\.[^.]*)?$/, `_${k++}$1`); }
      used.add(fname);
      const { blob } = await essayBlob(f.id); zip.file(fname, blob);
    }
    const out = await zip.generateAsync({ type: 'blob' });
    saveBlob(out, `제자의삶_${S.course.name}_${S.course.team}_소감문.zip`.replace(/\s+/g, ''));
    toast('압축 파일을 내려받았어요.');
  } catch (e) { toast('압축하지 못했어요: ' + e.message); reportError(e.message, 'essayZip'); }
}
async function essayDel(fid, sid) {
  if (!confirm('이 파일을 지울까요? 지운 파일은 되돌릴 수 없어요.')) return;
  try {
    const meta = await getDoc(doc(db, 'courses', S.courseId, 'essays', fid));
    const n = meta.data()?.parts || 0;
    for (let i = 0; i < n; i++) await deleteDoc(doc(db, 'courses', S.courseId, 'essays', fid, 'parts', String(i)));
    await deleteDoc(doc(db, 'courses', S.courseId, 'essays', fid));
    blobCache.delete(fid); toast('지웠어요.'); loadEssayList(sid); loadEssayIndex();
  } catch (e) { toast('지우지 못했어요.'); reportError(e.message, 'essayDel'); }
}

/* ───────── ⚙ 서랍 ───────── */
function openDrawer() {
  const d = $('#drawer'); const c = S.course;
  d.innerHTML = `<div class="row" style="margin-bottom:14px"><h2 style="flex:1;font-family:var(--display);font-size:22px">설정</h2><button class="icon-btn" data-act="closeDrawer" aria-label="닫기"><span class="sym">close</span></button></div>
    <details class="box" open><summary><span class="sym">menu_book</span>기수<span class="state">${c ? esc(c.name + ' · ' + c.team) : '없음'}</span></summary><div class="inner">
      ${S.courses.map((x) => `<button class="btn ${x.id === S.courseId ? 'btn-dark' : ''}" data-act="pickCourse" data-id="${x.id}">${esc(x.name)} · ${esc(x.team)}</button>`).join('')}
      <div class="btn-row"><button class="btn btn-primary" data-act="newCourse"><span class="sym">add</span>새 기수</button><button class="btn" data-act="importJSON"><span class="sym">upload_file</span>가져오기</button>${c ? '<button class="btn" data-act="exportJSON"><span class="sym">download</span>내보내기</button>' : ''}</div>
      ${c ? '<button class="btn" data-act="editCourse"><span class="sym">edit</span>이 기수 정보 고치기</button>' : ''}</div></details>
    <details class="box"><summary><span class="sym">palette</span>보기<span class="state">${{ system: '기기 따라', light: '밝게', dark: '어둡게' }[S.prefs.theme]} · ${{ 1: '보통', 1.15: '크게', 1.3: '아주 크게' }[S.prefs.scale] || '보통'}</span></summary><div class="inner">
      <p class="small muted">화면 밝기</p><div class="row" style="gap:6px">${[['system', '기기 따라'], ['light', '밝게'], ['dark', '어둡게']].map(([v, t]) => `<button class="chip ${S.prefs.theme === v ? 'on' : ''}" data-act="theme" data-v="${v}">${t}</button>`).join('')}</div>
      <p class="small muted">글자 크기</p><div class="row" style="gap:6px">${[[1, '보통'], [1.15, '크게'], [1.3, '아주 크게']].map(([v, t]) => `<button class="chip ${S.prefs.scale == v ? 'on' : ''}" data-act="scale" data-v="${v}">${t}</button>`).join('')}</div></div></details>
    ${c ? `<details class="box"><summary><span class="sym">history</span>타임머신<span class="state">최근 15개 보관</span></summary><div class="inner" id="historyBox"><button class="btn" data-act="loadHistory">저장 기록 보기</button></div></details>` : ''}
    ${S.isAdmin ? `<details class="box"><summary><span class="sym">shield_person</span>관리자<span class="state">관제탑</span></summary><div class="inner" id="adminBox"><div class="btn-row"><button class="btn" data-act="loadErrors"><span class="sym">bug_report</span>오류 알림판 보기</button><button class="btn" data-hc-menu type="button"><span class="sym">bar_chart</span>접속 통계</button></div><p class="small muted">관리자는 모든 강사의 기수를 볼 수 있어요. 강사 추가는 기수 정보의 «강사 구글 메일»에 넣으면 돼요.</p></div></details>` : ''}
    <div class="card" style="margin-top:6px"><p class="small muted">로그인: ${esc(S.user.email)}</p><button class="btn" style="margin-top:8px" data-act="logout"><span class="sym">logout</span>로그아웃</button></div>
    <p class="small muted" style="text-align:center;margin-top:14px">제자의 삶 반 관리 v4</p>`;
  d.hidden = false; $('#drawerBg').hidden = false;
}
function closeDrawer() { $('#drawer').hidden = true; $('#drawerBg').hidden = true; }
$('#btnDrawer').onclick = openDrawer; $('#drawerBg').onclick = closeDrawer;

/* ───────── 작은 창 ───────── */
function modal(html) { $('#modal').innerHTML = html; $('#modalBg').hidden = false; }
function closeModal() { $('#modalBg').hidden = true; $('#modal').classList.remove('wide'); if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; } }
$('#modalBg').addEventListener('click', (e) => { if (e.target.id === 'modalBg') closeModal(); });

function courseForm(c = {}) {
  return `<h2>${c.name ? '기수 정보' : '새 기수 만들기'}</h2>
    <div class="grid2"><label class="field">기수 이름<input id="f_name" value="${esc(c.name || '')}" placeholder="예: 27봄"></label>
      <label class="field">반<input id="f_team" value="${esc(c.team || '')}" placeholder="예: 청년2부 형제B"></label></div>
    <label class="field">출석부 제목<input id="f_title" value="${esc(c.title || '')}" placeholder="예: 제자의삶 청년2부형제B반"></label>
    <div class="grid2"><label class="field">강사 이름<input id="f_inst" value="${esc(c.instructor || '')}"></label>
      <label class="field">개강일 (첫 수업)<input id="f_start" type="date" value="${esc(c.startDate || '')}"></label></div>
    <div class="grid2"><label class="field">수업 시각<input id="f_time" type="time" value="${esc(c.time || '20:00')}"></label>
      <label class="field">이 시각 이후 지각<input id="f_late" type="time" value="${esc(c.lateAfter || c.time || '20:00')}"></label></div>
    <div class="grid2"><label class="field">총 주차<input id="f_total" type="number" min="1" max="30" value="${esc(c.totalWeeks || 12)}"></label>
      <label class="field">수료: 결석 몇 번까지<input id="f_max" type="number" min="0" max="12" value="${esc(c.maxAbsent ?? 2)}"></label></div>
    <label class="field">강사 구글 메일 (쉼표로 여러 명)<input id="f_emails" value="${esc((c.instructorEmails || [S.user.email]).join(', '))}"></label>
    <div class="row wrap" style="justify-content:flex-end"><button class="btn" data-act="closeModal">닫기</button><button class="btn btn-primary" data-act="${c.name ? 'saveCourseInfo' : 'createCourse'}">저장</button></div>`;
}
function readCourseForm() {
  const v = (id) => $('#' + id).value.trim();
  const emails = v('f_emails').split(',').map((x) => x.trim()).filter(Boolean);
  if (!emails.includes(S.user.email)) emails.push(S.user.email);
  return { name: v('f_name'), team: v('f_team'), title: v('f_title') || `제자의삶 ${v('f_team')}반`, instructor: v('f_inst'), startDate: v('f_start'), time: v('f_time'), lateAfter: v('f_late'), totalWeeks: Number(v('f_total')) || 12, maxAbsent: Number(v('f_max')), instructorEmails: emails };
}
function studentForm(s = {}) {
  return `<h2>${s.id ? '수강생 고치기' : '수강생 추가'}</h2>
    <div class="grid2"><label class="field">이름<input id="s_name" value="${esc(s.name || '')}"></label>
      <label class="field">성별<select id="s_gender">${['형제', '자매'].map((g) => `<option ${s.gender === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label></div>
    <div class="grid2"><label class="field">셀<input id="s_cell" value="${esc(s.cell || '')}" placeholder="예: 1B19"></label>
      <label class="field">셀리더<input id="s_leader" value="${esc(s.leader || '')}"></label></div>
    <div class="grid2"><label class="field">후원자<input id="s_sponsor" value="${esc(s.sponsor || '')}"></label>
      <label class="field">연락처<input id="s_phone" type="tel" value="${esc(s.phone || '')}"></label></div>
    ${s.id ? `<label class="chip" style="align-self:flex-start"><input type="checkbox" id="s_drop" ${s.dropped ? 'checked' : ''}> 중도 포기 (출석부에서 빼기)</label>` : ''}
    <div class="row wrap" style="justify-content:flex-end">${s.id ? `<button class="btn btn-danger" data-act="delStudent" data-id="${s.id}">지우기</button>` : ''}<span style="flex:1"></span>
      <button class="btn" data-act="closeModal">닫기</button><button class="btn btn-primary" data-act="saveStudent" data-id="${s.id || ''}">저장</button></div>`;
}

/* ───────── JSON 가져오기·내보내기 ───────── */
function pickFile() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/json,.json';
  inp.onchange = async () => {
    try {
      const data = JSON.parse(await inp.files[0].text());
      if (!data.startDate || !Array.isArray(data.students)) throw new Error('형식이 맞지 않아요');
      data.instructorEmails = [...new Set([...(data.instructorEmails || []), S.user.email])];
      const id = data.id || `${data.name || 'course'}-${uid()}`.replace(/[^\w가-힣-]/g, '');
      delete data.id;
      await setDoc(doc(db, 'courses', id), data);
      S.courses.push({ id, ...data }); openCourse(id); closeDrawer(); render(); toast('자료를 가져왔어요.');
    } catch (e) { toast('가져오지 못했어요: ' + e.message); }
  };
  inp.click();
}
function exportJSON() {
  const blob = new Blob([JSON.stringify({ id: S.courseId, ...S.course }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `제자의삶_${S.course.name}_${S.course.team}.json`; a.click();
}

/* ───────── 구글 캘린더 ───────── */
let gToken = null;
function loadGIS() {
  return new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  });
}
async function getToken() {
  await loadGIS();
  return new Promise((res, rej) => {
    const tc = google.accounts.oauth2.initTokenClient({ client_id: window.GOOGLE_CLIENT_ID, scope: 'https://www.googleapis.com/auth/calendar', hint: S.user.email,
      callback: (r) => (r.error ? rej(new Error(r.error)) : res(r.access_token)) });
    tc.requestAccessToken({ prompt: gToken ? '' : 'consent' });
  });
}
async function gapi(method, path, body) {
  const r = await fetch('https://www.googleapis.com/calendar/v3' + path, { method, headers: { Authorization: 'Bearer ' + gToken, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('캘린더 응답 ' + r.status);
  return r.status === 204 ? {} : r.json();
}
async function syncCalendar() {
  try {
    toast('구글 캘린더로 보내는 중…');
    gToken = await getToken();
    const c = S.course; c.gcal = c.gcal || { ids: {} }; c.gcal.ids = c.gcal.ids || {};
    if (c.gcal.calendarId && !(await gapi('GET', `/calendars/${encodeURIComponent(c.gcal.calendarId)}`))) c.gcal.calendarId = null;
    if (!c.gcal.calendarId) {
      const cal = await gapi('POST', '/calendars', { summary: `제자의 삶 · ${c.name} ${c.team}`, timeZone: 'Asia/Seoul' });
      c.gcal.calendarId = cal.id; c.gcal.ids = {};
    }
    const cid = encodeURIComponent(c.gcal.calendarId);
    const [hh, mm] = (c.time || '20:00').split(':').map(Number);
    const items = {};
    weeks().forEach((w) => {
      const end = `${String(hh + 2).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
      items['w' + w.no] = { summary: `제자의 삶 ${w.title}`, description: snackNames(w.no) ? `간식 섬김: ${snackNames(w.no)}` : '', start: { dateTime: `${w.date}T${c.time || '20:00'}:00`, timeZone: 'Asia/Seoul' }, end: { dateTime: `${w.date}T${end}:00`, timeZone: 'Asia/Seoul' } };
    });
    (c.events || []).forEach((e) => {
      const endD = parse(e.end || e.date); endD.setDate(endD.getDate() + 1);
      items['e' + e.id] = { summary: e.title, description: e.note || '', start: { date: e.date }, end: { date: ymd(endD) } };
    });
    for (const [key, body] of Object.entries(items)) {
      const id = c.gcal.ids[key];
      const r = id ? await gapi('PUT', `/calendars/${cid}/events/${id}`, body) : null;
      if (!r) { const n = await gapi('POST', `/calendars/${cid}/events`, body); c.gcal.ids[key] = n.id; }
    }
    for (const [key, id] of Object.entries(c.gcal.ids)) if (!items[key]) { await gapi('DELETE', `/calendars/${cid}/events/${id}`).catch(() => {}); delete c.gcal.ids[key]; }
    c.gcal.syncedAt = new Date().toISOString();
    scheduleSave(); render(); toast('구글 캘린더에 반영했어요.');
  } catch (e) { toast('캘린더로 보내지 못했어요: ' + e.message); reportError(e.message, 'gcal'); }
}

/* ───────── 단추 처리 ───────── */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]'); if (!el || el.tagName === 'INPUT') return;
  const act = el.dataset.act; const id = el.dataset.id; const v = el.dataset.v;
  if (el.tagName === 'A') e.preventDefault();
  const w = S.week;
  switch (act) {
    case 'goAttend': S.tab = 'attend'; S.week = currentWeek(); render(); break;
    case 'week': S.week = Number(el.dataset.w); render(); break;
    case 'att': change((c) => { c.rec = c.rec || {}; c.rec[id] = c.rec[id] || {}; const r = c.rec[id][w] = c.rec[id][w] || {}; r.a = r.a === v ? '' : v; if (!r.h && r.a && r.a !== 'X') r.h = 'O'; }); break;
    case 'hw': change((c) => { c.rec = c.rec || {}; c.rec[id] = c.rec[id] || {}; const r = c.rec[id][w] = c.rec[id][w] || {}; r.h = r.h === v ? '' : v; }); break;
    case 'allPresent': change((c) => { c.rec = c.rec || {}; activeStudents().forEach((s) => { c.rec[s.id] = c.rec[s.id] || {}; const r = c.rec[s.id][w] = c.rec[s.id][w] || {}; if (!r.a) r.a = 'O'; if (!r.h) r.h = 'O'; }); }); break;
    case 'snack': change((c) => { c.snack = c.snack || {}; const set = new Set(c.snack[w] || []); set.has(id) ? set.delete(id) : set.add(id); c.snack[w] = [...set]; }); break;
    case 'stuFilter': S.stuFilter = v; render(); break;
    case 'addStudent': modal(studentForm()); break;
    case 'editStudent': modal(studentForm(S.course.students.find((s) => s.id === id))); break;
    case 'saveStudent': {
      const name = $('#s_name').value.trim(); if (!name) { toast('이름을 넣어 주세요.'); break; }
      const data = { name, gender: $('#s_gender').value, cell: $('#s_cell').value.trim(), leader: $('#s_leader').value.trim(), sponsor: $('#s_sponsor').value.trim(), phone: $('#s_phone').value.trim() };
      change((c) => { c.students = c.students || []; if (id) { const s = c.students.find((x) => x.id === id); Object.assign(s, data, { dropped: $('#s_drop')?.checked || false }); } else c.students.push({ id: uid(), ...data }); });
      closeModal(); break; }
    case 'delStudent': if (confirm('이 수강생과 출석 기록을 지울까요? (타임머신으로 되돌릴 수 있어요)')) { change((c) => { c.students = c.students.filter((s) => s.id !== id); delete c.rec?.[id]; }); closeModal(); } break;
    case 'pasteStudents': modal(`<h2>명단 붙여넣기</h2><p class="small muted">엑셀·넘버스에서 한 줄에 한 명씩 복사해 붙여 넣으세요.<br>순서: 이름, 성별, 셀, 연락처, 후원자, 셀리더</p>
      <label class="field">명단<textarea id="pasteBox" placeholder="홍길동	형제	1B19	010-0000-0000	후원자	셀리더"></textarea></label>
      <div class="row wrap" style="justify-content:flex-end"><button class="btn" data-act="closeModal">닫기</button><button class="btn btn-primary" data-act="doPaste">추가</button></div>`); break;
    case 'doPaste': {
      const rows = $('#pasteBox').value.split('\n').map((l) => l.split(/\t|,/).map((x) => x.trim())).filter((r) => r[0]);
      change((c) => { c.students = c.students || []; rows.forEach(([name, gender, cell, phone, sponsor, leader]) => c.students.push({ id: uid(), name, gender: gender || '형제', cell: cell || '', phone: phone || '', sponsor: sponsor || '', leader: leader || '' })); });
      closeModal(); toast(`${rows.length}명을 추가했어요.`); break; }
    case 'calPrev': S.calMonth--; if (S.calMonth < 0) S.calMonth = 0; render(); break;
    case 'calNext': S.calMonth++; render(); break;
    case 'addEvent': modal(`<h2>행사 추가</h2><label class="field">행사 이름<input id="e_title" placeholder="예: 하만수"></label>
      <div class="grid2"><label class="field">시작일<input id="e_date" type="date"></label><label class="field">마치는 날 (하루면 비움)<input id="e_end" type="date"></label></div>
      <label class="field">메모<input id="e_note" placeholder="예: 전원 참석"></label>
      <div class="row wrap" style="justify-content:flex-end"><button class="btn" data-act="closeModal">닫기</button><button class="btn btn-primary" data-act="saveEvent">저장</button></div>`); break;
    case 'saveEvent': {
      const title = $('#e_title').value.trim(); const date = $('#e_date').value; if (!title || !date) { toast('이름과 날짜를 넣어 주세요.'); break; }
      change((c) => { c.events = c.events || []; c.events.push({ id: uid(), title, date, end: $('#e_end').value || '', note: $('#e_note').value.trim() }); }); closeModal(); break; }
    case 'delEvent': change((c) => { c.events = c.events.filter((x) => x.id !== id); }); break;
    case 'addOff': modal(`<h2>쉬는 주 추가</h2><p class="small muted">수업이 없는 날을 고르면 뒤 주차가 한 주씩 밀려요.</p><label class="field">날짜<input id="o_date" type="date"></label>
      <div class="row wrap" style="justify-content:flex-end"><button class="btn" data-act="closeModal">닫기</button><button class="btn btn-primary" data-act="saveOff">저장</button></div>`); break;
    case 'saveOff': { const d = $('#o_date').value; if (!d) break; change((c) => { c.offDates = [...new Set([...(c.offDates || []), d])].sort(); }); closeModal(); break; }
    case 'delOff': change((c) => { c.offDates = (c.offDates || []).filter((x) => x !== v); }); break;
    case 'gcal': syncCalendar(); break;
    case 'rk': S.reportKind = v; render(); break;
    case 'print': doPrint(); break;
    case 'flag': change((c) => { const f = el.dataset.f; c[f] = c[f] || {}; c[f][id] = !c[f][id]; }); break;
    case 'done': change((c) => { c.done = c.done || {}; c.done[id] = !isDone(id); }); break;
    case 'essays': openEssays(id); break;
    case 'essayUpload': essayUpload(id); break;
    case 'essayGet': essayGet(id); break;
    case 'essayView': essayView(id); break;
    case 'essayZip': essayZip(); break;
    case 'essayDel': essayDel(id, v); break;
    case 'closeDrawer': closeDrawer(); break;
    case 'closeModal': closeModal(); break;
    case 'theme': S.prefs.theme = v; savePrefs(); openDrawer(); break;
    case 'scale': S.prefs.scale = Number(v); savePrefs(); openDrawer(); render(); break;
    case 'pickCourse': await saveCourse(); openCourse(id); closeDrawer(); render(); break;
    case 'newCourse': closeDrawer(); modal(courseForm()); break;
    case 'createCourse': {
      const data = readCourseForm(); if (!data.name || !data.startDate) { toast('기수 이름과 개강일을 넣어 주세요.'); break; }
      const nid = `${data.name}-${data.team}-${uid()}`.replace(/[^\w가-힣-]/g, '');
      Object.assign(data, { students: [], rec: {}, snack: {}, events: [], offDates: [], hamansu: {}, essay: {}, done: {}, ownerEmail: S.user.email, createdAt: new Date().toISOString() });
      if (S.course && confirm('지금 기수의 수강생 명단을 가져올까요?')) data.students = S.course.students.filter((s) => !s.dropped).map((s) => ({ ...s, id: uid() }));
      await setDoc(doc(db, 'courses', nid), data); S.courses.push({ id: nid, ...data }); openCourse(nid); closeModal(); render(); toast('새 기수를 만들었어요.'); break; }
    case 'editCourse': closeDrawer(); modal(courseForm(S.course)); break;
    case 'saveCourseInfo': change((c) => Object.assign(c, readCourseForm())); closeModal(); break;
    case 'importJSON': pickFile(); break;
    case 'exportJSON': exportJSON(); break;
    case 'loadHistory': {
      const snap = await getDocs(query(collection(db, 'courses', S.courseId, 'history'), orderBy('at', 'desc'), limit(15)));
      $('#historyBox').innerHTML = snap.empty ? '<p class="small muted">아직 저장 기록이 없어요.</p>' : snap.docs.map((d) => `<div class="row"><span class="small" style="flex:1">${new Date(d.data().at).toLocaleString('ko-KR')}<br><span class="muted">${esc(d.data().by || '')}</span></span><button class="btn btn-sm" data-act="restore" data-id="${d.id}">되돌리기</button></div>`).join('') + '<p class="small muted">되돌리기도 기록에 남아서 다시 되돌릴 수 있어요.</p>';
      break; }
    case 'restore': {
      if (!confirm('이 때의 상태로 되돌릴까요?')) break;
      const h = await getDoc(doc(db, 'courses', S.courseId, 'history', id));
      S.course = JSON.parse(h.data().data); await saveCourse(); closeDrawer(); render(); toast('되돌렸어요.'); break; }
    case 'loadErrors': {
      const snap = await getDocs(query(collection(db, 'errors'), orderBy('at', 'desc'), limit(30)));
      $('#adminBox').innerHTML = snap.empty ? '<p class="small muted">오류가 없어요.</p>' : snap.docs.map((d) => `<div class="small" style="border-top:1px solid var(--line);padding-top:6px"><b>${esc(d.data().message)}</b><br><span class="muted">${esc(d.data().where)} · ${new Date(d.data().at).toLocaleString('ko-KR')}</span></div>`).join('');
      break; }
    case 'logout': await saveCourse(); await signOut(auth); location.reload(); break;
  }
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.act === 'time') {
    const id = el.dataset.id; const t = el.value; const lateAfter = S.course.lateAfter || S.course.time || '20:00';
    change((c) => { c.rec = c.rec || {}; c.rec[id] = c.rec[id] || {}; const r = c.rec[id][S.week] = c.rec[id][S.week] || {}; r.t = t; if (t) r.a = t > lateAfter ? 'L' : 'O'; if (!r.h && t) r.h = 'O'; });
  }
  if (el.dataset.act === 'phone') { S.prefs.includePhone = el.checked; savePrefs(); render(); }
});
window.addEventListener('beforeunload', () => { if (S.course && JSON.stringify(S.course) !== S.lastSavedJSON) saveCourse(); });

/* ───────── PWA ───────── */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
