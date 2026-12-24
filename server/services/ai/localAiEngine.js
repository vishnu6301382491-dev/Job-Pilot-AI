import { extractCandidateSkills, extractSkillsFromText } from './matchingEngine.js';

export function extractJobRequirementsLocal(description, title = '') {
  const skills = extractSkillsFromText(`${title}\n${description}`);
  const descLower = String(description || '').toLowerCase();

  // Experience parsing (e.g. "0-2 years", "3+ years")
  let experienceMin = 0;
  let experienceMax = 2;
  let experienceText = '0-2 Years';

  const rangeMatch = descLower.match(/(\d+)\s*[-–to]+\s*(\d+)\s*(?:\+\s*)?years?/i);
  const plusMatch = descLower.match(/(\d+)\s*\+\s*years?/i);
  if (rangeMatch) {
    experienceMin = Number(rangeMatch[1]);
    experienceMax = Number(rangeMatch[2]);
    experienceText = `${experienceMin}-${experienceMax} Years`;
  } else if (plusMatch) {
    experienceMin = Number(plusMatch[1]);
    experienceMax = experienceMin + 3;
    experienceText = `${experienceMin}+ Years`;
  } else if (/fresher|entry level|graduate/i.test(descLower)) {
    experienceMin = 0;
    experienceMax = 1;
    experienceText = 'Fresher / 0-1 Year';
  } else {
    // Infer seniority from job title when description lacks explicit year ranges
    const titleLower = String(title || '').toLowerCase();
    const isJuniorOrIntern = /\b(junior|jr\.?|intern|internship|trainee|fresher|entry[\s-]?level|graduate|associate)\b/i.test(
      titleLower
    );
    if (!isJuniorOrIntern) {
      if (/\b(principal|staff|architect|director|vp|vice president|head of|legal counsel|general counsel)\b/i.test(titleLower)) {
        experienceMin = 7;
        experienceMax = 12;
        experienceText = '7+ Years (Inferred from title)';
      } else if (
        /\b(lead|tech lead|engineering manager|team lead|renewals manager|program manager|product manager|account executive)\b/i.test(titleLower) ||
        /\bmanager\s*,/i.test(titleLower) ||
        /\bregional\b.*\bmanager\b/i.test(titleLower) ||
        /\b(?:sde|swe|software engineer|engineer)[\s-]*(?:3|iii|4|iv)\b/i.test(titleLower)
      ) {
        experienceMin = 5;
        experienceMax = 9;
        experienceText = '5+ Years (Inferred from title)';
      } else if (/\b(senior|sr\.?)\b/i.test(titleLower)) {
        experienceMin = 4;
        experienceMax = 8;
        experienceText = '4+ Years (Inferred from title)';
      } else if (
        /\b(intermediate|mid[\s-]?level)\b/i.test(titleLower) ||
        /\b(?:sde|swe|software engineer|engineer)[\s-]*(?:2|ii)\b/i.test(titleLower)
      ) {
        experienceMin = 2;
        experienceMax = 5;
        experienceText = '2-5 Years (Inferred from title)';
      }
    }
  }

  let workMode = 'Work From Office';
  if (/\bremote\b/i.test(descLower)) workMode = 'Remote';
  else if (/\bhybrid\b/i.test(descLower)) workMode = 'Hybrid';

  let employmentType = 'Full-time';
  if (/\binternship\b|\bintern\b/i.test(`${title} ${descLower}`)) employmentType = 'Internship';
  else if (/\bcontract\b/i.test(descLower)) employmentType = 'Contract';

  return {
    requiredSkills: skills.slice(0, 8),
    preferredSkills: skills.slice(8, 14),
    experienceMin,
    experienceMax,
    experienceText,
    workMode,
    employmentType,
  };
}

