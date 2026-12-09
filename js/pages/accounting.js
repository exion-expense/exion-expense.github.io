// บัญชี · โอนเงิน — บอร์ดรายคนต่อเดือน: ยังไม่ขอ → รออนุมัติ → รอโอน → โอนแล้ว + ส่งสรุปให้ CEO
// แถบแผนก (ซ้าย/บน) เลือกแผนกแล้วดูยอด · ส่ง CEO ทีละแผนก · VIEWER เปิดได้แบบดูอย่างเดียว (canAct = false)
import { api, money, compact, fmtDate, fmtDateTime, esc, initials, monthLabel, catName, statusBadge, loadCategories } from '../core.js?v=10.4.42';
import { icon, catIcon, requestRow, toast, toastError, confirmBox, promptBox, sheet, withBtn, monthNav, shiftMonth, empty, errorBox, lightbox, on, debounce } from '../ui.js?v=10.4.42';

const STAGE = {
  ready: ['รอโอน', 'b-approved'], export: ['รออนุมัติ', 'b-pending'], bills: ['บิลรออนุมัติ', 'b-violet'],
  unrequested: ['ยังไม่ขอเบิก', 'b-info'], none: ['ไม่มีรายการ', 'b-neutral'], paid: ['โอนแล้ว', 'b-paid'],
};
// ชิปกรอง (ยังไม่ขอ = มีบิลอนุมัติแล้วแต่ยังไม่ส่ง + บิลยังรออนุมัติ)
const FILTERS = [['all', 'ทั้งหมด', null], ['ready', 'รอโอน', ['ready']], ['export', 'รออนุมัติ', ['export']],
  ['todo', 'ยังไม่ขอ', ['unrequested', 'bills']], ['paid', 'โอนแล้ว', ['paid']], ['none', 'ไม่มีรายการ', ['none']]];
const ymOf = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const deptLabel = (d) => (!d || d === '*' ? 'ทุกแผนก' : d);
const DEPT_KEY = 'exion_ac_dept';
const loadDept = () => { try { return localStorage.getItem(DEPT_KEY) || '*'; } catch { return '*'; } };
const saveDept = (d) => { try { localStorage.setItem(DEPT_KEY, d); } catch { /* ไม่จำก็ได้ */ } };
const SUM_ST = { Pending: ['รอ CEO อนุมัติ', 'b-pending'], Approved: ['CEO อนุมัติแล้ว', 'b-approved'], Rejected: ['CEO ไม่อนุมัติ', 'b-rejected'] };

