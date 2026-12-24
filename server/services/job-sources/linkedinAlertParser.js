/**
 * Parses LinkedIn Job Alert email content (plain text or HTML) without scraping LinkedIn pages
 * and without requiring LinkedIn credentials or session cookies.
 */
export function parseLinkedInJobAlertEmail({ subject = '', body = '', html = '', receivedAt = null }) {
  const raw = body || stripHtml(html);
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const jobs = [];
  const urlRegex = /https?:\/\/(?:www\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(\d+)[^\s)"]*/gi;
  const urls = [];
  const sourceText = `${html || ''}\n${raw}`;
  let match;
  while ((match = urlRegex.exec(sourceText)) !== null) {
    urls.push({ url: match[0], externalJobId: match[1] });
  }

  // Try structured block parsing: "Title | Company | Location" or multi-line alert blocks
  const blockRegex =
    /(?:Job Title|Title)\s*:\s*(.+)\n(?:Company)\s*:\s*(.+)\n(?:Location)\s*:\s*(.+)(?:\n(?:URL|Link|Apply)\s*:\s*(https?:\/\/\S+))?(?:\n(?:Description)\s*:\s*([\s\S]+?))?(?=\n(?:Job Title|Title)\s*:|$)/gi;

  let blockMatch;
  while ((blockMatch = blockRegex.exec(raw)) !== null) {
    const url = (blockMatch[4] || urls[jobs.length]?.url || 'https://www.linkedin.com/jobs/').trim();
    const idMatch = url.match(/\/jobs\/view\/(\d+)/);
    jobs.push({
      title: blockMatch[1].trim(),
      company: blockMatch[2].trim(),
      location: blockMatch[3].trim(),
      originalUrl: url,
      externalJobId: idMatch ? idMatch[1] : `li-alert-${jobs.length + 1}`,
      description: (blockMatch[5] || `Imported from LinkedIn Job Alert email: ${subject}`).trim(),
      postedAt: receivedAt ? new Date(receivedAt) : new Date(),
      sourceType: 'linkedin_email_alert',
      sourceName: 'LinkedIn Job Alert Email',
      submissionSupport: {
        supported: false,
        method: 'none',
        adapterName: '',
        endpointUrl: '',
        requiredQuestions: [],
      },
    });
  }

  // Fallback parser for standard LinkedIn alert digest lines
  if (jobs.length === 0 && urls.length > 0) {
    urls.forEach((u, idx) => {
      const urlLineIdx = lines.findIndex((l) => l.includes(u.url) || l.includes(u.externalJobId));
      const title =
        (urlLineIdx >= 2 && lines[urlLineIdx - 2]) ||
        subject.replace(/^(?:new jobs?|job alert):?\s*/i, '').trim() ||
        `LinkedIn Alert Role #${u.externalJobId}`;
      const companyLoc = (urlLineIdx >= 1 && lines[urlLineIdx - 1]) || '';
      const [companyPart, locPart] = companyLoc.split(/\s*[·|-]\s*/);

      jobs.push({
        title: title.slice(0, 120),
        company: (companyPart || 'Employer via LinkedIn Alert').trim(),
        location: (locPart || 'See Job Alert').trim(),
        originalUrl: u.url,
        externalJobId: u.externalJobId,
        description: raw.slice(0, 2000) || `Imported from LinkedIn job alert email (${subject}).`,
        postedAt: receivedAt ? new Date(receivedAt) : new Date(),
        sourceType: 'linkedin_email_alert',
        sourceName: 'LinkedIn Job Alert Email',
        submissionSupport: {
          supported: false,
          method: 'none',
          adapterName: '',
          endpointUrl: '',
          requiredQuestions: [],
        },
      });
    });
  }

  // Fallback if single-job plain alert pasted without linkedin.com/jobs/view URL
  if (jobs.length === 0 && raw.length > 20) {
    const titleFromSubj = subject.replace(/new job(?:s)? alert[:\s-]*/i, '').trim();
    const anyUrl = raw.match(/https?:\/\/\S+/);
    jobs.push({
      title: titleFromSubj || lines[0]?.slice(0, 100) || 'Imported LinkedIn Alert Job',
      company: lines[1]?.slice(0, 80) || 'Employer (From Alert Email)',
      location: lines[2]?.slice(0, 80) || 'Unspecified',
      originalUrl: anyUrl ? anyUrl[0] : 'https://www.linkedin.com/jobs/',
      externalJobId: `li-email-${Date.now()}`,
      description: raw.slice(0, 3000),
      postedAt: receivedAt ? new Date(receivedAt) : new Date(),
      sourceType: 'linkedin_email_alert',
      sourceName: 'LinkedIn Job Alert Email',
      submissionSupport: {
        supported: false,
        method: 'none',
        adapterName: '',
        endpointUrl: '',
        requiredQuestions: [],
      },
    });
  }

  return jobs;
}

function stripHtml(html = '') {
  return String(html)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}
