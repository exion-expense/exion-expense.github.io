// ใช้ร่วมหน้าใบสำคัญจ่าย (ใบฟ้า): ป้ายสถานะ / แถวรายการ / ใบฟ้าสำหรับพิมพ์
import { api, money, fmtDate, esc } from '../core.js?v=10.4.34';
import { icon, catIcon } from '../ui.js?v=10.4.34';

export const KIND = { PCJ: 'มี Job', PCN: 'ทั่วไป', ADV: 'Advance' };
/** ใบทดลอง (ลบทิ้งทีหลัง) */
export const isTest = (id) => String(id || '').startsWith('TEST-');
export const DOCS = [['costSheet', 'Cost sheet'], ['po', 'PO'], ['invoice', 'Invoice'], ['receipt', 'ใบเสร็จ'], ['budget', 'Budget form'], ['other', 'เอกสารอื่นๆ']];   // budget = เฉพาะใบ advance (0066) · other = ทุกใบ (0068)
/** รอบจ่าย: Petty cash (เงินออกจากกล่อง) / รอบวันที่ 20 (โอนจากบัญชีบริษัท) */
export const ROUND = { PETTY: 'รอบ Petty cash', D20: 'รอบวันที่ 20' };

// ─────────────── ตารางเคลียร์ advance: สรุปตามรายการ (0082) ───────────────
const c2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
/** สรุปตารางเคลียร์ตามกลุ่ม (groups = [{name, items[]}] จากตั้งค่า PV_ADV_CLEAR_GROUPS) · รายการที่ไม่อยู่ในกลุ่มไหน = "อื่นๆ"
 *  คืน [{name, total, items: [{name, total}]}] เฉพาะกลุ่มที่มียอด · รายการในกลุ่มเรียงจากยอดมากไปน้อย (ตรรกะเดียวกับไฟล์ Excel) */
export function clrSummary(rows, groups) {
  const by = new Map();
  for (const r of rows || []) { const k = String(r?.desc || '').trim() || '(ไม่ระบุรายการ)', a = Number(r?.amount) || 0; if (a) by.set(k, c2((by.get(k) || 0) + a)); }
  const used = new Set(), out = [];
  const pack = (name, keys) => {
    const items = keys.filter((k) => by.has(k)).map((k) => ({ name: k, total: by.get(k) })).sort((a, b) => b.total - a.total);
    if (items.length) out.push({ name, total: c2(items.reduce((t, i) => t + i.total, 0)), items });
    keys.forEach((k) => used.add(k));
  };
  for (const g of Array.isArray(groups) ? groups : []) if (g?.name) pack(String(g.name), (g.items || []).map(String));
  pack('อื่นๆ', [...by.keys()].filter((k) => !used.has(k)));
  return out;
}
/** กล่องสรุปตามรายการ: แถบของแต่ละกลุ่ม + รายการย่อย · total = ยอดใช้จริงทั้งหมด */
export function clrSummaryHtml(rows, groups) {
  const sum = clrSummary(rows, groups), total = c2(sum.reduce((t, g) => t + g.total, 0));
  if (!sum.length) return '<div class="hint">ยังไม่มีรายการ — กรอกตารางแล้วสรุปจะขึ้นที่นี่</div>';
  const pct = (n) => (total > 0 ? Math.round(n / total * 100) : 0);
  return `<div class="clr-bars">${sum.map((g) => `<div class="clr-bar">
      <div class="h"><b>${esc(g.name)}</b><span class="amount">${money(g.total)}</span><span class="p">${pct(g.total)}%</span></div>
      <div class="t"><i style="width:${Math.max(2, pct(g.total))}%"></i></div>
      ${g.items.length > 1 || g.items[0].name !== g.name ? `<div class="s">${g.items.map((i) => `<span>${esc(i.name)} <b>${money(i.total)}</b></span>`).join('')}</div>` : ''}
    </div>`).join('')}
    <div class="clr-bar tot"><div class="h"><b>รวมใช้จริง</b><span class="amount">${money(total)}</span><span class="p">100%</span></div></div></div>`;
}
const dm = (d) => { if (!d) return ''; const t = new Date(d); return `${t.getDate()} ${['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'][t.getMonth()]}`; };
export function roundLabel(x) { return x.payRound === 'D20' ? `รอบวันที่ 20${x.payDue ? ' (' + dm(x.payDue) + ')' : ''}` : x.payRound === 'PETTY' ? 'รอบ Petty cash' : ''; }
export function roundBadge(x) {
  if (!x.payRound || ['cancelled', 'returned'].includes(x.stage)) return '';
  return `<span class="badge ${x.payRound === 'D20' ? 'b-info' : 'b-neutral'} plain">${esc(roundLabel(x))}</span>`;
}
export const STAGES = [
  ['', 'ทั้งหมด'], ['dept', 'รออนุมัติ'], ['fin1', 'บัญชี 1'], ['fin2', 'บัญชี 2'], ['fin3', 'บัญชี 3'],
  ['pay', 'รอจ่าย'], ['d20', 'รอบวันที่ 20'], ['adv_open', 'รอเคลียร์ advance'], ['adv_check', 'รอตรวจเคลียร์'], ['returned', 'ตีกลับ'], ['paid', 'จ่ายแล้ว'], ['cancelled', 'ยกเลิก'],
];

