'use strict';

/**
 * Branded PDFs: invoices, medical reports and account statements.
 *
 * Drawn with PDFKit using the same self-hosted typefaces as the website
 * (Inter for text, Plus Jakarta Sans for headings), so a printed bill looks
 * like the rest of the hospital's material.
 */

const path = require('node:path');

/**
 * PDFKit is loaded on first use rather than at startup. If it is missing the
 * download route reports that clearly instead of taking the whole site down
 * with a MODULE_NOT_FOUND crash on boot.
 */
let PDFKit = null;
function getPdfKit() {
  if (PDFKit) return PDFKit;
  try {
    PDFKit = require('pdfkit');
  } catch (error) {
    if (error && error.code === 'MODULE_NOT_FOUND') {
      const missing = new Error(
        'PDF generation needs the "pdfkit" package. Run "npm install" in the project folder and restart.'
      );
      missing.code = 'PDF_DEPENDENCY_MISSING';
      missing.cause = error;
      throw missing;
    }
    throw error;
  }
  return PDFKit;
}

const isAvailable = () => {
  try {
    getPdfKit();
    return true;
  } catch {
    return false;
  }
};

const { money, billTotals } = require('./patients');
const { resolvePayment } = require('./billing');
const { prettyDate, formatPhone } = require('./validate');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONTS = {
  regular: path.join(FONT_DIR, 'inter-400.ttf'),
  medium: path.join(FONT_DIR, 'inter-500.ttf'),
  semi: path.join(FONT_DIR, 'inter-600.ttf'),
  bold: path.join(FONT_DIR, 'inter-700.ttf'),
  display: path.join(FONT_DIR, 'plus-jakarta-sans-700.ttf'),
  displayMed: path.join(FONT_DIR, 'plus-jakarta-sans-600.ttf'),
  displaySemi: path.join(FONT_DIR, 'plus-jakarta-sans-500.ttf')
};

const C = {
  ink: '#0b1f1d',
  body: '#4a5c60',
  muted: '#6c807d',
  line: '#e3ebe9',
  brand: '#0c5f57',
  brandDeep: '#04211f',
  mint: '#f1f8f6',
  amber: '#a85618',
  danger: '#9c332c',
  success: '#186a4d'
};

const HOSPITAL = {
  name: 'Cedar Ridge Medical Center',
  line1: '1420 W. Cedar Ridge Blvd',
  line2: 'Round Rock, TX 78664',
  phone: '(512) 555-0177',
  email: 'billing@cedarridgemedical.com'
};

const PAGE = { size: 'LETTER', margin: 46 }; // US Letter, not A4
const CONTENT_WIDTH = 612 - PAGE.margin * 2;

/* ------------------------------------------------------------------ *
 * Drawing helpers
 * ------------------------------------------------------------------ */

function newDoc(title) {
  const PDFDocument = getPdfKit();
  const doc = new PDFDocument({
    size: PAGE.size,
    margin: PAGE.margin,
    bufferPages: true,
    info: {
      Title: title,
      Author: HOSPITAL.name,
      Creator: 'Cedar Ridge Medical Center'
    }
  });

  for (const [name, file] of Object.entries(FONTS)) doc.registerFont(name, file);

  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const finished = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  doc.font('regular').fontSize(10).fillColor(C.body);
  return { doc, finished };
}

/** Logo mark: rounded square with a white cross, drawn as vectors. */
function drawMark(doc, x, y, size = 30) {
  doc.save();
  doc.roundedRect(x, y, size, size, size * 0.28).fill(C.brand);
  const arm = size * 0.44;
  const thin = size * 0.13;
  const cx = x + size / 2;
  const cy = y + size / 2;
  doc.fillColor('#ffffff');
  doc.rect(cx - thin / 2, cy - arm / 2, thin, arm).fill();
  doc.rect(cx - arm / 2, cy - thin / 2, arm, thin).fill();
  doc.restore();
}

