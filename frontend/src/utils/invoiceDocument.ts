import { formatCurrency, formatDateOnly, formatDateTime } from "../services/api";
import type { InvoiceItemRecord, InvoiceRecord } from "../types/erp";

export type InvoicePaperSize = "A4" | "A5";

export interface NormalizedInvoiceLine {
  index: number;
  description: string;
  category: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  lineTotal: number;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen"
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seven" + "ty", "Eighty", "Ninety"];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}

function threeDigitWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  return [h > 0 ? `${ONES[h]} Hundred` : "", rem > 0 ? twoDigitWords(rem) : ""].filter(Boolean).join(" ");
}

/** Converts a numeric rupee value into Indian numbering words (Crore / Lakh / Thousand). */
export function numberToIndianWords(rawAmount: number): string {
  const amount = Math.max(0, Number(rawAmount) || 0);
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  if (rupees === 0 && paise === 0) return "Rupees Zero Only";

  const parts: string[] = [];
  let n = rupees;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;

  if (crore > 0) parts.push(`${twoDigitWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} Thousand`);
  if (n > 0) parts.push(threeDigitWords(n));

  const rupeeText = parts.length > 0 ? `Rupees ${parts.join(" ")}` : "Rupees Zero";
  const paiseText = paise > 0 ? ` and ${twoDigitWords(paise)} Paise` : "";
  return `${rupeeText}${paiseText} Only`;
}

/** Resolves invoice line items with a fallback summary row for legacy/single-line invoices. */
export function resolveInvoiceLines(inv: InvoiceRecord): NormalizedInvoiceLine[] {
  const items = inv.items ?? [];
  if (items.length === 0) {
    const subtotal = Number(inv.subtotal_amount || 0);
    const discount = Number(inv.discount_amount || 0);
    const total = Number(inv.total_amount || Math.max(0, subtotal - discount));
    return [
      {
        index: 1,
        description: `${inv.billing_type.replace(/-/g, " ")} Charges`,
        category: inv.billing_type,
        quantity: 1,
        unitPrice: subtotal,
        discount,
        lineTotal: total
      }
    ];
  }

  return items.map((item: InvoiceItemRecord, idx: number) => {
    const planLabel = item.physio_plan ? ` [${item.physio_plan.plan_number} • ${item.physio_plan.payment_type}]` : "";
    return {
      index: idx + 1,
      description: `${item.description}${planLabel}`,
      category: item.charge_category ?? inv.billing_type,
      quantity: Number(item.quantity || 1),
      unitPrice: Number(item.unit_price || 0),
      discount: Number(item.discount_amount || 0),
      lineTotal: Number(item.line_total || 0)
    };
  });
}