const daysSince = (t) => Math.max(0, Math.floor((Date.now() - new Date(t).getTime()) / 86400e3));

/** ป้ายสถานะตามขั้น · รออยู่ที่ใคร */
export function stageBadge(x) {
  const s = x.stage;
  if (s === 'dept') return `<span class="badge b-pending">รอ ${esc(x.waiting || x.stepLabel)}</span>`;
  if (s === 'fin1' || s === 'fin2' || s === 'fin3') return `<span class="badge b-info">รอบัญชี ${s.slice(3)}</span>`;
  if (s === 'pay') return x.payRound === 'D20' ? `<span class="badge b-violet">รอโอนรอบวันที่ 20${x.payDue ? ' · ' + esc(dm(x.payDue)) : ''}</span>` : '<span class="badge b-violet">รอจ่ายเงิน</span>';
  if (s === 'paid') return '<span class="badge b-paid">จ่ายแล้ว</span>';
  if (s === 'adv_open') return x.advOverdue ? '<span class="badge b-rejected">เลยกำหนดเคลียร์</span>' : '<span class="badge b-pending">รอเคลียร์ advance</span>';
  if (s === 'adv_check') return '<span class="badge b-info">รอบัญชีตรวจเคลียร์</span>';
  if (s === 'returned') return '<span class="badge b-rejected">ตีกลับให้แก้</span>';
  if (s === 'cancelled') return '<span class="badge b-neutral">ยกเลิก</span>';
  return `<span class="badge b-neutral">${esc(x.status)}</span>`;
}
export function kindBadge(k) {
  return `<span class="badge ${k === 'PCJ' ? 'b-brand' : k === 'ADV' ? 'b-violet' : 'b-neutral'} plain">${esc(KIND[k] || k)}</span>`;
}
/** แถวในรายการ · select = มีช่องติ๊กสำหรับอนุมัติหลายใบ */
export function pvRow(x, { select = false, checked = false } = {}) {
  const open = ['dept', 'fin1', 'fin2', 'fin3', 'pay', 'returned', 'adv_open', 'adv_check'].includes(x.stage);
  const wait = open && x.waiting ? `รอ ${esc(x.waiting)} · ${daysSince(x.stepAt)} วัน` : fmtDate(x.paidAt || x.createdAt);
  return `<a class="row ${checked ? 'selected' : ''}" href="#/pv/view?id=${encodeURIComponent(x.id)}">
    ${select ? `<label class="check"><input type="checkbox" data-sel="${esc(x.id)}" ${checked ? 'checked' : ''} aria-label="เลือก ${esc(x.id)}"></label>` : ''}
    ${catIcon(x.category)}
    <div class="row-main"><div class="row-title"><span class="mono">${esc(x.id)}</span> · ${esc(x.supplier || x.payee)}${isTest(x.id) ? ' <span class="badge b-pending plain">ทดลอง</span>' : ''}</div>
      <div class="row-sub">${esc(x.requesterName)}${x.department ? ' · ' + esc(x.department) : ''}${x.jobNo ? ' · Job ' + esc(x.jobNo) : ''}${x.onBehalfBy ? ' · กรอกโดย ' + esc(x.onBehalfBy) : ''}</div></div>
    <div class="row-end"><span class="amount">${money(x.amount)}</span>${stageBadge(x)}${x.stage === 'pay' ? '' : roundBadge(x)}<span class="text-xs muted">${wait}</span></div>
  </a>`;
}

