import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CLINIC_INFO } from '../constants/billing';
import { formatBillDateTime } from './billingFormatters';

function formatPdfMoney(value) {
  const num = Number(value) || 0;
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
  return `Rs. ${formatted}`;
}

async function loadImageAsDataUrl(url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateBillPdfDocument(bill, format = 'a4') {
  if (!bill) throw new Error('Bill data is required.');

  const isA5 = format === 'a5';
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: isA5 ? 'a5' : 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = isA5 ? 8 : 12;
  const contentWidth = pageWidth - margin * 2;
  let y = isA5 ? 10 : 14;

  // Clinic Logo
  const logoDataUrl = await loadImageAsDataUrl('/assets/clinic-logo.jpg');
  const logoSize = isA5 ? 13 : 16;
  const textStartX = logoDataUrl ? margin + logoSize + 3.5 : margin;

  if (logoDataUrl) {
    try {
      doc.addImage(logoDataUrl, 'JPEG', margin, y - 1, logoSize, logoSize);
    } catch {
      // Continue cleanly without logo if image decode fails
    }
  }

  // Clinic Header Left
  doc.setTextColor(112, 38, 60); // #70263C clinic burgundy
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 11.5 : 14);
  doc.text(CLINIC_INFO.clinicName, textStartX, y + 3);

  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 7.5 : 8.5);
  doc.text(`${CLINIC_INFO.doctorName} | ${CLINIC_INFO.credentials}`, textStartX, y + 7.5);

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isA5 ? 6.8 : 7.8);
  const addressLines = doc.splitTextToSize(
    `${CLINIC_INFO.address}`,
    contentWidth - (logoDataUrl ? logoSize + 38 : 42)
  );
  doc.text(addressLines, textStartX, y + 11.2);
  const addressBottomY = y + 11.2 + addressLines.length * (isA5 ? 3 : 3.4);
  doc.text(`Ph: ${CLINIC_INFO.phone} | ${CLINIC_INFO.email}`, textStartX, addressBottomY);

  // Bill Number & Date Right
  const rightX = pageWidth - margin;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 9.5 : 11);
  doc.text(String(bill.billNumber || bill.billId || ''), rightX, y + 3, { align: 'right' });

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isA5 ? 7 : 8);
  doc.text(formatBillDateTime(bill.billDate), rightX, y + 7.5, { align: 'right' });

  y = Math.max(addressBottomY + 4, y + 17);

  // Divider Line
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 4.5;

  // Patient & Billing Info Two Columns
  const patientDisplay = `${bill.patientName || ''}${bill.patientAge ? ` (${bill.patientAge})` : ''}`;

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.text('PATIENT DETAILS', margin, y);
  doc.text('BILLING & PAYMENT', rightX, y, { align: 'right' });

  y += 4;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 8.5 : 9.5);
  doc.text(patientDisplay, margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isA5 ? 7.5 : 8.5);
  doc.setTextColor(51, 65, 85);
  doc.text(`Biller: ${bill.billerName || 'Staff'}`, rightX, y, { align: 'right' });

  y += 4;
  doc.text(`Phone: ${bill.patientPhone || '—'}`, margin, y);
  doc.text(`Mode: ${bill.paymentMode || 'Cash'}`, rightX, y, { align: 'right' });

  let leftLineY = y;
  let rightLineY = y;

  if (bill.doctorName) {
    leftLineY += 4;
    doc.text(`Doctor: ${bill.doctorName}`, margin, leftLineY);
  }
  if (bill.paymentReference) {
    rightLineY += 4;
    doc.text(`Ref No.: ${bill.paymentReference}`, rightX, rightLineY, { align: 'right' });
  }

  rightLineY += 4;
  doc.setFont('helvetica', 'bold');
  doc.text(`Status: ${bill.paymentStatus || 'Paid'}`, rightX, rightLineY, { align: 'right' });

  y = Math.max(leftLineY, rightLineY) + 4;

  // Treatments Table
  const tableRows = (bill.treatments || []).map((item, idx) => {
    const qty = Number(item.quantity) || 1;
    const fee = Number(item.fee) || 0;
    const lineTotal = item.lineTotal ?? fee * qty;
    return [
      String(idx + 1),
      String(item.treatmentName || ''),
      formatPdfMoney(fee),
      String(qty),
      formatPdfMoney(lineTotal),
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [['#', 'Treatment', 'Fee', 'Qty', 'Amount']],
    body: tableRows,
    theme: 'grid',
    headStyles: {
      fillColor: [248, 250, 252],
      textColor: [71, 85, 105],
      fontStyle: 'bold',
      fontSize: isA5 ? 7.5 : 8.5,
      lineColor: [226, 232, 240],
      lineWidth: 0.25,
    },
    bodyStyles: {
      textColor: [30, 41, 59],
      fontSize: isA5 ? 7.8 : 8.8,
      cellPadding: isA5 ? 1.8 : 2.3,
      lineColor: [241, 245, 249],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: isA5 ? 8 : 10 },
      1: { halign: 'left' },
      2: { halign: 'right', cellWidth: isA5 ? 24 : 30 },
      3: { halign: 'center', cellWidth: isA5 ? 12 : 14 },
      4: { halign: 'right', cellWidth: isA5 ? 25 : 32, fontStyle: 'bold' },
    },
  });

  y = (doc.lastAutoTable?.finalY || y + 20) + 5;

  // Totals Section (Right-aligned box)
  const totalAmount = Number(bill.totalAmount) || 0;
  const amountPaid =
    bill.amountPaid !== undefined ? Number(bill.amountPaid) || 0 : totalAmount;
  const balanceDue =
    bill.balanceDue !== undefined
      ? Number(bill.balanceDue) || 0
      : Math.max(0, totalAmount - amountPaid);

  const labelX = pageWidth - margin - (isA5 ? 52 : 62);
  const valX = pageWidth - margin;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isA5 ? 8 : 9);
  doc.setTextColor(71, 85, 105);
  doc.text('Subtotal:', labelX, y);
  doc.setTextColor(15, 23, 42);
  doc.text(formatPdfMoney(bill.subtotal), valX, y, { align: 'right' });

  if (Number(bill.discount) > 0) {
    y += 4.5;
    doc.setTextColor(4, 120, 87);
    doc.text('Discount:', labelX, y);
    doc.text(`- ${formatPdfMoney(bill.discount)}`, valX, y, { align: 'right' });
  }

  y += 3;
  doc.setDrawColor(203, 213, 225);
  doc.line(labelX, y, valX, y);
  y += 4.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 9 : 10);
  doc.setTextColor(112, 38, 60);
  doc.text('Total Amount:', labelX, y);
  doc.text(formatPdfMoney(totalAmount), valX, y, { align: 'right' });

  y += 4.5;
  doc.setFontSize(isA5 ? 8 : 9);
  doc.setTextColor(4, 120, 87);
  doc.text('Amount Paid:', labelX, y);
  doc.text(formatPdfMoney(amountPaid), valX, y, { align: 'right' });

  y += 4.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isA5 ? 9 : 10);
  if (balanceDue > 0) {
    doc.setTextColor(190, 18, 60);
  } else {
    doc.setTextColor(15, 23, 42);
  }
  doc.text('Balance Due:', labelX, y);
  doc.text(formatPdfMoney(balanceDue), valX, y, { align: 'right' });

  if (bill.notes) {
    y += 7;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isA5 ? 7 : 8);
    doc.setTextColor(71, 85, 105);
    const noteLines = doc.splitTextToSize(`Notes: ${bill.notes}`, contentWidth);
    doc.text(noteLines, margin, y);
    y += noteLines.length * 3.5;
  }

  // Footer
  y += 7;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isA5 ? 6.8 : 7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Thank you for choosing ${CLINIC_INFO.clinicName}.`, pageWidth / 2, y, {
    align: 'center',
  });

  const safeBillNo = String(bill.billNumber || bill.billId || 'clinic-bill').replace(
    /[^A-Za-z0-9_-]/g,
    '_'
  );
  const fileName = `${safeBillNo}.pdf`;
  const blob = doc.output('blob');
  const file =
    typeof File !== 'undefined'
      ? new File([blob], fileName, { type: 'application/pdf' })
      : null;

  return { doc, blob, file, fileName };
}

export async function downloadBillPdf(bill, format = 'a4') {
  const { doc, fileName } = await generateBillPdfDocument(bill, format);
  doc.save(fileName);
  return fileName;
}