export function generateCoverLetterLocal({ profile, job, match }) {
  const name = profile?.personalInfo?.fullName || 'Candidate';
  const email = profile?.personalInfo?.email || '';
  const phone = profile?.personalInfo?.phone || '';
  const degree = profile?.education?.degree || profile?.education?.highestQualification || 'Computer Science';
  const college = profile?.education?.college || '';
  const gradYear = profile?.education?.graduationYear ? ` (${profile.education.graduationYear})` : '';
  const { displayMap } = extractCandidateSkills(profile, null);
  const verifiedSkills = [...displayMap.values()];
  const highlighted = (match?.strongMatches?.length ? match.strongMatches : verifiedSkills.slice(0, 5)).join(', ');

  const projects = (profile?.additionalInfo?.projects || []).slice(0, 2);
  const projectSentence =
    projects.length > 0
      ? `In particular, my verified academic/technical project work—such as "${projects[0].title}" (${(projects[0].technologies || []).join(', ') || highlighted})—demonstrates my hands-on ability to build reliable software.`
      : `I have hands-on experience applying ${highlighted || 'modern software engineering practices'} to practical software development tasks.`;

  const expSummary =
    profile?.employment?.status === 'Experienced' && profile?.employment?.totalExperienceYears > 0
      ? `with ${profile.employment.totalExperienceYears} year(s) of professional experience`
      : `a ${degree}${gradYear} graduate${college ? ` from ${college}` : ''}`;

  return [
    `Dear Hiring Team at ${job.company},`,
    '',
    `I am writing to express my strong interest in the ${job.title} position at ${job.company}${job.location ? ` (${job.location})` : ''}. As ${expSummary}, I bring verified proficiency in ${highlighted || 'software development'}.`,
    '',
    projectSentence,
    '',
    `My technical background aligns closely with your requirements for ${job.title}, and I am eager to contribute clean, maintainable solutions to ${job.company}'s engineering team.`,
    '',
    `Thank you for your time and consideration.`,
    '',
    `Sincerely,`,
    name,
    [email, phone].filter(Boolean).join(' | '),
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

export function generateTailoredResumeLocal({ profile, baseResume, job }) {
  const p = profile?.personalInfo || {};
  const edu = profile?.education || {};
  const emp = profile?.employment || {};
  const { set: candSkillSet, displayMap } = extractCandidateSkills(profile, baseResume);

  const jobReqLower = new Set((job?.requiredSkills || []).map((s) => s.toLowerCase()));
  const jobPrefLower = new Set((job?.preferredSkills || []).map((s) => s.toLowerCase()));

  // Prioritize verified skills relevant to the job FIRST, never invent new skills!
  const allVerified = [...displayMap.entries()];
  const prioritizedSkills = [
    ...allVerified.filter(([k]) => jobReqLower.has(k) || jobPrefLower.has(k)).map(([, v]) => v),
    ...allVerified.filter(([k]) => !jobReqLower.has(k) && !jobPrefLower.has(k)).map(([, v]) => v),
  ];

  // Prioritize projects that match job skills
  const projects = [...(profile?.additionalInfo?.projects || [])];
  projects.sort((a, b) => {
    const aScore = (a.technologies || []).filter((t) => jobReqLower.has(String(t).toLowerCase())).length;
    const bScore = (b.technologies || []).filter((t) => jobReqLower.has(String(t).toLowerCase())).length;
    return bScore - aScore;
  });

  const verificationWarnings = [];
  if (!p.phone) verificationWarnings.push('Phone number is missing in Candidate Profile.');
  if (!edu.college) verificationWarnings.push('College/University name needs candidate verification.');
  if (job?.requiredSkills?.length) {
    const missing = job.requiredSkills.filter((s) => !candSkillSet.has(s.toLowerCase()));
    if (missing.length > 0) {
      verificationWarnings.push(
        `Not added because unverified in profile: ${missing.join(', ')}. Verify only if you genuinely possess these skills.`
      );
    }
  }

  const matchedSkillCount = prioritizedSkills.filter(
    (s) => jobReqLower.has(s.toLowerCase()) || jobPrefLower.has(s.toLowerCase())
  ).length;
  const topProjectTitle = projects[0]?.title ? ` Highlighted project: ${projects[0].title}.` : '';
  const summary = job
    ? `${emp.status === 'Experienced' ? `${emp.totalExperienceYears}+ years` : 'Entry-level / Fresher'} ${edu.branch || 'Computer Science'} candidate targeting ${job.title} at ${job.company} (${matchedSkillCount} verified requirement match${matchedSkillCount === 1 ? '' : 'es'}), with verified skills in ${prioritizedSkills.slice(0, 6).join(', ')}.${topProjectTitle}`
    : `${emp.status || 'Fresher'} ${edu.branch || 'Computer Science'} candidate with verified skills in ${prioritizedSkills.slice(0, 6).join(', ')}.`;

  const lines = [
    `${p.fullName || 'Candidate Name'}`,
    [p.email, p.phone, p.currentLocation].filter(Boolean).join(' | '),
    [p.linkedinUrl, p.githubUrl, p.portfolioUrl].filter(Boolean).join(' | '),
    '',
    'PROFESSIONAL SUMMARY',
    summary,
    '',
    'TECHNICAL SKILLS (VERIFIED)',
    prioritizedSkills.join(', ') || 'No verified skills recorded',
    '',
    'EDUCATION',
    `${edu.degree || edu.highestQualification || ''} ${edu.branch ? `in ${edu.branch}` : ''} — ${edu.college || ''} ${edu.university ? `(${edu.university})` : ''} ${edu.graduationYear ? `| Class of ${edu.graduationYear}` : ''} ${edu.scoreValue ? `| ${edu.scoreType}: ${edu.scoreValue}` : ''}`.trim(),
  ];

  if (emp.previousEmployment?.length) {
    lines.push('', 'EXPERIENCE & INTERNSHIPS');
    for (const item of emp.previousEmployment) {
      lines.push(
        `• ${item.role} at ${item.company} (${item.duration || 'N/A'})${item.isFictionalDemo ? ' [Fictional Demo Record]' : ''}`
      );
      if (item.description) lines.push(`  ${item.description}`);
    }
  } else if (emp.internshipExperience) {
    lines.push('', 'INTERNSHIP EXPERIENCE', emp.internshipExperience);
  }

  if (projects.length) {
    lines.push('', 'RELEVANT PROJECTS');
    for (const proj of projects) {
      lines.push(`• ${proj.title}${proj.technologies?.length ? ` [${proj.technologies.join(', ')}]` : ''}`);
      if (proj.description) lines.push(`  ${proj.description}`);
    }
  }

  if (profile?.additionalInfo?.certifications?.length) {
    lines.push('', 'CERTIFICATIONS', ...profile.additionalInfo.certifications.map((c) => `• ${c}`));
  }

  return {
    summary,
    highlightedSkills: prioritizedSkills,
    prioritizedProjects: projects,
    prioritizedExperience: emp.previousEmployment || [],
    educationSection: [edu],
    certificationsSection: profile?.additionalInfo?.certifications || [],
    verificationWarnings,
    renderedText: lines.join('\n'),
  };
}
