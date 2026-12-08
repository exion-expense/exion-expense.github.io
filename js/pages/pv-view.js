// ใบสำคัญจ่าย 1 ใบ — ขั้นอนุมัติ / กดอนุมัติ-ตีกลับ / บัญชี 1 เลือก VAT + หัก ณ ที่จ่ายหลายอัตรา / ส่วนของบัญชี (รอบจ่าย · วันที่ + No. ของบัญชี · แก้ไข · สลิป)
// จ่ายเงิน (+ สลิปโอน) / เคลียร์ advance / พิมพ์ใบฟ้า
import { api, money, fmtDate, fmtDateTime, esc, todayYMD, catName, loadPettyCategories } from '../core.js?v=10.4.39';
import { icon, catIcon, toast, toastError, confirmBox, promptBox, busy, withBtn, sheet, thumbs, hydrateThumbs, receiptPicker, errorBox, skeleton, on, $, $$ } from '../ui.js?v=10.4.39';
import { DOCS, KIND, isTest, stageBadge, kindBadge, roundBadge, roundLabel, whtLines, remarkText, deptInfo, lineDept, roundNet, roundAdj, roundText, roundSeg, voucherHtml, hydrateSigs, printVoucher, PRINT_SIZES, PRINT_ORIENTS, PRINT_COLORS, printPrefs, savePrintPrefs, clrSummaryHtml } from './pv-common.js?v=10.4.39';

const ACT = { skip: 'ข้ามขั้น', reroute: 'ส่งกลับไปตรวจสอบ', submit: 'ส่งใบเบิก', resubmit: 'แก้แล้วส่งใหม่', approve: 'อนุมัติ', reject: 'ตีกลับ', pay: 'จ่ายเงิน', cancel: 'ยกเลิก',
  adv_clear: 'ส่งเคลียร์', adv_back: 'ตีกลับการเคลียร์', adv_ok: 'เคลียร์เรียบร้อย', adv_extra: 'ส่งใบส่วนเกิน', clr: 'ตารางเคลียร์', clr_return: 'แจ้งโอนคืน', edit: 'แก้ไขใบ', receipt: 'แนบใบเสร็จ', round: 'เลือกรอบจ่าย', slip: 'แนบสลิป' };
const CLR_ST = { Pending: 'รออนุมัติ', Approved: 'อนุมัติครบ', Paid: 'เรียบร้อย', Returned: 'ถูกตีกลับ', Cancelled: 'ยกเลิก' };   // สถานะใบเคลียร์ (แสดงในใบ advance)
const WHT_RATES = [1, 3, 5];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// พิมพ์ใบฟ้าได้ตั้งแต่ถึงขั้นบัญชี (ลายเซ็นเติมตามคนที่อนุมัติแล้ว)
// ขั้นบัญชีแรกในสาย = บัญชี 1 ตามปกติ · ใบที่บัญชี 2 / บัญชี 1 กรอกเอง (ข้ามบัญชี 1) = ขั้นบัญชี 2 / 3 แรกที่เจอ
function canPrint(v) {
  if (['Approved', 'Paid'].includes(v.status)) return true;
  const f = (v.steps || []).findIndex((s) => ['fin1', 'fin2', 'fin3'].includes(s.k));
  return v.status === 'Pending' && f >= 0 && v.step >= f;
}

