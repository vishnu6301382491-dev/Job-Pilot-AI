import PDFDocument from 'pdfkit';

function renderResumeLines(doc, lines, layout) {
  const { margin, nameSize, headerSize, bodySize, lineGap, blankGap, headerGap } = layout;
  const lineEnd = 595.28 - margin; // A4 width in pt minus right margin

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (idx === 0 && trimmed) {
      doc.font('Helvetica-Bold').fontSize(nameSize).fillColor('#0f172a').text(trimmed, {
        lineGap: 1,
      });
      doc.moveDown(0.15);
      return;
    }

    const isSectionHeader =
      /^[A-Z0-9\s&()/-]{4,}$/.test(trimmed) && trimmed.length < 48;

    if (!trimmed) {
      doc.moveDown(blankGap);
    } else if (isSectionHeader) {
      doc.moveDown(headerGap);
      doc.font('Helvetica-Bold').fontSize(headerSize).fillColor('#1d4ed8').text(trimmed, {
        lineGap: 0.5,
      });
      doc.moveTo(margin, doc.y + 1.5).lineTo(lineEnd, doc.y + 1.5).strokeColor('#cbd5e1').stroke();
      doc.moveDown(0.22);
    } else {
      doc.font('Helvetica').fontSize(bodySize).fillColor('#1e293b').text(trimmed, {
        lineGap,
      });
    }
  });
}

function buildSingleAttempt(lines, layout) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      margin: layout.margin,
      size: 'A4',
      bufferPages: true,
    });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve({ buffer: Buffer.concat(chunks), pageCount }));
    doc.on('error', reject);

    renderResumeLines(doc, lines, layout);
    const pageCount = doc.bufferedPageRange().count;
    doc.end();
  });
}

// Guarantees the tailored ATS PDF fits cleanly on a single A4 page by stepping down typography & margins.
const SINGLE_PAGE_LAYOUTS = [
  { margin: 40, nameSize: 16, headerSize: 10, bodySize: 9.2, lineGap: 1.4, blankGap: 0.28, headerGap: 0.25 },
  { margin: 34, nameSize: 15, headerSize: 9.5, bodySize: 8.6, lineGap: 1.0, blankGap: 0.2, headerGap: 0.18 },
  { margin: 28, nameSize: 14, headerSize: 9, bodySize: 7.9, lineGap: 0.6, blankGap: 0.14, headerGap: 0.14 },
  { margin: 24, nameSize: 13, headerSize: 8.4, bodySize: 7.2, lineGap: 0.3, blankGap: 0.08, headerGap: 0.1 },
  { margin: 20, nameSize: 12, headerSize: 7.8, bodySize: 6.6, lineGap: 0.1, blankGap: 0.05, headerGap: 0.06 },
];

export async function buildResumePdfBuffer(resume) {
  const rawText =
    resume?.tailoredContent?.renderedText ||
    resume?.rawText ||
    `${resume?.title || 'Resume'}\n\nNo content available.`;

  const text = String(rawText)
    .replace(/₹/g, 'INR ')
    .replace(/→/g, '->')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '');

  const lines = text.split(/\r?\n/);

  for (const layout of SINGLE_PAGE_LAYOUTS) {
    const attempt = await buildSingleAttempt(lines, layout);
    if (attempt.pageCount <= 1) {
      return attempt.buffer;
    }
  }

  // Final hard-cap fallback: trim trailing overflow lines so output stays strictly 1 A4 page.
  const tightLayout = SINGLE_PAGE_LAYOUTS[SINGLE_PAGE_LAYOUTS.length - 1];
  let cappedLines = lines.slice(0, 70);
  while (cappedLines.length > 10) {
    const attempt = await buildSingleAttempt(cappedLines, tightLayout);
    if (attempt.pageCount <= 1) return attempt.buffer;
    cappedLines = cappedLines.slice(0, Math.max(10, cappedLines.length - 4));
  }
  return (await buildSingleAttempt(cappedLines, tightLayout)).buffer;
}