/** เลขไทยในใบ: 22/10/2569 */
const thd = (d) => { if (!d) return ''; const t = new Date(d); return `${String(t.getDate()).padStart(2, '0')}/${String(t.getMonth() + 1).padStart(2, '0')}/${t.getFullYear() + 543}`; };

/**
 * ลายเซ็น 5 ช่องตามใบฟ้าเดิม
 *   ผู้จัดทำ = คนเบิก · ผู้ตรวจสอบ = ผู้อนุมัติแผนกรองสุดท้าย (ถ้ามีคนเดียว = คนเดียวกับผู้อนุมัติ)
 *   ผู้อนุมัติ = ผู้อนุมัติแผนกคนสุดท้าย · ผู้รับเอกสาร = บัญชี 1 · ผู้รับเงิน = เว้นว่าง
 *   แผนกที่ไม่มีผู้อนุมัติแผนก → ผู้ตรวจสอบ = บัญชี 2, ผู้อนุมัติ = บัญชี 3
 */
export function signers(v) {
  const steps = v.steps || [];
  // ขั้น "หัวหน้าคนกรอก" (0074 · tag = filer) ไม่ใช่สายของคนเบิก → ไม่ลงช่องผู้ตรวจสอบ / ผู้อนุมัติ (แสดงในบรรทัดเล็กใต้ใบแทน)
  const dept = steps.filter((s) => s.k === 'dept' && s.tag !== 'filer');
  const by = (s) => (s && s.state === 'done' ? { name: s.byName, sig: s.signature, at: s.at } : null);
  const f = (k) => steps.find((s) => s.k === k);
  const checked = dept.length ? by(dept.length > 1 ? dept[dept.length - 2] : dept[0]) : by(f('fin2'));
  const auth = dept.length ? by(dept[dept.length - 1]) : by(f('fin3'));
  return [
    ['ผู้จัดทำ', 'PREPARED BY', { name: v.requesterName, sig: v.requesterSignature, at: v.expenseDate || v.createdAt }],   // วันที่ที่คนเบิกกรอก อยู่ที่ลายเซ็นเท่านั้น
    ['ผู้ตรวจสอบ', 'CHECKED BY', checked],
    ['ผู้อนุมัติ', 'AUTHORIZED BY', auth],
    ['ผู้รับเอกสาร', 'RECEIVER BILL BY', by(f('fin1'))],
    ['ผู้รับเงิน', 'RECEIVED BY', null],
  ];
}

/** ตัวเลือกพิมพ์: ขนาด (ครึ่ง / เต็ม A4 / กระดาษ A5) + แนวกระดาษ + สีกระดาษ · จำไว้ในเครื่อง */
export const PRINT_SIZES = [['half', 'ครึ่ง A4'], ['full', 'เต็ม A4'], ['a5', 'A5']];
export const PRINT_ORIENTS = [['portrait', 'แนวตั้ง'], ['landscape', 'แนวนอน']];
export const PRINT_COLORS = [['blue', 'ฟ้า', '#DCEFEF'], ['white', 'ขาว', '#FFFFFF'], ['yellow', 'เหลือง', '#FFF6CF'], ['pink', 'ชมพู', '#FCE6EC'], ['green', 'เขียว', '#E3F4E5']];
const PRINT_KEY = 'exion_pv_print';
export function printPrefs() {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(PRINT_KEY) || '{}'); } catch { /* */ }
  return { size: PRINT_SIZES.some(([k]) => k === p.size) ? p.size : 'half', color: PRINT_COLORS.some(([k]) => k === p.color) ? p.color : 'blue',
    orient: p.orient === 'landscape' ? 'landscape' : 'portrait' };
}
export function savePrintPrefs(p) { try { localStorage.setItem(PRINT_KEY, JSON.stringify(p)); } catch { /* */ } }

