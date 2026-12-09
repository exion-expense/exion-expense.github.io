// กรอกแทน (บัญชี) — บัญชีกรอกบิลค่าใช้จ่ายแทนพนักงาน 1 คน ในตารางหน้าตาเหมือนใบเบิกรายเดือน (EXPENSE CLAIM FORM)
// · เลือกหมวดทางขวานอกตาราง · แนบใบเสร็จทางขวา (ไม่บังคับ) · วางข้อมูลจาก Excel ได้หลายบรรทัด
// · บิลเป็นของพนักงานคนนั้น เข้าสายอนุมัติของเขาตามปกติ (RPC acct_submit_for · migration 0095)
// · 0097: คนในตั้งค่า ACCT_ENTRY_MONTHLY_EMAIL (พี่โบ้) → ตารางยอดรวมรายเดือนแบบฟอร์ม "Monthly Expenses" · อนุมัติทันที (บัญชีตรวจเอง)
import { api, state, money, esc, catName, loadCategories, todayYMD } from '../core.js?v=10.4.41';
import { icon, toast, toastError, confirmBox, busy, receiptPicker, sheet, $, $$ } from '../ui.js?v=10.4.41';
import { loadVisitRules, VISIT } from './submit.js?v=10.4.41';

const START_ROWS = 17, MAX_ROWS = 60;
const ALLOW = { CAR: 'car', MOBILE: 'mob', OVERSEAS: 'mob', APT: 'apt' };   // ค่าเหมาจ่าย → ท้ายฟอร์ม
// คอลัมน์เงินในฟอร์ม (ตรงกับไฟล์ Excel ใบเบิกรายเดือน)
const MONEY = [
  { k: 'fuel', label: 'Fuel', pick: ['FUEL'] },
  { k: 'exp', label: 'Express Way', pick: ['EXPRESS', 'TOLL'] },
  { k: 'ent', label: 'Entertain', pick: [] },
  { k: 'hotel', label: 'Hotel', pick: ['HOTEL'] },
  { k: 'park', label: 'Parking', pick: ['PARK'] },
  { k: 'other', label: 'Other', pick: ['OTHER'] },
];
/** หมวด → คอลัมน์เงินในฟอร์ม (เหมือน build.ts ของไฟล์ Excel) */
function colOf(code) {
  const c = String(code || '').toUpperCase();
  if (!c) return '';
  if (c === 'FUEL') return 'fuel';
  if (c === 'EXPRESS') return 'exp';
  if (c === 'ENT' || c === 'GOLF') return 'ent';
  if (c === 'HOTEL') return 'hotel';
  if (c === 'PARK') return 'park';
  if (c === 'OTHER' || c === 'TRAVEL' || ALLOW[c]) return 'other';
  return 'hotel';
}
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dEn = (iso) => { const [y, m, d] = String(iso || '').split('-').map(Number); return y ? `${d} ${MONTH_EN[m - 1].slice(0, 3)} ${y}` : ''; };
const newBatch = () => 'ACCT-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
const blank = () => ({ date: '', customer: '', contact: '', km: '', amount: '', job: '', remark: '', cat: '', nFiles: 0, rp: null, rpBox: null });
const filled = (r) => !!(r.cat || r.amount || r.km || r.customer || r.contact || r.job || r.remark || r.nFiles);
// 0097: แถวของฟอร์ม Monthly Expenses (ผู้บริหาร) · col = คอลัมน์ในฟอร์ม · pick = หมวดในระบบ (ใช้ตัวแรกที่มี) · free = พิมพ์รายละเอียดเอง
const M_COLS = [['car', 'Car Allow.'], ['fuel', 'Fuel Allow.'], ['exp', 'Express Way'], ['mob', 'Mobile Phone'], ['ent', 'Entertain'], ['other', 'Other']];
const M_ROWS = [
  { lab: 'Car Allow', col: 'car', pick: ['CAR'] },
  { lab: 'Fuel', col: 'fuel', pick: ['FUEL'] },
  { lab: 'Express Way', col: 'exp', pick: ['EXPRESS', 'TOLL'] },
  { lab: 'Mobile Phone', col: 'mob', pick: ['MOBILE'] },
  { lab: 'Entertain', col: 'ent', pick: ['ENT'] },
  { lab: 'Entertain - Golf', col: 'ent', pick: ['GOLF', 'ENT'] },
  { lab: 'Other ( Hotel )', col: 'other', pick: ['HOTEL', 'OTHER'] },
  { lab: 'Other ( Taxi )', col: 'other', pick: ['TAXI', 'TRAVEL', 'OTHER'] },
  { lab: 'Other ( Car Park )', col: 'other', pick: ['PARK', 'OTHER'] },
  { lab: 'Other', col: 'other', pick: ['OTHER'], free: true },
  { lab: 'Other', col: 'other', pick: ['OTHER'], free: true },
  { lab: 'Other', col: 'other', pick: ['OTHER'], free: true },
];
const ymNow = () => todayYMD().slice(0, 7);
const ymPrev = () => { const [y, m] = ymNow().split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
/** วันที่ของบิลรายเดือน = วันสุดท้ายของเดือน (ถ้าเป็นเดือนนี้ = วันนี้) */
const ymDate = (ym) => { const [y, m] = ym.split('-').map(Number); const last = `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; return last > todayYMD() ? todayYMD() : last; };
const num = (v) => { const n = Number(String(v ?? '').replace(/[, ]/g, '')); return Number.isFinite(n) ? n : 0; };

export async function render(ctx) {
  const { el, profile } = ctx;
  const role = profile?.role || {};
  if (!role.isAccountant) { el.innerHTML = `<div class="card pad">หน้านี้ใช้ได้เฉพาะฝ่ายบัญชี</div>`; return; }
  const me = String(profile?.email || state.session?.email || '').toLowerCase();
  const DKEY = 'exion_acct_entry_' + me;
  const [cats, staff] = await Promise.all([loadCategories(), api.rpc('acct_entry_staff', {}, { ttl: 300 }), loadVisitRules()]);
  if (!ctx.alive()) return;

  const S = { who: null, rows: [], batch: newBatch(), sending: false, ym: ymPrev(), m: M_ROWS.map((x) => ({ ...x, amt: '', txt: '' })) };
  const anyCat = (cats || []).filter((c) => c.active !== false).map((c) => String(c.code).toUpperCase());
  const mCode = (r) => r.pick.find((c) => anyCat.includes(c) && !(S.who?.auto || []).includes(c)) || '';
  const mAuto = (r) => r.pick.some((c) => (S.who?.auto || []).includes(c)) && r.col !== 'other';
  const allCats = (cats || []).filter((c) => c.active !== false && !['ENT', 'GOLF'].includes(String(c.code).toUpperCase()));
  const pickable = () => allCats.filter((c) => !(S.who?.auto || []).includes(String(c.code).toUpperCase()));
  const hasCat = (code) => pickable().some((c) => String(c.code).toUpperCase() === code);
  const label = (s) => `${s.name}${s.fullName && s.fullName !== s.name ? ' · ' + s.fullName : ''}${s.department ? ' · ' + s.department : ''}`;
  for (let i = 0; i < START_ROWS; i++) S.rows.push(blank());

  el.innerHTML = `<div class="xe-page">
    <div class="page-head"><div><h1>กรอกแทน (บัญชี)</h1>
      <div class="sub">กรอกบิลค่าใช้จ่ายแทนพนักงาน · บิลเป็นของพนักงานคนนั้น และเข้าสายอนุมัติของเขาตามปกติ</div></div></div>
    <div class="card pad stack-sm">
      <div class="field" style="margin:0"><label class="req">พนักงาน</label>
        <input class="input" list="xeStaff" data-who placeholder="พิมพ์ชื่อเพื่อค้นหา" autocomplete="off">
        <datalist id="xeStaff">${(staff || []).map((s) => `<option value="${esc(label(s))}"></option>`).join('')}</datalist></div>
      <div class="text-sm muted" data-whoinfo></div>
    </div>
    <div data-draft></div>
    <div class="xe-wrap card">
      <div class="xe-scroll"><table class="xe" data-sheet></table></div>
    </div>
    <div class="flex between wrap gap-8" data-normal>
      <div class="flex wrap gap-8"><button type="button" class="btn btn-secondary btn-sm" data-act="add">${icon('plus', 'sm')} เพิ่ม 5 บรรทัด</button>
        <button type="button" class="btn btn-secondary btn-sm" data-act="clear">${icon('trash', 'sm')} ล้างตาราง</button></div>
      <span class="text-sm muted">เลือกหมวดทางขวาของแต่ละบรรทัด · วางข้อมูลที่ copy จาก Excel ได้ (คลิกช่องวันที่ แล้วกด Ctrl/⌘+V)</span>
    </div>
    <div class="submit-bar">
      <div class="grow"><div class="text-sm muted" data-count></div><div class="amount text-lg" data-total></div></div>
      <button type="button" class="btn btn-primary btn-lg" data-act="submit">${icon('send')} ส่งบิลแทน</button>
    </div>
  </div>`;
  const tbl = $('[data-sheet]', el);

  // ───── ตาราง ─────
  function head() {
    const who = S.who;
    const dates = S.rows.filter((r) => filled(r) && r.date).map((r) => r.date).sort();
    const period = dates.length ? (dates[0] === dates[dates.length - 1] ? dEn(dates[0]) : `${dEn(dates[0])} – ${dEn(dates[dates.length - 1])}`) : '';
    return `<colgroup>${['no', 'date', 'cust', 'cont', 'km', 'money', 'money', 'money', 'job', 'money', 'money', 'money', 'rmk', 'side'].map((c) => `<col class="c-${c}">`).join('')}</colgroup>
      <tr class="xe-title"><td colspan="13">EXION (THAILAND) CO., LTD.</td><td class="xe-out"></td></tr>
      <tr class="xe-sub"><td colspan="13">EXPENSE CLAIM FORM</td><td class="xe-out"></td></tr>
      <tr class="xe-meta"><td colspan="2">Name :</td><td colspan="4" class="xe-v">${esc(who ? (who.fullName || who.name) : '—')}</td><td colspan="2">Period :</td><td colspan="5" class="xe-v" data-period>${esc(period)}</td><td class="xe-out"></td></tr>
      <tr class="xe-h"><th>No.</th><th>Date</th><th>Customer</th><th>Contact Person</th><th>KM</th><th>Fuel</th><th>Express Way</th><th>Entertain</th><th>Job</th><th>Hotel</th><th>Parking</th><th>Other</th><th>Remark</th><th class="xe-out">หมวด · ใบเสร็จ</th></tr>`;
  }
  function moneyCell(r, i, k) {
    const col = colOf(r.cat);
    if (k === 'ent') return `<td class="xe-dis" title="ค่ารับรอง / กอล์ฟ ต้องขออนุมัติงบล่วงหน้า"></td>`;
    if (k === 'fuel') return `<td class="xe-calc">${r.cat === 'FUEL' || col === 'fuel' ? (num(r.km) > 0 ? '<span class="muted text-sm">คิดตอนส่ง</span>' : '') : ''}</td>`;
    const on = col ? col === k : true;
    return `<td class="${on ? '' : 'xe-dis'}"><input class="xe-in r" inputmode="decimal" data-f="amount" data-col="${k}" ${on ? '' : 'disabled'} value="${on && r.amount !== '' ? esc(r.amount) : ''}"></td>`;
  }
  function rowHtml(r, i) {
    const opts = pickable().map((c) => `<option value="${esc(c.code)}" ${String(c.code).toUpperCase() === r.cat ? 'selected' : ''}>${esc(c.name_th || catName(c.code))}</option>`).join('');
    const isFuel = r.cat === 'FUEL';
    return `<tr class="xe-r ${filled(r) ? 'on' : ''}" data-i="${i}">
      <td class="xe-no">${i + 1}</td>
      <td><input class="xe-in" type="date" data-f="date" max="${todayYMD()}" value="${esc(r.date)}"></td>
      <td><input class="xe-in" data-f="customer" value="${esc(r.customer)}"></td>
      <td><input class="xe-in" data-f="contact" value="${esc(r.contact)}"></td>
      <td class="${!r.cat || isFuel ? '' : 'xe-dis'}"><input class="xe-in r" inputmode="decimal" data-f="km" ${!r.cat || isFuel ? '' : 'disabled'} value="${esc(r.km)}"></td>
      ${MONEY.slice(0, 3).map((m) => moneyCell(r, i, m.k)).join('')}
      <td><input class="xe-in" data-f="job" value="${esc(r.job)}"></td>
      ${MONEY.slice(3).map((m) => moneyCell(r, i, m.k)).join('')}
      <td><input class="xe-in" data-f="remark" value="${esc(r.remark)}"></td>
      <td class="xe-out"><div class="xe-side">
        <select class="xe-cat ${r.cat ? '' : 'empty'}" data-f="cat"><option value="">เลือกหมวด</option>${opts}</select>
        <button type="button" class="btn btn-secondary btn-sm xe-rc ${r.nFiles ? 'has' : ''}" data-act="rc" title="แนบใบเสร็จ (ไม่บังคับ)">${icon('paperclip', 'sm')}${r.nFiles ? ` ${r.nFiles}` : ''}</button>
        ${filled(r) ? `<button type="button" class="btn-icon sm" data-act="del" title="ล้างบรรทัดนี้">${icon('x', 'sm')}</button>` : ''}
      </div><div class="err-text text-sm hidden" data-err></div></td>
    </tr>`;
  }
  function foot() {
    const t = { fuel: 0, exp: 0, hotel: 0, park: 0, other: 0, car: 0, mob: 0, apt: 0, km: 0 };
    for (const r of S.rows) {
      if (!r.cat) continue;
      if (r.cat === 'FUEL') { t.km += num(r.km); continue; }
      const a = num(r.amount); const al = ALLOW[r.cat];
      if (al) t[al] += a; else t[colOf(r.cat)] += a;
    }
    const m = (v) => (v ? money(v) : '');
    const grand = t.exp + t.hotel + t.park + t.other + t.car + t.mob + t.apt;
    return `<tr class="xe-tot"><td colspan="4">TOTAL</td><td class="r">${t.km ? money(t.km, 0) : ''}</td><td class="r">${t.km ? '<span class="muted text-sm">คิดตอนส่ง</span>' : ''}</td><td class="r">${m(t.exp)}</td><td></td><td></td><td class="r">${m(t.hotel)}</td><td class="r">${m(t.park)}</td><td class="r">${m(t.other)}</td><td></td><td class="xe-out"></td></tr>
      <tr class="xe-f"><td colspan="9"></td><td colspan="2" class="r b">Car allowance</td><td class="r">${m(t.car)}</td><td></td><td class="xe-out"></td></tr>
      <tr class="xe-f"><td colspan="9"></td><td colspan="2" class="r b">Mobile</td><td class="r">${m(t.mob)}</td><td></td><td class="xe-out"></td></tr>
      <tr class="xe-f"><td colspan="9"></td><td colspan="2" class="r b">Apartment</td><td class="r">${m(t.apt)}</td><td></td><td class="xe-out"></td></tr>
      <tr class="xe-f xe-g"><td colspan="9"></td><td colspan="2" class="r b">GRAND TOTAL</td><td class="r b">${money(grand)}${t.km ? '<div class="muted text-sm">+ ค่าน้ำมัน</div>' : ''}</td><td></td><td class="xe-out"></td></tr>`;
  }
  function paint() {
    $$('[data-normal]', el).forEach((x) => x.classList.toggle('hidden', isM()));
    if (isM()) return mPaint();
    tbl.innerHTML = head() + S.rows.map(rowHtml).join('') + foot();
    S.rows.forEach((r, i) => { if (r.rpBox) r.rpBox.dataset.row = i; });
    summary();
  }
  function repaintRow(i) {
    const tr = $(`tr[data-i="${i}"]`, tbl); if (!tr) return paint();
    tr.outerHTML = rowHtml(S.rows[i], i);
    refreshTotals();
  }
  function refreshTotals() {
    $$('tr.xe-tot, tr.xe-f', tbl).forEach((x) => x.remove());
    tbl.insertAdjacentHTML('beforeend', foot());
    const p = $('[data-period]', tbl);
    if (p) { const dates = S.rows.filter((r) => filled(r) && r.date).map((r) => r.date).sort(); p.textContent = dates.length ? (dates[0] === dates[dates.length - 1] ? dEn(dates[0]) : `${dEn(dates[0])} – ${dEn(dates[dates.length - 1])}`) : ''; }
    summary();
  }
  function summary() {
    const used = S.rows.filter(filled);
    const sum = used.reduce((s, r) => s + (r.cat === 'FUEL' ? 0 : num(r.amount)), 0);
    const fuel = used.some((r) => r.cat === 'FUEL');
    $('[data-count]', el).textContent = `${used.length} บรรทัด${S.who ? ' · ' + S.who.name : ''}`;
    $('[data-total]', el).textContent = `${money(sum)} บาท${fuel ? ' + ค่าน้ำมัน' : ''}`;
    saveDraft();
  }

  // ───── 0097: ตารางยอดรวมรายเดือน (Monthly Expenses) ─────
  const isM = () => !!S.who?.monthly;
  function mPaint() {
    const who = S.who; const [y, mo] = S.ym.split('-').map(Number);
    const t = Object.fromEntries(M_COLS.map(([k]) => [k, 0]));
    S.m.forEach((r) => { if (mCode(r)) t[r.col] += num(r.amt); });
    const grand = Object.values(t).reduce((a, b) => a + b, 0);
    const m = (v) => (v ? money(v) : '');
    tbl.innerHTML = `<colgroup><col class="c-no"><col class="c-mdesc">${M_COLS.map(() => '<col class="c-money">').join('')}<col class="c-side"></colgroup>
      <tr class="xe-title"><td colspan="8">EXION THAILAND COMPANY LIMITED</td><td class="xe-out"></td></tr>
      <tr class="xe-sub"><td colspan="8">Monthly Expenses : <input class="xe-in xe-month" type="month" data-ym max="${ymNow()}" value="${esc(S.ym)}"> <span class="muted text-sm">(${esc(MONTH_EN[mo - 1])} ${y})</span></td><td class="xe-out"><button type="button" class="btn btn-secondary btn-sm" data-mxl title="ฟอร์ม Monthly Expenses จากบิลที่อนุมัติแล้วของเดือนนี้">${icon('download', 'sm')} Excel เดือนนี้</button></td></tr>
      <tr class="xe-meta"><td colspan="2">Name :</td><td colspan="6" class="xe-v">${esc(who.fullName || who.name)}</td><td class="xe-out"></td></tr>
      <tr class="xe-h"><th>No</th><th>Description</th>${M_COLS.map(([, l]) => `<th>${esc(l)}</th>`).join('')}<th class="xe-out">หมวดในระบบ</th></tr>
      ${S.m.map((r, i) => {
        const code = mCode(r), auto = mAuto(r);
        return `<tr class="xe-r ${num(r.amt) > 0 ? 'on' : ''}" data-m="${i}"><td class="xe-no">${i + 1}</td>
          <td>${r.free ? `<input class="xe-in" data-mf="txt" placeholder="Other (…)" value="${esc(r.txt)}">` : esc(r.lab)}</td>
          ${M_COLS.map(([k]) => k !== r.col ? '<td class="xe-dis"></td>'
            : (!code || auto) ? `<td class="xe-dis" title="${auto ? 'ลงให้อัตโนมัติทุกเดือนแล้ว' : 'ไม่มีหมวดนี้ในระบบ'}"></td>`
            : `<td><input class="xe-in r" inputmode="decimal" data-mf="amt" value="${esc(r.amt)}"></td>`).join('')}
          <td class="xe-out text-sm muted">${auto ? 'ลงให้อัตโนมัติแล้ว' : code ? esc(catName(code)) : 'ไม่มีหมวดในระบบ'}</td></tr>`;
      }).join('')}
      <tr class="xe-tot"><td colspan="2">Total</td>${M_COLS.map(([k]) => `<td class="r">${m(t[k])}</td>`).join('')}<td class="xe-out"></td></tr>
      <tr class="xe-f xe-g"><td colspan="2" class="r b">Grand Total</td><td colspan="6" class="r b">${money(grand)}</td><td class="xe-out"></td></tr>`;
    $('[data-count]', el).textContent = `${S.m.filter((r) => mCode(r) && num(r.amt) > 0).length} หมวด · ${who.name} · ${MONTH_EN[mo - 1]} ${y}`;
    $('[data-total]', el).textContent = `${money(grand)} บาท`;
  }
  function mTotals() { const a = document.activeElement; const sel = a?.closest?.('tr[data-m]') ? [a.closest('tr[data-m]').dataset.m, a.dataset.mf, a.selectionStart] : null;
    mPaint(); if (sel) { const n = $(`tr[data-m="${sel[0]}"] [data-mf="${sel[1]}"]`, tbl); if (n) { n.focus(); try { n.setSelectionRange(sel[2], sel[2]); } catch { /* */ } } } }
  tbl.addEventListener('input', (e) => {
    const t = e.target; const tr = t.closest('tr[data-m]'); if (!tr || !isM()) return;
    S.m[+tr.dataset.m][t.dataset.mf] = t.value; mTotals();
  });
  tbl.addEventListener('change', (e) => {
    if (!isM() || !e.target.matches('[data-ym]')) return;
    const v = e.target.value; if (!v || v > ymNow()) { toast('เลือกเดือนที่ผ่านมาแล้วหรือเดือนนี้', 'bad'); e.target.value = S.ym; return; }
    S.ym = v; mPaint();
  });
  tbl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-mxl]'); if (!b || !isM()) return;
    const [y, mo] = S.ym.split('-').map(Number);
    b.disabled = true;
    try { await api.excel({ type: 'exec_monthly', staffEmail: S.who.email, year: y, month: mo }); } catch (err) { toastError(err); } finally { b.disabled = false; }
  });
  async function mSubmit(force) {
    const used = S.m.filter((r) => mCode(r) && !mAuto(r) && num(r.amt) > 0);
    if (!used.length) { toast('ยังไม่ได้ใส่ยอด', 'bad'); return; }
    const bad = S.m.find((r) => String(r.amt).trim() !== '' && !(num(r.amt) > 0));
    if (bad) { toast(`${bad.free ? bad.txt || 'Other' : bad.lab}: ยอดไม่ถูกต้อง`, 'bad'); return; }
    const [y, mo] = S.ym.split('-').map(Number); const date = ymDate(S.ym);
    if (!force && !(await confirmBox({ title: `ส่งยอด ${MONTH_EN[mo - 1]} ${y} ของ ${S.who.name}?`,
      message: `${used.length} หมวด · ${$('[data-total]', el).textContent}\nบิลลงวันที่ ${date} · อนุมัติทันที (บัญชีตรวจเอง ไม่ต้องมีคนอนุมัติ)`, ok: 'ส่งยอด' }))) return;
    S.sending = true;
    try {
      const res = await busy('กำลังบันทึก…', () => api.rpc('acct_submit_for', { p: { staffEmail: S.who.email, batchId: S.batch, force,
        items: used.map((r) => ({ category: mCode(r), expenseDate: date, amount: num(r.amt), venue: r.free ? (r.txt.trim() || 'Other') : r.lab, receiptPaths: [] })) } }));
      if (res?.duplicate?.length) {
        const lines = res.duplicate.map((d) => `• ${catName(d.category)} ${d.date} ${money(d.amount)} บาท (มีอยู่แล้ว ${d.id})`).join('\n');
        S.sending = false;
        if (await confirmBox({ title: 'อาจซ้ำกับบิลที่มีอยู่แล้ว', message: lines + '\n\nยืนยันส่งทั้งหมด?', ok: 'ส่งเลย' })) return mSubmit(true);
        return;
      }
      const who = S.who; S.batch = newBatch(); S.m = M_ROWS.map((x) => ({ ...x, amt: '', txt: '' })); mPaint();
      $('[data-draft]', el).innerHTML = `<div class="alert ok">${icon('check')}<div><b>บันทึกยอด ${esc(MONTH_EN[mo - 1])} ${y} ของ ${esc(who.name)} แล้ว ${(res.items || []).length} หมวด · ${money(res.total)} บาท</b>
        <div class="text-sm">${res.alreadySubmitted ? 'ชุดนี้ส่งไปแล้วก่อนหน้า (ไม่บันทึกซ้ำ)' : 'อนุมัติแล้ว (บัญชีตรวจ)'} · ${esc(who.name)} ได้รับแจ้งเตือนแล้ว</div></div></div>`;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) { toastError(e); } finally { S.sending = false; }
  }

  // ───── ร่างในเครื่อง (ไม่รวมไฟล์แนบ) ─────
  let draftT = 0;
  function saveDraft() {
    clearTimeout(draftT);
    draftT = setTimeout(() => {
      try {
        const rows = S.rows.filter(filled).map(({ rp, rpBox, nFiles, ...x }) => x);
        if (!rows.length) localStorage.removeItem(DKEY);
        else localStorage.setItem(DKEY, JSON.stringify({ who: S.who?.email || '', rows, at: Date.now() }));
      } catch { /* เต็ม — ไม่เป็นไร */ }
    }, 400);
  }
  function offerDraft() {
    let d; try { d = JSON.parse(localStorage.getItem(DKEY) || 'null'); } catch { d = null; }
    if (!d?.rows?.length || Date.now() - (d.at || 0) > 14 * 864e5) return;
    const s = (staff || []).find((x) => x.email === d.who);
    const box = $('[data-draft]', el);
    box.innerHTML = `<div class="alert neutral">${icon('info')}<div class="grow">มีตารางที่กรอกค้างไว้ ${d.rows.length} บรรทัด${s ? ' ของ ' + esc(s.name) : ''} (ไม่รวมใบเสร็จ) · <a href="#" data-act="restore">ใช้ต่อ</a> · <a href="#" data-act="drop">ทิ้ง</a></div></div>`;
    box.onclick = (e) => {
      const a = e.target.closest('[data-act]'); if (!a) return; e.preventDefault();
      if (a.dataset.act === 'restore') {
        if (s) choose(s);
        S.rows = d.rows.map((x) => ({ ...blank(), ...x }));
        while (S.rows.length < START_ROWS) S.rows.push(blank());
        paint();
      } else localStorage.removeItem(DKEY);
      box.innerHTML = '';
    };
  }

  // ───── เลือกพนักงาน ─────
  function choose(s) {
    S.who = s;
    const dr = $('[data-draft]', el); if (dr && dr.querySelector('.alert.ok')) dr.innerHTML = '';
    const inp = $('[data-who]', el); if (inp && s) inp.value = label(s);
    const info = $('[data-whoinfo]', el);
    if (!s) { info.textContent = ''; }
    else {
      const auto = (s.auto || []).map((c) => catName(c));
      info.innerHTML = `บิลจะเป็นของ <b>${esc(s.fullName || s.name)}</b>${s.department ? ' · ' + esc(s.department) : ''}${auto.length ? ` · ${esc(auto.join(', '))} ลงให้อัตโนมัติทุกเดือนแล้ว (ไม่มีในรายการหมวด)` : ''}`;
      for (const r of S.rows) if (r.cat && !hasCat(r.cat)) r.cat = '';
      if (s.monthly) info.innerHTML += ` · <b>กรอกยอดรวมรายเดือน</b> ต่อหมวด · ค่ารับรองได้ · อนุมัติทันที (บัญชีตรวจเอง)`;
    }
    paint();
  }
  $('[data-who]', el).addEventListener('change', (e) => {
    const v = e.target.value.trim();
    const s = (staff || []).find((x) => label(x) === v) || (staff || []).find((x) => x.name.toLowerCase() === v.toLowerCase());
    if (!s) { if (v) toast('ไม่พบชื่อนี้ — เลือกจากรายการที่ขึ้นมา', 'bad'); choose(null); return; }
    choose(s);
  });

  // ───── กรอก ─────
  tbl.addEventListener('input', (e) => {
    const t = e.target; const tr = t.closest('tr[data-i]'); if (!tr || t.dataset.f === 'cat') return;
    const i = +tr.dataset.i, r = S.rows[i], f = t.dataset.f;
    r[f] = t.value;
    // ยังไม่เลือกหมวด แต่กรอกยอดในคอลัมน์ไหน → เลือกหมวดของคอลัมน์นั้นให้ (เลือกใหม่ทางขวาได้)
    if (!r.cat && ((f === 'amount' && t.value) || (f === 'km' && t.value))) {
      const m = f === 'km' ? MONEY[0] : MONEY.find((x) => x.k === t.dataset.col);
      const code = (m?.pick || []).find(hasCat);
      if (code) { r.cat = code; repaintRow(i); const n = $(`tr[data-i="${i}"] [data-f="${f}"]:not([disabled])`, tbl); if (n) { n.focus(); n.setSelectionRange?.(n.value.length, n.value.length); } return; }
    }
    tr.classList.toggle('on', filled(r));
    refreshTotals();
  });
  tbl.addEventListener('change', (e) => {
    const t = e.target; if (t.dataset.f !== 'cat') return;
    const i = +t.closest('tr[data-i]').dataset.i, r = S.rows[i];
    r.cat = String(t.value || '').toUpperCase();
    if (r.cat === 'FUEL') r.amount = ''; else r.km = '';
    repaintRow(i);
  });
  tbl.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = +b.closest('tr[data-i]').dataset.i, r = S.rows[i];
    if (b.dataset.act === 'del') {
      if (r.nFiles || num(r.amount) > 0) { if (!(await confirmBox({ title: `ล้างบรรทัด ${i + 1}?`, ok: 'ล้าง', danger: true }))) return; }
      S.rows[i] = blank(); repaintRow(i);
    }
    if (b.dataset.act === 'rc') openReceipts(i);
  });
  function openReceipts(i) {
    const r = S.rows[i];
    if (!r.rpBox) { r.rpBox = document.createElement('div'); r.rp = receiptPicker(r.rpBox, { max: 10, onChange: (n) => { r.nFiles = n; } }); }
    const s = sheet({ title: `ใบเสร็จ บรรทัด ${i + 1}`, body: '<p class="text-sm muted mb-12">ไม่บังคับ · รูปหรือ PDF ได้สูงสุด 10 ไฟล์</p><div data-rcbox></div>',
      foot: '<button class="btn btn-primary" data-x>เสร็จ</button>', onMount: (m) => $('[data-rcbox]', m).appendChild(r.rpBox) });
    s.done.then(() => { r.rpBox.remove(); repaintRow(i); });
  }

  // วางจาก Excel: คอลัมน์ตามลำดับในตาราง Date, Customer, Contact, KM, Fuel, Express, Entertain, Job, Hotel, Parking, Other, Remark
  const PASTE = ['date', 'customer', 'contact', 'km', 'col:fuel', 'col:exp', 'col:ent', 'job', 'col:hotel', 'col:park', 'col:other', 'remark'];
  tbl.addEventListener('paste', (e) => {
    const t = e.target; const tr = t.closest?.('tr[data-i]'); if (!tr) return;
    const txt = e.clipboardData?.getData('text/plain') || '';
    if (!/[\t\n]/.test(txt.trim())) return;   // ค่าเดียว → วางปกติ
    e.preventDefault();
    const lines = txt.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((l) => l.split('\t'));
    let start = PASTE.indexOf(t.dataset.f === 'amount' ? 'col:' + t.dataset.col : t.dataset.f); if (start < 0) start = 0;
    let at = +tr.dataset.i, put = 0;
    for (const cells of lines) {
      if (cells.every((c) => !c.trim())) continue;
      while (at >= S.rows.length && S.rows.length < MAX_ROWS) S.rows.push(blank());
      if (at >= S.rows.length) { toast(`ตารางใส่ได้สูงสุด ${MAX_ROWS} บรรทัด`, 'bad'); break; }
      const r = S.rows[at];
      cells.forEach((v, k) => {
        const f = PASTE[start + k]; v = String(v || '').trim(); if (!f || !v) return;
        if (f === 'date') r.date = toYmd(v) || r.date;
        else if (f === 'km') { r.km = String(num(v) || ''); if (r.km && !r.cat && hasCat('FUEL')) r.cat = 'FUEL'; }
        else if (f.startsWith('col:')) {
          const m = MONEY.find((x) => x.k === f.slice(4)); if (!m || m.k === 'fuel' || m.k === 'ent' || !num(v)) return;
          r.amount = String(num(v));
          if (!r.cat) r.cat = (m.pick || []).find(hasCat) || '';
        } else r[f] = v;
      });
      at++; put++;
    }
    paint();
    toast(`วางแล้ว ${put} บรรทัด — ตรวจหมวดทางขวาอีกครั้ง`, 'info');
  });

  el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b || b.closest('[data-sheet]') || b.closest('[data-draft]')) return;
    if (b.dataset.act === 'add') { for (let k = 0; k < 5 && S.rows.length < MAX_ROWS; k++) S.rows.push(blank()); paint(); }
    if (b.dataset.act === 'clear') {
      if (S.rows.some(filled) && !(await confirmBox({ title: 'ล้างทั้งตาราง?', message: 'ข้อมูลที่กรอกและใบเสร็จที่แนบไว้จะหายทั้งหมด', ok: 'ล้าง', danger: true }))) return;
      S.rows = []; for (let k = 0; k < START_ROWS; k++) S.rows.push(blank()); paint();
    }
    if (b.dataset.act === 'submit') { if (isM()) mSubmit(false); else submit(false); }
  });

  // ───── ตรวจ + ส่ง ─────
  function check() {
    const errs = [];
    S.rows.forEach((r, i) => {
      if (!filled(r)) return;
      const e = [];
      if (!r.cat) e.push('เลือกหมวด');
      if (!r.date) e.push('ใส่วันที่');
      else if (r.date > todayYMD()) e.push('วันที่อยู่ในอนาคต');
      if (r.cat === 'FUEL') { if (!(num(r.km) > 0)) e.push('ใส่ KM'); }
      else if (r.cat && !(num(r.amount) > 0)) e.push('ใส่จำนวนเงิน');
      if (VISIT.required && r.cat) {
        if (!r.customer.trim()) e.push('ใส่ Customer');
        if (!r.contact.trim()) e.push('ใส่ Contact Person');
      }
      if (e.length) errs.push([i, e.join(' · ')]);
    });
    $$('tr.xe-r', tbl).forEach((tr) => { tr.classList.remove('err'); const x = $('[data-err]', tr); x.textContent = ''; x.classList.add('hidden'); });
    for (const [i, m] of errs) {
      const tr = $(`tr[data-i="${i}"]`, tbl); if (!tr) continue;
      tr.classList.add('err'); const x = $('[data-err]', tr); x.textContent = m; x.classList.remove('hidden');
    }
    return errs;
  }
  async function submit(force) {
    if (S.sending) return;
    if (!S.who) { toast('เลือกพนักงานก่อน', 'bad'); $('[data-who]', el).focus(); return; }
    const used = S.rows.map((r, i) => [r, i]).filter(([r]) => filled(r));
    if (!used.length) { toast('ยังไม่มีบรรทัดที่กรอก', 'bad'); return; }
    const errs = check();
    if (errs.length) { toast(`บรรทัด ${errs[0][0] + 1}: ${errs[0][1]}`, 'bad'); $(`tr[data-i="${errs[0][0]}"]`, tbl)?.scrollIntoView({ block: 'center' }); return; }
    if (!force && !(await confirmBox({ title: `ส่งบิลแทน ${S.who.name}?`, message: `${used.length} บรรทัด · ${$('[data-total]', el).textContent}\nบิลเป็นของ ${S.who.fullName || S.who.name} · หมวดที่ต้องอนุมัติจะไปที่หัวหน้าของเขา`, ok: 'ส่งบิล' }))) return;
    S.sending = true;
    try {
      const res = await busy('กำลังส่ง…', async (set) => {
        for (let k = 0; k < used.length; k++) {
          const [r] = used[k];
          if (r.rp && r.nFiles && !r.paths) r.paths = await r.rp.uploadAll((a, n) => set(`อัปโหลดใบเสร็จ บรรทัด ${used[k][1] + 1} (${a}/${n})`));
        }
        set('กำลังบันทึก…');
        return api.rpc('acct_submit_for', { p: { staffEmail: S.who.email, batchId: S.batch, force, items: used.map(([r]) => payload(r)) } });
      });
      if (res?.duplicate?.length) {
        const lines = res.duplicate.map((d) => `• บรรทัด ${used[d.idx][1] + 1}: ${catName(d.category)} ${d.date} ${money(d.amount)} บาท (มีอยู่แล้ว ${d.id})`).join('\n');
        S.sending = false;
        if (await confirmBox({ title: 'อาจซ้ำกับบิลที่มีอยู่แล้ว', message: lines + '\n\nยืนยันส่งทั้งหมด?', ok: 'ส่งเลย' })) return submit(true);
        return;
      }
      done(res);
    } catch (e) { toastError(e); } finally { S.sending = false; }
  }
  function payload(r) {
    const o = { category: r.cat, expenseDate: r.date, customer: r.customer.trim(), customerContact: r.contact.trim(), jobNo: r.job.trim(),
      venue: r.cat === 'FUEL' ? '' : r.remark.trim(), occasion: r.cat === 'FUEL' ? r.remark.trim() : '', receiptPaths: r.paths || [] };
    if (r.cat === 'FUEL') o.mileageKm = num(r.km); else o.amount = num(r.amount);
    return o;
  }
  function done(res) {
    const who = S.who;
    try { localStorage.removeItem(DKEY); } catch { /* */ }
    S.batch = newBatch(); S.rows = []; for (let k = 0; k < START_ROWS; k++) S.rows.push(blank());
    paint();
    $('[data-draft]', el).innerHTML = `<div class="alert ok">${icon('check')}<div><b>ส่งบิลแทน ${esc(who.name)} แล้ว ${(res.items || []).length} รายการ · ${money(res.total)} บาท</b>
      <div class="text-sm">${res.pending ? `รอ ${esc(res.approver || 'หัวหน้า')} อนุมัติ ${res.pending} รายการ` : ''}${res.pending && res.auto ? ' · ' : ''}${res.auto ? `อนุมัติอัตโนมัติ ${res.auto} รายการ` : ''}${res.alreadySubmitted ? 'ชุดนี้ส่งไปแล้วก่อนหน้า (ไม่บันทึกซ้ำ)' : ''} · ${esc(who.name)} ได้รับแจ้งเตือนแล้ว</div></div></div>`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  paint();
  offerDraft();
}

/** วันที่จาก Excel → YYYY-MM-DD (รองรับ 2026-11-18, 18/11/2026, 18/11/26, 18-Nov-26, 18 Nov 2026, พ.ศ.) */
function toYmd(v) {
  v = String(v || '').trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return fix(+m[1], +m[2], +m[3]);
  m = v.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$/);
  if (m) return fix(+m[3], +m[2], +m[1]);
  m = v.match(/^(\d{1,2})[\s\-]([A-Za-z]{3})[A-Za-z]*[\s\-,]*(\d{2,4})$/);
  if (m) { const mo = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[2].toLowerCase()); if (mo >= 0) return fix(+m[3], mo + 1, +m[1]); }
  return '';
  function fix(y, mo, d) {
    if (y < 100) y += 2000; if (y > 2400) y -= 543;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
    return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
}