/** Letterhead + document title block. Returns the y coordinate below it. */
function letterhead(doc, { docType, reference, meta = [] }) {
  const top = PAGE.margin;

  drawMark(doc, PAGE.margin, top, 30);

  doc.font('display').fontSize(14.5).fillColor(C.ink).text(HOSPITAL.name, PAGE.margin + 40, top + 1, { lineBreak: false });
  doc.font('regular').fontSize(8.4).fillColor(C.muted)
    .text(`${HOSPITAL.line1} · ${HOSPITAL.line2}`, PAGE.margin + 40, top + 19, { lineBreak: false });

  // right-hand document identity
  doc.font('displaySemi').fontSize(8.6).fillColor(C.brand)
    .text(docType.toUpperCase(), PAGE.margin, top + 2, { width: CONTENT_WIDTH, align: 'right', characterSpacing: 1.1 });
  doc.font('regular').fontSize(8.4).fillColor(C.muted)
    .text(reference, PAGE.margin, top + 15, { width: CONTENT_WIDTH, align: 'right' });

  let y = top + 46;
  doc.moveTo(PAGE.margin, y).lineTo(PAGE.margin + CONTENT_WIDTH, y).lineWidth(1).strokeColor(C.line).stroke();

  if (meta.length) {
    y += 14;
    doc.font('regular').fontSize(8.6).fillColor(C.muted);
    doc.text(meta.join('   ·   '), PAGE.margin, y, { width: CONTENT_WIDTH });
    y += 12;
  }
  return y + 12;
}

/** Two grey label/value columns (patient block, amount due, etc.). */
function block(doc, x, y, width, rows) {
  let cursor = y;
  for (const row of rows) {
    if (row.label) {
      doc.font('displaySemi').fontSize(7.6).fillColor(C.muted)
        .text(row.label.toUpperCase(), x, cursor, { width, characterSpacing: 0.9 });
      cursor += 11;
    }
    if (row.value) {
      doc.font(row.font || 'regular').fontSize(row.size || 9.4).fillColor(row.color || C.ink)
        .text(row.value, x, cursor, { width });
      cursor += doc.heightOfString(row.value, { width }) + 3;
    }
    if (row.gap) cursor += row.gap;
  }
  return cursor;
}

function sectionTitle(doc, text, y) {
  doc.font('display').fontSize(10.5).fillColor(C.ink).text(text, PAGE.margin, y);
  return y + 18;
}

/** Line-item table with a tinted header and zebra rows. */
function table(doc, { y, columns, rows, footer }) {
  const headHeight = 22;

  doc.save();
  doc.rect(PAGE.margin, y, CONTENT_WIDTH, headHeight).fill(C.mint);
  doc.restore();

  doc.font('displaySemi').fontSize(7.8).fillColor(C.muted);
  let x = PAGE.margin;
  for (const col of columns) {
    doc.text(col.label.toUpperCase(), x + 8, y + 7, {
      width: col.width - 16,
      align: col.align || 'left',
      characterSpacing: 0.7
    });
    x += col.width;
  }

  let cursor = y + headHeight;
  rows.forEach((row, index) => {
    const height = 21;
    if (index % 2 === 1) {
      doc.save().rect(PAGE.margin, cursor, CONTENT_WIDTH, height).fill('#fafcfc').restore();
    }
    x = PAGE.margin;
    row.cells.forEach((cell, i) => {
      const col = columns[i];
      doc.font(cell.font || 'regular').fontSize(cell.size || 9.2).fillColor(cell.color || C.ink)
        .text(String(cell.text), x + 8, cursor + 6, { width: col.width - 16, align: col.align || 'left' });
      x += col.width;
    });
    cursor += height;
  });

  doc.moveTo(PAGE.margin, cursor).lineTo(PAGE.margin + CONTENT_WIDTH, cursor).lineWidth(1).strokeColor(C.line).stroke();
  cursor += 6;

  for (const line of footer) {
    x = PAGE.margin;
    line.cells.forEach((cell, i) => {
      const col = columns[i];
      if (cell.text !== undefined && cell.text !== null && cell.text !== '') {
        doc.font(cell.font || 'medium').fontSize(cell.size || 9.4).fillColor(cell.color || C.ink)
          .text(String(cell.text), x + 8, cursor + 3, { width: col.width - 16, align: col.align || 'left' });
      }
      x += col.width;
    });
    cursor += line.height || 17;
  }

  return cursor;
}

