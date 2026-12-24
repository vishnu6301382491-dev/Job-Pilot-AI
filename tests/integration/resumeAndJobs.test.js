import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'fs/promises';
import path from 'path';
import zlib from 'zlib';
import request from 'supertest';
import app from '../../server/app.js';
import { env } from '../../server/config/env.js';
import { Resume } from '../../server/models/Resume.js';
import { buildResumePdfBuffer } from '../../server/services/resume/resumePdfBuilder.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

function createMinimalDocxBuffer(paragraphs) {
  const docXml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    paragraphs.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('') +
    '</w:body></w:document>';

  const files = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>',
    '_rels/.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
    'word/document.xml': docXml,
  };

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(content, 'utf8');
    const crc = zlib.crc32(dataBuf);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    localParts.push(local, dataBuf);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);
    offset += local.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

describe('Resume Upload/Generation & Job Discovery/Dedup API', () => {
  let token;
  const uploadedFiles = new Set();
  let preExistingUploadNames = new Set();

  async function snapshotUploadDir() {
    const entries = await fs.readdir(env.UPLOAD_DIR).catch(() => []);
    return new Set(entries);
  }

  async function cleanupUploadedFiles() {
    const resumes = await Resume.find({}, 'filePath').lean().catch(() => []);
    for (const r of resumes) {
      if (r.filePath) uploadedFiles.add(r.filePath);
    }
    const currentEntries = await fs.readdir(env.UPLOAD_DIR).catch(() => []);
    for (const name of currentEntries) {
      if (name !== '.gitkeep' && !preExistingUploadNames.has(name)) {
        uploadedFiles.add(path.join(env.UPLOAD_DIR, name));
      }
    }
    for (const filePath of uploadedFiles) {
      await fs.unlink(filePath).catch(() => {});
    }
    uploadedFiles.clear();
  }

  beforeAll(async () => {
    preExistingUploadNames = await snapshotUploadDir();
    await connectTestDb('resume_jobs');
  });

  beforeEach(async () => {
    preExistingUploadNames = await snapshotUploadDir();
    await clearTestDb();
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Aarav Test',
      email: 'aarav.test@example.com',
      password: 'Password123!',
    });
    token = reg.body.token;
    await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: {
          fullName: 'Aarav Test',
          email: 'aarav.test@example.com',
          phone: '+91-90000-00001',
          currentLocation: 'Hyderabad',
        },
        education: {
          degree: 'B.Tech',
          branch: 'Computer Science',
          college: 'Tech College',
          graduationYear: 2025,
          scoreType: 'CGPA',
          scoreValue: 8.5,
        },
        employment: { status: 'Fresher', totalExperienceYears: 0 },
        technicalSkills: {
          languages: ['Java', 'Python', 'SQL', 'JavaScript'],
          frontend: ['React', 'HTML', 'CSS'],
          backend: ['Spring Boot'],
        },
      });
  });

  afterEach(async () => {
    await cleanupUploadedFiles();
  });

  afterAll(async () => {
    await cleanupUploadedFiles();
    await teardownTestDb();
  });

  it('validates uploaded file extensions and parses valid resumes + generates PDF', async () => {
    const invalidRes = await request(app)
      .post('/api/resumes/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('resume', Buffer.from('MZfakeexe'), 'malware.exe');
    expect(invalidRes.status).toBe(400);

    const resumeText = [
      'Aarav Test',
      'aarav.test@example.com | +91-90000-00001',
      'EDUCATION',
      'B.Tech Computer Science 2025',
      'TECHNICAL SKILLS',
      'Java, Python, SQL, React, Spring Boot',
      'PROJECTS',
      'Job Tracker Portal using Java and SQL',
    ].join('\n');

    const uploadRes = await request(app)
      .post('/api/resumes/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('resume', Buffer.from(resumeText, 'utf8'), {
        filename: 'aarav_resume.txt',
        contentType: 'text/plain',
      });

    if (uploadRes.body?.resume?.filePath) {
      uploadedFiles.add(uploadRes.body.resume.filePath);
    }

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.resume.parsedData.technicalSkills).toEqual(
      expect.arrayContaining(['java', 'python', 'sql', 'react', 'spring boot'])
    );
    expect(uploadRes.body.resume.analysis.completenessScore).toBeGreaterThan(50);

    // Download generated PDF
    const pdfRes = await request(app)
      .get(`/api/resumes/${uploadRes.body.resume._id}/download`)
      .set('Authorization', `Bearer ${token}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toMatch(/application\/pdf/);
  });

  it('imports jobs, prevents duplicates, and filters by role/workMode', async () => {
    const job1 = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'Alpha Corp',
        location: 'Hyderabad',
        workMode: 'Hybrid',
        employmentType: 'Full-time',
        description: 'Java, SQL, Spring Boot required. 0-2 years experience.',
        originalUrl: 'https://jobs.alpha.example/101',
      });
    expect(job1.status).toBe(201);
    expect(job1.body.duplicate).toBe(false);
    expect(job1.body.match.eligibilityStatus).toBe('Eligible');

    // Re-import duplicate URL with tracking query param -> skipped
    const dup = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'Alpha Corp',
        location: 'Hyderabad',
        description: 'Java, SQL, Spring Boot required.',
        originalUrl: 'https://jobs.alpha.example/101?utm_source=linkedin',
      });
    expect(dup.status).toBe(200);
    expect(dup.body.duplicate).toBe(true);

    // Import second job (Remote React)
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'React Developer',
        company: 'Beta UI',
        location: 'Remote',
        workMode: 'Remote',
        employmentType: 'Full-time',
        description: 'React, JavaScript, HTML, CSS required. 0-2 years.',
        originalUrl: 'https://jobs.beta.example/202',
      });

    const remoteOnly = await request(app)
      .get('/api/jobs?workMode=Remote')
      .set('Authorization', `Bearer ${token}`);
    expect(remoteOnly.status).toBe(200);
    expect(remoteOnly.body.jobs).toHaveLength(1);
    expect(remoteOnly.body.jobs[0].title).toBe('React Developer');
  });

  it('parses real binary PDF and DOCX uploads via pdf-parse and mammoth', async () => {
    const resumeText = [
      'Aarav Binary Test',
      'aarav.bin@example.com | +91-90000-00002',
      'EDUCATION',
      'B.Tech Computer Science 2025',
      'TECHNICAL SKILLS',
      'Java, Python, SQL, Spring Boot, React',
      'PROJECTS',
      'Autonomous Job Matcher in Java and SQL',
    ].join('\n');

    const pdfBuffer = await buildResumePdfBuffer({
      title: 'Binary PDF Test',
      rawText: resumeText,
    });
    const pdfUpload = await request(app)
      .post('/api/resumes/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('resume', pdfBuffer, {
        filename: 'aarav_resume.pdf',
        contentType: 'application/pdf',
      });
    if (pdfUpload.body?.resume?.filePath) {
      uploadedFiles.add(pdfUpload.body.resume.filePath);
    }
    expect(pdfUpload.status).toBe(201);
    expect(pdfUpload.body.resume.parsedData.technicalSkills).toEqual(
      expect.arrayContaining(['java', 'python', 'sql', 'spring boot', 'react'])
    );

    const docxBuffer = createMinimalDocxBuffer([
      'Aarav Docx Candidate',
      'aarav.docx@example.com',
      'EDUCATION: B.Tech Computer Science',
      'SKILLS: Java, Docker, PostgreSQL, React',
    ]);
    const docxUpload = await request(app)
      .post('/api/resumes/upload')
      .set('Authorization', `Bearer ${token}`)
      .attach('resume', docxBuffer, {
        filename: 'aarav_resume.docx',
        contentType:
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      });
    if (docxUpload.body?.resume?.filePath) {
      uploadedFiles.add(docxUpload.body.resume.filePath);
    }
    expect(docxUpload.status).toBe(201);
    expect(docxUpload.body.resume.parsedData.technicalSkills).toEqual(
      expect.arrayContaining(['java', 'docker', 'postgresql', 'react'])
    );
  });

  it('safely escapes regex characters in search/skill filters and combines search + minSalary with AND', async () => {
    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'C++ Systems Developer',
        company: 'LowLatency Corp',
        location: 'Hyderabad',
        salaryMin: 400000,
        salaryMax: 450000,
        requiredSkills: ['C++', 'Linux'],
        description: 'C++ and Linux systems engineering role.',
        originalUrl: 'https://jobs.cpp.example/1',
      });

    await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Java Cloud Engineer',
        company: 'HighPay Corp',
        location: 'Hyderabad',
        salaryMin: 800000,
        salaryMax: 1000000,
        requiredSkills: ['Java', 'SQL'],
        description: 'Java and SQL backend role.',
        originalUrl: 'https://jobs.java.example/2',
      });

    // Searching C++ must NOT throw 500 regex error
    const cppRes = await request(app)
      .get('/api/jobs?search=C%2B%2B&skill=C%2B%2B')
      .set('Authorization', `Bearer ${token}`);
    expect(cppRes.status).toBe(200);
    expect(cppRes.body.jobs).toHaveLength(1);
    expect(cppRes.body.jobs[0].company).toBe('LowLatency Corp');

    // Combining search=C++ with minSalary=700000 must return 0 (AND, not OR!)
    const combinedRes = await request(app)
      .get('/api/jobs?search=C%2B%2B&minSalary=700000')
      .set('Authorization', `Bearer ${token}`);
    expect(combinedRes.status).toBe(200);
    expect(combinedRes.body.jobs).toHaveLength(0);
  });

  it('validates optional submissionSupport.endpointUrl on job import', async () => {
    const invalidEndpoint = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'InvalidEndpoint Corp',
        description: 'Java, SQL, Spring Boot 0-2 years experience.',
        originalUrl: 'https://jobs.example.com/1',
        submissionSupport: {
          supported: true,
          method: 'employer_ats_api',
          endpointUrl: 'ftp://invalid.example.com/apply',
        },
      });
    expect(invalidEndpoint.status).toBe(400);

    const validEndpoint = await request(app)
      .post('/api/jobs/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Junior Java Developer',
        company: 'ValidEndpoint Corp',
        description: 'Java, SQL, Spring Boot 0-2 years experience.',
        originalUrl: 'https://jobs.example.com/2',
        submissionSupport: {
          supported: true,
          method: 'employer_ats_api',
          endpointUrl: 'https://ats.valid.example.com/api/apply',
          adapterName: 'Greenhouse ATS',
        },
      });
    expect(validEndpoint.status).toBe(201);
    expect(validEndpoint.body.job.submissionSupport.supported).toBe(true);
    expect(validEndpoint.body.job.submissionSupport.endpointUrl).toBe(
      'https://ats.valid.example.com/api/apply'
    );
  });
});