export async function render(ctx) {
  const { el, query } = ctx;
  const id = query.id;
  if (!id) { ctx.go('/pv'); return; }
  // vat: null = ยังไม่เลือก · wht: null = ยังไม่เลือก / [] = ไม่หัก / [{rate, base}]
  const st = { v: null, vat: null, wht: null, rnd: '', clr: null, slip: null, slip2: null, rcpt2: null, ret: null, cash: null, adv: null };   // adv: ข้อมูลตารางเคลียร์ advance (0078)   // rnd: ปัดเศษ '' / DOWN / UP
  // 0082: ใบเคลียร์ = ใบฟ้าที่ออกจากตารางเคลียร์ (cv) · wadv = ใบเคลียร์ที่หักลบกับใบ advance (ยอดใบ = ใช้จริง − advance · ใช้ไม่ถึง = 0 + โอนคืน)
  const cv = () => (st.adv?.clr && !st.adv.draft && st.v?.kind !== 'ADV' ? st.adv : null);
  const wadv = () => { const a = cv(); return a && !a.direct && a.advId ? a : null; };
  const zeroNet = () => !!wadv() && Number(st.v.amount) === 0;      // ไม่มียอดต้องจ่าย → บัญชี "ปิดใบ" แทนการจ่ายเงิน
  // ใบฟ้าสำหรับดู / พิมพ์: ใบเคลียร์ที่มี advance แสดง ยอดใช้จริง − หัก advance = ยอดจ่ายเพิ่ม (+ บรรทัดโอนคืน)
  const voucherData = () => { const a = wadv(); return a ? { ...st.v, clrAdv: { advId: a.advId, advance: Number(a.amount) || 0, actual: Number(a.actual) || 0, returnDue: Number(a.returnDue) || 0 } } : st.v; };

  async function load() {
    try {
      [st.v] = await Promise.all([api.rpc('get_pv', { p_id: id }), loadPettyCategories().catch(() => [])]);
      if (!ctx.alive()) return;
      ctx.setTitle(st.v.id);
      // ตั้งค่า VAT / หัก ณ ที่จ่ายให้ล่วงหน้า เฉพาะเมื่อค่าในใบ "ยังใช้ได้":
      //  · บัญชี 1 เลือกไว้หลังการส่งครั้งล่าสุด · หรือมีค่าในใบจริง (บัญชี 1 เบิกเองแล้วใส่มา · 0056) → ให้คนตรวจยืนยัน
      //  · ใบถูกตีกลับแล้วส่งใหม่ = ค่าเดิมถูกล้างเป็น 0 (ตั้งแต่ 0064 ตีกลับ = กลับไปหาคนเบิกเสมอ) → ห้ามเดาว่า "ไม่มี VAT / ไม่หัก"
      //    ให้บัญชี 1 เลือกใหม่ทุกครั้ง (เดิม: เห็น "ไม่มี / ไม่หัก" ถูกเลือกไว้ให้ กดอนุมัติได้ทันที → ยอดจ่ายผิด)
      const hist = st.v.history || [];
      let lastSend = -1; hist.forEach((h, i) => { if (h.act === 'submit' || h.act === 'resubmit') lastSend = i; });
      const fin1After = hist.some((h, i) => i > lastSend && h.act === 'approve' && h.label === 'บัญชี 1');
      if (st.v.isFin1Step && st.vat == null && (fin1After
          || Number(st.v.vatRate) > 0 || whtLines(st.v).length > 0 || !!st.v.roundMode)) {
        st.vat = Number(st.v.vatRate) || 0; st.wht = whtLines(st.v).map((w) => ({ rate: Number(w.rate), base: Number(w.base) })); st.rnd = st.v.roundMode || '';
      }
      st.cash = (st.v.canPay || st.v.canSetRound) ? await api.rpc('get_pv_cash_check', {}, { quiet: true }).catch(() => null) : null;
      // ตารางเคลียร์: ใบ advance เอง หรือใบส่วนเกินที่สร้างจากการเคลียร์ (ดูตารางของ advance ต้นทาง) · ฐานข้อมูลยังไม่มี (ยังไม่รัน 0078) = null → ใช้แบบเดิม
      //  0079: ใบฟ้าที่ออกจากตารางเคลียร์แบบไม่มีใบ advance (ประวัติมี act = clr) → ตารางอยู่ในใบนี้เอง (st.adv.direct)
      const fromAdv = st.v.kind !== 'ADV' && (st.v.history || []).some((h) => h.act === 'clr' || /^สร้างจากการเคลียร์ /.test(h.label || ''));
      st.adv = (st.v.kind === 'ADV' && st.v.status === 'Paid') || fromAdv ? await api.rpc('get_pv_adv', { p_id: st.v.id }, { quiet: true }).catch(() => null) : null;
      if (ctx.alive()) paint();
    } catch (e) { if (ctx.alive()) errorBox(el, e, load); }
  }
  const after = async (msg) => { if (msg) toast(msg); ctx.refreshBadges(); await load(); };

  function paint() {
    const v = st.v;
    const steps = v.steps || [];
    const done = (s) => s.state === 'done';
    const nowIdx = v.status === 'Pending' ? v.step : -1;
    const payDone = v.status === 'Paid', payNow = v.status === 'Approved';
    const W = whtLines(v), dpt = deptInfo(v);
    const wa = wadv(), zero = zeroNet();
    el.innerHTML = `
    <div class="stack">
      <div class="card pad stack-sm">
        <div class="flex between wrap gap-8">
          <div class="stack-sm" style="gap:4px"><div class="flex wrap gap-8"><b class="mono text-lg">${esc(v.id)}</b>${isTest(v.id) ? '<span class="badge b-pending">ข้อมูลทดลอง</span>' : ''}${kindBadge(v.kind)}${v.isOffice ? '<span class="badge b-info plain">Office expenses</span>' : ''}${st.adv?.direct ? '<span class="badge b-info plain">เคลียร์ advance · ไม่มีใบ advance</span>' : wa ? `<a class="badge b-info plain" href="#/pv/view?id=${encodeURIComponent(wa.advId)}">เคลียร์ advance ${esc(wa.advId)}</a>` : ''}</div>
            <div><b>${esc(v.supplier || v.payee)}</b></div>
            <div class="text-sm muted">${esc(v.requesterName)}${v.department ? ' · ' + esc(v.department) : ''}${v.onBehalfBy ? ` · <span class="badge b-info plain">กรอกโดย ${esc(v.onBehalfBy)}</span>` : ''} · ${fmtDateTime(v.createdAt)}</div></div>
          <div class="text-right"><div class="callout-amount"><span class="v amount">${money(v.amount)}</span><span class="muted">บาท</span></div>
            ${wa ? `<div class="text-xs muted">${Number(wa.returnDue) > 0 ? `ไม่มียอดจ่าย · พนักงานโอนคืน ${money(wa.returnDue)}` : Number(wa.net) > 0 ? `จ่ายเพิ่ม = ใช้จริง ${money(wa.actual)} − advance ${money(wa.amount)}` : 'ยอดตรงกับ advance · ไม่มียอดจ่าย'}</div>` : ''}
            <div class="flex wrap gap-8" style="justify-content:flex-end">${zero && v.stage === 'pay' ? `<span class="badge b-violet">${Number(wa.returnDue) > 0 ? 'รอบัญชีรับเงินคืน' : 'รอบัญชีปิดใบ'}</span>` : zero && v.stage === 'paid' ? '<span class="badge b-paid">เคลียร์เรียบร้อย</span>' : stageBadge(v)}${v.stage === 'pay' || zero ? '' : roundBadge(v)}</div></div>
        </div>
        <div class="pv-progress">${steps.map((s, i) => `<div class="pv-ps ${done(s) ? 'done' : i === nowIdx ? 'now' : ''}">
            <span class="dot">${done(s) ? icon('check', 'sm') : ''}</span><span class="t">${esc(s.label)}</span>
            <span class="n">${done(s) ? esc(s.byName) : ''}</span>${done(s) && s.at ? `<span class="d">${fmtDate(s.at)}</span>` : ''}</div>`).join('')}
          <div class="pv-ps ${payDone ? 'done' : payNow ? 'now' : ''}"><span class="dot">${payDone ? icon('check', 'sm') : ''}</span><span class="t">${zero ? (Number(wa.returnDue) > 0 ? 'รับเงินคืน' : 'ปิดใบ') : v.payRound === 'D20' ? 'โอนรอบ 20' : 'จ่ายเงิน'}</span>
            <span class="n">${payDone ? esc(v.paidBy || '') : ''}</span>${payDone ? `<span class="d">${fmtDate(v.paidAt)}</span>` : v.payRound === 'D20' && v.payDue ? `<span class="d">${fmtDate(v.payDue)}</span>` : ''}</div>
        </div>
        ${v.status === 'Returned' || (v.status === 'Pending' && v.remark) ? `<div class="alert ${v.status === 'Returned' ? 'bad' : 'warn'}">${icon('alert')}<div><b>${v.status === 'Returned' ? 'ถูกตีกลับให้แก้' : 'ถูกตีกลับมาที่ขั้นนี้'}:</b> ${esc(v.remark)}</div></div>` : ''}
        ${v.advOverdue ? `<div class="alert bad">${icon('clock')}<div>เลยกำหนดเคลียร์ advance (${fmtDate(v.advDue)}) — ส่งใบเสร็จด้านล่าง</div></div>` : v.kind === 'ADV' && v.advDue && v.advClear !== 'Cleared' ? `<div class="alert warn">${icon('clock')}<div>ต้องเคลียร์ advance ภายใน <b>${fmtDate(v.advDue)}</b></div></div>` : ''}
      </div>

      ${actionCard(v)}
      ${advCard(v)}
      ${finCard(v)}

      <div class="card pad stack-sm">
        <div class="flex between wrap"><b>รายละเอียด</b>${canPrint(v) ? `<button type="button" class="btn btn-secondary btn-sm" data-act="voucher">${icon('file', 'sm')} ใบฟ้า / พิมพ์</button>`
          : cv() && v.status !== 'Cancelled' ? `<button type="button" class="btn btn-secondary btn-sm" data-act="voucher">${icon('file', 'sm')} ดูตัวอย่างใบฟ้า</button>` : '<span class="text-xs muted">พิมพ์ใบฟ้าได้ตั้งแต่ขั้นบัญชี 1</span>'}</div>
        <dl class="kv">${[
          ['Supplier', v.supplier], ['จ่ายให้', v.payee], ['ธนาคาร', v.payBank], ['เลขบัญชี', v.payAccount], ['Job No.', v.jobNo], ['PO No.', v.poNo], ['Cost sheet No.', v.costSheetNo],
          [v.kind === 'ADV' ? 'วันที่จะใช้' : 'วันที่', v.expenseDate ? fmtDate(v.expenseDate) : ''], ['วันที่จัดส่งสินค้า', v.deliveryDate ? fmtDate(v.deliveryDate) : ''],
          ['หมายเหตุ', remarkText(v)], ['แผนก (ใบฟ้า)', dpt.mixed ? `${dpt.label} (แยกตามบรรทัด)` : v.deptCode ? `${v.deptName}${v.deptName !== v.deptCode ? ' · ' + v.deptCode : ''}` : ''],
          ['รอบจ่าย', roundLabel(v)], ['No. (เลขของบัญชี)', v.docId], ['วันที่ (หัวใบ)', v.docDate ? fmtDate(v.docDate) : ''], ['ประเภท', KIND[v.kind]],
        ].filter(([, x]) => x).map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>
        <div class="table-wrap" style="max-height:none"><table class="tbl"><thead><tr><th>#</th><th>หมวด</th><th>รายการ</th><th class="r">จำนวนเงิน</th></tr></thead><tbody>
          ${(v.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td><span class="flex gap-8 nowrap" style="align-items:center">${catIcon(l.category, 28)}${esc(catName(l.category))}</span></td><td>${esc(l.description) || '<span class="muted">-</span>'}${dpt.mixed ? ` <span class="badge plain">${esc(lineDept(v, l))}</span>` : ''}</td><td class="r">${money(l.amount)}</td></tr>`).join('')}
          <tr><td></td><td></td><td class="muted">ยอดก่อน VAT</td><td class="r">${money(v.base)}</td></tr>
          ${Number(v.vatAmount) ? `<tr><td></td><td></td><td class="muted">VAT ${Number(v.vatRate)}%</td><td class="r">${money(v.vatAmount)}</td></tr>` : ''}
          ${W.map((w) => `<tr><td></td><td></td><td class="muted">หัก ณ ที่จ่าย ${Number(w.rate)}% · ฐาน ${money(w.base)}</td><td class="r">(${money(w.amount)})</td></tr>`).join('')}
          ${roundAdj(v) ? `<tr><td></td><td></td><td class="muted">ปัดเศษสตางค์</td><td class="r">${roundText(roundAdj(v))}</td></tr>` : ''}
        </tbody><tfoot><tr><td></td><td></td><td>ยอดจ่ายสุทธิ</td><td class="r">${money(v.amount)}</td></tr></tfoot></table></div>
      </div>

      ${filesCard(v)}

      <div class="card pad stack-sm"><b>ประวัติ</b>
        <div class="pv-history">${(v.history || []).slice().reverse().map((h) => `<div class="it ${h.act === 'reject' || h.act === 'adv_back' ? 'bad' : h.act === 'pay' || h.act === 'adv_ok' ? 'ok' : ''}">
          <span class="dot"></span><div class="grow"><b>${esc(h.name || h.by)}</b> · ${esc(ACT[h.act] || h.act)}${h.label && !['submit', 'resubmit', 'edit'].includes(h.act) ? ' · ' + esc(h.label) : ''}
          ${h.remark ? `<div class="text-sm muted">${h.act === 'edit' ? esc(h.remark) : `“${esc(h.remark)}”`}</div>` : ''}</div><span class="text-xs muted nowrap">${fmtDateTime(h.at)}</span></div>`).join('')}</div>
      </div>
    </div>`;
    hydrateThumbs(el);
    const pick = (sel) => { const n = $(sel, el); return n ? receiptPicker(n, { max: 10 }) : null; };
    st.clr = pick('[data-clrpick]'); st.slip = pick('[data-slippick]'); st.slip2 = pick('[data-slip2pick]'); st.rcpt2 = pick('[data-rcpt2pick]');
    const rp = $('[data-retpick]', el); st.ret = rp ? receiptPicker(rp, { max: 3, existing: st.adv?.returnPaths || [] }) : null;   // สลิปโอนคืนบริษัท (ที่แนบไว้แล้วขึ้นให้)
  }

  // ─────────────── VAT / หัก ณ ที่จ่าย (บัญชี 1) ───────────────
  function taxTotals(v) {
    const b = Number(v.base) || 0, va = st.vat ? r2(b * st.vat / 100) : 0;
    const wa = (st.wht || []).reduce((s, w) => s + r2((Number(w.base) || 0) * w.rate / 100), 0);
    const raw = r2(b + va - r2(wa)), net = roundNet(raw, st.rnd);
    return { b, va, wa: r2(wa), raw, net, adj: r2(net - raw) };
  }
  function vatCalc(v) {
    const t = taxTotals(v);
    return `${money(t.b)} ${st.vat ? `+ VAT ${money(t.va)}` : ''} ${t.wa ? `− หัก ณ ที่จ่าย ${money(t.wa)}` : ''} = ${t.adj ? `${money(t.raw)} · ปัดเศษ ${roundText(t.adj)} = ` : ''}<b class="amount">${money(t.net)}</b> บาท`;
  }
  function taxBox(v) {
    const vat = st.vat, W = st.wht;
    return `<div class="flex wrap gap-16">
        <div><div class="text-sm muted mb-8">VAT</div><div class="seg"><button type="button" data-vat="0" class="${vat === 0 ? 'on' : ''}">ไม่มี</button><button type="button" data-vat="7" class="${vat === 7 ? 'on' : ''}">7%</button></div></div>
        <div><div class="text-sm muted mb-8">หัก ณ ที่จ่าย</div><div class="seg"><button type="button" data-whtmode="none" class="${W && !W.length ? 'on' : ''}">ไม่หัก</button><button type="button" data-whtmode="on" class="${W?.length ? 'on' : ''}">หัก ณ ที่จ่าย</button></div></div>
      </div>
      ${W?.length ? `<div class="pv-wht">${W.map((w, i) => `<div class="pv-wht-row" data-whti="${i}">
          <div class="seg sm">${WHT_RATES.map((r) => `<button type="button" data-whtrate="${r}" class="${w.rate === r ? 'on' : ''}">${r}%</button>`).join('')}</div>
          <div class="input-group has-pre"><span class="pre">ฐาน</span><input type="number" class="input" data-whtbase inputmode="decimal" step="0.01" min="0" aria-label="ยอดฐานหัก ณ ที่จ่าย" value="${w.base || ''}"></div>
          <span class="amount nowrap" data-whtamt>${money(r2((Number(w.base) || 0) * w.rate / 100))}</span>
          <button type="button" class="btn-icon sm" data-whtrm="${i}" aria-label="ลบบรรทัดหัก ณ ที่จ่าย">${icon('trash')}</button></div>`).join('')}
        <button type="button" class="btn btn-ghost btn-sm" data-act="wht-add">${icon('plus', 'sm')} เพิ่มอีกอัตรา</button></div>` : ''}
      <div data-rndbox>${roundSeg(taxTotals(v).raw, st.rnd)}</div>
      <div class="text-sm" data-vatcalc>${vatCalc(v)}</div>`;
  }
  const repaintTax = () => { const b = $('[data-taxbox]', el); if (b) b.innerHTML = taxBox(st.v); };
  function whtLeft() { return r2((Number(st.v.base) || 0) - (st.wht || []).reduce((s, w) => s + (Number(w.base) || 0), 0)); }
  function taxError() {
    if (st.vat == null) return 'เลือก VAT ก่อน';
    if (st.wht == null) return 'เลือกหัก ณ ที่จ่าย (หรือ "ไม่หัก") ก่อน';
    if (st.wht.some((w) => !(Number(w.base) > 0))) return 'ใส่ยอดฐานหัก ณ ที่จ่ายให้ครบ';
    if (whtLeft() < -0.004) return 'ยอดฐานหัก ณ ที่จ่ายรวมเกินยอดก่อน VAT';
    return '';
  }

  function actionCard(v) {
    const parts = [];
    const c0 = cv(), wa = wadv(), zero = zeroNet(), R = Number(wa?.returnDue) || 0;
    // สรุปยอดของใบเคลียร์ (บรรทัดเดียว) — ใช้ในการ์ดของคนอนุมัติ / บัญชี / คนเบิก
    const clrLine = !c0 ? '' : wa
      ? `รับ advance ${money(wa.amount)} · ใช้จริง <b>${money(wa.actual)}</b> → ${R > 0 ? `เหลือ ต้องโอนคืนบริษัท <b>${money(R)}</b> บาท` : Number(wa.net) > 0 ? `ใช้เกิน บริษัทจ่ายเพิ่ม <b>${money(wa.net)}</b> บาท` : 'ยอดตรงกับ advance'}`
      : `จ่ายไปก่อน ไม่มีใบ advance · ใช้จริง <b>${money(c0.actual)}</b> บาท (${(c0.rows || []).length} รายการ)`;
    // คนอนุมัติ (หัวหน้า / ผู้บริหาร / บัญชี): ดูตัวอย่างใบฟ้า + Excel ของตารางได้ก่อนกดอนุมัติ
    if (v.canAct && c0) parts.push(`<div class="stack-sm"><b>ดูก่อนอนุมัติ</b><div class="text-sm">${clrLine}</div>
      <div class="btn-row"><button type="button" class="btn btn-secondary" data-act="voucher">${icon('file')} ดูตัวอย่างใบฟ้า</button>
        <button type="button" class="btn btn-secondary" data-act="adv-xlsx">${icon('download')} Excel ตารางเคลียร์</button></div>
      <div class="hint">ตารางรายการ สรุปตามรายการ และไฟล์แนบ อยู่ในกล่อง “ตารางเคลียร์ advance” ด้านล่าง</div></div>`);
    if (v.canAct && v.isFin1Step) parts.push(`<div class="stack-sm"><b>บัญชี 1: เลือก VAT และหัก ณ ที่จ่าย</b><div class="stack-sm" data-taxbox>${taxBox(v)}</div></div>`);
    if (v.canAct) {
      parts.push(`<div class="btn-row"><button type="button" class="btn btn-danger" data-act="reject">${icon('x')} ตีกลับ</button>
        <button type="button" class="btn btn-success" data-act="approve">${icon('check')} อนุมัติ${v.stepLabel ? ' (' + esc(v.stepLabel) + ')' : ''}</button></div>`);
    }
    if (v.canPay && !zero) {
      const d20 = v.payRound === 'D20', c = st.cash;
      const short = !d20 && c && Number(c.cash) < Number(v.amount);
      parts.push(`<div class="stack-sm"><b>${d20 ? 'โอนเงิน (รอบวันที่ 20)' : 'จ่ายเงิน'}</b>
        ${wa ? `<div class="text-sm">${clrLine}</div>` : ''}
        ${short ? `<div class="alert bad">${icon('alert')}<div>เงินในกล่องเหลือ <b>${money(c.cash)}</b> บาท ไม่พอจ่ายใบนี้ — เติมเงินกล่อง หรือเปลี่ยนเป็นรอบวันที่ 20</div></div>` : ''}
        <div class="flex wrap gap-8 items-end">
          <div class="field" style="margin:0"><label for="pv-paydate">วันที่${d20 ? 'โอน' : 'จ่าย'}</label><input type="date" class="input" id="pv-paydate" data-paydate value="${todayYMD()}" max="${todayYMD()}"></div>
          <button type="button" class="btn btn-success" data-act="pay">${icon('banknote')} บันทึก${d20 ? 'โอน' : 'จ่าย'}เงิน ${money(v.amount)} บาท</button></div>
        <div class="field" style="margin:0"><label>สลิปโอนเงิน <span class="opt">ไม่บังคับ · คนเบิกเห็นในใบ</span></label><div data-slippick></div></div>
        <div class="hint">${d20 ? 'โอนจากบัญชีบริษัท · ไม่หักเงินในกล่อง และไม่ขึ้นตาราง MSBC' : 'เงินออกจากกล่องเงินสด และขึ้นตาราง MSBC ทันที'}</div></div>`);
    }
    // ใบเคลียร์ที่ไม่มียอดต้องจ่าย (ใช้ไม่ถึง / ยอดตรงกับ advance): บัญชียืนยันรับเงินคืนแล้วปิดใบ (แทนปุ่มจ่ายเงิน)
    if (wa?.canClose) {
      const ns = (wa.returnPaths || []).length;
      parts.push(`<div class="stack-sm"><b>${R > 0 ? 'รับเงินคืนและปิดใบ' : 'ปิดใบเคลียร์'}</b><div class="text-sm">${clrLine}</div>
        ${R > 0 ? (wa.returnReported
          ? `<div class="alert ok">${icon('check')}<div>พนักงานแจ้งโอนคืนแล้ว · ${ns ? `แนบสลิป ${ns} ไฟล์ (ดูในกล่อง “ตารางเคลียร์ advance” ด้านล่าง)` : 'ไม่ได้แนบสลิป (อาจคืนเป็นเงินสด)'}</div></div>`
          : `<div class="alert warn">${icon('alert')}<div>พนักงานยังไม่ได้แจ้งโอนคืน — ตรวจว่าได้รับเงินแล้วก่อนกดยืนยัน</div></div>`) : ''}
        <div class="btn-row"><button type="button" class="btn btn-success" data-act="clr-close">${icon('check')} ${R > 0 ? `ยืนยันได้รับเงินคืน ${money(R)} บาท และปิดใบ` : 'ปิดใบเคลียร์'}</button></div>
        <div class="hint">${R > 0 ? 'กดแล้วระบบลงรับเงินคืนเข้ากล่องเงินสด และปิดใบ advance ให้ · ไม่มีเงินออกจากกล่อง' : 'ไม่มีเงินเข้าออก · ระบบปิดใบ advance ให้'}</div></div>`);
    } else if (zero && v.status === 'Approved' && !wa.canReportReturn) {
      parts.push(`<div class="alert">${icon('info')}<div>อนุมัติครบแล้ว · รอบัญชี${R > 0 ? 'ยืนยันรับเงินคืนและ' : ''}ปิดใบ</div></div>`);
    }
    // คนเบิก: ใช้ไม่ถึงยอด advance → โอนคืนบริษัท แล้วแจ้ง + แนบสลิป (ทำได้ตั้งแต่ส่งใบ จนกว่าบัญชีจะปิดใบ)
    if (wa?.canReportReturn) {
      const acc = wa.returnAccount;
      const form = `${acc && acc.no ? `<div class="clr-acc"><div><div class="text-sm muted">${esc([acc.bank, acc.name].filter(Boolean).join(' · '))}</div><div class="no mono">${esc(acc.no)}</div></div>
          <button type="button" class="btn btn-secondary btn-sm" data-act="copy-acc" data-no="${esc(acc.no)}">${icon('copy', 'sm')} คัดลอก</button></div>`
          : '<div class="hint">ยังไม่ได้ตั้งเลขบัญชีบริษัทในระบบ — สอบถามเลขบัญชีจากฝ่ายบัญชี</div>'}
        <div class="field" style="margin:0"><label>สลิปโอนคืน <span class="opt">ไม่บังคับ · คืนเป็นเงินสดไม่ต้องแนบ</span></label><div data-retpick></div></div>
        <div class="field" style="margin:0"><label for="pv-retnote">หมายเหตุ <span class="opt">ไม่บังคับ</span></label><input class="input" id="pv-retnote" data-retnote maxlength="300"></div>
        <div class="btn-row"><button type="button" class="btn ${wa.returnReported ? 'btn-secondary' : 'btn-primary'}" data-act="ret-report">${icon('send')} ${wa.returnReported ? 'แจ้งโอนคืนอีกครั้ง' : 'แจ้งโอนคืนแล้ว'}</button></div>`;
      // แจ้งไปแล้ว → ย่อฟอร์มไว้ (กดเปิดเมื่อต้องเปลี่ยนสลิป)
      parts.push(`<div class="stack-sm"><b>โอนคืนบริษัท ${money(R)} บาท</b><div class="text-sm">${clrLine}</div>
        ${wa.returnReported ? `<div class="alert ok">${icon('check')}<div>แจ้งโอนคืนแล้ว · รอบัญชียืนยันรับเงิน${v.status === 'Pending' ? ' (หลังใบอนุมัติครบ)' : ''}</div></div>
          <details class="clr-more"><summary>เปลี่ยนสลิป / แจ้งอีกครั้ง</summary><div class="stack-sm mt-8">${form}</div></details>`
          : `${form}<div class="hint">โอนแล้วกดแจ้งที่นี่ · บัญชีจะตรวจและยืนยันรับเงินตอนปิดใบ</div>`}</div>`);
    }
    if (v.canClearAdv && st.adv) {
      const a = st.adv, n = (a.rows || []).length, sum = r2((a.rows || []).reduce((s, r) => s + (Number(r.amount) || 0), 0));
      parts.push(`<div class="stack-sm"><b>เคลียร์ advance</b>
        ${a.status === 'Returned' && a.returnRemark ? `<div class="alert bad">${icon('alert')}<div><b>${a.clrId ? `ใบเคลียร์ ${esc(a.clrId)} ถูกตีกลับ` : 'บัญชีตีกลับการเคลียร์'}:</b> ${esc(a.returnRemark)}</div></div>` : ''}
        <div class="text-sm">เบิกไป <b>${money(v.amount)}</b> บาท · ${n ? `กรอกไว้แล้ว ${n} รายการ รวม <b>${money(sum)}</b> บาท (ยังไม่ได้ส่ง)` : 'ยังไม่ได้กรอกรายการที่ใช้'}</div>
        <div class="hint">${a.flow === 2 ? 'กรอกรายการที่ใช้จริงเป็นตาราง กดส่งแล้วระบบออกใบฟ้าตามยอดใช้จริง และหักลบกับ advance ให้ · ใช้เกิน = บริษัทจ่ายเพิ่ม · ใช้ไม่ถึง = โอนคืนบริษัท'
          : 'กรอกรายการที่ใช้จริงเป็นตาราง แนบใบเสร็จ แล้วส่งให้บัญชีตรวจ · ใช้น้อยกว่า = คืนเงินที่เหลือ · ใช้เกิน = ส่งเคลียร์ได้ แล้วเบิกส่วนเกินด้วยใบฟ้าหลังบัญชีตรวจ'}</div>
        <div class="btn-row"><a class="btn btn-primary" href="#/pv/clear?id=${encodeURIComponent(v.id)}">${icon('edit')} ${a.status === 'Returned' && a.clrId ? 'แก้ตารางแล้วส่งใหม่' : n ? 'กรอกตารางเคลียร์ต่อ' : 'กรอกตารางเคลียร์'}</a>
          ${n ? `<button type="button" class="btn btn-secondary" data-act="adv-xlsx">${icon('download')} Excel</button>` : ''}</div></div>`);
    } else if (v.canClearAdv) {
      parts.push(`<div class="stack-sm"><b>เคลียร์ advance</b>
        <div class="form-grid two"><div class="field"><label class="req" for="pv-actual">ยอดที่ใช้จริง</label>
          <div class="input-group has-suf"><input type="number" class="input" id="pv-actual" data-actual inputmode="decimal" step="0.01" min="0"><span class="suf">บาท</span></div>
          <div class="hint">เบิกไป ${money(v.amount)} บาท · ใช้น้อยกว่า = คืนเงินเข้ากล่อง · ใช้เกิน = ระบบสร้างใบเบิกส่วนเกินให้</div></div>
          <div class="field"><label for="pv-clrnote">หมายเหตุ <span class="opt">ไม่บังคับ</span></label><input class="input" id="pv-clrnote" data-clrnote maxlength="300"></div>
          <div class="field span-2"><label class="req">ใบเสร็จ</label><div data-clrpick></div></div></div>
        <div class="btn-row"><button type="button" class="btn btn-primary" data-act="adv-clear">${icon('send')} ส่งเคลียร์</button></div></div>`);
    }
    if (v.canConfirmAdv) {
      const diff = Number(v.amount) - Number(v.advActual);
      parts.push(`<div class="stack-sm"><b>ตรวจเคลียร์ advance</b>
        <div class="text-sm">เบิก ${money(v.amount)} · ใช้จริง <b>${money(v.advActual)}</b> → ${diff > 0 ? `คืนเงินเข้ากล่อง <b>${money(diff)}</b>` : diff < 0 ? `ใช้เกิน <b>${money(-diff)}</b> (${st.adv ? 'ตรวจผ่านแล้วคนเบิกกดส่งใบส่วนเกินเอง' : 'สร้างใบเบิกส่วนเกิน'})` : 'ยอดตรงกัน'}</div>
        ${v.advClearNote ? `<div class="text-sm muted">“${esc(v.advClearNote)}”</div>` : ''}
        ${st.adv ? '<div class="hint">ตาราง ใบเสร็จ และสลิปโอนคืน อยู่ในกล่อง “ตารางเคลียร์ advance” ด้านล่าง</div>' : thumbs(v.advClearPaths || [])}
        <div class="btn-row"><button type="button" class="btn btn-danger" data-act="adv-back">${icon('x')} ตีกลับ</button>
        <button type="button" class="btn btn-success" data-act="adv-ok">${icon('check')} ยืนยันเคลียร์</button></div></div>`);
    }
    // ใบที่ออกจากตารางเคลียร์ (มีหรือไม่มีใบ advance) → แก้ที่ตาราง (ยอดใบคิดจากตาราง) · ใบอื่นแก้ที่ฟอร์มใบฟ้า
    if (v.canEdit) parts.push(c0
      ? `<div class="btn-row"><a class="btn btn-primary" href="#/pv/clear?id=${encodeURIComponent(v.id)}">${icon('edit')} แก้ตารางแล้วส่งใหม่</a></div>`
      : `<div class="btn-row"><a class="btn btn-primary" href="#/pv/new?id=${encodeURIComponent(v.id)}">${icon('edit')} แก้ไขแล้วส่งใหม่</a></div>`);
    if (v.canAddReceipt) parts.push(`<div class="stack-sm"><b>แนบใบเสร็จเพิ่ม</b><div class="text-sm muted">ได้ใบเสร็จมาทีหลัง แนบที่นี่ได้เลย · ไม่ต้องส่งใบใหม่ · สถานะใบไม่เปลี่ยน</div><div data-rcpt2pick></div>
      <div><button type="button" class="btn btn-secondary btn-sm" data-act="add-rcpt">${icon('paperclip', 'sm')} แนบใบเสร็จ</button></div></div>`);
    if (v.canCancel) parts.push(`<div class="btn-row"><button type="button" class="btn btn-ghost btn-sm" data-act="cancel">${icon('trash', 'sm')} ยกเลิกใบนี้</button></div>`);
    // 0078: ใช้เกิน → คนเบิก / คนกรอกแทนกดส่งใบส่วนเกินเอง (หลังบัญชีตรวจเคลียร์ผ่าน)
    if (st.adv?.canClaimExtra && v.kind === 'ADV') parts.push(`<div class="stack-sm"><b>ใช้เกิน advance ${money(st.adv.extraDue)} บาท</b>
      <div class="text-sm">บัญชีตรวจเคลียร์แล้ว · กดปุ่มนี้เพื่อส่งใบเบิกส่วนเกิน (ใบฟ้าปกติ ไม่ใช่ advance) เข้าสายอนุมัติ</div>
      ${st.adv.extraId && st.adv.extraStatus === 'Cancelled' ? `<div class="text-sm muted">ใบส่วนเกินเดิม ${esc(st.adv.extraId)} ถูกยกเลิกแล้ว · ส่งใหม่ได้</div>` : ''}
      <div class="btn-row"><button type="button" class="btn btn-primary" data-act="adv-extra">${icon('send')} เบิกส่วนเกิน ${money(st.adv.extraDue)} บาท</button></div></div>`);
    else if (st.adv && v.kind === 'ADV' && Number(st.adv.extraDue) > 0 && !v.advExtraId) parts.push(`<div class="alert warn">${icon('info')}<div>ใช้เกิน advance <b>${money(st.adv.extraDue)}</b> บาท · รอคนเบิกกดส่งใบเบิกส่วนเกิน</div></div>`);
    // 0082: ใบ advance ที่เคลียร์ด้วยใบฟ้า (ใบเคลียร์) → บอกเลขใบ + สถานะ + ผลหักลบ · แบบเดิม = ใบส่วนเกิน
    if (v.kind === 'ADV' && st.adv?.clrId && st.adv.clrStatus !== 'Cancelled') {
      const a = st.adv, A = Number(a.actual) || 0, over = r2(A - Number(v.amount)), back = Number(a.returnDue) || 0;
      if (a.clrStatus !== 'Returned') parts.push(`<div class="alert ${a.clrStatus === 'Paid' ? 'ok' : ''}">${icon(a.clrStatus === 'Paid' ? 'check' : 'info')}<div>เคลียร์ด้วยใบฟ้า <a href="#/pv/view?id=${encodeURIComponent(a.clrId)}"><b>${esc(a.clrId)}</b></a> (${CLR_ST[a.clrStatus] || esc(a.clrStatus)})
        · ใช้จริง ${money(A)} บาท${over > 0 ? ` · บริษัทจ่ายเพิ่ม ${money(over)}` : back > 0 ? ` · โอนคืนบริษัท ${money(back)}${a.returnDone ? ' (บัญชีรับคืนแล้ว)' : ''}` : ' · ยอดตรงกับ advance'}</div></div>`);
    } else if (v.advExtraId && st.adv?.extraStatus !== 'Cancelled') parts.push(`<div class="alert">${icon('info')}<div>ส่วนที่ใช้เกินอยู่ในใบ <a href="#/pv/view?id=${encodeURIComponent(v.advExtraId)}"><b>${esc(v.advExtraId)}</b></a></div></div>`);
    if (v.advReturnId) parts.push(`<div class="alert ok">${icon('check')}<div>คืนเงิน ${money(Number(v.amount) - Number(v.advActual))} บาทเข้ากล่องแล้ว</div></div>`);
    return parts.length ? `<div class="card pad stack">${parts.join('<div class="divider"></div>')}</div>` : '';
  }

  // ตารางเคลียร์ advance (อ่านอย่างเดียว) — แสดงหลังส่งเคลียร์แล้ว ทั้งในใบ advance และใบส่วนเกินของมัน
  function advCard(v) {
    const a = st.adv;
    if (!a || (!a.status && !a.clr)) return '';
    const rows = a.rows || [], paths = a.paths || [], slips = a.returnPaths || [];
    if (!rows.length && !paths.length && !slips.length) return '';
    const adv = Number(a.amount) || 0;
    const sum = rows.length ? r2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0)) : r2(a.actual), rem = r2(adv - sum);
    // ยอดก่อน VAT ของใบเคลียร์ = ผลรวมตาราง (ไม่มีใบ advance) หรือ ใช้จริง − advance (มีใบ advance) · ต่างกัน = บัญชีแก้ยอดในใบ (ตารางคงตามที่คนเบิกกรอก)
    const want = a.direct ? sum : Math.max(r2(sum - adv), 0);
    const off = !!a.clr && v.kind !== 'ADV' && Math.abs(r2(a.voucherBase) - want) > 0.004;
    const fx = rows.some((r) => r.fx != null || r.cur);      // มีบรรทัดที่จ่ายเป็นเงินสกุลอื่น → แสดงช่อง Amount(Cur) / Currency ถัดจากช่องบาท
    // ใบที่ผูกกัน: หน้าใบเคลียร์ → ใบ advance · หน้าใบ advance → ใบเคลียร์ (0082) · หน้าใบส่วนเกินแบบเดิม → ใบ advance
    const other = a.direct ? '' : v.kind !== 'ADV' ? (a.advId || a.id) : (a.clrId || '');
    const tile = (k, val, cls = '', sub = '') => `<div class="clr-tile ${cls}"><div class="k">${k}</div><div class="v amount">${money(val)}</div>${sub ? `<div class="text-xs muted">${sub}</div>` : ''}</div>`;
    const used = rows.length ? `ใช้จริง (${rows.length} รายการ)` : 'ใช้จริง';
    const retState = a.returnDone ? 'บัญชีรับคืนแล้ว' : !a.clr ? '' : a.returnReported ? 'แจ้งโอนแล้ว · รอบัญชียืนยัน' : 'ยังไม่ได้แจ้งโอน';
    const tiles = a.direct ? tile(used, sum) + tile('เบิกด้วยใบนี้', sum, 'pay', 'จ่ายไปก่อน ไม่ได้ขอ advance')
      : tile('รับ advance', adv, '', v.kind !== 'ADV' && a.advId ? esc(a.advId) : '') + tile(used, sum)
        + (rem > 0 ? tile('โอนคืนบริษัท', rem, a.returnDone ? 'done' : 'back', retState) : rem < 0 ? tile('บริษัทจ่ายเพิ่ม', -rem, 'pay') : tile('ยอดตรงกับ advance', 0));
    return `<div class="card pad stack-sm">
      <div class="flex between wrap"><b>${icon('sheet', 'sm')} ตารางเคลียร์ advance${a.direct ? ' <span class="badge b-info plain">ไม่มีใบ advance</span>' : other ? ` <a href="#/pv/view?id=${encodeURIComponent(other)}">${esc(other)}</a>` : ''}</b>
        ${rows.length ? `<button type="button" class="btn btn-secondary btn-sm" data-act="adv-xlsx">${icon('download', 'sm')} Excel</button>` : ''}</div>
      ${a.trip ? `<div class="text-sm">Trip: <b>${esc(a.trip)}</b></div>` : ''}
      <div class="clr-tiles">${tiles}</div>
      ${off ? `<div class="alert warn">${icon('info')}<div>ยอดก่อน VAT ของใบ (${money(a.voucherBase)}) ไม่เท่ากับยอดที่คิดจากตาราง (${money(want)}) — บัญชีแก้ไขยอดในใบ ดูรายละเอียดในประวัติ</div></div>` : ''}
      ${rows.length ? `<div><div class="text-sm muted mb-8">สรุปตามรายการ</div>${clrSummaryHtml(rows, a.groups)}</div>` : ''}
      ${rows.length ? `<div class="table-wrap" style="max-height:none"><table class="tbl"><thead><tr><th>#</th><th>วันที่</th><th>รายการ</th><th class="r">${fx ? 'จำนวนเงิน (บาท)' : 'จำนวนเงิน'}</th>${fx ? '<th class="r">Amount(Cur)</th><th>Currency</th>' : ''}<th>ใบเสร็จ</th><th>หมายเหตุ</th></tr></thead><tbody>
        ${rows.map((r, i) => `<tr><td>${i + 1}</td><td class="nowrap">${r.date ? fmtDate(r.date) : ''}</td><td>${esc(r.desc)}</td><td class="r">${money(r.amount)}</td>${fx ? `<td class="r">${r.fx != null ? money(r.fx) : ''}</td><td>${esc(r.cur || '')}</td>` : ''}<td>${r.receipt === false ? '<span class="badge b-pending plain">ไม่มี</span>' : `มี${(r.files || []).length ? `<div class="thumbs-sm">${thumbs(r.files)}</div>` : ''}`}</td><td>${esc(r.remark || '')}</td></tr>`).join('')}
        </tbody><tfoot><tr><td></td><td></td><td>${a.direct ? 'รวมที่จ่ายไป' : 'รวมใช้จริง'} (${rows.length} รายการ)</td><td class="r">${money(sum)}</td>${fx ? '<td></td><td></td>' : ''}<td></td><td></td></tr></tfoot></table></div>` : ''}
      ${a.note ? `<div class="text-sm muted">“${esc(a.note)}”</div>` : ''}
      ${paths.length ? `<div><div class="text-sm muted mb-8">${a.rowFiles ? 'ไฟล์อื่นๆ' : 'ไฟล์แนบ / ใบเสร็จ'} (${paths.length})</div>${thumbs(paths)}</div>` : ''}
      ${slips.length ? `<div><div class="text-sm muted mb-8">สลิปโอนคืนบริษัท (${slips.length})</div>${thumbs(slips)}</div>` : ''}
    </div>`;
  }
  async function advExcel(btn) {
    await withBtn(btn, async () => { try { await api.excel({ type: 'adv_clear', id: st.adv?.id || st.v.id }); } catch (e) { toastError(e); } });
  }
  // ส่งใบเบิกส่วนเกิน: ระบบกรอกให้ครบจากใบ advance + ยอดที่เกิน → คนเบิกตรวจแล้วกดส่งเอง
  function claimExtra() {
    const a = st.adv, v = st.v;
    sheet({ title: 'ส่งใบเบิกส่วนเกิน',
      body: `<p class="muted">ระบบกรอกใบฟ้าให้จากใบ advance นี้แล้ว ตรวจข้อมูลแล้วกดส่ง · ใบจะเข้าสายอนุมัติตามปกติ</p>
        <dl class="kv">${[
          ['ประเภท', 'ใบฟ้าปกติ (ไม่ใช่ advance)'], ['รายการ', `Clear advance trip${a.trip ? ' · ' + a.trip : ''} (${a.id})`], ['จำนวนเงิน', money(a.extraDue) + ' บาท'],
          ['ผู้เบิก', a.requesterName], ['จ่ายให้', a.payee], ['ธนาคาร', a.payBank], ['เลขบัญชี', a.payAccount], ['Job No.', a.jobNo],
          ['ใบเสร็จ', (a.filesTotal ?? (a.paths || []).length) ? `ชุดเดียวกับที่ส่งเคลียร์ (${a.filesTotal ?? a.paths.length} ไฟล์)` : ''],
        ].filter(([, x]) => x).map(([k, x]) => `<dt>${k}</dt><dd>${esc(x)}</dd>`).join('')}</dl>
        <div class="hint mt-8">ยอดเท่ากับส่วนที่ใช้เกิน (ใช้จริง ${money(a.actual)} − advance ${money(a.amount)}) แก้ไม่ได้</div>`,
      foot: `<button class="btn btn-secondary" data-x>ยกเลิก</button><button class="btn btn-primary" data-ok>${icon('send')} ส่งใบเบิกส่วนเกิน</button>`,
      onMount: (sh, close) => {
        sh.querySelector('[data-ok]').onclick = (e) => withBtn(e.currentTarget, async () => {
          try {
            const r = await api.rpc('pv_adv_extra', { p_id: v.id });
            close(true); toast(`ส่งใบเบิกส่วนเกินแล้ว · ${r.id}`); ctx.refreshBadges();
            ctx.go('/pv/view?id=' + encodeURIComponent(r.id));
          } catch (err) { toastError(err); }
        });
      } });
  }

  // ส่วนของบัญชี: รอบจ่าย · วันที่ + No. (เลขของบัญชี) ที่หัวใบ · แนบสลิปหลังจ่าย · แก้ไขใบ
  function finCard(v) {
    const parts = [];
    if (v.canSetRound && !zeroNet()) {      // ใบเคลียร์ที่ไม่มียอดต้องจ่าย = ไม่มีรอบจ่ายให้เลือก
      const c = st.cash;
      parts.push(`<div class="stack-sm"><div class="text-sm muted">รอบจ่าย <span class="opt">ทุกคนเห็นในสถานะ</span></div>
        <div class="seg"><button type="button" data-round="PETTY" class="${v.payRound === 'PETTY' ? 'on' : ''}">Petty cash</button>
          <button type="button" data-round="D20" class="${v.payRound === 'D20' ? 'on' : ''}">รอบ 20 · ${fmtDate(v.payRound === 'D20' && v.payDue ? v.payDue : v.nextD20, { year: false })}</button></div>
        <div class="hint">Petty cash = จ่ายจากเงินในกล่อง · รอบ 20 = โอนจากบัญชีบริษัท (ไม่หักกล่อง ไม่ขึ้น MSBC)</div>
        ${c?.over ? `<div class="alert warn">${icon('alert')}<div>ใบรอจ่ายรอบ Petty cash รวม <b>${money(c.pending)}</b> บาท เกินเงินในกล่อง (${money(c.cash)}) อยู่ ${money(c.short)} บาท</div></div>` : ''}</div>`);
    }
    if (v.canDocInfo) {
      parts.push(`<div class="stack-sm"><div class="text-sm muted">หัวใบฟ้า (บัญชีกรอก · ว่างไว้ = ปริ้นแล้วเขียนมือ)</div>
        <div class="flex wrap gap-8 items-end">
          <div class="field" style="margin:0"><label for="pv-docdate">วันที่ / Date</label><input type="date" class="input" id="pv-docdate" data-docdate value="${esc(v.docDate || '')}"></div>
          <div class="field" style="margin:0"><label for="pv-docid">No. (เลขของบัญชี)</label><input class="input" id="pv-docid" data-docid maxlength="50" value="${esc(v.docId || '')}"></div>
          <button type="button" class="btn btn-secondary" data-act="docinfo">${icon('check', 'sm')} บันทึก</button></div>
        <div class="hint">ID document ในใบฟ้า = เลข ${esc(v.id)} (ขึ้นให้เอง)${!v.docDate ? ' · ไม่ใส่วันที่ = ใช้วันที่จ่ายเงิน (หลังจ่ายแล้ว)' : ''}</div></div>`);
    }
    if (v.canAddSlip) {
      parts.push(`<div class="stack-sm"><div class="text-sm muted">แนบสลิปโอนเงินเพิ่ม</div><div data-slip2pick></div>
        <div><button type="button" class="btn btn-secondary btn-sm" data-act="add-slip">${icon('paperclip', 'sm')} แนบสลิป</button></div></div>`);
    }
    // ใบเคลียร์ที่หักลบกับ advance: ยอดใบคิดจากตาราง − advance → ไม่ให้แก้ที่ฟอร์มใบฟ้า (ต้องแก้ = ตีกลับให้คนเบิกแก้ตาราง)
    if (v.canFinEdit && !wadv()) parts.push(`<div class="btn-row"><a class="btn btn-secondary" href="#/pv/new?id=${encodeURIComponent(v.id)}&fin=1">${icon('edit')} แก้ไขใบนี้ (บัญชี)</a>
      <span class="text-xs muted">แก้ได้ทุกช่อง · ระบบบันทึกว่าแก้อะไร${v.status === 'Paid' ? ' · จ่ายแล้วแก้ยอดเงินไม่ได้' : ''}</span></div>`);
    return parts.length ? `<div class="card pad stack"><b>${icon('wallet', 'sm')} ส่วนของบัญชี</b>${parts.join('<div class="divider"></div>')}</div>` : '';
  }

  function filesCard(v) {
    // ใบที่ออกจากตารางเคลียร์ (ใบเคลียร์): ใบเสร็จทั้งหมดอยู่ในกล่องตารางเคลียร์แล้ว → ไม่แสดงซ้ำตรงนี้
    const inTable = new Set(cv() ? [...(st.adv.paths || []), ...(st.adv.rows || []).flatMap((r) => r.files || [])] : []);
    const groups = DOCS.map(([k, label]) => [label, (v.docs?.[k] || []).filter((p) => !inTable.has(p))]).filter(([, p]) => p.length);
    if (v.docs?.slip?.length) groups.push(['สลิปโอนเงิน', v.docs.slip]);
    if (!st.adv && v.advClearPaths?.length && !v.canConfirmAdv) groups.push(['ใบเสร็จเคลียร์ advance', v.advClearPaths]);   // มีข้อมูลตาราง → ไฟล์อยู่ในกล่องตารางเคลียร์
    if (!groups.length) return '';
    return `<div class="card pad stack-sm"><b>${icon('paperclip', 'sm')} ไฟล์แนบ</b>${groups.map(([l, p]) => `<div><div class="text-sm muted mb-8">${esc(l)} (${p.length})</div>${thumbs(p)}</div>`).join('')}</div>`;
  }

  // ─────────────── การกระทำ ───────────────
  async function decide(btn, action) {
    const v = st.v;
    let remark = '';
    if (action === 'reject') {
      remark = await promptBox({ title: 'ตีกลับใบนี้', label: 'เหตุผล (คนเบิกจะเห็น)', hint: 'ใบจะกลับไปให้คนเบิกแก้ แล้วส่งใหม่ (อนุมัติใหม่ตั้งแต่ขั้นแรก)', required: true, ok: 'ตีกลับ', danger: true });
      if (remark == null) return;
    }
    if (action === 'approve' && v.isFin1Step) { const err = taxError(); if (err) { toast(err, 'bad'); return; } }
    await withBtn(btn, async () => {
      try {
        const fin1 = action === 'approve' && v.isFin1Step;
        const r = await api.rpc('pv_decide', { p_id: v.id, p_action: action, p_remark: remark, p_vat: fin1 ? st.vat : null,
          p_wht_lines: fin1 ? st.wht.map((w) => ({ rate: w.rate, base: r2(w.base) })) : null, p_round: fin1 ? st.rnd : null });
        await after(action === 'approve' ? (r.status === 'Approved' ? 'อนุมัติครบแล้ว · รอจ่ายเงิน' : `อนุมัติแล้ว · ต่อไป ${r.waiting}`) : `ตีกลับแล้ว · ไปที่ ${r.waiting}`);
      } catch (e) { toastError(e); }
    });
  }
  async function pay(btn) {
    const v = st.v, d = $('[data-paydate]', el)?.value || todayYMD(), d20 = v.payRound === 'D20';
    const ns = st.slip?.count() || 0;
    if (!(await confirmBox({ title: d20 ? 'ยืนยันโอนเงิน (รอบวันที่ 20)' : 'ยืนยันจ่ายเงิน', message: `${v.id} · ${v.payee}\n${money(v.amount)} บาท · วันที่ ${fmtDate(d)}${ns ? `\nแนบสลิป ${ns} ไฟล์` : ''}`, ok: d20 ? 'โอนแล้ว' : 'จ่ายเงินแล้ว' }))) return;
    try {
      const r = await busy('กำลังบันทึก…', async (set) => {
        const slips = st.slip ? await st.slip.uploadAll((n, all) => set(`อัปโหลดสลิป (${n}/${all})`)) : [];
        set('กำลังบันทึก…');
        return api.rpc('pv_pay', { p_id: v.id, p_date: d, p_slips: slips });
      });
      await after(r?.round === 'D20' ? 'บันทึกโอนเงินแล้ว (ไม่หักเงินในกล่อง)' : `บันทึกจ่ายแล้ว · เงินในกล่อง ${money(r?.balance?.cash ?? 0)} บาท`);
      if (r?.negative) setTimeout(() => toast('เงินในกล่องติดลบ — เคลียร์บิล / เติมเงินที่หน้ากล่องเงินสด', 'bad'), 600);
    } catch (e) { toastError(e); }
  }
  async function setRound(btn, r) {
    const v = st.v;
    if (v.payRound === r) return;
    await withBtn(btn, async () => {
      try { await api.rpc('pv_set_round', { p_id: v.id, p_round: r }); await after(r === 'D20' ? 'ตั้งเป็นรอบวันที่ 20 แล้ว · คนเบิกเห็นสถานะ' : 'ตั้งเป็นรอบ Petty cash แล้ว'); }
      catch (e) { toastError(e); }
    });
  }
  async function saveDocInfo(btn) {
    await withBtn(btn, async () => {
      try {
        await api.rpc('pv_set_docinfo', { p_id: st.v.id, p_doc_date: $('[data-docdate]', el)?.value || null, p_doc_id: $('[data-docid]', el)?.value.trim() || '' });
        await after('บันทึกหัวใบแล้ว');
      } catch (e) { toastError(e); }
    });
  }
  async function addReceipt() {
    if (!st.rcpt2?.count()) { toast('เลือกไฟล์ใบเสร็จก่อน', 'bad'); return; }
    try {
      await busy('กำลังแนบใบเสร็จ…', async (set) => {
        const paths = await st.rcpt2.uploadAll((n, all) => set(`อัปโหลดใบเสร็จ (${n}/${all})`));
        await api.rpc('pv_add_receipt', { p_id: st.v.id, p_paths: paths });
      });
      await after('แนบใบเสร็จแล้ว');
    } catch (e) { toastError(e); }
  }
  async function addSlip() {
    if (!st.slip2?.count()) { toast('เลือกไฟล์สลิปก่อน', 'bad'); return; }
    try {
      await busy('กำลังแนบสลิป…', async (set) => {
        const paths = await st.slip2.uploadAll((n, all) => set(`อัปโหลดสลิป (${n}/${all})`));
        await api.rpc('pv_add_slip', { p_id: st.v.id, p_paths: paths });
      });
      await after('แนบสลิปแล้ว · แจ้งคนเบิกแล้ว');
    } catch (e) { toastError(e); }
  }
  async function clearAdv() {
    const v = st.v, a = Number($('[data-actual]', el)?.value);
    if (!(a >= 0) || $('[data-actual]', el).value === '') { toast('กรุณาใส่ยอดที่ใช้จริง', 'bad'); return; }
    if (a > 0 && !st.clr?.count()) { toast('กรุณาแนบใบเสร็จ', 'bad'); return; }
    try {
      await busy('กำลังส่งเคลียร์…', async (set) => {
        const paths = await st.clr.uploadAll((n, all) => set(`อัปโหลดใบเสร็จ (${n}/${all})`));
        await api.rpc('pv_adv_clear', { p_id: v.id, p_actual: a, p_paths: paths, p_note: $('[data-clrnote]', el)?.value.trim() || '' });
      });
      await after('ส่งเคลียร์แล้ว · รอบัญชีตรวจ');
    } catch (e) { toastError(e); }
  }
  async function confirmAdv(btn, ok) {
    let remark = '';
    if (!ok) { remark = await promptBox({ title: 'ตีกลับการเคลียร์', label: 'เหตุผล', required: true, ok: 'ตีกลับ', danger: true }); if (remark == null) return; }
    await withBtn(btn, async () => {
      try {
        const r = await api.rpc('pv_adv_confirm', { p_id: st.v.id, p_action: ok ? 'approve' : 'reject', p_remark: remark });
        await after(!ok ? 'ตีกลับแล้ว' : r.extraId ? `เคลียร์แล้ว · สร้างใบส่วนเกิน ${r.extraId}` : Number(r.extraDue) > 0 ? `เคลียร์แล้ว · ใช้เกิน ${money(r.extraDue)} บาท (แจ้งคนเบิกให้กดส่งใบส่วนเกินแล้ว)` : r.returnId ? 'เคลียร์แล้ว · รับเงินคืนเข้ากล่อง' : 'เคลียร์แล้ว');
      } catch (e) { toastError(e); }
    });
  }
  async function cancel() {
    const why = await promptBox({ title: 'ยกเลิกใบนี้', label: 'เหตุผล', ok: 'ยกเลิกใบ', danger: true });
    if (why == null) return;
    try { await api.rpc('pv_cancel', { p_id: st.v.id, p_remark: why }); await after('ยกเลิกแล้ว'); } catch (e) { toastError(e); }
  }
  // แจ้งโอนคืนบริษัท (คนเบิก · ใบเคลียร์ที่ใช้ไม่ถึงยอด advance) — สลิปไม่บังคับ
  async function reportReturn() {
    const a = wadv(); if (!a) return;
    const ns = st.ret?.count() || 0;
    if (!(await confirmBox({ title: 'แจ้งโอนคืนบริษัท', message: `โอนคืน ${money(a.returnDue)} บาท\n${ns ? `แนบสลิป ${ns} ไฟล์` : 'ไม่แนบสลิป (คืนเป็นเงินสด หรือแนบทีหลังได้)'}\n\nบัญชีจะตรวจและยืนยันรับเงินตอนปิดใบ`, ok: 'แจ้งโอนคืนแล้ว' }))) return;
    try {
      await busy('กำลังบันทึก…', async (set) => {
        const paths = st.ret ? await st.ret.uploadAll((n, all) => set(`อัปโหลดสลิป (${n}/${all})`)) : [];
        set('กำลังบันทึก…');
        await api.rpc('pv_clr_return_report', { p_id: st.v.id, p_data: { paths, note: $('[data-retnote]', el)?.value.trim() || '' } });
      });
      await after('แจ้งโอนคืนแล้ว · บัญชีได้รับแจ้งเตือน');
    } catch (e) { toastError(e); }
  }
  // บัญชีปิดใบเคลียร์ที่ไม่มียอดต้องจ่าย: ยืนยันได้รับเงินคืน (หรือยอดตรงกับ advance)
  async function closeClr(btn) {
    const a = wadv(); if (!a) return;
    const R = Number(a.returnDue) || 0, v = st.v;
    if (!(await confirmBox({ title: R > 0 ? 'ยืนยันได้รับเงินคืน' : 'ปิดใบเคลียร์',
      message: R > 0 ? `${v.id} · ${v.requesterName}\nได้รับเงินคืน ${money(R)} บาทแล้ว\n\nระบบจะลงรับเงินคืนเข้ากล่องเงินสด และปิดใบ advance ${a.advId}` : `${v.id} · ${v.requesterName}\nยอดใช้จริงตรงกับ advance ${a.advId} · ไม่มีเงินเข้าออก`,
      ok: R > 0 ? 'ได้รับเงินแล้ว ปิดใบ' : 'ปิดใบ' }))) return;
    await withBtn(btn, async () => {
      try {
        const r = await api.rpc('pv_clr_close', { p_id: v.id });
        await after(Number(r?.returned) > 0 ? `ปิดใบแล้ว · รับเงินคืน ${money(r.returned)} บาท · เงินในกล่อง ${money(r?.balance?.cash ?? 0)} บาท` : 'ปิดใบแล้ว');
      } catch (e) { toastError(e); }
    });
  }
  function showVoucher() {
    const v = voucherData();
    const pr = printPrefs(), can = canPrint(st.v);      // ยังไม่ถึงขั้นบัญชี = ดูตัวอย่างได้อย่างเดียว (ใบเคลียร์)
    sheet({ title: (can ? 'ใบสำคัญจ่าย ' : 'ตัวอย่างใบฟ้า ') + v.id, wide: true,
      body: `${can ? '' : `<div class="alert neutral mb-12">${icon('info')}<div>ตัวอย่างก่อนอนุมัติครบ · ลายเซ็นจะเติมตามคนที่อนุมัติ · พิมพ์ได้ตั้งแต่ขั้นบัญชี 1</div></div>`}<div class="pv-printopts">
          <div class="flex gap-8" style="align-items:center"><span class="text-sm muted">ขนาด</span><div class="seg">${PRINT_SIZES.map(([k, l]) => `<button type="button" data-size="${k}" class="${pr.size === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
          <div class="flex gap-8" style="align-items:center"><span class="text-sm muted">แนว</span><div class="seg">${PRINT_ORIENTS.map(([k, l]) => `<button type="button" data-orient="${k}" class="${pr.orient === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
          <div class="flex gap-8" style="align-items:center"><span class="text-sm muted">สีกระดาษ</span><div class="pv-swatches">${PRINT_COLORS.map(([k, l, c]) => `<button type="button" class="pv-swatch ${pr.color === k ? 'on' : ''}" data-color="${k}" style="background:${c}" title="${l}" aria-label="สี${l}"></button>`).join('')}</div></div>
        </div><div class="pv-preview" data-pvprev>${voucherHtml(v, pr)}</div>`,
      foot: `<button class="btn btn-secondary" data-x>ปิด</button>${can ? `<button class="btn btn-primary" data-print>${icon('file')} พิมพ์</button>` : ''}`,
      onMount: (sh, close) => {
        const fit = () => { const box = sh.querySelector('[data-pvprev]'), sheetEl = box.querySelector('.pv-sheet'); if (!sheetEl) return;
          const z = Math.min(1, (box.clientWidth - 8) / 780); sheetEl.style.zoom = z < 1 ? String(Math.floor(z * 100) / 100) : ''; };
        const redraw = () => { sh.querySelector('[data-pvprev]').innerHTML = voucherHtml(v, pr); hydrateSigs(sh); savePrintPrefs(pr); fit(); };
        sh.addEventListener('click', (e) => {
          const sz = e.target.closest('[data-size]'), co = e.target.closest('[data-color]'), or = e.target.closest('[data-orient]');
          if (or) { pr.orient = or.dataset.orient; sh.querySelectorAll('[data-orient]').forEach((b) => b.classList.toggle('on', b === or)); savePrintPrefs(pr); }
          if (sz) { pr.size = sz.dataset.size; sh.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('on', b === sz)); redraw(); }
          if (co) { pr.color = co.dataset.color; sh.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('on', b === co)); redraw(); }
        });
        hydrateSigs(sh); fit();
        const pb = sh.querySelector('[data-print]'); if (pb) pb.onclick = () => { close(true); printVoucher(v, pr); };
      } });
  }

  el.innerHTML = skeleton(4);
  await load();
  const offs = [
    on(el, 'click', '[data-vat]', (e, t) => { st.vat = Number(t.dataset.vat); repaintTax(); }),
    on(el, 'click', '[data-rnd]', (e, t) => { st.rnd = t.dataset.rnd; repaintTax(); }),
    on(el, 'click', '[data-whtmode]', (e, t) => {
      if (t.dataset.whtmode === 'none') st.wht = [];
      else if (!st.wht?.length) st.wht = [{ rate: 3, base: Number(st.v.base) || 0 }];
      repaintTax();
    }),
    on(el, 'click', '[data-whtrate]', (e, t) => { const i = +t.closest('[data-whti]').dataset.whti; st.wht[i].rate = Number(t.dataset.whtrate); repaintTax(); }),
    on(el, 'click', '[data-whtrm]', (e, t) => { st.wht.splice(+t.dataset.whtrm, 1); repaintTax(); }),
    // พิมพ์ยอดฐาน: อัปเดตตัวเลขอย่างเดียว (ไม่วาดใหม่ เคอร์เซอร์ไม่หลุด)
    on(el, 'input', '[data-whtbase]', (e, t) => {
      const row = t.closest('[data-whti]'), w = st.wht[+row.dataset.whti];
      w.base = Number(t.value) || 0;
      row.querySelector('[data-whtamt]').textContent = money(r2(w.base * w.rate / 100));
      const c = $('[data-vatcalc]', el); if (c) c.innerHTML = vatCalc(st.v);
      const rb = $('[data-rndbox]', el); if (rb) rb.innerHTML = roundSeg(taxTotals(st.v).raw, st.rnd);
    }),
    on(el, 'click', '[data-round]', (e, t) => setRound(t, t.dataset.round)),
    on(el, 'click', '[data-act]', (e, t) => {
      const a = t.dataset.act;
      if (a === 'approve' || a === 'reject') decide(t, a);
      else if (a === 'wht-add') { st.wht.push({ rate: 1, base: Math.max(0, whtLeft()) }); repaintTax(); $$('[data-whtbase]', el).at(-1)?.focus(); }
      else if (a === 'pay') pay(t);
      else if (a === 'docinfo') saveDocInfo(t);
      else if (a === 'add-slip') addSlip();
      else if (a === 'add-rcpt') addReceipt();
      else if (a === 'adv-clear') clearAdv();
      else if (a === 'adv-ok') confirmAdv(t, true);
      else if (a === 'adv-back') confirmAdv(t, false);
      else if (a === 'adv-extra') claimExtra();
      else if (a === 'adv-xlsx') advExcel(t);
      else if (a === 'ret-report') reportReturn();
      else if (a === 'clr-close') closeClr(t);
      else if (a === 'copy-acc') navigator.clipboard.writeText(t.dataset.no || '').then(() => toast('คัดลอกเลขบัญชีแล้ว'), () => toast('คัดลอกไม่ได้ — พิมพ์เลขบัญชีเอง', 'bad'));
      else if (a === 'cancel') cancel();
      else if (a === 'voucher') showVoucher();
    }),
  ];
  return () => offs.forEach((f) => f());
}
