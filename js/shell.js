// ════════════════════════════════════════════════════════════════════
//  shell.js — โครงหน้าแอป (เมนูข้าง / แถบล่าง / กระดิ่ง) + ตัวเปลี่ยนหน้า (hash router)
//  เพิ่มหน้าใหม่: ใส่ใน ROUTES แล้วสร้างไฟล์ js/pages/<ชื่อ>.js ที่ export render(ctx)
// ════════════════════════════════════════════════════════════════════
import { api, auth, state, loadProfile, loadCategories, esc, initials, roleLabel, timeAgo, fmtDate, cfg, MOCK_MODE } from './core.js?v=10.4.40';
import { icon, sheet, toast, errorBox, skeleton, $ } from './ui.js?v=10.4.40';

const r = (p) => p || {};
const isApprover = (p) => r(p.role).isManager || r(p.role).isSenior || r(p.role).isGM;
const ROUTES = [
  // ── เบิกค่าใช้จ่าย ──
  { path: '/', page: 'home', title: 'หน้าแรก', app: 'expense', nav: 'home', icon: 'home' },
  { path: '/submit', page: 'submit', title: 'ขอเบิกค่าใช้จ่าย', app: 'expense', nav: 'submit', icon: 'plus-circle' },
  { path: '/requests', page: 'requests', title: 'คำขอของฉัน', app: 'expense', nav: 'requests', icon: 'receipt' },
  { path: '/preapprovals', page: 'preapprovals', title: 'ขออนุมัติงบล่วงหน้า', app: 'expense', nav: 'preapprovals', icon: 'shield' },
  { path: '/preapprovals/new', page: 'preapprove-new', title: 'ขออนุมัติงบ', app: 'expense', nav: 'preapprovals', back: '/preapprovals' },
  { path: '/preapprovals/:id/finalize', page: 'finalize', title: 'ส่งบิลจริง', app: 'expense', nav: 'preapprovals', back: '/preapprovals' },
  { path: '/approvals', page: 'approvals', title: 'รออนุมัติ', app: 'expense', nav: 'approvals', icon: 'inbox', show: (p, b) => isApprover(p) || b.approvals > 0 },
  { path: '/export/:id', page: 'export', title: 'ตรวจคำขอเบิกรายเดือน', app: 'expense', nav: 'approvals', back: '/approvals' },
  { path: '/team', page: 'team', title: 'ทีมของฉัน', app: 'expense', nav: 'team', icon: 'users', show: (p) => isApprover(p) },
  { path: '/all', page: 'all', title: 'คำขอทั้งบริษัท', app: 'expense', nav: 'all', icon: 'layers', show: (p) => r(p.role).canViewAll || r(p.role).isViewer || r(p.role).isAccountant },
  { path: '/summary', page: 'summary', title: 'สรุป & Excel', app: 'expense', nav: 'summary', icon: 'chart' },
  { path: '/insights', page: 'insights', title: 'แดชบอร์ดลูกค้า', app: 'expense', nav: 'insights', icon: 'trending' },
  { path: '/accounting', page: 'accounting', title: 'บัญชี · โอนเงิน', app: 'expense', nav: 'accounting', icon: 'banknote', show: (p) => r(p.role).isAccountant || r(p.role).isGM || r(p.role).isViewer },
  { path: '/acct-entry', page: 'acct-entry', title: 'กรอกแทน (บัญชี)', app: 'expense', nav: 'acct-entry', icon: 'edit', show: (p) => r(p.role).isAccountant },
  { path: '/ceo', page: 'ceo', title: 'อนุมัติสรุปรายเดือน', app: 'expense', nav: 'ceo', icon: 'crown', show: (p) => r(p.role).isCEO },
  { path: '/set-password', page: 'set-password', title: 'ตั้งรหัสผ่านใหม่', app: 'expense', nav: 'profile' },
  { path: '/profile', page: 'profile', title: 'ขอเบิกรายเดือน & โปรไฟล์', app: 'expense', nav: 'profile', icon: 'user' },
  { path: '/admin', page: 'admin', title: 'ผู้ดูแลระบบ', app: 'expense', nav: 'admin', icon: 'key', show: (p) => !!p.isAdmin },
  // ── เงินสดย่อย ──
  { path: '/petty', page: 'petty-home', title: 'เงินสดย่อย', app: 'petty', nav: 'p-home', icon: 'home' },
  { path: '/petty/request', page: 'pv-new', title: 'ขอเบิก (ใบสำคัญจ่าย)', app: 'petty', nav: 'p-request', icon: 'plus-circle' },
  { path: '/pv', page: 'pv-list', title: 'ใบสำคัญจ่าย', app: 'petty', nav: 'p-pv', icon: 'receipt' },
  { path: '/pv/adv', page: 'pv-adv', title: 'เคลียร์ advance', app: 'petty', nav: 'p-adv', icon: 'coins' },
  { path: '/pv/view', page: 'pv-view', title: 'ใบสำคัญจ่าย', app: 'petty', nav: 'p-pv', back: '/pv' },
  { path: '/pv/new', page: 'pv-new', title: 'แก้ไขใบสำคัญจ่าย', app: 'petty', nav: 'p-pv', back: '/pv' },
  { path: '/pv/clear', page: 'pv-clear', title: 'เคลียร์ advance', app: 'petty', nav: 'p-adv', back: '/pv/adv' },
  { path: '/pv/dashboard', page: 'pv-dash', title: 'Dashboard ใบสำคัญจ่าย', app: 'petty', nav: 'p-dash', icon: 'chart',
    show: (p) => r(p.role).isAccountant || r(p.role).isGM || r(p.role).isCEO || r(p.role).canViewAll || r(p.role).isViewer },
  { path: '/pv/report', page: 'pv-report', title: 'รายการที่จ่ายแล้ว', app: 'petty', nav: 'p-pv', back: '/pv' },
  { path: '/petty/list', page: 'petty-list', title: 'สมุดเงินสดย่อย', app: 'petty', nav: 'p-list', icon: 'list' },
  { path: '/petty/approve', page: 'petty-approve', title: 'เติมเงิน / รายการแบบเดิม', app: 'petty', nav: 'p-approve', icon: 'inbox',
    show: (p, b) => p.isPettyHolder || r(p.role).isGM || r(p.role).isAccountant || b.petty > 0 },
  { path: '/petty/fund', page: 'petty-fund', title: 'กล่องเงินสด', app: 'petty', nav: 'p-fund', icon: 'wallet',
    show: (p) => p.isPettyHolder || r(p.role).isAccountant || r(p.role).isGM || r(p.role).canViewAll },
  { path: '/petty/msbc', page: 'petty-msbc', title: 'ตาราง MSBC', app: 'petty', nav: 'p-msbc', icon: 'sheet', show: (p) => r(p.role).isAccountant || r(p.role).isGM || p.isPettyHolder || r(p.role).canViewAll },
  { path: '/petty/profile', page: 'profile', title: 'โปรไฟล์', app: 'petty', nav: 'p-profile', icon: 'user' },
];
// ลิงก์จากระบบเดิม (*.html) → หน้าใหม่
const LEGACY = { 'index.html': '/', 'submit.html': '/submit', 'status.html': '/requests', 'inbox.html': '/approvals', 'manager-inbox.html': '/approvals',
  'senior-inbox.html': '/approvals', 'pre-approve.html': '/preapprovals/new', 'pre-approves.html': '/preapprovals', 'finalize-claim.html': '/preapprovals',
  'profile.html': '/profile', 'my-team.html': '/team', 'all-requests.html': '/all', 'summary.html': '/summary', 'accounting.html': '/accounting',
  'ceo-approve.html': '/ceo', 'pc-home.html': '/petty', 'pc-request.html': '/petty/request', 'pc-list.html': '/petty/list', 'pc-approve.html': '/petty/approve',
  'pc-fund.html': '/petty/fund', 'pc-msbc.html': '/petty/msbc', 'reset-password.html': '/login' };