/** Right-aligned totals block (subtotal / total / balance). */
function totalsBlock(doc, y, lines) {
  const moneyW = CONTENT_WIDTH * 0.17;
  const labelW = CONTENT_WIDTH * 0.34;
  const moneyX = PAGE.margin + CONTENT_WIDTH - moneyW;
  const labelX = moneyX - labelW;

  for (const line of lines) {
    if (line.rule) {
      doc.moveTo(labelX, y - 5).lineTo(PAGE.margin + CONTENT_WIDTH, y - 5).lineWidth(0.8).strokeColor(C.line).stroke();
      y += 4;
    }
    doc.font(line.font || 'regular').fontSize(line.size || 9.3).fillColor(line.color || C.body)
      .text(line.label, labelX, y, { width: labelW, align: 'right', lineBreak: false });
    doc.font(line.font || 'medium').fontSize(line.size || 9.3).fillColor(line.amountColor || C.ink)
      .text(line.amount, moneyX, y, { width: moneyW - 8, align: 'right', lineBreak: false });
    y += line.height || 16;
  }
  return y;
}

function statusPill(doc, text, x, y, colour) {
  const width = doc.font('semi').fontSize(7.8).widthOfString(text) + 14;
  doc.save();
  doc.roundedRect(x, y, width, 15, 7.5).fill(colour === 'danger' ? '#fdf2f1' : C.mint);
  doc.restore();
  doc.font('semi').fontSize(7.8).fillColor(colour === 'danger' ? C.danger : C.brand)
    .text(text.toUpperCase(), x, y + 4, { width, align: 'center', characterSpacing: 0.5 });
  return width;
}

function footers(doc, reference) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    // the footer sits inside the bottom margin — without this PDFKit would
    // treat it as overflow and start a fresh page for every line
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 42;
    doc.moveTo(PAGE.margin, y - 10).lineTo(PAGE.margin + CONTENT_WIDTH, y - 10).lineWidth(0.8).strokeColor(C.line).stroke();
    doc.font('regular').fontSize(7.6).fillColor(C.muted)
      .text(`${HOSPITAL.name} · ${HOSPITAL.phone} · ${HOSPITAL.email}`, PAGE.margin, y, { width: CONTENT_WIDTH * 0.7 });
    doc.font('regular').fontSize(7.6).fillColor(C.muted)
      .text(`Page ${i + 1} of ${range.count} · Ref ${reference}`, PAGE.margin, y, { width: CONTENT_WIDTH, align: 'right' });
  }
}

/* ------------------------------------------------------------------ *
 * Documents
 * ------------------------------------------------------------------ */

