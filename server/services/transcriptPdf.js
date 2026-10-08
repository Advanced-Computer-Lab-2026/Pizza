const PDFDocument = require('pdfkit');

const sittingNames = { Regular: 'Regular results', FirstMakeup: 'First-makeup results', SecondMakeup: 'Second-makeup results' };
const green = '#173f35';
const muted = '#5f6f66';
const line = '#c9d5cb';
const columns = [['Course code', 72], ['Course name', null], ['Credit hours', 72], ['Grade', 72], ['Result', 72]];

const text = value => value === null || value === undefined || value === '' ? null : String(value);

// REQ 56: renders the REQ 55 transcript of one academic year (the same data the page displays)
// as an A4 PDF and resolves with its bytes.
function renderTranscriptPdf(transcript, { generatedAt = new Date() } = {}) {
  return new Promise((resolve, reject) => {
    const { student, year, terms } = transcript;
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true,
      info: { Title: `Academic transcript ${student.studentId} ${year}`, Author: 'German University in Cairo' } });
    const chunks = [];
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = () => doc.page.height - doc.page.margins.bottom;
    const widths = columns.map(([, size]) => size ?? width - columns.reduce((sum, [, other]) => sum + (other || 0), 0));
    const ensure = height => { if (doc.y + height > bottom()) doc.addPage(); };

    function row(cells, { header = false } = {}) {
      doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      const height = Math.max(...cells.map((cell, index) => doc.heightOfString(cell, { width: widths[index] - 10 }))) + 10;
      if (doc.y + height > bottom()) {
        // A table continuing on a new page repeats its column headings.
        doc.addPage();
        if (!header) row(columns.map(([name]) => name), { header: true });
        doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      }
      const top = doc.y;
      if (header) doc.rect(left, top, width, height).fill('#f4f8f5');
      let x = left;
      cells.forEach((cell, index) => {
        doc.fillColor(header ? muted : '#253530').text(cell, x + 5, top + 5, { width: widths[index] - 10 });
        x += widths[index];
      });
      doc.moveTo(left, top + height).lineTo(left + width, top + height).lineWidth(0.5).strokeColor(line).stroke();
      doc.x = left;
      doc.y = top + height;
    }

    doc.fillColor(muted).font('Helvetica-Bold').fontSize(9).text('GERMAN UNIVERSITY IN CAIRO', { characterSpacing: 1.5 });
    doc.moveDown(0.4).fillColor(green).font('Helvetica-Bold').fontSize(20).text('Academic transcript');
    doc.moveDown(0.2).fillColor(green).font('Helvetica').fontSize(13).text(`Academic year ${year}`);
    doc.moveDown(0.8).fillColor('#253530').fontSize(10);
    for (const [label, value] of [['Student', text(student.fullName) || 'Not recorded'], ['Student ID', student.studentId],
      ['Major', text(student.major) || 'Not recorded']]) {
      doc.font('Helvetica-Bold').text(`${label}: `, { continued: true }).font('Helvetica').text(value);
    }
    doc.moveDown(0.3).fillColor(muted).fontSize(8).text(`Generated ${generatedAt.toISOString().slice(0, 10)}`);
    doc.moveDown(0.6).moveTo(left, doc.y).lineTo(left + width, doc.y).lineWidth(1).strokeColor(green).stroke();

    if (!terms.length) doc.moveDown().fillColor('#253530').font('Helvetica').fontSize(10).text('No results are recorded for this academic year.');
    for (const term of terms) {
      ensure(90);
      doc.moveDown(1.2).fillColor(green).font('Helvetica-Bold').fontSize(13)
        .text(`${term.term.season} ${term.term.year}`, left, doc.y, { continued: true })
        .fillColor(muted).font('Helvetica').fontSize(10).text(`  (${term.term.termCode})`);
      for (const sitting of term.sittings) {
        ensure(60);
        doc.moveDown(0.6).fillColor(muted).font('Helvetica-Bold').fontSize(10)
          .text(sittingNames[sitting.attemptType] || sitting.attemptType, left, doc.y);
        doc.moveDown(0.3);
        row(columns.map(([name]) => name), { header: true });
        for (const result of sitting.results) {
          row([text(result.courseCode) || 'Unavailable', text(result.title) || 'Course details unavailable',
            text(result.creditHours) || 'Unavailable', text(result.grade) || 'Not recorded', text(result.resultStatus) || 'Not recorded']);
        }
      }
      ensure(20);
      doc.moveDown(0.5).fillColor('#253530').font('Helvetica').fontSize(10)
        .text(`Credit hours earned in ${term.term.season} ${term.term.year}: `, left, doc.y, { continued: true })
        .font('Helvetica-Bold').text(String(term.creditHoursEarned));
    }

    const range = doc.bufferedPageRange();
    for (let index = range.start; index < range.start + range.count; index += 1) {
      doc.switchToPage(index);
      // Draw inside the bottom margin without letting pdfkit start a new page.
      const footerY = doc.page.height - doc.page.margins.bottom + 15;
      doc.page.margins.bottom = 0;
      doc.fillColor(muted).font('Helvetica').fontSize(8).text(
        `${student.studentId} · Academic year ${year} · Page ${index + 1} of ${range.count}`, left, footerY, { width, align: 'center' });
    }
    doc.end();
  });
}

const transcriptFilename = transcript =>
  `transcript-${String(transcript.student.studentId).replace(/[^0-9A-Za-z-]/g, '_')}-${transcript.year}.pdf`;

module.exports = { renderTranscriptPdf, transcriptFilename };