export async function render(ctx) {
  const { el } = ctx;
  const now = new Date();
  const st = { y: now.getFullYear(), m: now.getMonth() + 1, board: null, unpaid: [], filter: null, dept: loadDept(), q: '', sel: new Set() };
  const canAct = () => st.board?.canAct !== false;
  // ค่าเริ่มต้น: เดือนก่อน ถ้าวันนี้ยังต้นเดือน (บัญชีมักโอนของรอบที่แล้ว)
  if (now.getDate() <= 10) [st.y, st.m] = shiftMonth(st.y, st.m, -1);

  el.innerHTML = `<div class="stack"><div id="ac-hero"></div><div id="ac-ceo"></div><div id="ac-list"></div><div id="ac-old"></div></div>`;
  const $ = (id) => el.querySelector('#' + id);

  async function load() {
    const y = st.y, m = st.m;
    api.rpc('get_unpaid_exports').then((u) => { st.unpaid = u || []; if (ctx.alive() && st.board) paintOld(); }).catch(() => {});
    try {
      await api.load('get_accounting_board', { p_ym: ymOf(y, m) }, (b) => {
        if (!ctx.alive() || y !== st.y || m !== st.m) return;
        st.board = b;
        if (st.dept !== '*' && !(b.departments || []).includes(st.dept)) st.dept = '*';
        if (!st.filter) st.filter = b.counts?.ready ? 'ready' : 'all';
        paint();
      });
    } catch (e) { if (ctx.alive()) errorBox($('ac-list'), e, load); }
  }

  function paint() { paintHero(); paintCeo(); paintList(); paintOld(); }

  function paintHero() {
    const b = st.board, c = b.counts || {};
    $('ac-hero').innerHTML = `<div class="page-head compact"><div><h1>บัญชี · โอนเงิน</h1><div class="sub">สถานะการเบิกรายคน เดือน${esc(monthLabel(b.year, b.month, true))}${canAct() ? '' : ' · <span class="badge b-info plain">ดูอย่างเดียว</span>'}</div></div>
      <div class="actions">${monthNav(st.y, st.m)}</div></div>
    <section class="hero green">
      <div style="position:relative;z-index:1"><div class="eyebrow">ยอดรอโอน · ${esc(monthLabel(b.year, b.month, true))}</div><div class="big">${money(b.readyTotal)}</div></div>
      <div class="hero-stats">
        <div class="hs"><div class="v">${money(c.ready || 0, 0)} คน</div><div class="l">รอโอน</div></div>
        <div class="hs"><div class="v">${compact(b.paidTotal)}</div><div class="l">โอนแล้ว ${money(c.paid || 0, 0)} คน</div></div>
        <div class="hs"><div class="v">${money(c.export || 0, 0)} คน</div><div class="l">รออนุมัติ Export</div></div>
      </div>
      <div class="flex wrap mt-16">
        <button class="btn btn-white" data-act="sum" data-mode="print">${icon('sheet')} พิมพ์สรุป (เลือกแผนก)</button>
        ${canAct() ? `<button class="btn btn-glass" data-act="sum" data-mode="ceo">${icon('crown')} ส่งสรุปให้ CEO</button>` : ''}
        <button class="btn btn-glass" data-act="msbc-exp" data-busy="กำลังสร้างไฟล์…" title="ไฟล์ลงบัญชี MSBC (STAFFEXP) จากใบขอเบิกที่อนุมัติแล้วของเดือนนี้">${icon('download')} MSBC Expense</button>
        <button class="btn btn-glass" data-act="humansoft" data-busy="กำลังสร้างไฟล์…" title="ตาราง Humansoft (นำเข้าข้อมูลรายการงวดพิเศษ) จากใบขอเบิกที่อนุมัติแล้วของเดือนนี้">${icon('download')} ตาราง Humansoft</button>
      </div>
    </section>`;
  }

  function paintCeo() {
    const b = st.board, list = b.summaries || [];
    $('ac-ceo').innerHTML = `<div class="card"><div class="card-head"><h3>${icon('crown')} สรุปให้ CEO · ${esc(monthLabel(b.year, b.month))}</h3>
        ${list.length ? '' : '<span class="muted text-sm">ยังไม่ได้ส่ง</span>'}</div>
      ${!b.ceoConfigured ? `<div class="pad"><div class="alert warn">${icon('alert')}<div>ยังไม่ได้ตั้งค่าอีเมล CEO (CEO_EMAIL) — ส่งสรุปไม่ได้</div></div></div>` : ''}
      ${list.length ? `<div class="list">${list.map((s) => {
        const [t, c] = SUM_ST[s.status] || [s.status, 'b-neutral'];
        return `<div class="row"><span class="row-icon ${s.status === 'Approved' ? 'c-green' : s.status === 'Rejected' ? 'c-red' : 'c-amber'}">${icon(s.status === 'Approved' ? 'check' : s.status === 'Rejected' ? 'x' : 'clock')}</span>
          <div class="row-main"><div class="row-title">${esc(deptLabel(s.department))} · ${money(s.staff_count, 0)} คน</div>
            <div class="row-sub">ส่งเมื่อ ${fmtDateTime(s.requested_at)}${s.ceo_at ? ` · ตัดสิน ${fmtDateTime(s.ceo_at)}` : ''}${s.ceo_remark ? ` · ${esc(s.ceo_remark)}` : ''}</div></div>
          <div class="row-end"><span class="amount">${money(s.total)}</span><span class="badge ${c}">${esc(t)}</span></div></div>`;
      }).join('')}</div>` : b.ceoConfigured ? `<div class="pad"><p class="hint">เลือกแผนก แล้วกด “ส่ง … ให้ CEO” เพื่อให้ CEO อนุมัติยอดของแผนกนั้น (หรือส่งรวมทุกแผนกทีเดียว)</p></div>` : ''}
    </div>`;
  }

  function visibleCards() {
    const f = FILTERS.find((x) => x[0] === st.filter)?.[2];
    const q = st.q.trim().toLowerCase();
    return (st.board.cards || []).filter((c) => (!f || f.includes(c.stage)) && (st.dept === '*' || c.department === st.dept)
      && (!q || [c.name, c.fullName, c.staffEmail, c.team].some((x) => String(x || '').toLowerCase().includes(q))));
  }

  // แถบแผนก: ทุกแผนก + รายแผนก — ยอดอนุมัติ (รอโอน + โอนแล้ว) · จำนวนคน · สถานะ CEO
  function deptNav(b) {
    return deptRows(b).map((r) => {
      const cs = ceoState(b, r.d);
      const tag = cs.tag ? `<span class="badge ${cs.cls}">${esc(cs.tag)}</span>`
        : b.ceoConfigured && r.d !== '*' && r.n > 0 ? '<span class="badge b-neutral">ยังไม่ส่ง CEO</span>' : '';
      const sub = [`${money(r.people, 0)} คน`, r.ready ? `รอโอน ${money(r.ready, 0)}` : '', r.waiting ? `รออนุมัติ ${money(r.waiting, 0)}` : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="dept-item ${r.d === st.dept ? 'on' : ''}" data-pick-dept="${esc(r.d)}" aria-pressed="${r.d === st.dept}">
        <span class="grow"><span class="dn">${esc(deptLabel(r.d))}</span><span class="ds">${sub}</span></span>
        <span class="de">${r.total > 0 ? `<span class="amount">${money(r.total, 0)}</span>` : '<span class="muted">–</span>'}${tag}</span></button>`;
    }).join('');
  }
  // แถบหัวของแผนกที่เลือก: ยอด + ปุ่ม Excel / ส่ง CEO ของแผนกนั้น
  function deptBar(b) {
    const r = deptRows(b).find((x) => x.d === st.dept) || { n: 0, total: 0, waiting: 0 };
    const cs = ceoState(b, st.dept), lbl = deptLabel(st.dept);
    const why = !b.ceoConfigured ? 'ยังไม่ได้ตั้งค่าอีเมล CEO' : cs.block || (r.n === 0 ? 'ยังไม่มีใบขอเบิกที่อนุมัติแล้วในเดือนนี้' : '');
    return `<div class="card dept-bar">
      <div class="grow"><div class="bold">${esc(lbl)} ${cs.tag ? `<span class="badge ${cs.cls}">${esc(cs.tag)}</span>` : ''}</div>
        <div class="text-sm muted">ยอดอนุมัติ ${money(r.total)} บาท · ${money(r.n, 0)} คน${r.waiting ? ` · <span class="amber-text">รออนุมัติ Export ${money(r.waiting, 0)} คน</span>` : ''}${canAct() && why ? ` · ${esc(why)}` : ''}</div></div>
      <div class="flex wrap gap-8">
        <button class="btn btn-secondary btn-sm" data-act="dept-xls" ${r.n === 0 ? 'disabled' : ''} data-busy="กำลังสร้างไฟล์…">${icon('download', 'sm')} Excel ${esc(lbl)}</button>
        ${canAct() ? `<button class="btn btn-primary btn-sm" data-act="dept-ceo" ${why ? 'disabled' : ''} data-busy="กำลังส่ง…">${icon('crown', 'sm')} ส่ง ${esc(lbl)} ให้ CEO</button>` : ''}
      </div></div>`;
  }

  function paintList() {
    const b = st.board;
    const cards = (b.cards || []).filter((c) => st.dept === '*' || c.department === st.dept);
    const cnt = (k) => { const f = FILTERS.find((x) => x[0] === k)[2]; return f ? cards.filter((c) => f.includes(c.stage)).length : cards.length; };
    const rows = visibleCards();
    // ติ๊กเลือกหลายคน → ยืนยันโอนแล้วครั้งเดียว (เฉพาะบัญชี / GM · เฉพาะใบรอโอนที่เห็นอยู่)
    const ready = canAct() ? rows.filter((c) => c.stage === 'ready' && c.export?.id) : [];
    const keep = new Set(ready.map((c) => c.export.id));
    for (const id of [...st.sel]) if (!keep.has(id)) st.sel.delete(id);
    $('ac-list').innerHTML = `<div class="ac-layout">
      <nav class="card dept-nav" aria-label="แผนก">${deptNav(b)}</nav>
      <div class="stack-sm">
      ${deptBar(b)}
      <div class="chips">${FILTERS.map(([k, l]) => `<button class="chip ${st.filter === k ? 'on' : ''}" data-filter="${k}">${l} <span class="n">${cnt(k)}</span></button>`).join('')}</div>
      <div class="toolbar">
        <div class="search">${icon('search')}<input class="input" id="ac-q" placeholder="ค้นหาชื่อ / ทีม" value="${esc(st.q)}" aria-label="ค้นหา"></div>
      </div>
      <div class="card">${ready.length ? `<div class="ac-bulk" id="ac-bulk">
          <input type="checkbox" class="ac-check" id="ac-all" data-act="selall">
          <label for="ac-all" class="ac-all">เลือกรอโอนทั้งหมด (${ready.length})</label>
          <span class="muted text-sm">ติ๊กหน้าชื่อคนที่โอนแล้ว แล้วกดยืนยันครั้งเดียว</span>
        </div>` : ''}${rows.length ? `<div class="list">${rows.map((c) => cardRow(c, canAct(), st.sel)).join('')}</div>`
        : empty({ ic: st.filter === 'ready' ? 'check-circle' : 'users', title: st.filter === 'ready' ? 'ไม่มีรายการรอโอน' : 'ไม่มีพนักงานในกลุ่มนี้', sub: 'ลองเลือกชิปอื่นหรือเดือนอื่น' })}</div>
      <div id="ac-bar" data-bar></div>
    </div></div>`;
    syncBulk();
  }

  // ใบรอโอนที่ติ๊กไว้ (ตามลำดับที่เห็น)
  const picked = () => visibleCards().filter((c) => c.stage === 'ready' && st.sel.has(c.export?.id));
  function syncBulk() {
    const all = [...el.querySelectorAll('[data-act="sel"]')];
    const p = picked(), sum = p.reduce((s, c) => s + (Number(c.export.total_amount) || 0), 0);
    all.forEach((x) => { x.checked = st.sel.has(x.dataset.id); });
    const box = $('ac-all');
    if (box) { box.checked = all.length > 0 && p.length === all.length; box.indeterminate = p.length > 0 && p.length < all.length; }
    const bar = $('ac-bar'); if (!bar) return;
    bar.innerHTML = p.length ? `<div class="action-bar">
      <button class="btn-icon sm" style="color:#fff" data-act="selclear" aria-label="ล้างที่เลือก">${icon('x')}</button>
      <div class="grow">เลือก <b>${p.length}</b> คน<div class="text-sm amount" style="opacity:.85">${money(sum)} บาท</div></div>
      <button class="btn btn-success" data-act="paid-bulk" data-busy="กำลังบันทึก…">${icon('check', 'sm')} ยืนยันโอนแล้ว ${p.length} คน</button>
    </div>` : '';
  }

  async function paidBulk(btn) {
    const p = picked(); if (!p.length) return;
    const sum = p.reduce((s, c) => s + (Number(c.export.total_amount) || 0), 0);
    const sums = st.board?.summaries || [];
    const noCeo = [...new Set(p.map((c) => c.department || '-'))]
      .filter((d) => !sums.some((s) => s.status === 'Approved' && (s.department === '*' || s.department === d)));
    const lines = p.slice(0, 15).map((c) => `• ${c.fullName || c.name} · ${money(c.export.total_amount)}`);
    if (p.length > 15) lines.push(`… และอีก ${p.length - 15} คน`);
    const msg = `${p.length} คน · รวม ${money(sum)} บาท\n\n${lines.join('\n')}\n\nระบบจะแจ้งพนักงานทุกคนทันที และย้อนกลับไม่ได้`
      + (noCeo.length ? `\n\n⚠️ CEO ยังไม่อนุมัติสรุปของ: ${noCeo.join(', ')}` : '');
    if (!(await confirmBox({ title: 'ยืนยันโอนแล้วหลายคน', message: msg, ok: `ยืนยันโอนแล้ว ${p.length} คน` }))) return;
    const r = await withBtn(btn, () => api.rpc('mark_exports_paid', { p_ids: p.map((c) => c.export.id) }));
    if (!r) return;
    st.sel.clear();
    if (r.paid) toast(`บันทึกการโอนแล้ว ${r.paid} คน · ${money(r.total)} บาท`);
    if ((r.skipped || []).length) {
      sheet({ title: `ข้าม ${r.skipped.length} ใบ (ยังไม่บันทึก)`,
        body: `<p class="muted text-sm">ใบเหล่านี้ไม่ได้บันทึกว่าโอนแล้ว — ใบอื่นบันทึกเรียบร้อย</p><div class="list">${r.skipped.map((x) => `<div class="row"><div class="row-main"><div class="row-title">${esc(x.name || x.id)}</div><div class="row-sub">${esc(x.reason || '')}</div></div></div>`).join('')}</div>`,
        foot: '<button class="btn btn-primary" data-x>รับทราบ</button>' });
    }
    ctx.refreshBadges();
    load();
  }

  function paintOld() {
    const box = $('ac-old'); if (!box || !st.board) return;
    const older = (st.unpaid || []).filter((e) => !(e.year === st.y && e.month === st.m));
    if (!older.length) { box.innerHTML = ''; return; }
    const sum = older.reduce((s, e) => s + (Number(e.total_amount) || 0), 0);
    box.innerHTML = `<div class="card"><div class="card-head"><h3>${icon('alert')} ค้างโอนจากเดือนอื่น <span class="badge b-pending plain">${older.length}</span></h3><span class="amount">${money(sum)}</span></div>
      <div class="list">${older.map((e) => `<div class="row click" data-act="items" data-email="${esc(e.staff_email)}" data-ym="${ymOf(e.year, e.month)}" data-name="${esc(e.staff_name)}">
        <span class="avatar sm">${esc(initials(e.staff_name))}</span>
        <div class="row-main"><div class="row-title">${esc(e.staff_name)}</div>
          <div class="row-sub">รอบ ${esc(monthLabel(e.year, e.month))} · ${money(e.item_count, 0)} รายการ · อนุมัติ ${fmtDate(e.decided_at)}</div></div>
        <div class="row-end"><span class="amount">${money(e.total_amount)}</span>
          <div class="flex gap-4"><button class="btn btn-secondary btn-sm" data-act="xls" data-id="${esc(e.id)}" aria-label="ดาวน์โหลดฟอร์ม">${icon('download', 'sm')}</button>
          ${canAct() ? `<button class="btn btn-success btn-sm" data-act="paid" data-id="${esc(e.id)}" data-name="${esc(e.staff_name)}" data-amt="${e.total_amount}" data-dept="">${icon('check', 'sm')} โอนแล้ว</button>` : ''}</div></div></div>`).join('')}</div></div>`;
  }

  // ─────────── บัญชีแก้ไขรายการเอง (ผิดนิดหน่อย ไม่ต้องตีกลับ) · สถานะไม่เปลี่ยน · ปรับยอดใบขอเบิกให้เอง ───────────
  async function editItem(r) {
    const cats = await loadCategories().catch(() => []);
    const cur = String(r.category || '').toUpperCase(), fuel = cur === 'FUEL';
    const catOpts = cats.filter((c) => c.active !== false);
    if (!catOpts.some((c) => c.code === cur)) catOpts.unshift({ code: cur, name_th: catName(cur) });
    const ymd = String(r.expense_date || '').slice(0, 10);
    return new Promise((resolve) => sheet({
      title: `แก้ไขรายการ · ${r.staff_name || ''}`,
      body: `<div class="stack-sm">
        <p class="hint">${esc(catName(r.category))} · ${money(r.amount)} บาท — สถานะไม่เปลี่ยน · ระบบบันทึกว่าแก้อะไร แจ้งพนักงานและหัวหน้า และปรับยอดในใบขอเบิกให้เอง</p>
        <div class="form-grid two">
          <div class="field"><label for="ae-cat">หมวด</label><select class="input" id="ae-cat">${catOpts.map((c) => `<option value="${esc(c.code)}" ${c.code === cur ? 'selected' : ''}>${esc(c.name_th || catName(c.code))}</option>`).join('')}</select></div>
          <div class="field"><label for="ae-date">วันที่</label><input type="date" class="input" id="ae-date" value="${esc(ymd)}"></div>
          <div class="field ${fuel ? '' : 'hidden'}" data-km><label for="ae-km">ระยะทาง (กม.)</label><input type="number" class="input" id="ae-km" inputmode="numeric" step="1" min="0" value="${r.mileage_km ?? ''}"><div class="hint">ยอดคิดตามเรทน้ำมันให้เอง</div></div>
          <div class="field ${fuel ? 'hidden' : ''}" data-amt><label for="ae-amt">ยอดเงิน (บาท)</label><input type="number" class="input" id="ae-amt" inputmode="decimal" step="0.01" min="0" value="${esc(r.amount)}"></div>
          <div class="field span-2"><label for="ae-venue">รายละเอียด</label><input class="input" id="ae-venue" maxlength="300" value="${esc(r.venue || '')}"></div>
          <div class="field span-2"><label class="req" for="ae-why">เหตุผลที่แก้ <span class="opt">พนักงานจะเห็น</span></label><input class="input" id="ae-why" maxlength="300" placeholder="เช่น ยอดตามใบเสร็จจริง 280 บาท"></div>
        </div></div>`,
      foot: `<button class="btn btn-secondary" data-x>ยกเลิก</button><button class="btn btn-primary" data-save data-busy="กำลังบันทึก…">${icon('check')} บันทึกการแก้ไข</button>`,
      onMount: (box, close) => {
        const v = (id) => box.querySelector('#' + id).value.trim();
        box.querySelector('#ae-cat').onchange = (e) => {
          const f = e.target.value === 'FUEL';
          box.querySelector('[data-km]').classList.toggle('hidden', !f); box.querySelector('[data-amt]').classList.toggle('hidden', f);
        };
        box.querySelector('[data-save]').onclick = async (e) => {
          const why = v('ae-why');
          if (!why) { toast('ใส่เหตุผลที่แก้', 'bad'); box.querySelector('#ae-why').focus(); return; }
          const u = {}, cat = v('ae-cat');
          if (cat !== String(r.category).toUpperCase()) u.category = cat;
          if (v('ae-date') && v('ae-date') !== ymd) u.expense_date = v('ae-date');
          if (cat === 'FUEL') { if (v('ae-km') !== String(r.mileage_km ?? '')) u.mileage_km = v('ae-km'); }
          else if (Number(v('ae-amt')) !== Number(r.amount)) u.amount = v('ae-amt');
          if (v('ae-venue') !== (r.venue || '')) u.venue = v('ae-venue');
          if (!Object.keys(u).length) { toast('ไม่มีอะไรเปลี่ยน', 'info'); return; }
          try {
            const res = await withBtn(e.currentTarget, () => api.rpc('acct_edit_request', { p_id: r.id, p_updates: u, p_reason: why }));
            toast(res.changed ? `แก้แล้ว · ${res.changes.join(' · ')}` : 'ไม่มีอะไรเปลี่ยน');
            close(true); resolve(true);
          } catch (err) { toastError(err); }
        };
      },
    }).done.then((x) => resolve(!!x)));
  }

  // ─────────── หน้าต่าง ───────────
  async function openItems(email, ym, name) {
    const s = sheet({ title: `รายการเบิก · ${name || email}`, wide: true, body: '<div class="flex"><span class="spin"></span><span class="muted">กำลังโหลด…</span></div>' });
    try {
      const d = await api.rpc('get_staff_claim_items', { p_staff_email: email, p_ym: ym });
      if (!s.el.isConnected) return;
      const items = d.items || [], autos = d.autoAllowance || [];
      const [y, m] = ym.split('-').map(Number);
      s.el.querySelector('.sheet-body').innerHTML = `<div class="stack-sm">
        <dl class="kv tight">
          <dt>รอบ</dt><dd>${esc(monthLabel(y, m, true))} · ${fmtDate(d.periodStart)} – ${fmtDate(d.periodEnd)}</dd>
          <dt>ที่มา</dt><dd>${d.source === 'export' ? `ตามใบขอเบิก ${d.exportStatus === 'Approved' ? statusBadge('Approved') : statusBadge(d.exportStatus || 'Pending')}` : 'บิลในเดือน (ยังไม่มีใบขอเบิก)'}</dd>
          <dt>ยอดอนุมัติ</dt><dd class="amount">${money(d.approvedTotal)} บาท</dd>
          ${Number(d.pendingTotal) > 0 ? `<dt>ยอดรออนุมัติ</dt><dd class="amount warn-text">${money(d.pendingTotal)} บาท</dd>` : ''}
          ${d.exportTotal != null ? `<dt>ยอดในใบขอเบิก</dt><dd class="amount">${money(d.exportTotal)} บาท</dd>` : ''}
          ${(d.outside || []).length ? `<dt>นอกใบขอเบิก</dt><dd class="amount muted">${money(d.outsideTotal)} บาท · ${d.outside.length} รายการ (ไม่ออกใน Excel รอบนี้)</dd>` : ''}
        </dl>
        ${items.some((r) => (r.receipt_paths || []).length) ? '<p class="hint">แตะรายการที่มีไฟล์แนบเพื่อดูใบเสร็จ</p>' : ''}
        <div class="card">${items.length || autos.length ? `<div class="list">
          ${items.map((r, i) => requestRow(r, { attrs: `data-ri="${i}"`, purpose: true }) + (canAct() && (r.status === 'Approved' || r.status === 'Pending')
            ? `<div class="row-act">${r.acct_edit_note ? `<span class="text-xs muted grow">${esc(r.acct_edit_note)}</span>` : ''}
              <button type="button" class="btn btn-ghost btn-sm" data-edit="${i}">${icon('edit', 'sm')} แก้ไข</button>
              ${r.status === 'Approved' && !String(r.batch_id || '').startsWith('AUTO-') ? `<button type="button" class="btn btn-ghost btn-sm" data-ret="${i}">${icon('rotate-ccw', 'sm')} ตีกลับให้แก้</button>` : ''}</div>` : '')).join('')}
          ${autos.map((a) => `<div class="row">${catIcon(a.category)}<div class="row-main"><div class="row-title">${esc(catName(a.category))}</div><div class="row-sub">ค่าเหมาจ่ายรายเดือน (อัตโนมัติ)</div></div>
            <div class="row-end"><span class="amount">${money(a.amount)}</span><span class="badge b-info plain">อัตโนมัติ</span></div></div>`).join('')}
        </div>` : empty({ ic: 'receipt', title: 'ไม่มีรายการ' })}</div>
        ${(d.outside || []).length ? `<div class="alert neutral">${icon('info')}<div><b>อนุมัติแล้ว แต่ไม่อยู่ในใบขอเบิกนี้ ${d.outside.length} รายการ · ${money(d.outsideTotal)} บาท</b>
          <div class="text-sm">ไม่ออกใน Excel รอบนี้ — ส่วนใหญ่เป็นบิลที่บัญชีตีกลับออกจากใบ หรือส่งหลังขอเบิก · จะไปรวมในใบขอเบิกรอบถัดไป</div></div></div>
          <div class="card"><div class="list">${d.outside.map((r, i) => requestRow(r, { attrs: `data-ro="${i}"`, purpose: true })).join('')}</div></div>` : ''}
        ${d.exportId && d.exportStatus === 'Approved' ? `<button class="btn btn-secondary btn-block" data-xls="${esc(d.exportId)}" data-busy="กำลังสร้างไฟล์…">${icon('download')} ดาวน์โหลดฟอร์มขอเบิกตัวจริง</button>` : ''}
      </div>`;
      s.el.addEventListener('click', async (e) => {
        const eb = e.target.closest('[data-edit]');
        if (eb) { if (await editItem(items[+eb.dataset.edit])) { s.close?.(); load(); openItems(email, ym, name); } return; }
        const rb = e.target.closest('[data-ret]');
        if (rb) {
          const it = items[+rb.dataset.ret];
          const why = await promptBox({ title: 'ตีกลับรายการให้แก้', label: `เหตุผล (${name || email} และหัวหน้าจะเห็น)`, required: true, ok: 'ตีกลับ', danger: true,
            hint: `${catName(it.category)} · ${money(it.amount)} บาท — รายการกลับเป็น "รออนุมัติ" ให้พนักงานแก้ แล้วหัวหน้าอนุมัติใหม่ · อยู่ในใบขอเบิกแล้วจะถูกเอาออกจากใบ (ไปรวมรอบถัดไป)` });
          if (why == null) return;
          try { await withBtn(rb, () => api.rpc('acct_return_request', { p_id: it.id, p_reason: why })); toast('ตีกลับให้พนักงานแก้แล้ว'); s.close?.(); load(); openItems(email, ym, name); }
          catch (err) { toastError(err); }
          return;
        }
        const x = e.target.closest('[data-xls]');
        if (x) { try { const meta = await withBtn(x, () => api.excel({ type: 'staff_form', kind: 'final', exportId: x.dataset.xls })); if (meta) toast(`ดาวน์โหลดแล้ว · ${meta.filename}`); } catch (err) { toastError(err); } return; }
        const r = e.target.closest('[data-ri]') || e.target.closest('[data-ro]');
        if (r) { const it = r.dataset.ri != null ? items[+r.dataset.ri] : (d.outside || [])[+r.dataset.ro]; const paths = it?.receipt_paths || []; if (paths.length) lightbox(paths, 0); else toast('รายการนี้ไม่มีไฟล์แนบ', 'info'); }
      });
    } catch (e) {
      if (s.el.isConnected) s.el.querySelector('.sheet-body').innerHTML = `<div class="alert bad">${icon('alert')}<div>${esc(e.message)}</div></div>`;
    }
  }

  // ── สรุปตามแผนก: เลือกแผนกก่อน → ดาวน์โหลด Excel / ส่งให้ CEO ตรวจเฉพาะแผนกนั้น ──
  function deptRows(b) {
    const by = {};
    for (const c of b.cards || []) {
      const d = c.department || '-';
      const o = by[d] || (by[d] = { n: 0, total: 0, waiting: 0, ready: 0, people: 0 });
      if (c.stage === 'ready' || c.stage === 'paid') { o.n++; o.total += Number(c.export?.total_amount || 0); }
      if (c.stage === 'export') o.waiting++;
      if (c.stage === 'ready') o.ready++;
      if (c.stage !== 'none') o.people++;
    }
    const zero = { n: 0, total: 0, waiting: 0, ready: 0, people: 0 };
    const all = Object.values(by).reduce((a, o) => Object.fromEntries(Object.keys(zero).map((k) => [k, a[k] + o[k]])), zero);
    return [{ d: '*', ...all }, ...(b.departments || []).slice().sort().map((d) => ({ d, ...(by[d] || zero) }))];
  }
  function ceoState(b, d) {
    const live = (b.summaries || []).filter((x) => x.status === 'Pending' || x.status === 'Approved');
    const mine = live.find((x) => x.department === d);
    if (mine) return { tag: mine.status === 'Approved' ? 'CEO อนุมัติแล้ว' : 'รอ CEO', cls: mine.status === 'Approved' ? 'b-green' : 'b-amber', block: mine.status === 'Pending' ? 'ส่งแล้ว กำลังรอ CEO' : '' };
    if (d === '*' && live.some((x) => x.department !== '*')) return { tag: '', cls: '', block: 'เดือนนี้ส่งแยกแผนกไปแล้ว — ส่งต่อทีละแผนก' };
    if (d !== '*' && live.some((x) => x.department === '*')) return { tag: 'รวมในใบทุกแผนก', cls: 'b-neutral', block: 'เดือนนี้ส่งแบบรวมทุกแผนกไปแล้ว' };
    return { tag: '', cls: '', block: '' };
  }
  async function downloadSummary(pick, btn) {
    const b = st.board;
    try { const meta = await withBtn(btn, () => api.excel({ type: 'staff_summary', ym: ymOf(b.year, b.month), dept: pick })); if (meta) toast(`ดาวน์โหลดแล้ว · ${meta.filename}`); }
    catch (err) { toastError(err); }
  }
  async function sendCeo(pick, btn, close) {
    const b = st.board, label = pick === '*' ? 'ทุกแผนก' : `แผนก ${pick}`;
    try {
      const r = await withBtn(btn, () => api.rpc('submit_summary_for_ceo', { p_ym: ymOf(b.year, b.month), p_dept: pick }));
      if (close) close(true);
      toast(`ส่งให้ CEO แล้ว · ${label} · ${r.count} คน · ${money(r.total)} บาท`);
      ctx.refreshBadges(); load();
    } catch (err) { toastError(err); }
  }
  async function deptAct(a, btn) {
    const b = st.board, pick = st.dept;
    if (a === 'dept-xls') return downloadSummary(pick, btn);
    const r = deptRows(b).find((x) => x.d === pick) || { n: 0, total: 0, waiting: 0 };
    const msg = `${deptLabel(pick)} · ${money(r.n, 0)} คน · ${money(r.total)} บาท\nCEO จะได้รับแจ้งให้ตรวจยอดของ${pick === '*' ? 'ทุกแผนก' : 'แผนกนี้'}`
      + (r.waiting ? `\n\n⚠️ ยังมี ${r.waiting} คนรออนุมัติใบขอเบิก — ไม่รวมในสรุปนี้` : '');
    if (!(await confirmBox({ title: 'ส่งสรุปให้ CEO', message: msg, ok: 'ส่งให้ CEO' }))) return;
    return sendCeo(pick, btn);
  }
  // เลือกได้หลายแผนก (Excel) · ส่ง CEO ได้เฉพาะแผนกเดียว / ทุกแผนก · ติ๊ก "รวมรายการที่หัวหน้าอนุมัติแล้ว" (ไม่ใช่เอกสารที่ CEO เซ็น)
  function openSummarySheet(mode) {
    const b = st.board, rows = deptRows(b);
    let picks = new Set([rows.some((r) => r.d === st.dept) ? st.dept : '*']), pending = false;
    const pickKey = () => (picks.has('*') || !picks.size ? '*' : rows.filter((r) => picks.has(r.d)).map((r) => r.d).join(','));
    const pickLabel = () => (pickKey() === '*' ? 'ทุกแผนก' : [...picks].join(', '));
    const rowHtml = (r) => {
      const cs = ceoState(b, r.d), on = picks.has(r.d);
      return `<label class="opt-row ${on ? 'on' : ''}"><input type="checkbox" name="sum-dept" value="${esc(r.d)}" ${on ? 'checked' : ''}>
        <div class="grow"><div class="bold">${r.d === '*' ? 'ทุกแผนก (รวมเป็นใบเดียว)' : esc(r.d)}</div>
          <div class="text-sm muted">${money(r.n, 0)} คน · ${money(r.total)} บาท${r.waiting ? ` · <span class="amber-text">รออนุมัติ Export ${money(r.waiting, 0)} คน</span>` : ''}</div></div>
        ${cs.tag ? `<span class="badge ${cs.cls}">${esc(cs.tag)}</span>` : ''}</label>`;
    };
    sheet({
      title: `สรุปยอด ${monthLabel(b.year, b.month, true)}`,
      body: `<div class="stack-sm">
        <p class="muted text-sm">ติ๊กแผนก (เลือกได้หลายแผนก) แล้ว <b>ดาวน์โหลด Excel</b> เพื่อพิมพ์ — ส่งให้ CEO ตรวจได้ทีละแผนก หรือทุกแผนก · ยอดมาจากใบขอเบิกที่อนุมัติแล้ว (รวมที่โอนแล้ว)</p>
        <div class="opt-list">${rows.map(rowHtml).join('')}</div>
        <label class="check"><input type="checkbox" data-pending> รวมรายการที่หัวหน้าอนุมัติแล้ว แต่ยังไม่มีใบขอเบิกที่อนุมัติ <span class="text-xs muted">(ชื่อมี * · ใช้ดูยอดก่อน ไม่ใช่เอกสารให้ CEO เซ็น)</span></label>
        <div class="alert neutral hidden" data-why>${icon('info')}<div data-whyt></div></div>
        ${!b.ceoConfigured ? `<div class="alert warn">${icon('alert')}<div>ยังไม่ได้ตั้งค่าอีเมล CEO (CEO_EMAIL) — ส่งให้ CEO ไม่ได้</div></div>` : ''}
      </div>`,
      foot: `<button class="btn ${mode === 'print' ? 'btn-primary' : 'btn-secondary'}" data-xls data-busy="กำลังสร้างไฟล์…">${icon('download')} ดาวน์โหลด Excel</button>
        ${canAct() ? `<button class="btn ${mode === 'ceo' ? 'btn-primary' : 'btn-secondary'}" data-ceo data-busy="กำลังส่ง…">${icon('crown')} ส่งให้ CEO ตรวจ</button>` : ''}`,
      onMount: (box, close) => {
        const sync = () => {
          box.querySelectorAll('.opt-row').forEach((l) => { const i = l.querySelector('input'); i.checked = picks.has(i.value); l.classList.toggle('on', i.checked); });
          const key = pickKey(), one = key === '*' || !key.includes(',');
          const sel = rows.filter((x) => (key === '*' ? x.d === '*' : picks.has(x.d)));
          const n = sel.reduce((s, x) => s + x.n, 0), cs = one ? ceoState(b, key) : { block: '' };
          const why = !canAct() ? '' : !b.ceoConfigured ? 'ยังไม่ได้ตั้งค่าอีเมล CEO' : !one ? 'ส่งให้ CEO ได้ทีละแผนก หรือทุกแผนก' : pending ? 'ติ๊ก "รวมรายการที่หัวหน้าอนุมัติแล้ว" อยู่ — เอาออกก่อนส่ง CEO'
            : cs.block || (n === 0 ? 'แผนกนี้ยังไม่มีใบขอเบิกที่อนุมัติแล้วในเดือนนี้' : '');
          const ceoBtn = box.querySelector('[data-ceo]');
          if (ceoBtn) { ceoBtn.disabled = !!why; ceoBtn.innerHTML = `${icon('crown')} ส่ง ${one ? esc(pickLabel()) : 'แผนก'} ให้ CEO ตรวจ`; }
          box.querySelector('[data-xls]').innerHTML = `${icon('download')} Excel ${esc(pickLabel())}`;
          box.querySelector('[data-xls]').disabled = !picks.size || (n === 0 && !pending);
          box.querySelector('[data-why]').classList.toggle('hidden', !why || why === 'ยังไม่ได้ตั้งค่าอีเมล CEO');
          box.querySelector('[data-whyt]').textContent = why;
        };
        box.addEventListener('change', (e) => {
          if (e.target.matches('[data-pending]')) { pending = e.target.checked; return sync(); }
          if (e.target.name !== 'sum-dept') return;
          const v = e.target.value;
          if (v === '*') picks = new Set(e.target.checked ? ['*'] : []);
          else { picks.delete('*'); if (e.target.checked) picks.add(v); else picks.delete(v); }
          if (!picks.size) picks.add('*');
          sync();
        });
        sync();
        box.querySelector('[data-xls]').onclick = (e) => downloadSummary(pickKey() + (pending ? '|pending' : ''), e.currentTarget);
        const ceoBtn = box.querySelector('[data-ceo]');
        if (ceoBtn) ceoBtn.onclick = (e) => sendCeo(pickKey(), e.currentTarget, close);
      },
    });
  }

  async function act(t) {
    const a = t.dataset.act;
    try {
      if (a === 'dept-xls' || a === 'dept-ceo') return deptAct(a, t);
      if (a === 'items') return openItems(t.dataset.email, t.dataset.ym || ymOf(st.y, st.m), t.dataset.name);
      if (a === 'sum') { if (!st.board.ceoConfigured && t.dataset.mode === 'ceo') { toast('ยังไม่ได้ตั้งค่าอีเมล CEO (CEO_EMAIL)', 'bad'); return; } return openSummarySheet(t.dataset.mode); }
      if (a === 'humansoft') {
        // ตาราง Humansoft: เติมยอดลงแม่แบบนำเข้างวดพิเศษ ตามรหัสพนักงาน · คนที่หารหัสไม่เจออยู่ชีต "ตรวจ"
        const meta = await withBtn(t, () => api.excel({ type: 'humansoft', ym: ymOf(st.y, st.m) }));
        if (meta) toast(`ดาวน์โหลดแล้ว · ${money(meta.people || 0, 0)} คน · ${money(meta.total || 0)} บาท${meta.missing ? ` · หารหัสไม่เจอ ${meta.missing} คน (ดูชีต "ตรวจ")` : ''}`, meta.missing ? 'bad' : 'ok');
        return;
      }
      if (a === 'msbc-exp') {
        // MSBC ฝั่ง Expense: ใบขอเบิกที่อนุมัติแล้วของเดือนที่เลือก · แถวที่ต้องตรวจเป็นสีเหลือง (ดูชีต Check)
        const meta = await withBtn(t, () => api.excel({ type: 'msbc_expense', ym: ymOf(st.y, st.m) }));
        if (meta) toast(`ดาวน์โหลดแล้ว · ${money(meta.count || 0, 0)} แถว · ${money(meta.total || 0)} บาท${meta.issues ? ` · ต้องตรวจ ${meta.issues} แถว (สีเหลือง)` : ''}`);
        return;
      }
      if (a === 'xls') {
        const meta = await withBtn(t, () => api.excel({ type: 'staff_form', kind: 'final', exportId: t.dataset.id }));
        if (meta) toast(`ดาวน์โหลดแล้ว · ${meta.filename}`);
        return;
      }
      if (a === 'sel') { if (t.checked) st.sel.add(t.dataset.id); else st.sel.delete(t.dataset.id); return syncBulk(); }
      if (a === 'selall') {
        const ids = [...el.querySelectorAll('[data-act="sel"]')].map((x) => x.dataset.id);
        if (t.checked) ids.forEach((id) => st.sel.add(id)); else ids.forEach((id) => st.sel.delete(id));
        return syncBulk();
      }
      if (a === 'selclear') { st.sel.clear(); return syncBulk(); }
      if (a === 'paid-bulk' && canAct()) return paidBulk(t);
      if (a === 'paid' && canAct()) {
        // เตือนถ้า CEO ยังไม่อนุมัติสรุปของเดือนนี้ (ไม่บล็อก)
        const sums = st.board?.summaries || [];
        const dept = t.dataset.dept;
        const ceoOk = dept === '' || sums.some((s) => s.status === 'Approved' && (s.department === '*' || s.department === dept));
        const msg = `${t.dataset.name} · ${money(t.dataset.amt)} บาท\nระบบจะแจ้งพนักงานทันที และย้อนกลับไม่ได้${ceoOk ? '' : '\n\n⚠️ CEO ยังไม่อนุมัติสรุปของเดือนนี้'}`;
        if (!(await confirmBox({ title: 'ยืนยันโอนเงินแล้ว', message: msg, ok: 'ยืนยันโอนแล้ว' }))) return;
        await api.rpc('mark_export_paid', { p_id: t.dataset.id });
        toast('บันทึกการโอนแล้ว');
        ctx.refreshBadges();
        load();
      }
    } catch (e) { toastError(e); }
  }

  await load();

  const search = debounce((v) => { st.q = v; const pos = el.querySelector('#ac-q')?.selectionStart; paintList(); const q = el.querySelector('#ac-q'); if (q) { q.focus(); q.setSelectionRange(pos, pos); } }, 200);
  const offs = [
    on(el, 'click', '[data-act]', (e, t) => act(t)),
    on(el, 'click', '[data-filter]', (e, t) => { st.filter = t.dataset.filter; paintList(); }),
    on(el, 'click', '[data-mprev],[data-mnext]', (e, t) => {
      [st.y, st.m] = shiftMonth(st.y, st.m, t.hasAttribute('data-mprev') ? -1 : 1);
      st.filter = null;
      $('ac-list').innerHTML = '<div class="card"><div class="skel-row"><div class="skel a"></div><div class="skel b"></div><div class="skel c"></div></div><div class="skel-row"><div class="skel a"></div><div class="skel b"></div><div class="skel c"></div></div></div>';
      load();
    }),
    on(el, 'input', '#ac-q', (e, t) => search(t.value)),
    on(el, 'click', '[data-pick-dept]', (e, t) => { st.dept = t.dataset.pickDept; saveDept(st.dept); paintList(); }),
  ];
  return () => offs.forEach((f) => f());
}

// แถวพนักงาน 1 คน
function cardRow(c, canAct = true, sel = null) {
  const e = c.export || {};
  const [stl, stc] = STAGE[c.stage] || [c.stage, 'b-neutral'];
  let detail = '', amt = null, actions = '';
  if (c.stage === 'ready') {
    detail = `อนุมัติโดย ${e.approver_name || '-'} · ${c.days ? `รอโอน ${c.days} วัน` : 'อนุมัติวันนี้'} · ${money(e.item_count, 0)} รายการ`;
    amt = e.total_amount;
    actions = `<button class="btn btn-secondary btn-sm" data-act="xls" data-id="${esc(e.id)}" aria-label="ดาวน์โหลดฟอร์ม">${icon('download', 'sm')}</button>
      ${canAct ? `<button class="btn btn-success btn-sm" data-act="paid" data-id="${esc(e.id)}" data-name="${esc(c.fullName || c.name)}" data-amt="${e.total_amount}" data-dept="${esc(c.department || '')}">${icon('check', 'sm')} ยืนยันโอนแล้ว</button>` : ''}`;
  } else if (c.stage === 'export') {
    detail = `รอ ${e.approver_name || 'ผู้อนุมัติ'} อนุมัติ${c.days ? ` · ${c.days} วันแล้ว` : ''} · ${money(e.item_count, 0)} รายการ`;
    amt = e.total_amount;
  } else if (c.stage === 'paid') {
    detail = `โอนเมื่อ ${fmtDate(e.paid_at)}${e.paid_by_name ? ' โดย ' + e.paid_by_name : ''}`;
    amt = e.total_amount;
    actions = `<button class="btn btn-secondary btn-sm" data-act="xls" data-id="${esc(e.id)}" aria-label="ดาวน์โหลดฟอร์ม">${icon('download', 'sm')}</button>`;
  } else if (c.stage === 'bills') {
    detail = `บิลรออนุมัติ ${c.pendingCount} รายการ (${money(c.pendingAmount, 0)}) · รอ ${c.pendingWith || 'หัวหน้า'}`;
    amt = c.unclaimedAmount + c.pendingAmount;
  } else if (c.stage === 'unrequested') {
    detail = `อนุมัติแล้ว ${c.unclaimedCount} รายการ · ยังไม่ส่งขอเบิกรายเดือน`;
    amt = c.unclaimedAmount;
  } else detail = 'ไม่มีบิลในเดือนนี้';
  const extra = [];
  if (c.stage !== 'bills' && c.pendingCount > 0 && c.stage !== 'none') extra.push(`มีบิลรออนุมัติอีก ${c.pendingCount} รายการ`);
  if (c.olderCount > 0) extra.push(`บิลเก่าค้าง ${c.olderCount} รายการ (${money(c.olderAmount, 0)})`);
  const pick = sel && canAct && c.stage === 'ready' && e.id
    ? `<input type="checkbox" class="ac-check" data-act="sel" data-id="${esc(e.id)}" ${sel.has(e.id) ? 'checked' : ''} aria-label="เลือก ${esc(c.fullName || c.name)}">` : '';
  return `<div class="row click" data-act="items" data-email="${esc(c.staffEmail)}" data-name="${esc(c.fullName || c.name)}">
    ${pick}<span class="avatar sm">${esc(initials(c.name))}</span>
    <div class="row-main"><div class="row-title">${esc(c.fullName || c.name)} <span class="muted text-sm">· ${esc(c.department || '-')}</span></div>
      <div class="row-sub">${esc(detail)}</div>
      ${extra.length ? `<div class="row-sub warn-text">${esc(extra.join(' · '))}</div>` : ''}</div>
    <div class="row-end">${amt != null ? `<span class="amount">${money(amt)}</span>` : ''}<span class="badge ${stc}">${esc(stl)}</span>
      ${actions ? `<div class="flex gap-4">${actions}</div>` : ''}</div>
  </div>`;
}
