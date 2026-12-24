import { describe, it, expect } from 'vitest';
import { generateTailoredResumeLocal } from '../../server/services/ai/localAiEngine.js';
import { buildResumePdfBuffer } from '../../server/services/resume/resumePdfBuilder.js';
import { prepareApplicationForJob } from '../../server/services/applications/applicationPrepService.js';
import { parseLinkedInJobAlertEmail } from '../../server/services/job-sources/linkedinAlertParser.js';
import { parseRssFeedXml } from '../../server/services/job-sources/rssSourceAdapter.js';
import { buildJobFingerprint, normalizeJobUrl } from '../../server/services/jobs/duplicateDetector.js';
import { decryptSecret, encryptSecret } from '../../server/utils/crypto.js';
import { Application } from '../../server/models/Application.js';
import { Job } from '../../server/models/Job.js';
import { User } from '../../server/models/User.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Application Prep, Resume Zero-Fabrication, Alert Parsing & Crypto', () => {
  it('never fabricates unverified skills in tailored resumes and flags missing ones', () => {
    const profile = {
      personalInfo: { fullName: 'Aarav', email: 'a@example.com', phone: '9999999999' },
      education: { degree: 'B.Tech', branch: 'CS', college: 'Demo Tech', graduationYear: 2025 },
      employment: { status: 'Fresher', totalExperienceYears: 0, previousEmployment: [] },
      technicalSkills: { languages: ['Java', 'SQL'] },
      additionalInfo: { projects: [{ title: 'Java App', technologies: ['Java', 'SQL'] }], certifications: [] },
    };
    const job = {
      title: 'Cloud Java Developer',
      company: 'CloudCorp',
      requiredSkills: ['Java', 'SQL', 'Kubernetes'],
      preferredSkills: [],
    };

    const tailored = generateTailoredResumeLocal({ profile, baseResume: null, job });
    expect(tailored.highlightedSkills).toEqual(['Java', 'SQL']);
    expect(tailored.highlightedSkills).not.toContain('Kubernetes');
    expect(tailored.verificationWarnings.join(' ')).toMatch(/Kubernetes/i);
  });

  it('extracts structured job details from LinkedIn job alert emails without scraping', () => {
    const jobs = parseLinkedInJobAlertEmail({
      subject: 'New jobs for Junior Java Developer',
      body: [
        'Job Title: Junior Java Developer',
        'Company: Demo Cloud',
        'Location: Hyderabad',
        'URL: https://www.linkedin.com/jobs/view/4123456789?trk=email',
        'Description: Java, Spring Boot, SQL required.',
      ].join('\n'),
    });

    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toBe('Junior Java Developer');
    expect(jobs[0].company).toBe('Demo Cloud');
    expect(jobs[0].externalJobId).toBe('4123456789');
    expect(jobs[0].submissionSupport.supported).toBe(false);
  });

  it('normalizes URLs and produces consistent duplicate fingerprints', () => {
    const u1 = normalizeJobUrl('https://example.com/jobs/123/?utm_source=linkedin&refId=abc');
    const u2 = normalizeJobUrl('https://example.com/jobs/123');
    expect(u1).toBe(u2);

    const fp1 = buildJobFingerprint({ company: 'Acme ', title: 'Java Dev', location: 'Hyderabad' });
    const fp2 = buildJobFingerprint({ company: 'acme', title: 'java  dev', location: 'hyderabad' });
    expect(fp1).toBe(fp2);
  });

  it('encrypts and decrypts OAuth tokens securely with AES-256-GCM', () => {
    const payload = JSON.stringify({ access_token: 'ya29.secret', refresh_token: '1//refresh' });
    const encrypted = encryptSecret(payload);
    expect(encrypted).not.toContain('ya29.secret');
    expect(decryptSecret(encrypted)).toBe(payload);
  });

  it('parses RSS 2.0 job feed XML without external scraping', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0">
        <channel>
          <title>Partner Jobs</title>
          <item>
            <title>Junior Java Developer</title>
            <link>https://careers.partner.example/jobs/77</link>
            <description><![CDATA[<p>Java, Spring Boot, SQL required for 0-2 years.</p>]]></description>
            <guid>partner-77</guid>
          </item>
        </channel>
      </rss>`;
    const jobs = parseRssFeedXml(xml, 'Partner RSS');
    expect(jobs).toHaveLength(1);
    expect(jobs[0].title).toBe('Junior Java Developer');
    expect(jobs[0].originalUrl).toBe('https://careers.partner.example/jobs/77');
    expect(jobs[0].description).toContain('Spring Boot');
    expect(jobs[0].submissionSupport.supported).toBe(false);
  });

  it('reuses saved screening answers and profile fields while flagging truly unknown questions', async () => {
    await connectTestDb('prep_saved_answers');
    await clearTestDb();
    try {
      const user = await User.create({
        name: 'Fresher User',
        email: 'fresher.prep@example.com',
        passwordHash: 'hash',
      });
      const profile = {
        personalInfo: { fullName: 'Fresher User', email: 'fresher.prep@example.com', phone: '9999999999' },
        education: { degree: 'B.Tech', branch: 'CSE', college: 'Demo College', graduationYear: 2025 },
        employment: { status: 'Fresher', totalExperienceYears: 0, noticePeriodDays: 0 },
        technicalSkills: { languages: ['Java', 'SQL'] },
        additionalInfo: {
          projects: [],
          expectedSalaryLpa: '5 LPA',
          willingToRelocate: 'Yes',
          workAuthorized: 'Yes - India',
          screeningAnswers: [{ fieldKey: 'current_shift', question: 'Are you open to shifts?', answer: 'Yes' }],
        },
      };
      const job = await Job.create({
        userId: user._id,
        title: 'Associate Java Engineer',
        company: 'Prep Corp',
        location: 'Hyderabad',
        description: 'Java SQL fresher role.',
        originalUrl: 'https://prep.example/job/1',
        sourceType: 'manual_import',
        sourceName: 'Manual',
        fingerprint: 'prep-fp-1',
        submissionSupport: {
          supported: false,
          method: 'none',
          requiredQuestions: [
            { key: 'expected_ctc', question: 'Expected Annual CTC', required: true },
            { key: 'relocate', question: 'Willing to relocate?', required: true },
            { key: 'work_auth', question: 'Authorized to work in India?', required: true },
            { key: 'current_shift', question: 'Are you open to shifts?', required: true },
            { key: 'security_clearance', question: 'Active clearance number?', required: true },
          ],
        },
      });
      const appDoc = await prepareApplicationForJob({ userId: user._id, profile, job, match: null });
      const saved = await Application.findById(appDoc._id);
      const ans = (k) => saved.preparedAnswers.find((a) => a.fieldKey === k);
      expect(ans('expected_ctc').answer).toBe('5 LPA');
      expect(ans('relocate').answer).toBe('Yes');
      expect(ans('work_auth').answer).toBe('Yes - India');
      expect(ans('current_shift').answer).toBe('Yes');
      expect(ans('security_clearance').requiresUserInput).toBe(true);
      expect(saved.missingRequiredFields).toEqual(['Active clearance number?']);
    } finally {
      await teardownTestDb();
    }
  });

  it('fits long tailored resumes strictly onto a single A4 PDF page', async () => {
    const longLines = [
      'CHINNAPAREDDY VISHNU VARDHAN REDDY',
      'vishnu@example.com | +91 6301382491 | Hyderabad',
      '',
      'PROFESSIONAL SUMMARY',
      'Entry-level Computer Science graduate targeting Full Stack Java Developer roles.',
      '',
      'TECHNICAL SKILLS (VERIFIED)',
      'Java, Spring Boot, Servlets, JSP, Python, JavaScript, React, SQL, MySQL, Git, GitHub, MS Excel',
      '',
      'RELEVANT PROJECTS',
      ...Array.from({ length: 45 }, (_, i) => `• Bullet ${i + 1}: Built production-ready modular API and database workflow for project tracking.`),
    ];
    const pdfBuf = await buildResumePdfBuffer({ rawText: longLines.join('\n') });
    expect(Buffer.isBuffer(pdfBuf)).toBe(true);
    expect(pdfBuf.subarray(0, 5).toString()).toBe('%PDF-');
    const pageMatches = pdfBuf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) || [];
    expect(pageMatches.length).toBe(1);
  });
});