function escapeHtml(val: string): string {
  return val
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Builds standalone print-ready HTML configured cleanly for A4 or A5 portrait paper. */
export function buildInvoicePrintHtml(inv: InvoiceRecord, paperSize: InvoicePaperSize): string {
  const isA5 = paperSize === "A5";
  const lines = resolveInvoiceLines(inv);
  const subtotal = Number(inv.subtotal_amount || 0);
  const discount = Number(inv.discount_amount || 0);
  const total = Number(inv.total_amount || 0);
  const paid = Number(inv.paid_amount || 0);
  const refunded = Number(inv.refunded_amount || 0);
  const balance = Number(inv.balance_amount ?? Math.max(0, total - paid + refunded));
  const patientName = inv.patient ? `${inv.patient.first_name} ${inv.patient.last_name}` : "Walk-in Patient";
  const generatorName = inv.generator ? `${inv.generator.first_name} ${inv.generator.last_name}` : "Clinic Billing Desk";
  const payments = inv.payments ?? [];
  const refunds = inv.refunds ?? [];

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Invoice ${escapeHtml(inv.invoice_number)} (${paperSize})</title>
  <style>
    @page {
      size: ${paperSize} portrait;
      margin: ${isA5 ? "8mm" : "12mm"};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", Arial, sans-serif;
      color: #131a25;
      font-size: ${isA5 ? "10.5px" : "12.5px"};
      line-height: 1.45;
      background: #ffffff;
    }
    .sheet {
      width: 100%;
      border: 1px solid #e2b4c1;
      border-radius: 8px;
      overflow: hidden;
    }
    .header {
      background: linear-gradient(135deg, #4a1926 0%, #70263c 55%, #a55166 100%);
      color: #ffffff;
      padding: ${isA5 ? "12px 14px" : "18px 22px"};
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 12px;
    }
    .clinic-name {
      margin: 0;
      font-size: ${isA5 ? "15px" : "20px"};
      font-weight: 700;
      letter-spacing: 0.2px;
    }
    .clinic-sub {
      margin: 2px 0 0;
      font-size: ${isA5 ? "9.5px" : "11.5px"};
      color: #f7dae7;
    }
    .doc-badge {
      text-align: right;
    }
    .doc-title {
      font-size: ${isA5 ? "13px" : "16px"};
      font-weight: 700;
      letter-spacing: 0.8px;
      text-transform: uppercase;
    }
    .doc-num {
      font-family: Consolas, monospace;
      font-size: ${isA5 ? "11px" : "13px"};
      margin-top: 2px;
      color: #fdf4f8;
    }
    .status-pill {
      display: inline-block;
      margin-top: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: ${isA5 ? "9px" : "10.5px"};
      font-weight: 700;
      background: rgba(255,255,255,0.2);
      border: 1px solid rgba(255,255,255,0.45);
      color: #ffffff;
    }
    .section {
      padding: ${isA5 ? "10px 14px" : "14px 22px"};
    }
    .meta-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: ${isA5 ? "8px" : "14px"};
      border-bottom: 1px solid #e2b4c1;
      background: #fdf4f8;
    }
    .meta-box h4 {
      margin: 0 0 4px;
      font-size: ${isA5 ? "9px" : "10.5px"};
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: #70263c;
    }
    .meta-box p {
      margin: 1.5px 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 6px;
    }
    th {
      background: #fdf4f8;
      color: #70263c;
      font-size: ${isA5 ? "9.5px" : "11px"};
      text-transform: uppercase;
      letter-spacing: 0.3px;
      border-top: 1px solid #e2b4c1;
      border-bottom: 1px solid #e2b4c1;
      padding: ${isA5 ? "6px 6px" : "8px 10px"};
      text-align: left;
    }
    td {
      padding: ${isA5 ? "6px 6px" : "9px 10px"};
      border-bottom: 1px solid #f1f5f9;
      vertical-align: top;
    }
    .num {
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .summary-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      margin-top: ${isA5 ? "10px" : "14px"};
    }
    .words-box {
      flex: 1;
      background: #fff8fa;
      border: 1px solid #e2b4c1;
      border-radius: 6px;
      padding: ${isA5 ? "7px 9px" : "10px 12px"};
      font-size: ${isA5 ? "9.5px" : "11.5px"};
    }
    .totals-table {
      width: ${isA5 ? "190px" : "250px"};
      margin-top: 0;
    }
    .totals-table td {
      padding: ${isA5 ? "3px 6px" : "5px 8px"};
      border-bottom: 1px solid #f1f5f9;
    }
    .totals-table tr.grand td {
      font-weight: 700;
      font-size: ${isA5 ? "11.5px" : "13.5px"};
      color: #4a1926;
      background: #fdf4f8;
      border-top: 1px solid #a55166;
      border-bottom: 1px solid #a55166;
    }
    .sub-heading {
      margin: ${isA5 ? "10px 0 4px" : "14px 0 6px"};
      font-size: ${isA5 ? "10px" : "11.5px"};
      text-transform: uppercase;
      color: #70263c;
      letter-spacing: 0.4px;
    }
    .footer {
      border-top: 1px solid #e2b4c1;
      background: #fff8fa;
      padding: ${isA5 ? "10px 14px" : "14px 22px"};
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
      font-size: ${isA5 ? "9px" : "11px"};
      color: #475569;
    }
    .sig {
      text-align: right;
    }
    .sig-line {
      width: ${isA5 ? "120px" : "160px"};
      border-top: 1px solid #70263c;
      margin: ${isA5 ? "18px 0 3px auto" : "24px 0 4px auto"};
    }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        <h1 class="clinic-name">PhysioCare Clinic &amp; Hospital</h1>
        <p class="clinic-sub">Physiotherapy, OPD &amp; Inpatient Care Centre</p>
        <p class="clinic-sub">Paper Format: ${paperSize} • Official Billing Receipt</p>
      </div>
      <div class="doc-badge">
        <div class="doc-title">Invoice</div>
        <div class="doc-num">${escapeHtml(inv.invoice_number)}</div>
        <div class="status-pill">${escapeHtml(inv.status)}</div>
      </div>
    </div>

    <div class="section meta-grid">
      <div class="meta-box">
        <h4>Billed To (Patient)</h4>
        <p><strong>${escapeHtml(patientName)}</strong></p>
        <p>UHID: <span style="font-family:Consolas,monospace">${escapeHtml(inv.patient?.uhid ?? "—")}</span></p>
        <p>Phone: ${escapeHtml(inv.patient?.phone ?? "—")}${inv.patient?.gender ? ` • ${escapeHtml(inv.patient.gender)}` : ""}</p>
        ${inv.patient?.insurance_provider ? `<p>Insurance: ${escapeHtml(inv.patient.insurance_provider)}${inv.patient.insurance_policy_no ? ` (${escapeHtml(inv.patient.insurance_policy_no)})` : ""}</p>` : ""}
      </div>
      <div class="meta-box" style="text-align:right">
        <h4>Invoice Details</h4>
        <p><strong>Date:</strong> ${escapeHtml(formatDateTime(inv.invoice_date))}</p>
        <p><strong>Category:</strong> ${escapeHtml(inv.billing_type)}</p>
        <p><strong>Generated By:</strong> ${escapeHtml(generatorName)}</p>
      </div>
    </div>

    <div class="section">
      <table>
        <thead>
          <tr>
            <th style="width:28px">#</th>
            <th>Description</th>
            ${isA5 ? "" : "<th>Category</th>"}
            <th class="num">Qty</th>
            <th class="num">Rate</th>
            <th class="num">Disc</th>
            <th class="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${lines
            .map(
              (line) => `
          <tr>
            <td>${line.index}</td>
            <td>${escapeHtml(line.description)}</td>
            ${isA5 ? "" : `<td>${escapeHtml(line.category)}</td>`}
            <td class="num">${line.quantity}</td>
            <td class="num">${escapeHtml(formatCurrency(line.unitPrice))}</td>
            <td class="num">${escapeHtml(formatCurrency(line.discount))}</td>
            <td class="num"><strong>${escapeHtml(formatCurrency(line.lineTotal))}</strong></td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>

      <div class="summary-row">
        <div class="words-box">
          <div style="font-weight:700;color:#70263c;margin-bottom:2px">Amount in Words</div>
          <div>${escapeHtml(numberToIndianWords(total))}</div>
          ${inv.status === "Cancelled" ? `<div style="margin-top:4px;color:#b91c1c;font-weight:700">Note: This invoice has been cancelled.</div>` : ""}
        </div>
        <table class="totals-table">
          <tr><td>Subtotal</td><td class="num">${escapeHtml(formatCurrency(subtotal))}</td></tr>
          <tr><td>Discount</td><td class="num">-${escapeHtml(formatCurrency(discount))}</td></tr>
          <tr class="grand"><td>Net Total</td><td class="num">${escapeHtml(formatCurrency(total))}</td></tr>
          <tr><td>Paid</td><td class="num">${escapeHtml(formatCurrency(paid))}</td></tr>
          ${refunded > 0 ? `<tr><td>Refunded</td><td class="num">${escapeHtml(formatCurrency(refunded))}</td></tr>` : ""}
          <tr><td><strong>Balance Due</strong></td><td class="num"><strong>${escapeHtml(formatCurrency(balance))}</strong></td></tr>
        </table>
      </div>

      ${
        payments.length > 0
          ? `<h4 class="sub-heading">Payment Receipts</h4>
             <table>
               <thead><tr><th>Receipt #</th><th>Date</th><th>Method</th><th>Reference</th><th class="num">Amount</th></tr></thead>
               <tbody>
                 ${payments
                   .map(
                     (p) => `<tr>
                   <td style="font-family:Consolas,monospace">${escapeHtml(p.payment_number)}</td>
                   <td>${escapeHtml(formatDateOnly(p.payment_date))}</td>
                   <td>${escapeHtml(p.payment_method)}</td>
                   <td>${escapeHtml(p.transaction_reference || "—")}</td>
                   <td class="num"><strong>${escapeHtml(formatCurrency(p.amount))}</strong></td>
                 </tr>`
                   )
                   .join("")}
               </tbody>
             </table>`
          : ""
      }

      ${
        refunds.length > 0
          ? `<h4 class="sub-heading">Refunds</h4>
             <table>
               <thead><tr><th>Refund #</th><th>Method</th><th>Status</th><th class="num">Amount</th></tr></thead>
               <tbody>
                 ${refunds
                   .map(
                     (r) => `<tr>
                   <td style="font-family:Consolas,monospace">${escapeHtml(r.refund_number)}</td>
                   <td>${escapeHtml(r.refund_method)}</td>
                   <td>${escapeHtml(r.status)}</td>
                   <td class="num"><strong>${escapeHtml(formatCurrency(r.refund_amount))}</strong></td>
                 </tr>`
                   )
                   .join("")}
               </tbody>
             </table>`
          : ""
      }
    </div>

    <div class="footer">
      <div>
        <div><strong>Terms &amp; Notes:</strong></div>
        <div>Thank you for visiting PhysioCare Clinic &amp; Hospital.</div>
        <div>Please quote your UHID and Invoice # for billing inquiries.</div>
      </div>
      <div class="sig">
        <div class="sig-line"></div>
        <div>Authorized Signatory</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

/** Opens the browser print dialog for the formatted A4 or A5 invoice using an isolated iframe. */
export function printInvoiceDocument(inv: InvoiceRecord, paperSize: InvoicePaperSize): void {
  const html = buildInvoicePrintHtml(inv, paperSize);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      window.setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  };

  window.setTimeout(triggerPrint, 120);
}

// ============================================================================
// Pure TypeScript PDF 1.4 Generator (exact A4 / A5 Page MediaBox, offline-safe)
// ============================================================================

function toPdfAscii(val: string): string {
  return val
    .replace(/₹/g, "Rs. ")
    .replace(/[—–]/g, "-")
    .replace(/•/g, "|")
    .replace(/[^\x20-\x7E]/g, " ");
}

function pdfEscape(val: string): string {
  return toPdfAscii(val).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function formatPdfMoney(val: number | string | null | undefined): string {
  const num = Number(val ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  return `Rs. ${safe.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function estimateTextWidth(text: string, fontSize: number, bold = false): number {
  let width = 0;
  const ascii = toPdfAscii(text);
  for (let i = 0; i < ascii.length; i++) {
    const ch = ascii[i];
    if ("ilI.,:;!'| ".includes(ch)) width += 0.28;
    else if ("mwMW@#%".includes(ch)) width += 0.82;
    else if (ch >= "A" && ch <= "Z") width += 0.66;
    else width += 0.54;
  }
  return width * fontSize * (bold ? 1.05 : 1);
}

function wrapPdfText(text: string, maxWidth: number, fontSize: number, bold = false): string[] {
  const words = toPdfAscii(text).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (estimateTextWidth(candidate, fontSize, bold) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

class PdfCanvas {
  readonly pageW: number;
  readonly pageH: number;
  readonly margin: number;
  readonly contentW: number;
  private ops: string[] = [];
  readonly pages: string[] = [];
  y: number;

  constructor(paperSize: InvoicePaperSize) {
    if (paperSize === "A5") {
      this.pageW = 419.53;
      this.pageH = 595.28;
      this.margin = 24;
    } else {
      this.pageW = 595.28;
      this.pageH = 841.89;
      this.margin = 36;
    }
    this.contentW = this.pageW - this.margin * 2;
    this.y = this.pageH - this.margin;
  }

  ensureSpace(needed: number) {
    if (this.y - needed < this.margin + 28) {
      this.pages.push(this.ops.join("\n"));
      this.ops = [];
      this.y = this.pageH - this.margin;
    }
  }

  fillRect(x: number, yBottom: number, w: number, h: number, rgb: [number, number, number]) {
    this.ops.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  }

  strokeRect(x: number, yBottom: number, w: number, h: number, rgb: [number, number, number], lineWidth = 0.7) {
    this.ops.push(`${lineWidth} w ${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
  }

  line(x1: number, y1: number, x2: number, y2: number, rgb: [number, number, number], lineWidth = 0.6) {
    this.ops.push(`${lineWidth} w ${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
  }

  text(
    str: string,
    x: number,
    yPos: number,
    options: { size?: number; bold?: boolean; rgb?: [number, number, number]; align?: "left" | "right" } = {}
  ) {
    const size = options.size ?? 10;
    const bold = options.bold ?? false;
    const rgb = options.rgb ?? [0.07, 0.1, 0.15];
    const fontKey = bold ? "/F2" : "/F1";
    const drawX =
      options.align === "right" ? x - estimateTextWidth(str, size, bold) : x;
    this.ops.push(
      `BT ${fontKey} ${size.toFixed(1)} Tf ${rgb[0]} ${rgb[1]} ${rgb[2]} rg 1 0 0 1 ${drawX.toFixed(2)} ${yPos.toFixed(2)} Tm (${pdfEscape(str)}) Tj ET`
    );
  }

  finalize(): Uint8Array {
    this.pages.push(this.ops.join("\n"));

    const objects: string[] = [];
    const pageObjNums: number[] = [];

    // 1: Catalog, 2: Pages, 3: Helvetica, 4: Helvetica-Bold
    objects.push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
    objects.push(""); // placeholder for 2 0 obj (Pages)
    objects.push("3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n");
    objects.push("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n");

    for (const streamContent of this.pages) {
      const contentObjNum = objects.length + 1;
      const pageObjNum = objects.length + 2;
      objects.push(
        `${contentObjNum} 0 obj\n<< /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`
      );
      objects.push(
        `${pageObjNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.pageW.toFixed(2)} ${this.pageH.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>\nendobj\n`
      );
      pageObjNums.push(pageObjNum);
    }

    objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageObjNums.length} >>\nendobj\n`;

    const encoder = new TextEncoder();
    const chunks: string[] = ["%PDF-1.4\n"];
    const offsets: number[] = [0];
    let byteCursor = encoder.encode("%PDF-1.4\n").length;

    for (const obj of objects) {
      offsets.push(byteCursor);
      chunks.push(obj);
      byteCursor += encoder.encode(obj).length;
    }

    const xrefOffset = byteCursor;
    let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (let i = 1; i <= objects.length; i++) {
      xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
    }
    const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    chunks.push(xref, trailer);

    return encoder.encode(chunks.join(""));
  }
}

/** Builds a valid binary PDF sized for A4 or A5 and triggers download. */
export function buildInvoicePdfBytes(inv: InvoiceRecord, paperSize: InvoicePaperSize): Uint8Array {
  const isA5 = paperSize === "A5";
  const pdf = new PdfCanvas(paperSize);
  const scale = isA5 ? 0.85 : 1;
  const x0 = pdf.margin;
  const xEnd = pdf.pageW - pdf.margin;
  const ruby: [number, number, number] = [0.647, 0.318, 0.4];
  const darkWine: [number, number, number] = [0.29, 0.098, 0.149];
  const roseBg: [number, number, number] = [0.992, 0.957, 0.973];
  const borderRgb: [number, number, number] = [0.886, 0.706, 0.757];
  const mutedRgb: [number, number, number] = [0.38, 0.43, 0.5];

  // Header Banner
  const headerH = isA5 ? 56 : 68;
  pdf.fillRect(x0, pdf.y - headerH, pdf.contentW, headerH, darkWine);
  pdf.text("PhysioCare Clinic & Hospital", x0 + 12, pdf.y - (isA5 ? 20 : 24), {
    size: isA5 ? 12.5 : 15.5,
    bold: true,
    rgb: [1, 1, 1]
  });
  pdf.text("Physiotherapy, OPD & Inpatient Care Centre", x0 + 12, pdf.y - (isA5 ? 34 : 40), {
    size: 8.5 * scale,
    rgb: [0.969, 0.855, 0.906]
  });
  pdf.text(`Format: ${paperSize} | Official Invoice`, x0 + 12, pdf.y - (isA5 ? 46 : 54), {
    size: 8 * scale,
    rgb: [0.969, 0.855, 0.906]
  });

  pdf.text("INVOICE", xEnd - 12, pdf.y - (isA5 ? 20 : 24), {
    size: isA5 ? 12 : 14,
    bold: true,
    rgb: [1, 1, 1],
    align: "right"
  });
  pdf.text(inv.invoice_number, xEnd - 12, pdf.y - (isA5 ? 34 : 40), {
    size: 9.5 * scale,
    bold: true,
    rgb: [0.99, 0.96, 0.97],
    align: "right"
  });
  pdf.text(`Status: ${inv.status}`, xEnd - 12, pdf.y - (isA5 ? 46 : 54), {
    size: 8.5 * scale,
    rgb: [0.969, 0.855, 0.906],
    align: "right"
  });
  pdf.y -= headerH + 10;

  // Patient & Invoice Metadata Box
  const patientName = inv.patient ? `${inv.patient.first_name} ${inv.patient.last_name}` : "Walk-in Patient";
  const generatorName = inv.generator ? `${inv.generator.first_name} ${inv.generator.last_name}` : "Clinic Billing Desk";
  const metaH = isA5 ? 62 : 70;
  pdf.fillRect(x0, pdf.y - metaH, pdf.contentW, metaH, roseBg);
  pdf.strokeRect(x0, pdf.y - metaH, pdf.contentW, metaH, borderRgb);

  pdf.text("BILLED TO (PATIENT)", x0 + 10, pdf.y - 14, { size: 7.5 * scale, bold: true, rgb: ruby });
  pdf.text(patientName, x0 + 10, pdf.y - 26, { size: 9.5 * scale, bold: true });
  pdf.text(`UHID: ${inv.patient?.uhid ?? "-"}`, x0 + 10, pdf.y - 38, { size: 8.5 * scale, rgb: mutedRgb });
  pdf.text(`Phone: ${inv.patient?.phone ?? "-"}`, x0 + 10, pdf.y - 50, { size: 8.5 * scale, rgb: mutedRgb });

  pdf.text("INVOICE DETAILS", xEnd - 10, pdf.y - 14, { size: 7.5 * scale, bold: true, rgb: ruby, align: "right" });
  pdf.text(`Date: ${formatDateOnly(inv.invoice_date)}`, xEnd - 10, pdf.y - 26, { size: 8.5 * scale, align: "right" });
  pdf.text(`Category: ${inv.billing_type}`, xEnd - 10, pdf.y - 38, { size: 8.5 * scale, align: "right" });
  pdf.text(`Billed By: ${generatorName}`, xEnd - 10, pdf.y - 50, { size: 8.5 * scale, rgb: mutedRgb, align: "right" });
  pdf.y -= metaH + 12;

  // Table Columns
  const colIdx = x0 + 6;
  const colDesc = x0 + (isA5 ? 22 : 26);
  const colQty = xEnd - (isA5 ? 168 : 220);
  const colRate = xEnd - (isA5 ? 115 : 148);
  const colDisc = xEnd - (isA5 ? 62 : 80);
  const colAmt = xEnd - 6;
  const descWidth = colQty - colDesc - 24;

  const rowHHeader = isA5 ? 18 : 22;
  pdf.fillRect(x0, pdf.y - rowHHeader, pdf.contentW, rowHHeader, roseBg);
  pdf.line(x0, pdf.y, xEnd, pdf.y, borderRgb);
  pdf.line(x0, pdf.y - rowHHeader, xEnd, pdf.y - rowHHeader, borderRgb);
  const thY = pdf.y - (isA5 ? 12.5 : 14.5);
  pdf.text("#", colIdx, thY, { size: 8 * scale, bold: true, rgb: ruby });
  pdf.text("DESCRIPTION", colDesc, thY, { size: 8 * scale, bold: true, rgb: ruby });
  pdf.text("QTY", colQty, thY, { size: 8 * scale, bold: true, rgb: ruby, align: "right" });
  pdf.text("RATE", colRate, thY, { size: 8 * scale, bold: true, rgb: ruby, align: "right" });
  pdf.text("DISC", colDisc, thY, { size: 8 * scale, bold: true, rgb: ruby, align: "right" });
  pdf.text("AMOUNT", colAmt, thY, { size: 8 * scale, bold: true, rgb: ruby, align: "right" });
  pdf.y -= rowHHeader;

  const lines = resolveInvoiceLines(inv);
  const lineLeading = isA5 ? 11 : 13;

  for (const item of lines) {
    const wrapped = wrapPdfText(item.description, descWidth, 8.5 * scale, false);
    const blockH = Math.max(isA5 ? 18 : 22, wrapped.length * lineLeading + 8);
    pdf.ensureSpace(blockH + 10);

    const firstY = pdf.y - 13;
    pdf.text(String(item.index), colIdx, firstY, { size: 8.5 * scale });
    wrapped.forEach((wLine, idx) => {
      pdf.text(wLine, colDesc, firstY - idx * lineLeading, { size: 8.5 * scale });
    });
    pdf.text(String(item.quantity), colQty, firstY, { size: 8.5 * scale, align: "right" });
    pdf.text(formatPdfMoney(item.unitPrice), colRate, firstY, { size: 8.5 * scale, align: "right" });
    pdf.text(formatPdfMoney(item.discount), colDisc, firstY, { size: 8.5 * scale, align: "right" });
    pdf.text(formatPdfMoney(item.lineTotal), colAmt, firstY, { size: 8.5 * scale, bold: true, align: "right" });

    pdf.y -= blockH;
    pdf.line(x0, pdf.y, xEnd, pdf.y, [0.91, 0.93, 0.95], 0.4);
  }

  pdf.y -= 12;

  // Totals & Amount in Words
  const subtotal = Number(inv.subtotal_amount || 0);
  const discount = Number(inv.discount_amount || 0);
  const total = Number(inv.total_amount || 0);
  const paid = Number(inv.paid_amount || 0);
  const refunded = Number(inv.refunded_amount || 0);
  const balance = Number(inv.balance_amount ?? Math.max(0, total - paid + refunded));

  const summaryRows: Array<{ label: string; value: string; bold?: boolean; highlight?: boolean }> = [
    { label: "Subtotal", value: formatPdfMoney(subtotal) },
    { label: "Discount", value: `-${formatPdfMoney(discount)}` },
    { label: "Net Total", value: formatPdfMoney(total), bold: true, highlight: true },
    { label: "Paid", value: formatPdfMoney(paid) }
  ];
  if (refunded > 0) summaryRows.push({ label: "Refunded", value: formatPdfMoney(refunded) });
  summaryRows.push({ label: "Balance Due", value: formatPdfMoney(balance), bold: true });

  const sumBlockH = summaryRows.length * (isA5 ? 14 : 16) + 12;
  pdf.ensureSpace(sumBlockH + 40);

  const wordsBoxW = pdf.contentW - (isA5 ? 175 : 225);
  const wordLines = wrapPdfText(numberToIndianWords(total), wordsBoxW - 14, 8.5 * scale);
  const wordsH = Math.max(42, wordLines.length * 12 + 24);
  pdf.fillRect(x0, pdf.y - wordsH, wordsBoxW, wordsH, roseBg);
  pdf.strokeRect(x0, pdf.y - wordsH, wordsBoxW, wordsH, borderRgb);
  pdf.text("AMOUNT IN WORDS", x0 + 8, pdf.y - 13, { size: 7.5 * scale, bold: true, rgb: ruby });
  wordLines.forEach((wl, idx) => {
    pdf.text(wl, x0 + 8, pdf.y - 26 - idx * 11, { size: 8.5 * scale });
  });

  const totXLeft = xEnd - (isA5 ? 162 : 208);
  let ty = pdf.y;
  for (const row of summaryRows) {
    const rh = isA5 ? 14 : 16;
    if (row.highlight) {
      pdf.fillRect(totXLeft - 4, ty - rh + 2, xEnd - totXLeft + 4, rh, roseBg);
      pdf.line(totXLeft - 4, ty + 2, xEnd, ty + 2, ruby, 0.7);
      pdf.line(totXLeft - 4, ty - rh + 2, xEnd, ty - rh + 2, ruby, 0.7);
    }
    pdf.text(row.label, totXLeft, ty - 10, {
      size: 8.5 * scale,
      bold: row.bold,
      rgb: row.highlight ? darkWine : undefined
    });
    pdf.text(row.value, xEnd - 4, ty - 10, {
      size: 8.5 * scale,
      bold: row.bold,
      rgb: row.highlight ? darkWine : undefined,
      align: "right"
    });
    ty -= rh;
  }

  pdf.y = Math.min(pdf.y - wordsH, ty) - 16;

  // Payments History (if present)
  const payments = inv.payments ?? [];
  if (payments.length > 0) {
    pdf.ensureSpace(46 + payments.length * 14);
    pdf.text("PAYMENT RECEIPTS", x0, pdf.y, { size: 8.5 * scale, bold: true, rgb: ruby });
    pdf.y -= 8;
    pdf.line(x0, pdf.y, xEnd, pdf.y, borderRgb);
    pdf.y -= 13;
    for (const p of payments) {
      pdf.ensureSpace(18);
      pdf.text(`${p.payment_number}  |  ${formatDateOnly(p.payment_date)}  |  ${p.payment_method}${p.transaction_reference ? ` (${p.transaction_reference})` : ""}`, x0 + 2, pdf.y, {
        size: 8 * scale,
        rgb: mutedRgb
      });
      pdf.text(formatPdfMoney(p.amount), xEnd - 2, pdf.y, { size: 8.5 * scale, bold: true, align: "right" });
      pdf.y -= 14;
    }
    pdf.y -= 8;
  }

  // Footer
  pdf.ensureSpace(48);
  const footY = pdf.margin + 28;
  pdf.line(x0, footY + 14, xEnd, footY + 14, borderRgb);
  pdf.text("Thank you for visiting PhysioCare Clinic & Hospital.", x0, footY, { size: 8 * scale, rgb: mutedRgb });
  pdf.text("Computer-generated official invoice.", x0, footY - 11, { size: 7.5 * scale, rgb: mutedRgb });
  pdf.line(xEnd - 120, footY + 2, xEnd, footY + 2, ruby, 0.7);
  pdf.text("Authorized Signatory", xEnd, footY - 10, { size: 8 * scale, bold: true, rgb: ruby, align: "right" });

  return pdf.finalize();
}

/** Downloads a genuine A4 or A5 PDF invoice file directly in the browser. */
export function downloadInvoicePdf(inv: InvoiceRecord, paperSize: InvoicePaperSize): void {
  const bytes = buildInvoicePdfBytes(inv, paperSize);
  const blob = new Blob([bytes.slice().buffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${inv.invoice_number}-${paperSize}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