/** Invoice / bill PDF. */
async function invoicePdf({ patient, bill, totals }) {
  const t = totals || billTotals(bill);
  const { doc, finished } = newDoc(`Invoice ${bill.number}`);

  let y = letterhead(doc, {
    docType: 'Invoice',
    reference: bill.number,
    meta: [
      `Issued ${prettyDate(bill.issuedOn)}`,
      bill.dueOn ? `Due ${prettyDate(bill.dueOn)}` : null,
      t.status === 'paid' ? 'Paid in full' : `${money(t.balance)} outstanding`
    ].filter(Boolean)
  });

  const colLeft = PAGE.margin;
  const colRight = PAGE.margin + CONTENT_WIDTH * 0.62;

  const leftBottom = block(doc, colLeft, y, CONTENT_WIDTH * 0.55, [
    { label: 'Billed to' },
    { value: `${patient.first} ${patient.last}`, font: 'semi', size: 11.5 },
    { value: patient.address.line1 ? `${patient.address.line1}` : '' },
    { value: `${patient.address.city}, ${patient.address.state} ${patient.address.zip}` },
    { value: formatPhone(patient.phone) },
    { value: patient.email || '' },
    { value: patient.insurance.provider ? `${patient.insurance.provider}${patient.insurance.memberId ? ' · ' + patient.insurance.memberId : ''}` : 'Self-pay', size: 8.8, color: C.muted }
  ]);

  const rightBottom = block(doc, colRight, y, CONTENT_WIDTH * 0.38, [
    { label: 'Amount due' },
    { value: money(t.balance), font: 'display', size: 21, color: t.balance > 0 ? C.danger : C.success },
    { gap: 2 },
    { label: 'Patient reference' },
    { value: patient.ref, font: 'semi', size: 10.5 },
    { label: 'Payment reference' },
    { value: `${patient.ref} ${bill.number}`, font: 'regular', size: 9 }
  ]);

  y = Math.max(leftBottom, rightBottom) + 14;
  y = sectionTitle(doc, 'Charges', y);

  const columns = [
    { label: 'Service', width: CONTENT_WIDTH * 0.56 },
    { label: 'Code', width: CONTENT_WIDTH * 0.13 },
    { label: 'Qty', width: CONTENT_WIDTH * 0.09, align: 'right' },
    { label: 'Unit', width: CONTENT_WIDTH * 0.11, align: 'right' },
    { label: 'Amount', width: CONTENT_WIDTH * 0.11, align: 'right' }
  ];

  const rows = bill.items.map((item) => ({
    cells: [
      { text: item.desc },
      { text: item.code || '—', color: C.muted, size: 8.6 },
      { text: item.qty, color: C.body },
      { text: money(item.unitPrice), color: C.body },
      { text: money(item.qty * item.unitPrice), font: 'semi' }
    ]
  }));

  for (const adj of bill.adjustments || []) {
    rows.push({
      cells: [
        { text: adj.desc, color: C.amber },
        { text: '' },
        { text: '' },
        { text: '' },
        { text: `−${money(adj.amount)}`, color: C.amber, font: 'semi' }
      ]
    });
  }

  y = table(doc, { y, columns, rows, footer: [] });
  y += 4;

  const totalLines = [
    { label: 'Subtotal', amount: money(t.subtotal) },
    { label: 'Total charges', amount: money(t.total), font: 'semi', amountColor: C.ink, rule: true },
    { label: 'Paid to date', amount: money(t.paid), amountColor: C.success },
    {
      label: 'Balance due',
      amount: money(t.balance),
      font: 'semi',
      amountColor: t.balance > 0 ? C.danger : C.success,
      size: 12,
      height: 22
    }
  ].filter(Boolean);

  y = totalsBlock(doc, y, totalLines);

  // payments received
  if ((bill.payments || []).length) {
    y = sectionTitle(doc, 'Payments received', y + 6);
    for (const payment of bill.payments) {
      doc.font('semi').fontSize(9.2).fillColor(C.success).text(money(payment.amount), PAGE.margin, y, { width: 80 });
      doc.font('regular').fontSize(9).fillColor(C.body)
        .text(`${payment.method} · ${prettyDate(payment.paidOn)}${payment.reference ? ' · ' + payment.reference : ''}`, PAGE.margin + 84, y + 0.5);
      y += 16;
    }
  }

  // payment instructions — the patient's own details when staff set them
  if (t.balance > 0) {
    const pay = resolvePayment(patient);
    const colWidth = CONTENT_WIDTH * 0.46;
    const rightX = PAGE.margin + 16 + CONTENT_WIDTH * 0.52;

    const leftItems = [
      { value: `${pay.bank.bankName} · ${pay.bank.accountName}`, font: 'semi', size: 9.2 },
      { value: `Account number  ${pay.bank.accountNumber}`, size: 9 },
      { value: `Routing (ABA)  ${pay.bank.routingNumber}`, size: 9 },
      { value: `Amount  ${money(t.balance)}`, size: 9 },
      { value: pay.address.name, font: 'semi', size: 8.6, gap: 1 },
      { value: pay.address.lines.join(', '), size: 8.4, color: C.muted, gap: 0 }
    ];
    const rightItems = [
      { value: 'Quote this reference with your transfer:', size: 8.8, color: C.muted },
      { value: `${patient.ref} ${bill.number}`, font: 'semi', size: 10 },
      { value: 'Checks payable to the name at left, posted to that address. Card, cash or check at the billing office too.', size: 8.4, color: C.muted, gap: 0 }
    ];

    const measure = (items, width) =>
      items.reduce((sum, item) => {
        doc.font(item.font || 'regular').fontSize(item.size || 9);
        return sum + doc.heightOfString(item.value, { width }) + (item.gap === undefined ? 3 : item.gap);
      }, 0);

    const noteHeight = pay.note ? doc.font('regular').fontSize(8.2).heightOfString(pay.note, { width: CONTENT_WIDTH - 32 }) + 8 : 0;
    const boxHeight = 32 + Math.max(measure(leftItems, colWidth), measure(rightItems, colWidth)) + noteHeight + 10;
    const boxY = y + 10;

    doc.save();
    doc.roundedRect(PAGE.margin, boxY, CONTENT_WIDTH, boxHeight, 10).lineWidth(1).strokeColor(C.line).stroke();
    doc.rect(PAGE.margin, boxY, CONTENT_WIDTH, boxHeight).fillOpacity(0.03).fill(C.brand).fillOpacity(1);
    doc.restore();

    doc.font('display').fontSize(10).fillColor(C.ink).text('How to pay', PAGE.margin + 16, boxY + 14);

    block(doc, PAGE.margin + 16, boxY + 32, colWidth, leftItems);
    block(doc, rightX, boxY + 32, colWidth, rightItems);

    if (pay.note) {
      doc.font('regular').fontSize(8.2).fillColor(C.brand)
        .text(pay.note, PAGE.margin + 16, boxY + boxHeight - noteHeight - 6, { width: CONTENT_WIDTH - 32 });
    }

    y = boxY + boxHeight + 14;
  }

  // secondary details
  const extras = [];
  if (patient.allergies) extras.push(`Allergies: ${patient.allergies}`);
  if (bill.notes) extras.push(bill.notes);
  if (extras.length) {
    doc.font('regular').fontSize(8.4).fillColor(C.muted).text(extras.join('   ·   '), PAGE.margin, y, { width: CONTENT_WIDTH });
  }

  footers(doc, patient.ref);
  doc.end();
  return finished;
}

