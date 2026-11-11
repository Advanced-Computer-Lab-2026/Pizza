const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const money = value => `EGP ${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = value => value ? new Date(value).toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }) : 'Not recorded';
function renderSettlementDocument(receipt) {
  if (!receipt || !['PaidReceipt', 'DeferredConfirmation'].includes(receipt.kind)) throw new Error('No settlement document is available.');
  const paid = receipt.kind === 'PaidReceipt';
  const field = (label, value) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(receipt.title)}</title><style>body{font:15px/1.6 Arial,sans-serif;color:#24242b;background:#f5f5f8;margin:0;padding:30px}main{max-width:850px;margin:auto;background:white;padding:36px;border:1px solid #ddd;border-top:5px solid #b61538;border-radius:8px}h1{margin:8px 0;color:#971b36}small,dt{color:#626273}.notice{padding:14px;background:#fff6dc;border-left:3px solid #c89b32}dl{display:grid;grid-template-columns:1fr 1fr;gap:18px}dd{margin:3px 0;overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:22px 0}td,th{padding:12px 8px;border-bottom:1px solid #ddd;text-align:left}th{background:#f5f5f8}.total{font-size:20px;font-weight:bold}@media(max-width:600px){body{padding:10px}main{padding:18px}dl{grid-template-columns:1fr}.table{overflow:auto}}@media print{body{background:white;padding:0}main{border:0;padding:0}}</style></head>
<body><main><small>GERMAN UNIVERSITY IN CAIRO · STUDENT PORTAL</small><h1>${escapeHtml(receipt.title)}</h1>
<p class="notice">${paid ? receipt.method === 'Stripe test Checkout' ? 'PAID — Stripe sandbox test transaction. No live card funds were collected.' : 'PAID — payment confirmed from the student wallet.' : 'OUTSTANDING — deferred to the next university installment. This is a deferral confirmation, not evidence of payment.'}</p>
<dl>${field('Student', `${receipt.studentName} (${receipt.studentId})`)}${field(paid ? 'Paid on (Cairo)' : 'Confirmed on (Cairo)', date(receipt.date))}
${field('Document reference', receipt.reference)}${field('Request reference', receipt.requestId)}${field('Method', receipt.method)}
${paid ? field('Transaction reference', receipt.transactionReference) : field('Related installment', `${receipt.installmentLabel} · ${receipt.installmentReference}`) + field('Installment due date', receipt.installmentDueDate ? date(receipt.installmentDueDate) : 'To be scheduled by the university') + field('Outstanding amount due', money(receipt.amountDue))}</dl>
<div class="table"><table><thead><tr><th scope="col">Course</th><th scope="col">Credit hours</th><th scope="col">Price per hour</th><th scope="col">Subtotal</th></tr></thead><tbody>
${receipt.items.map(item => `<tr><td>${escapeHtml(item.code)}<br><small>${escapeHtml(item.title)}</small></td><td>${escapeHtml(item.hours)}</td><td>${escapeHtml(money(item.rate))}</td><td>${escapeHtml(money(item.subtotal))}</td></tr>`).join('')}</tbody></table></div>
<p class="total">${paid ? 'Amount paid' : 'Deferred amount due'}: ${escapeHtml(money(receipt.amount))}</p><p><small>Keep this confirmation for your records. Dates shown in Africa/Cairo time.</small></p></main></body></html>`;
}
module.exports = { renderSettlementDocument };