const badges = { approvals: 0, petty: 0, pv: 0, notif: 0 };
let current = null, renderSeq = 0, stopRealtime = null;

function parseHash() {
  let h = location.hash.replace(/^#/, '') || '/';
  if (!h.startsWith('/')) h = '/' + h;
  const [path, qs] = h.split('?');
  return { path: path.replace(/\/+$/, '') || '/', query: Object.fromEntries(new URLSearchParams(qs || '')) };
}
function match(path) {
  for (const rt of ROUTES) {
    const keys = [];
    const re = new RegExp('^' + rt.path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
    const m = path.match(re);
    if (m) {
      const dec = (x) => { try { return decodeURIComponent(x); } catch { return null; } };
      const params = Object.fromEntries(keys.map((k, i) => [k, dec(m[i + 1])]));
      if (Object.values(params).some((v) => v == null)) return null;
      return { rt, params };
    }
  }
  return null;
}
export function go(path) { if (location.hash !== '#' + path) location.hash = '#' + path; else route(); }

// ─────────────── เริ่มแอป ───────────────
export async function start() {
  // ลิงก์เก่า เช่น .../status.html หรือ ?page=export-review.html&id=..
  const legacy = new URLSearchParams(location.search).get('legacy');
  if (legacy) {
    const id = new URLSearchParams(location.search).get('id');
    const to = legacy === 'export-review.html' && id ? '/export/' + encodeURIComponent(id)
      : legacy === 'finalize-claim.html' && id ? '/preapprovals/' + encodeURIComponent(id) + '/finalize'
      : (LEGACY[legacy] || '/');
    history.replaceState(null, '', location.pathname + '#' + to);
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('online', () => $('.offline-banner')?.remove());
  window.addEventListener('offline', () => { if (!$('.offline-banner')) document.body.insertAdjacentHTML('beforeend', '<div class="offline-banner">ออฟไลน์ — ตรวจอินเทอร์เน็ต</div>'); });
  await route();
}

async function route() {
  const seq = ++renderSeq;
  // ปิดหน้าต่าง/รูปที่เปิดค้างจากหน้าก่อน
  document.querySelectorAll('.backdrop, .lightbox').forEach((x) => x.remove());
  document.body.style.overflow = '';
  closeBell();
  const { path, query } = parseHash();
  const app = document.getElementById('app');
  if (!auth.user) {
    closeBell();
    const m = await import('./pages/login.js?v=10.4.40');
    if (seq !== renderSeq) return;
    document.title = 'เข้าสู่ระบบ · EXION Expense';
    return m.render({ el: app, query, go, onLoggedIn: () => { const back = sessionStorage.getItem('exion_after_login'); sessionStorage.removeItem('exion_after_login'); go(back && back !== '/login' ? back : '/'); } });
  }
  if (path === '/login') return go('/');
  const hit = match(path);
  if (!hit) return go('/');
  let profile;
  try { profile = await loadProfile(); loadCategories().catch(() => {}); }
  catch (e) {
    if (seq !== renderSeq) return;
    // session ใช้ไม่ได้ (บัญชีไม่ผูก / ฐานข้อมูลไม่รับ session นี้) → กลับหน้าเข้าสู่ระบบ ไม่ค้างที่หน้าข้อผิดพลาด
    if (/ไม่พบพนักงาน|ไม่ได้เปิดใช้งาน|ผูก|กรุณาเข้าสู่ระบบ/.test(e.message)) { await auth.logout(); toast(e.message, 'bad'); return go('/login'); }
    app.innerHTML = `<div class="main">${''}</div>`; errorBox(app.firstChild, e, () => route()); return;
  }
  const { rt, params } = hit;
  if (rt.show && !rt.show(profile, badges) && !rt.path.includes(':')) {
    // ไม่มีสิทธิ์หน้านี้ → กลับหน้าแรกของแอป
    // หน้า Dashboard ใบสำคัญจ่าย: ผู้บริหารสายงานเข้าจากปุ่มในหน้ารายการได้ (ฐานข้อมูลตรวจสิทธิ์เอง)
    if (!(rt.nav === 'approvals' || rt.nav === 'p-approve' || rt.nav === 'p-dash')) return go(rt.app === 'petty' ? '/petty' : '/');
  }
  state.app = rt.app;
  try { localStorage.setItem('exion_app', rt.app); } catch {}
  renderShell(app, rt, profile);
  const main = document.getElementById('main');
  main.innerHTML = skeleton(4);
  document.title = `${rt.title} · EXION`;
  setTitle(rt.title);
  window.scrollTo(0, 0);
  if (typeof current?.cleanup === 'function') { try { current.cleanup(); } catch {} }
  current = null;
  try {
    // มีเวอร์ชันใหม่ขึ้นเว็บระหว่างเปิดแอปค้าง → โหลดใหม่ทั้งหน้าก่อน (กันไฟล์ใหม่-เก่าปนกัน) · ร่างที่กรอกค้างถูกบันทึกตอน cleanup แล้ว
    if (await newerVersion()) { reloadOnce('v'); return; }
    const mod = await import(`./pages/${rt.page}.js?v=${APP_V}`);
    if (seq !== renderSeq) return;
    main.innerHTML = '';
    const ctx = { el: main, params, query, profile, go, setTitle, refreshBadges, alive: () => seq === renderSeq, app: rt.app };
    const cleanup = await mod.render(ctx);
    if (seq === renderSeq) { current = { cleanup }; watchDates(main); readForPage(); }
  } catch (e) {
    console.error(e);
    // โหลดไฟล์หน้าไม่ได้ / ไฟล์ไม่เข้ากัน (เพิ่งอัปเวอร์ชัน) → โหลดใหม่ทั้งหน้า 1 ครั้งอัตโนมัติ
    if (/does not provide an export|dynamically imported module|Importing a module script failed|error loading dynamically/i.test(String(e?.message)) && reloadOnce('e')) return;
    if (seq === renderSeq) errorBox(main, e, () => route());
  }
}

// ─────────────── เวอร์ชันแอป ───────────────
// เปลี่ยนพร้อม sw.js / index.html ทุกครั้งที่อัปเว็บ (ใช้ต่อท้ายไฟล์ทุกไฟล์ที่ import → ได้ไฟล์ชุดเดียวกันเสมอ)
const APP_V = '10.4.40';
let verAt = 0, verNew = false;
async function newerVersion() {
  if (verNew) return true;
  if (Date.now() - verAt < 60000) return false;       // เช็กไม่เกินนาทีละครั้ง
  verAt = Date.now();
  try {
    const t = await (await fetch('sw.js?vc=' + Date.now(), { cache: 'no-store' })).text();
    const m = /exion-v([\d.]+)/.exec(t);
    verNew = !!m && m[1] !== APP_V;
  } catch { /* ออฟไลน์ → ใช้ต่อ */ }
  return verNew;
}
/** โหลดใหม่ได้ครั้งเดียวต่อเหตุ (กันวนถ้าเครื่องยังได้ไฟล์เก่าจากแคช) · คืน true ถ้าโหลดใหม่ */
function reloadOnce(why) {
  const k = 'exion_reload_' + why + '_' + APP_V;
  try { if (sessionStorage.getItem(k)) return false; sessionStorage.setItem(k, '1'); } catch { return false; }
  location.reload();
  return true;
}

function setTitle(t) { const el = document.getElementById('top-title'); if (el) el.textContent = t; }

// ─────────────── โครงหน้า ───────────────
let shellKey = '';
function navItems(app, profile) {
  return ROUTES.filter((x) => x.app === app && x.icon && (!x.show || x.show(profile, badges)));
}
function renderShell(root, rt, profile) {
  const key = rt.app + '|' + profile.email + '|' + JSON.stringify(badges) + '|' + navItems(rt.app, profile).map((x) => x.nav).join(',');
  if (shellKey !== key || !document.getElementById('main')) {
    shellKey = key;
    const items = navItems(rt.app, profile);
    const cnt = (x) => (x.nav === 'approvals' ? badges.approvals : x.nav === 'p-approve' ? badges.petty : x.nav === 'p-pv' ? badges.pv : 0);
    const side = items.map((x) => `<a class="side-link" data-nav="${x.nav}" href="#${x.path}">${icon(x.icon)}<span>${esc(x.title)}</span>${cnt(x) ? `<span class="cnt">${cnt(x)}</span>` : ''}</a>`).join('');
    const company = esc(profile.company || cfg.COMPANY_NAME || 'Exion Thailand');
    root.innerHTML = `
    <div class="app">
      <aside class="sidebar">
        <div class="side-brand"><div class="logo-mark is-img"><img src="brand/mark.png" alt="EXION"></div><div><div class="t1">EXION Expense</div><div class="t2">${company}</div></div></div>
        ${profile.pettyEnabled !== false ? `<div class="app-switch"><a href="#/" class="${rt.app === 'expense' ? 'on' : ''}">เบิกค่าใช้จ่าย</a><a href="#/petty" class="${rt.app === 'petty' ? 'on' : ''}">เงินสดย่อย</a></div>` : ''}
        <div class="side-section">เมนู</div>
        ${side}
        <div class="side-foot">
          <button class="user-chip" data-usermenu><span class="avatar sm brand">${esc(initials(profile.name))}</span>
            <span class="grow"><span class="bold ellipsis" style="display:block">${esc(profile.name)}</span><span class="text-xs muted">${esc(roleLabel(profile.role))}</span></span>${icon('more')}</button>
        </div>
      </aside>
      <div class="content">
        <header class="topbar">
          <button class="btn-icon back hide-desktop ${rt.back ? '' : 'hidden'}" data-back aria-label="ย้อนกลับ">${icon('chevron-left')}</button>
          <div class="brand-mini hide-desktop ${rt.back ? 'hidden' : ''}"><div class="logo-mark is-img" style="width:32px;height:32px"><img src="brand/mark.png" alt="EXION"></div></div>
          <div class="title" id="top-title"></div>
          <button class="btn-icon" data-bell aria-label="การแจ้งเตือน">${icon('bell')}<span class="bell-dot ${badges.notif ? '' : 'hidden'}" id="bell-dot">${badges.notif > 99 ? '99+' : badges.notif}</span></button>
          <button class="btn-icon hide-desktop" data-usermenu aria-label="บัญชี"><span class="avatar sm brand">${esc(initials(profile.name))}</span></button>
        </header>
        <main class="main" id="main"></main>
      </div>
      ${bottomNav(rt, profile)}
    </div>`;
    root.querySelector('[data-bell]').onclick = (e) => { e.stopPropagation(); toggleBell(); };
    root.querySelectorAll('[data-usermenu]').forEach((b) => (b.onclick = () => userMenu(profile)));
    root.querySelector('[data-back]').onclick = () => (history.length > 1 ? history.back() : go(rt.back || '/'));
    root.querySelector('[data-more]')?.addEventListener('click', () => moreMenu(rt, profile));
    startBackground(profile);
  }
  // ไฮไลต์เมนูปัจจุบัน + ปุ่มย้อนกลับ
  root.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === rt.nav));
  root.querySelector('[data-back]').classList.toggle('hidden', !rt.back);
  root.querySelector('.brand-mini').classList.toggle('hidden', !!rt.back);
  root.querySelector('[data-back]').onclick = () => (history.length > 1 ? history.back() : go(rt.back || '/'));
}
function bottomNav(rt, profile) {
  const a = (nav, href, ic, label, badge = 0) => `<a href="#${href}" data-nav="${nav}">${icon(ic)}<span>${label}</span>${badge ? `<span class="nav-badge">${badge > 99 ? '99+' : badge}</span>` : ''}</a>`;
  const fab = (href, nav) => `<a href="#${href}" class="fab" data-nav="${nav}"><span class="fab-btn">${icon('plus')}</span></a>`;
  const more = `<button data-more>${icon('grid')}<span>เมนู</span></button>`;
  if (rt.app === 'petty') {
    const showApprove = ROUTES.find((x) => x.nav === 'p-approve').show(profile, badges);
    return `<nav class="bottom-nav">${a('p-home', '/petty', 'home', 'หน้าแรก')}${a('p-pv', '/pv', 'receipt', 'ใบเบิก', badges.pv)}${fab('/petty/request', 'p-request')}
      ${showApprove ? a('p-approve', '/petty/approve', 'inbox', 'รออนุมัติ', badges.petty) : a('p-profile', '/petty/profile', 'user', 'โปรไฟล์')}${more}</nav>`;
  }
  const appr = isApprover(profile) || badges.approvals > 0;
  return `<nav class="bottom-nav">${a('home', '/', 'home', 'หน้าแรก')}${a('requests', '/requests', 'receipt', 'คำขอ')}${fab('/submit', 'submit')}
    ${appr ? a('approvals', '/approvals', 'inbox', 'อนุมัติ', badges.approvals) : a('profile', '/profile', 'calendar', 'เบิกรายเดือน')}${more}</nav>`;
}
function moreMenu(rt, profile) {
  const items = navItems(rt.app, profile);
  const s = sheet({
    title: 'เมนูทั้งหมด',
    body: `${profile.pettyEnabled !== false ? `<div class="app-switch mb-16"><a href="#/" class="${rt.app === 'expense' ? 'on' : ''}">เบิกค่าใช้จ่าย</a><a href="#/petty" class="${rt.app === 'petty' ? 'on' : ''}">เงินสดย่อย</a></div>` : ''}
      <div class="tiles">${items.map((x) => `<a class="tile" href="#${x.path}"><span class="row-icon ${x.nav === rt.nav ? 'c-red' : ''}">${icon(x.icon)}</span><span>${esc(x.title)}</span></a>`).join('')}</div>
      <div class="divider"></div>
      <button class="btn btn-secondary btn-block" data-logout>${icon('logout')} ออกจากระบบ</button>`,
  });
  s.el.addEventListener('click', (e) => { if (e.target.closest('a')) s.close(); });
  s.el.querySelector('[data-logout]').onclick = async () => { s.close(); await logout(); };
}
function userMenu(profile) {
  const s = sheet({
    title: 'บัญชีของฉัน',
    body: `<div class="flex gap-12 mb-16"><span class="avatar lg brand">${esc(initials(profile.name))}</span><div class="grow">
        <div class="bold text-lg">${esc(profile.fullName || profile.name)}</div><div class="muted text-sm">${esc(profile.email)}</div>
        <div class="flex wrap mt-4"><span class="badge b-brand plain">${esc(roleLabel(profile.role))}</span>${profile.department ? `<span class="badge plain">${esc(profile.department)}</span>` : ''}</div></div></div>
      <div class="list card">
        <a class="row" href="#${state.app === 'petty' ? '/petty/profile' : '/profile'}">${icon('user')}<span class="grow">โปรไฟล์ · ลายเซ็น · ขอเบิกรายเดือน</span>${icon('chevron-right')}</a>
        <a class="row" href="#${state.app === 'petty' ? '/' : '/petty'}">${icon(state.app === 'petty' ? 'receipt' : 'wallet')}<span class="grow">สลับไป${state.app === 'petty' ? 'เบิกค่าใช้จ่าย' : 'เงินสดย่อย'}</span>${icon('chevron-right')}</a>
        <button class="row click" data-logout>${icon('logout')}<span class="grow">ออกจากระบบ</span></button>
      </div>${MOCK_MODE ? '<p class="hint mt-12">โหมดทดสอบ (ข้อมูลจำลอง)</p>' : ''}`,
  });
  s.el.addEventListener('click', (e) => { if (e.target.closest('a')) s.close(); });
  s.el.querySelector('[data-logout]').onclick = async () => { s.close(); await logout(); };
}
async function logout() {
  stopRealtime?.(); stopRealtime = null; clearInterval(pollT); shellKey = '';
  await auth.logout();
  go('/login');
  location.reload();   // ล้างข้อมูลค้างในหน่วยความจำ (กระดิ่ง / ลิงก์ไฟล์) ก่อนคนถัดไปล็อกอิน
}

// ─────────────── ตัวเลขบนเมนู + แจ้งเตือน ───────────────
let pollT = null, bgFor = '';
function startBackground(profile) {
  if (bgFor === profile.email) return;
  bgFor = profile.email;
  refreshBadges().then(readForPage);
  clearInterval(pollT);
  pollT = setInterval(() => { if (!document.hidden) refreshBadges(); }, MOCK_MODE ? 60e3 : 120e3);
  stopRealtime?.();
  stopRealtime = api.onNotification((n) => {
    toast(n.title || 'มีการแจ้งเตือนใหม่', 'info');
    refreshBadges();
    newItemsBar(n);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshBadges(); });
}
// แถบ "มีอัปเดตใหม่ · แตะเพื่อโหลด" — ไม่วาดรายการใหม่เอง (กันแถวเลื่อนตอนกำลังกดอนุมัติ) · ไม่โผล่ในหน้าฟอร์ม
const FORM_PAGES = ['submit', 'preapprove-new', 'finalize', 'set-password', 'petty-request', 'pv-new', 'pv-clear'];
function newItemsBar(n) {
  const cur = match(parseHash().path), main = document.getElementById('main');
  if (!cur || !main || FORM_PAGES.includes(cur.rt.page)) return;
  const seg = (p) => String(p || '').replace(/^#/, '').split(/[?/]/).filter(Boolean)[0] || '';
  const here = seg(parseHash().path), there = seg(n.link);
  const related = here === '' || here === there || (here === 'approvals' && there === 'export') || (here === 'profile' && there === 'export');
  if (!related) return;
  let bar = document.getElementById('new-bar');
  if (!bar) {
    bar = document.createElement('button'); bar.type = 'button'; bar.id = 'new-bar'; bar.className = 'new-bar';
    bar.onclick = () => { bar.remove(); route(); };
    main.prepend(bar);
  }
  bar.dataset.n = String((Number(bar.dataset.n) || 0) + 1);
  bar.innerHTML = `${icon('refresh', 'sm')} มีอัปเดตใหม่ ${bar.dataset.n} รายการ · แตะเพื่อโหลด`;
}

// ─────────────── วันที่ พ.ศ. ใต้ช่องเลือกวันที่ (บางเครื่องแสดงเป็น ค.ศ.) ───────────────
const WD = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
function dateHint(inp) {
  if (!inp.closest('.field')) return;           // เฉพาะช่องในฟอร์ม (ไม่ใช่ตัวกรองบนแถบเครื่องมือ)
  let h = inp.nextElementSibling;
  if (!h || !h.classList.contains('date-th')) { h = document.createElement('div'); h.className = 'date-th'; inp.after(h); }
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(inp.value);
  h.textContent = ok ? `${WD[new Date(inp.value + 'T00:00:00').getDay()]} ${fmtDate(inp.value, { full: true })}` : '';
}
let dateObs = null;
function watchDates(main) {
  main.querySelectorAll('input[type="date"]').forEach(dateHint);
  dateObs?.disconnect();
  dateObs = new MutationObserver(() => main.querySelectorAll('input[type="date"]').forEach((i) => { if (!i.nextElementSibling?.classList.contains('date-th')) dateHint(i); }));
  dateObs.observe(main, { childList: true, subtree: true });
}
['input', 'change'].forEach((ev) => document.addEventListener(ev, (e) => { if (e.target.matches?.('input[type="date"]')) dateHint(e.target); }));
// ปุ่มที่ตั้งค่าวันที่ด้วยโค้ด (เช่น "ใช้ค่าแนะนำ") → อัปเดตข้อความหลังคลิก
document.addEventListener('click', () => requestAnimationFrame(() => document.querySelectorAll('#main .field input[type="date"]').forEach(dateHint)));

export async function refreshBadges() {
  const p = state.profile; if (!p) return;
  const before = JSON.stringify(badges);
  const jobs = [api.rpc('get_notifications', {}, { quiet: true }).then((n) => { badges.notif = (n.items || []).filter((x) => x.unread).length; notifCache = n; })];
  if (isApprover(p) || p.role?.isGM) {
    jobs.push(Promise.all([api.rpc('get_pending_approvals', {}, { quiet: true }), api.rpc('get_export_approval_inbox', {}, { quiet: true }).catch(() => [])])
      .then(([a, b]) => { badges.approvals = (a?.length || 0) + (b?.filter?.((x) => x.can_approve !== false).length || 0); }));
  }
  if (p.pettyEnabled !== false && (p.isPettyHolder || p.role?.isGM || p.role?.isAccountant || p.role?.isManager)) {
    jobs.push(api.rpc('get_petty_inbox', {}, { quiet: true }).then((x) => { badges.petty = (x?.toApprove?.length || 0) + (x?.toPay?.length || 0); }).catch(() => {}));
  }
  if (p.pettyEnabled !== false) jobs.push(api.rpc('get_pv_todo_count', {}, { quiet: true }).then((n) => { badges.pv = Number(n) || 0; }).catch(() => {}));
  await Promise.allSettled(jobs);
  setBellDot();
  if (JSON.stringify(badges) !== before) {
    const cur = match(parseHash().path);
    if (cur && document.getElementById('main')) {   // อัปเดตตัวเลขบนเมนูโดยไม่วาดหน้าใหม่
      document.querySelectorAll('[data-nav="approvals"],[data-nav="p-approve"],[data-nav="p-pv"]').forEach((a) => {
        const n = a.dataset.nav === 'approvals' ? badges.approvals : a.dataset.nav === 'p-pv' ? badges.pv : badges.petty;
        let b = a.querySelector('.cnt, .nav-badge');
        if (!n) { b?.remove(); return; }
        if (!b) { b = document.createElement('span'); b.className = a.classList.contains('side-link') ? 'cnt' : 'nav-badge'; a.appendChild(b); }
        b.textContent = n > 99 ? '99+' : n;
      });
    }
  }
}
let notifCache = null, bellEl = null;
function setBellDot() {
  const dot = document.getElementById('bell-dot');
  if (dot) { dot.textContent = badges.notif > 99 ? '99+' : badges.notif; dot.classList.toggle('hidden', !badges.notif); }
}
// เปิดหน้าที่แจ้งเตือนชี้ไป (จากหน้ารายการ / ลิงก์ LINE / กระดิ่ง) = อ่านรายการนั้นแล้ว
function readForPage() {
  let h = location.hash; try { h = decodeURIComponent(h); } catch {}
  const hit = (notifCache?.items || []).filter((x) => x.unread && x.link && x.link === h);
  if (!hit.length) return;
  hit.forEach((x) => { x.unread = false; });
  badges.notif = Math.max(0, badges.notif - hit.length); setBellDot();
  Promise.all(hit.map((x) => api.rpc('mark_notifications_read', { p_id: x.id }, { quiet: true }))).catch(() => {});
}
function closeBell() { bellEl?.remove(); bellEl = null; document.removeEventListener('click', outside); }
const outside = (e) => { if (bellEl && !bellEl.contains(e.target)) closeBell(); };
async function toggleBell() {
  if (bellEl) return closeBell();
  bellEl = document.createElement('div');
  bellEl.className = 'notif-panel';
  bellEl.innerHTML = `<div class="np-head"><b>การแจ้งเตือน</b><button class="btn btn-ghost btn-sm" data-readall>อ่านทั้งหมด</button></div><div class="np-list"><div class="empty"><span class="spin"></span></div></div>
    <div class="np-foot">ปัดรายการไปด้านข้าง หรือกด ${icon('x', 'sm')} เพื่อเอาออกจากรายการ</div>`;
  document.body.appendChild(bellEl);
  setTimeout(() => document.addEventListener('click', outside), 0);
  const list = bellEl.querySelector('.np-list');
  const emptyHtml = `<div class="empty">${icon('bell')}<p class="mt-8">ยังไม่มีการแจ้งเตือน</p></div>`;
  const paint = (n) => {
    const items = n.items || [];
    list.innerHTML = items.length ? items.map((x) => `<div class="np-item ${x.unread ? 'unread' : ''}" data-id="${esc(x.id)}" data-link="${esc(x.link || '')}">
      <span class="dot"></span><div class="grow"><div class="t">${esc(x.title)}</div>${x.body ? `<div class="b">${esc(x.body)}</div>` : ''}<div class="w">${esc(timeAgo(x.created_at))}</div></div>
      <button type="button" class="np-x" data-hide aria-label="เอาออกจากรายการ">${icon('x', 'sm')}</button></div>`).join('')
      : emptyHtml;
  };
  // ปัดทิ้ง / กด ✕: เอาออกจากรายการของตัวเอง (นับว่าอ่านแล้ว) · พลาด = โหลดรายการกลับมา
  const hideItem = (it) => {
    const id = it.dataset.id, x = notifCache?.items?.find((i) => i.id === id);
    if (notifCache?.items) notifCache.items = notifCache.items.filter((i) => i.id !== id);
    if (x?.unread) { badges.notif = Math.max(0, badges.notif - 1); setBellDot(); }
    it.style.height = it.offsetHeight + 'px';
    requestAnimationFrame(() => it.classList.add('gone'));
    setTimeout(() => { it.remove(); if (bellEl && !list.querySelector('.np-item')) list.innerHTML = emptyHtml; }, 200);
    api.rpc('hide_notification', { p_id: id }, { quiet: true }).catch(() => { toast('เอาออกไม่สำเร็จ ลองใหม่อีกครั้ง', 'bad'); refreshBadges().then(() => { if (bellEl && notifCache) paint(notifCache); }); });
  };
  if (notifCache) paint(notifCache);
  try { notifCache = await api.rpc('get_notifications', {}, { quiet: true }); if (bellEl) paint(notifCache); } catch (e) { list.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  // ปัดด้วยนิ้ว (จอสัมผัส) — เมาส์ใช้ปุ่ม ✕
  let sw = null, swipedAt = 0;
  list.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    const it = e.target.closest('.np-item'); if (!it || e.target.closest('[data-hide]')) return;
    sw = { it, x: e.clientX, y: e.clientY, dx: 0, on: false };
  });
  list.addEventListener('pointermove', (e) => {
    if (!sw) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (!sw.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { sw = null; return; }   // เลื่อนขึ้นลง = ไม่ใช่ปัด
      if (Math.abs(dx) < 10) return;
      sw.on = true; sw.it.classList.add('swiping');
    }
    sw.dx = dx; sw.it.style.transform = `translateX(${dx}px)`; sw.it.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / 260));
  });
  const swipeEnd = () => {
    if (!sw) return;
    const { it, dx, on: moved } = sw; sw = null;
    if (!moved) return;
    swipedAt = Date.now(); it.classList.remove('swiping');
    if (Math.abs(dx) > 90) { it.style.transform = `translateX(${dx > 0 ? 110 : -110}%)`; it.style.opacity = '0'; hideItem(it); }
    else { it.style.transform = ''; it.style.opacity = ''; }
  };
  list.addEventListener('pointerup', swipeEnd); list.addEventListener('pointercancel', swipeEnd);
  bellEl?.addEventListener('click', async (e) => {
    if (e.target.closest('[data-readall]')) {
      await api.rpc('mark_notifications_read', {}).catch(() => {});
      badges.notif = 0; setBellDot(); notifCache?.items?.forEach((x) => (x.unread = false)); paint(notifCache || {}); refreshBadges(); return;
    }
    if (Date.now() - swipedAt < 400) return;            // เพิ่งปัด → ไม่นับเป็นการกดเปิด
    const it = e.target.closest('.np-item'); if (!it) return;
    if (e.target.closest('[data-hide]')) { hideItem(it); return; }
    const x = notifCache?.items?.find((i) => i.id === it.dataset.id);
    if (x?.unread) { x.unread = false; badges.notif = Math.max(0, badges.notif - 1); setBellDot(); }
    api.rpc('mark_notifications_read', { p_id: it.dataset.id }).then(refreshBadges).catch(() => {});
    closeBell();
    const link = it.dataset.link;
    if (link && link.startsWith('#/')) location.hash = link;
  });
}