/** หัก ณ ที่จ่ายหลายบรรทัด (ใบเก่าที่มีอัตราเดียว → 1 บรรทัด) */
export function whtLines(v) {
  if (v.whtLines?.length) return v.whtLines;
  return Number(v.whtAmount) ? [{ rate: Number(v.whtRate), base: Number(v.base), amount: Number(v.whtAmount) }] : [];
}
/** ปัดเศษสตางค์ไปที่ 25 สตางค์ (เงินสดไม่มีเหรียญ .12) · บัญชีเลือก · ฐานข้อมูลคำนวณซ้ำตอนบันทึก */
export const ROUND_MODES = [['', 'ไม่ปัด'], ['DOWN', 'ปัดลง'], ['UP', 'ปัดขึ้น']];
export function roundNet(raw, mode) {
  const s = Math.round((Number(raw) || 0) * 100);
  return (mode === 'UP' ? Math.ceil(s / 25) * 25 : mode === 'DOWN' ? Math.floor(s / 25) * 25 : s) / 100;
}
/** ยอดปัดของใบ (ยอดสุทธิ − ยอดก่อนปัด) · 0 = ไม่ได้ปัด */
export function roundAdj(v) {
  const raw = Math.round(((Number(v.base) || 0) + (Number(v.vatAmount) || 0) - (Number(v.whtAmount) || 0)) * 100);
  const d = Math.round((Number(v.amount) || 0) * 100) - raw;
  return Math.abs(d) < 25 ? d / 100 : 0;   // ยอดต่างเกิน 25 สตางค์ = ไม่ใช่การปัด (เช่นใบแบบเดิม)
}
export const roundText = (a) => (a > 0 ? '+' + money(a) : `(${money(-a)})`);
/** ปุ่มเลือกการปัด (ใส่ในกล่อง VAT / หัก ณ ที่จ่าย) */
export function roundSeg(raw, mode) {
  const even = roundNet(raw, 'UP') === roundNet(raw, 'DOWN');
  return `<div class="text-sm muted mb-8">ปัดเศษสตางค์ <span class="opt">${even ? 'ยอดลงตัวแล้ว' : 'จ่ายเงินสดเศษนี้ไม่ได้ · เลือกปัด'}</span></div>
    <div class="seg">${ROUND_MODES.map(([k, l]) => `<button type="button" data-rnd="${k}" class="${(mode || '') === k ? 'on' : ''}">${l}${k ? ` <span class="text-xs">${money(roundNet(raw, k))}</span>` : ''}</button>`).join('')}</div>`;
}

/** หมายเหตุ + วันที่ต้องใช้เงิน (ต่อท้าย) */
export function remarkText(v) {
  return [v.note, v.needDate ? `ต้องการใช้เงินวันที่ ${thd(v.needDate)}` : ''].filter(Boolean).join(' · ');
}

/** แผนกรายบรรทัด (บัญชีตั้ง · ว่าง = แผนกของใบ) → รายการแผนกในใบ · ปนหลายแผนก = mixed */
export function lineDept(v, l) { return String(l?.dept || v.deptCode || '').toUpperCase(); }
export function deptInfo(v) {
  const codes = [...new Set((v.lines || []).map((l) => lineDept(v, l)).filter(Boolean))];
  const mixed = codes.length > 1;
  // code = ข้อความในช่อง แผนก / DEPARTMENT ของใบฟ้า: รหัสแผนก (เช่น S-MGT) ตามที่บัญชีใช้ลงระบบ · ใบที่ไม่มีรหัส = ชื่อแผนกตามเดิม
  return { mixed, codes, label: mixed ? codes.join(' / ') : (v.deptName || v.department || ''),
    code: mixed ? codes.join(' / ') : (String(v.deptCode || '').toUpperCase() || v.deptName || v.department || '') };
}

