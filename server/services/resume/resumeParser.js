import fs from 'fs/promises';
import path from 'path';
import mammoth from 'mammoth';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { extractSkillsFromText } from '../ai/matchingEngine.js';

export async function extractTextFromResumeFile(filePath, mimeType = '') {
  const ext = path.extname(filePath || '').toLowerCase();
  const buffer = await fs.readFile(filePath);

  if (ext === '.pdf' || mimeType === 'application/pdf') {
    const parsed = await pdfParse(new Uint8Array(buffer));
    return String(parsed.text || '').trim();
  }

  if (
    ext === '.docx' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const result = await mammoth.extractRawText({ buffer });
    return String(result.value || '').trim();
  }

  return buffer.toString('utf8').trim();
}

function extractSectionLines(lines, sectionNames) {
  const startRegex = new RegExp(`^(${sectionNames.join('|')})\\b`, 'i');
  const stopRegex =
    /^(education|experience|work experience|projects|internships|skills|technical skills|certifications|achievements|summary|objective)\b/i;

  const collected = [];
  let inSection = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (startRegex.test(line)) {
      inSection = true;
      const inline = line.replace(startRegex, '').replace(/^[:\s\-–—]+/, '').trim();
      if (inline) collected.push(inline);
      continue;
    }
    if (inSection && stopRegex.test(line)) {
      break;
    }
    if (inSection) {
      collected.push(line);
    }
  }
  return collected;
}

export function parseResumeText(rawText) {
  const text = String(rawText || '');
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const emailMatch = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = text.match(/(?:\+?\d{1,3}[\s-]?)?(?:\(?\d{3}\)?[\s-]?|\d{5}[\s-]?)\d{5,8}/);
  const linkedinMatch = text.match(/https?:\/\/(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+/i);
  const githubMatch = text.match(/https?:\/\/(?:www\.)?github\.com\/[a-zA-Z0-9_-]+/i);

  const firstNonContactLine =
    lines.find(
      (l) =>
        l.length > 2 &&
        l.length < 60 &&
        !l.includes('@') &&
        !/^(resume|curriculum vitae|cv)$/i.test(l) &&
        !/\d{5,}/.test(l)
    ) || '';

  const educationLines = extractSectionLines(lines, ['education', 'academic background', 'academics']);
  const projectLines = extractSectionLines(lines, ['projects', 'academic projects', 'personal projects']);
  const internshipLines = extractSectionLines(lines, ['internships', 'internship']);
  const experienceLines = extractSectionLines(lines, ['experience', 'work experience', 'employment']);
  const certificationLines = extractSectionLines(lines, ['certifications', 'certificates']);

  const technicalSkills = extractSkillsFromText(text);

  return {
    personal: {
      fullName: firstNonContactLine,
      email: emailMatch ? emailMatch[0] : '',
      phone: phoneMatch ? phoneMatch[0].trim() : '',
      location: '',
      linkedinUrl: linkedinMatch ? linkedinMatch[0] : '',
      githubUrl: githubMatch ? githubMatch[0] : '',
    },
    education: educationLines.map((line) => ({ summary: line })),
    technicalSkills,
    experience: experienceLines.map((line) => ({ summary: line })),
    projects: projectLines.map((line) => ({ title: line.replace(/^[•\-*]\s*/, ''), description: '' })),
    internships: internshipLines.map((line) => ({ summary: line.replace(/^[•\-*]\s*/, '') })),
    certifications: certificationLines.map((line) => line.replace(/^[•\-*]\s*/, '')),
  };
}