/** Medical report PDF. */
async function reportPdf({ patient, report }) {
  const { doc, finished } = newDoc(`${report.title} — ${patient.ref}`);

  let y = letterhead(doc, {
    docType: 'Medical report',
    reference: report.type,
    meta: [
      `Performed ${prettyDate(report.performedOn)}`,
      report.doctor ? `Reported by ${report.doctor}` : null,
      report.status === 'final' ? 'Final' : 'Draft — not for release'
    ].filter(Boolean)
  });

  // patient strip
  doc.save();
  doc.roundedRect(PAGE.margin, y, CONTENT_WIDTH, 54, 9).fill(C.mint);
  doc.restore();

  const strip = [
    ['Patient', `${patient.first} ${patient.last}`],
    ['Reference', patient.ref],
    ['Date of birth', patient.dobPretty || prettyDate(patient.dob)],
    ['Status', report.status === 'final' ? 'Final' : 'Draft']
  ];
  const stripWidth = CONTENT_WIDTH / strip.length;
  strip.forEach(([label, value], i) => {
    const x = PAGE.margin + 14 + i * stripWidth;
    doc.font('displaySemi').fontSize(7).fillColor(C.muted).text(label.toUpperCase(), x, y + 11, { characterSpacing: 0.8 });
    doc.font('semi').fontSize(9.6).fillColor(C.ink).text(value, x, y + 23, { width: stripWidth - 12 });
  });
  y += 72;

  // title
  doc.font('display').fontSize(15).fillColor(C.ink).text(report.title, PAGE.margin, y, { width: CONTENT_WIDTH });
  y += doc.heightOfString(report.title, { width: CONTENT_WIDTH }) + 10;
  statusPill(doc, report.type, PAGE.margin, y, 'brand');
  y += 34;

  // findings
  y = sectionTitle(doc, 'Findings', y);
  const bodyText = report.summary || 'No narrative findings were recorded for this report.';
  doc.font('regular').fontSize(10.2).fillColor(C.body).text(bodyText, PAGE.margin, y, {
    width: CONTENT_WIDTH,
    align: 'left',
    lineGap: 3
  });
  y += doc.heightOfString(bodyText, { width: CONTENT_WIDTH, lineGap: 3 }) + 22;

  // signature block
  doc.moveTo(PAGE.margin, y).lineTo(PAGE.margin + 200, y).lineWidth(0.8).strokeColor(C.line).stroke();
  doc.font('semi').fontSize(9.4).fillColor(C.ink).text(report.doctor || 'Cedar Ridge Medical Center', PAGE.margin, y + 6);
  doc.font('regular').fontSize(8.2).fillColor(C.muted)
    .text(`${report.type} · ${prettyDate(report.performedOn)}`, PAGE.margin, y + 19);

  const disclaimer =
    report.status === 'final'
      ? 'This report is part of your medical record. Keep it with your other health documents and bring it to your next appointment.'
      : 'DRAFT — this report has not been signed off and must not be used for treatment decisions.';
  doc.font('regular').fontSize(8.2).fillColor(report.status === 'final' ? C.muted : C.amber)
    .text(disclaimer, PAGE.margin, y + 42, { width: CONTENT_WIDTH });

  doc.font('regular').fontSize(8.2).fillColor(C.muted)
    .text(
      `Questions about this report? Call ${HOSPITAL.phone} and quote reference ${patient.ref}.`,
      PAGE.margin,
      y + 66,
      { width: CONTENT_WIDTH }
    );

  footers(doc, patient.ref);
  doc.end();
  return finished;
}