/** HTML ใบฟ้า (ใช้ทั้งดูตัวอย่างและพิมพ์) · No. = เลขของบัญชี (กรอกเอง) · ID document = เลขใบในระบบ */
export function voucherHtml(v, { size = 'half', color = 'blue', rows = 0 } = {}) {
  const raw = v.lines || [];
  // ใบเคลียร์ที่หักลบกับใบ advance (0082 · หน้าใบส่ง v.clrAdv มา): บรรทัดแรก = ยอดใช้จริง · ถัดมา = หัก advance · รวม = ยอดจ่ายเพิ่ม (ใช้ไม่ถึง = 0 + บรรทัดโอนคืน)
  //  ยอดในใบไม่ตรงกับ ใช้จริง − advance (บัญชีแก้ยอดเอง) → แสดงตามบรรทัดจริงของใบ
  const ca = v.clrAdv && raw.length === 1 && Math.abs(c2(raw[0].amount) - Math.max(c2(v.clrAdv.actual - v.clrAdv.advance), 0)) < 0.005 ? v.clrAdv : null;
  const lines = ca ? [{ ...raw[0], description: String(raw[0].description || '').split(' · ใช้จริง ')[0], amount: ca.actual }] : raw;
  const dpt = deptInfo(v), adj = roundAdj(v);
  const lay = size === 'a5' ? 'half' : size;   // A5 = หน้าตาแบบครึ่ง A4 พิมพ์ลงกระดาษ A5 ตรง ๆ
  const pad = Math.max(0, (rows || (lay === 'full' ? 12 : 4)) - lines.length - (ca ? 1 : 0));   // rows = จำนวนบรรทัดขั้นต่ำ (แนวนอนเต็มแผ่นใช้น้อยลง)
  const others = (v.steps || []).filter((s) => s.tag === 'filer' || s.k === 'fin2' || s.k === 'fin3').filter((s) => s.state === 'done')
    .map((s) => `${s.label}: ${esc(s.byName)} ${thd(s.at)}`);
  if (v.paidAt) others.push(`จ่ายแล้ว ${thd(v.paidAt)}`);
  return `<div class="pv-sheet pv-${lay} pv-c-${color}">
    ${isTest(v.id) ? '<div class="pv-watermark" aria-hidden="true">ตัวอย่าง · ไม่ใช่เอกสารจริง</div>' : ''}
    <div class="pv-hd">
      <img src="brand/logo.png" alt="EXION Thailand">
      <div class="pv-co"><b>บริษัท เอ็กซิออน (ประเทศไทย) จำกัด</b>EXION (THAILAND) CO., LTD.</div>
      <div><div class="pv-ttl">ใบสำคัญจ่าย<br>PAYMENT VOUCHER</div>
        <div class="pv-meta"><span>เลขที่ / No.</span><b class="pen">${esc(v.docId || '')}</b><span>วันที่ / Date</span><b class="pen">${thd(v.docDate || v.paidAt)}</b>
          <span>ID document</span><b>${esc(v.id)}</b></div></div>
    </div>
    <div class="pv-supplier"><small>ผู้ขาย / SUPPLIER</small><span class="pen">${esc(v.supplier || v.payee || '')}</span></div>
    <div class="pv-payto">
      <div><small>จ่ายให้ / PAY TO</small><span class="pen">${esc(v.payee)}</span></div>
      <div><small>ธนาคาร / BANK</small><span class="pen">${esc(v.payBank || '')}</span></div>
      <div><small>เลขบัญชี / ACCOUNT NO.</small><span class="pen">${esc(v.payAccount || '')}</span></div>
    </div>
    <table class="pv-tbl">
      <thead><tr><th style="width:52px">ลำดับ<br>ITEM</th><th>รายการ<br>DESCRIPTION</th><th style="width:150px">จำนวนเงิน<br>AMOUNT</th></tr></thead>
      <tbody>
        ${lines.map((l, i) => `<tr><td class="c">${i + 1}</td><td class="pen">${esc(l.description)}${dpt.mixed ? ` (${esc(lineDept(v, l))})` : ''}</td><td class="r pen">${money(l.amount)}</td></tr>`).join('')}
        ${ca ? `<tr><td></td><td class="pen">หัก advance ${esc(ca.advId)} (รับเงินไปแล้ว) / LESS ADVANCE</td><td class="r pen">(${money(ca.advance)})</td></tr>` : ''}
        ${'<tr><td>&nbsp;</td><td></td><td></td></tr>'.repeat(pad)}
        ${Number(v.vatAmount) ? `<tr><td></td><td class="r">VAT ${Number(v.vatRate)}%</td><td class="r pen">${money(v.vatAmount)}</td></tr>` : ''}
        ${whtLines(v).map((w) => `<tr><td></td><td class="r">หัก ณ ที่จ่าย ${Number(w.rate)}% / WHT${Math.abs(Number(w.base) - Number(v.base)) > 0.004 ? ` (ฐาน ${money(w.base)})` : ''}</td><td class="r pen">(${money(w.amount)})</td></tr>`).join('')}
        ${adj ? `<tr><td></td><td class="r">ปัดเศษ / ROUNDING</td><td class="r pen">${roundText(adj)}</td></tr>` : ''}
        <tr class="tot"><td></td><td class="r">${ca ? 'ยอดจ่ายเพิ่ม / NET PAYABLE' : 'รวมทั้งสิ้น / TOTAL'}</td><td class="r">${money(v.amount)}</td></tr>
        ${ca && ca.returnDue > 0 ? `<tr class="tot"><td></td><td class="r">พนักงานโอนคืนบริษัท / RETURN TO COMPANY</td><td class="r">${money(ca.returnDue)}</td></tr>` : ''}
      </tbody>
    </table>
    <div class="pv-foot">
      <div><small>แผนก / DEPARTMENT</small><span class="pen">${esc(dpt.code)}</span></div>
      <div><small>ใบสั่งซื้อ / PO NO.</small><span class="pen">${esc(v.poNo || '')}</span></div>
      <div><small>โครงการ / JOB NO.</small><span class="pen">${esc(v.jobNo || '')}</span></div>
      <div><small>ใบประมาณต้นทุน / COST SHEET NO.</small><span class="pen">${esc(v.costSheetNo || '')}</span></div>
      <div><small>วันที่จัดส่งสินค้า / DELIVERY DATE</small><span class="pen">${thd(v.deliveryDate)}</span></div>
      <div class="w3"><small>หมายเหตุ / REMARK</small><span class="pen">${esc([v.kind === 'ADV' ? 'Advance entertain' : '', v.isOffice ? 'Office expenses' : '', remarkText(v)].filter(Boolean).join(' · '))}</span></div>
    </div>
    <div class="pv-sigs">${signers(v).map(([th, en, s]) => `<div class="pv-sig"><div class="lab">${th}<br>${en}</div>
      <div class="ink">${s ? (s.sig ? `<img data-sig="${esc(s.sig)}" alt=""><span class="nm-ink hidden">${esc(s.name)}</span>` : `<span class="nm-ink">${esc(s.name)}</span>`) : ''}</div>
      <div class="nm">${s ? `(${esc(s.name)})` : '(&nbsp;'.padEnd(40, '.') + ')'}</div><div class="dt">${s ? thd(s.at) : '&nbsp;'}</div></div>`).join('')}</div>
    ${others.length ? `<div class="pv-trail">${others.join(' · ')}</div>` : ''}
  </div>`;
}
/** โหลดรูปลายเซ็นจริงในใบ (ไม่มีสิทธิ์/ไม่มีรูป → ใช้ชื่อแทน) */
export function hydrateSigs(root) {
  root.querySelectorAll('img[data-sig]').forEach(async (img) => {
    const nm = img.parentElement?.querySelector('.nm-ink');
    const fallback = () => { img.remove(); nm?.classList.remove('hidden'); };
    try {
      img.onerror = fallback;
      img.src = await api.fileUrl(img.dataset.sig);
    } catch { fallback(); }
  });
}
/** ตั้งแนวกระดาษตอนพิมพ์ (แนวตั้ง / แนวนอน) · คืนฟังก์ชันล้างค่า */
export function setPrintOrient(orient, paper = 'A4') {
  document.getElementById('pv-page-orient')?.remove();
  const s = document.createElement('style');
  s.id = 'pv-page-orient';
  s.textContent = `@media print { @page { size: ${paper === 'A5' ? 'A5' : 'A4'} ${orient === 'landscape' ? 'landscape' : 'portrait'}; margin: 10mm; } }`;
  document.head.appendChild(s);
  return () => s.remove();
}
/** พิมพ์ใบฟ้า: วางใบลงชั้นพิมพ์ แล้วเรียกหน้าพิมพ์ของเบราว์เซอร์ */
// พื้นที่พิมพ์บน A4 (ขอบ 10 มม.) เป็นพิกเซล · แนวตั้ง: กว้าง 190 มม. · ครึ่งแผ่น ≈ 128 มม. (เผื่อเส้นตัด) · เต็มแผ่น 277 มม.
// แนวนอน: เต็มแผ่น 277 × 190 มม. · ครึ่งแผ่น = ซีกซ้าย ≈ 132 มม. (เผื่อเส้นตัด) ย่อใบให้พอดี
const SHEET_W = 718;
// A5 (ขอบ 10 มม.): แนวตั้ง 128 × 190 มม. · แนวนอน 190 × 128 มม. · ไม่มีเส้นตัด
const BOX = { portrait: { half: [718, 484], full: [718, 1040], a5: [484, 718] }, landscape: { half: [498, 710], full: [1040, 710], a5: [718, 484] } };
export function printVoucher(v, { size = 'half', color = 'blue', orient = 'portrait' } = {}) {
  document.querySelector('.pv-print-root')?.remove();
  const land = orient === 'landscape', [bw, bh] = BOX[land ? 'landscape' : 'portrait'][size] || BOX.portrait.half;
  const w = Math.max(SHEET_W, bw);   // ใบกว้างอย่างน้อยเท่าแบบเดิม · ช่องแคบกว่า = ย่อลง
  const root = document.createElement('div');
  root.className = 'pv-print-root';
  const cut = size === 'half' ? `<div class="pv-cut">✂ ตัดตามเส้นนี้ (ครึ่ง A4)</div>` : '';
  root.innerHTML = land && size === 'half' ? `<div class="pv-lhalf">${voucherHtml(v, { size, color })}<div class="pv-cut">✂ ตัดตามเส้นด้านขวา (ครึ่ง A4)</div></div>`
    : voucherHtml(v, { size, color, rows: land && size === 'full' ? 5 : 0 }) + cut;
  document.body.appendChild(root);
  // ย่อให้พอดีพื้นที่: วัดขนาดจริงนอกจอก่อน แล้วตั้ง zoom
  const sheet = root.querySelector('.pv-sheet');
  root.style.cssText = `display:block;position:fixed;left:-99999px;top:0;width:${w}px`;
  sheet.style.width = w + 'px';
  const z = Math.min(1, bw / w, bh / sheet.offsetHeight);
  root.style.cssText = '';
  if (z < 1) sheet.style.zoom = String(Math.floor(z * 100) / 100);
  hydrateSigs(root);
  const unOrient = setPrintOrient(orient, size === 'a5' ? 'A5' : 'A4');
  document.body.classList.add('printing-pv');
  const done = () => { document.body.classList.remove('printing-pv'); root.remove(); unOrient(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  // รอรูปลายเซ็นโหลด (หรือสูงสุด 4 วินาที) ก่อนเปิดหน้าพิมพ์
  const wait = () => Promise.all([...root.querySelectorAll('img[data-sig]')].map((im) => (im.complete && im.src ? Promise.resolve()
    : new Promise((ok) => { im.addEventListener('load', ok, { once: true }); im.addEventListener('error', ok, { once: true }); }))));
  Promise.race([new Promise((ok) => setTimeout(ok, 600)).then(wait), new Promise((ok) => setTimeout(ok, 4000))]).then(() => window.print());
}