/** Account statement: every invoice for one patient with a running balance. */
async function statementPdf({ patient }) {
  const { doc, finished } = newDoc(`Account statement — ${patient.ref}`);
  const today = new Date().toISOString().slice(0, 10);

  let y = letterhead(doc, {
    docType: 'Account statement',
    reference: patient.ref,
    meta: [`Prepared ${prettyDate(today)}`, `${(patient.bills || []).length} invoice(s) on file`]
  });

  const totals = (patient.bills || []).reduce(
    (acc, bill) => {
      const t = billTotals(bill, today);
      acc.billed += t.total;
      acc.paid += t.paid;
      acc.balance += t.balance;
      return acc;
    },
    { billed: 0, paid: 0, balance: 0 }
  );

  y = block(doc, PAGE.margin, y, CONTENT_WIDTH * 0.6, [
    { label: 'Statement for' },
    { value: `${patient.first} ${patient.last}`, font: 'semi', size: 11.5 },
    { value: `${patient.address.city}, ${patient.address.state}` },
    { value: patient.ref, size: 9, color: C.muted }
  ]) + 8;

  const columns = [
    { label: 'Invoice', width: CONTENT_WIDTH * 0.2 },
    { label: 'Issued', width: CONTENT_WIDTH * 0.16 },
    { label: 'Due', width: CONTENT_WIDTH * 0.16 },
    { label: 'Total', width: CONTENT_WIDTH * 0.16, align: 'right' },
    { label: 'Paid', width: CONTENT_WIDTH * 0.16, align: 'right' },
    { label: 'Balance', width: CONTENT_WIDTH * 0.16, align: 'right' }
  ];

  const rows = (patient.bills || []).map((bill) => {
    const t = billTotals(bill, today);
    return {
      cells: [
        { text: bill.number, font: 'semi' },
        { text: prettyDate(bill.issuedOn), color: C.body, size: 8.8 },
        { text: bill.dueOn ? prettyDate(bill.dueOn) : '—', color: C.body, size: 8.8 },
        { text: money(t.total), color: C.body },
        { text: money(t.paid), color: t.paid ? C.success : C.muted },
        { text: money(t.balance), font: 'semi', color: t.balance > 0 ? C.danger : C.success }
      ]
    };
  });

  if (!rows.length) {
    doc.font('regular').fontSize(10).fillColor(C.muted).text('No invoices on file.', PAGE.margin, y + 6);
    footers(doc, patient.ref);
    doc.end();
    return finished;
  }

  y = table(doc, {
    y,
    columns,
    rows,
    footer: [
      {
        cells: [
          { text: '' },
          { text: '' },
          { text: 'Totals', font: 'semi', align: 'right' },
          { text: money(totals.billed), font: 'semi' },
          { text: money(totals.paid), font: 'semi', color: C.success },
          { text: money(totals.balance), font: 'semi', color: totals.balance > 0 ? C.danger : C.success }
        ]
      }
    ]
  });

  const pay = resolvePayment(patient);
  doc.font('regular').fontSize(8.6).fillColor(C.muted)
    .text(
      'Pay any invoice by bank transfer quoting the patient reference and invoice number, or call Patient Financial Services on ' +
        `${HOSPITAL.phone}.`,
      PAGE.margin,
      y + 12,
      { width: CONTENT_WIDTH }
    );
  doc.font('semi').fontSize(8.6).fillColor(C.ink)
    .text('Remit to', PAGE.margin, y + 34, { width: 90 });
  doc.font('regular').fontSize(8.6).fillColor(C.muted)
    .text(`${pay.address.name} · ${pay.address.lines.join(' · ')}`, PAGE.margin + 90, y + 34, { width: CONTENT_WIDTH - 90 });

  footers(doc, patient.ref);
  doc.end();
  return finished;
}

module.exports = { invoicePdf, reportPdf, statementPdf, isAvailable, HOSPITAL };
