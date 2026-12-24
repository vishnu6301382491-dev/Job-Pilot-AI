const KNOWN_SKILLS_DICTIONARY = [
  'java',
  'python',
  'javascript',
  'typescript',
  'c++',
  'c#',
  'go',
  'rust',
  'sql',
  'mysql',
  'postgresql',
  'mongodb',
  'redis',
  'html',
  'css',
  'react',
  'angular',
  'vue',
  'next.js',
  'node.js',
  'express',
  'spring boot',
  'spring',
  'hibernate',
  'django',
  'flask',
  'fastapi',
  'rest api',
  'rest apis',
  'graphql',
  'docker',
  'kubernetes',
  'aws',
  'azure',
  'gcp',
  'git',
  'linux',
  'tailwind css',
  'junit',
  'selenium',
  'playwright',
  'excel',
  'power bi',
  'tableau',
  'pandas',
  'numpy',
  'machine learning',
  'data structures',
  'algorithms',
  'microservices',
  'ci/cd',
];

function normalizeSkill(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function skillMatches(candidateSkillsSet, targetSkill) {
  const norm = normalizeSkill(targetSkill);
  if (!norm) return false;
  if (candidateSkillsSet.has(norm)) return true;

  // Handle common aliases
  const aliases = {
    'rest apis': ['rest api', 'restful apis', 'rest'],
    'rest api': ['rest apis', 'restful apis', 'rest'],
    'node.js': ['nodejs', 'node'],
    nodejs: ['node.js', 'node'],
    'react.js': ['react', 'reactjs'],
    reactjs: ['react', 'react.js'],
    'spring boot': ['springboot'],
    'tailwind css': ['tailwindcss', 'tailwind'],
    postgresql: ['postgres'],
    mongodb: ['mongo'],
  };

  for (const cand of candidateSkillsSet) {
    if (cand === norm) return true;
    const list = aliases[norm] || [];
    if (list.includes(cand)) return true;
    if (cand.includes(norm) && norm.length >= 3) return true;
  }
  return false;
}

export function extractCandidateSkills(profile, resume) {
  const raw = [];
  if (profile?.technicalSkills) {
    const ts = profile.technicalSkills;
    raw.push(
      ...(ts.languages || []),
      ...(ts.frontend || []),
      ...(ts.backend || []),
      ...(ts.databases || []),
      ...(ts.frameworks || []),
      ...(ts.tools || []),
      ...(ts.operatingSystems || [])
    );
  }
  if (resume?.parsedData?.technicalSkills) {
    raw.push(...resume.parsedData.technicalSkills);
  }
  const set = new Set();
  const displayMap = new Map();
  for (const item of raw) {
    const n = normalizeSkill(item);
    if (n) {
      set.add(n);
      if (!displayMap.has(n)) displayMap.set(n, String(item).trim());
    }
  }
  return { set, displayMap };
}

export function extractSkillsFromText(text) {
  const lower = String(text || '').toLowerCase();
  const found = [];
  for (const skill of KNOWN_SKILLS_DICTIONARY) {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    if (regex.test(lower)) {
      found.push(skill);
    }
  }
  return [...new Set(found)];
}

export function detectUnknownMandatoryConditions(job) {
  const conditions = [...(job.unknownMandatoryConditions || [])];
  const text = `${job.title || ''} ${job.description || ''} ${job.educationRequirement || ''}`.toLowerCase();
  const patterns = [
    { regex: /security clearance/i, label: 'Requires security clearance verification' },
    { regex: /citizenship required|us citizen only|work authorization proof/i, label: 'Requires specific citizenship or work authorization verification' },
    { regex: /valid driver'?s license/i, label: 'Requires valid driver license verification' },
    { regex: /active (cpa|pe|medical|bar) license/i, label: 'Requires active professional license' },
    { regex: /relocation bond|service agreement/i, label: 'Contains mandatory relocation/service bond condition' },
  ];
  for (const p of patterns) {
    if (p.regex.test(text) && !conditions.includes(p.label)) {
      conditions.push(p.label);
    }
  }
  return conditions;
}

function checkEducationEligibility(profile, job) {
  const req = String(job.educationRequirement || '').toLowerCase();
  if (!req || req.includes('any graduate') || req.includes('any degree') || req.includes('none')) {
    return { eligible: true, score: 15, reason: 'Education meets open degree requirements.' };
  }

  const edu = profile?.education || {};
  const degreeText = `${edu.highestQualification || ''} ${edu.degree || ''} ${edu.branch || ''}`.toLowerCase();

  if (!degreeText.trim()) {
    return {
      eligible: false,
      score: 0,
      reason: 'Candidate education details are missing from profile.',
    };
  }

  // Check explicit PhD / Master's only requirements
  const requiresPhd = /\bph\.?d\b|\bdoctorate\b/.test(req) && !/or (bachelor|b\.?tech|b\.?e|master)/.test(req);
  const requiresMastersOnly =
    (/\bmaster'?s\b|\bm\.?tech\b|\bm\.?sc\b|\bmba\b/.test(req) &&
      !/\bbachelor|\bb\.?tech|\bb\.?e\b|\bany\b|\bor equivalent\b/.test(req));

  const hasPhd = /ph\.?d|doctorate/.test(degreeText);
  const hasMasters = /master|m\.?tech|m\.?sc|m\.?e\b|mca|mba/.test(degreeText) || hasPhd;
  const hasBachelors = /bachelor|b\.?tech|b\.?e\b|b\.?sc|bca/.test(degreeText) || hasMasters;

  if (requiresPhd && !hasPhd) {
    return { eligible: false, score: 3, reason: `Job strictly requires PhD/Doctorate (${job.educationRequirement}).` };
  }
  if (requiresMastersOnly && !hasMasters) {
    return { eligible: false, score: 5, reason: `Job strictly requires a Master's degree (${job.educationRequirement}).` };
  }

  // Check CGPA/Percentage cutoff if mentioned (e.g. "minimum 7.5 CGPA" or "75%")
  const cgpaMatch = req.match(/(\d+(?:\.\d+)?)\s*(?:cgpa|gpa)/i);
  if (cgpaMatch && edu.scoreValue != null) {
    const requiredCgpa = parseFloat(cgpaMatch[1]);
    const candCgpa = edu.scoreType === 'Percentage' ? edu.scoreValue / 10 : edu.scoreValue;
    if (candCgpa < requiredCgpa) {
      return {
        eligible: false,
        score: 5,
        reason: `Candidate score (${edu.scoreValue} ${edu.scoreType}) is below minimum ${requiredCgpa} CGPA.`,
      };
    }
  }

  const pctMatch = req.match(/(\d+(?:\.\d+)?)\s*%/);
  if (pctMatch && edu.scoreValue != null) {
    const requiredPct = parseFloat(pctMatch[1]);
    const candPct = edu.scoreType === 'Percentage' ? edu.scoreValue : edu.scoreValue * 10;
    if (candPct < requiredPct) {
      return {
        eligible: false,
        score: 5,
        reason: `Candidate score (${edu.scoreValue} ${edu.scoreType}) is below minimum ${requiredPct}%.`,
      };
    }
  }

  // Check CS/IT field compatibility or explicit unrelated branch restrictions
  const csField = /computer|software|\bit\b|information technology|data science|\bai\b|cse|\bcs\b|ece/.test(degreeText);
  if (/computer science|software engineering|\bcs\b|\bit\b/.test(req) && !csField && !/any/.test(req)) {
    return {
      eligible: false,
      score: 6,
      reason: `Job requires Computer Science/IT background (${job.educationRequirement}).`,
    };
  }

  const restrictedBranches = [
    { key: 'mechanical', rx: /\bmechanical\b/i },
    { key: 'civil engineering', rx: /\bcivil engineering\b/i },
    { key: 'commerce / accounting', rx: /\bb\.?com\b|\bm\.?com\b|\bchartered accountant\b/i },
  ];
  for (const b of restrictedBranches) {
    if (b.rx.test(req) && !b.rx.test(degreeText) && !/any|or equivalent/i.test(req)) {
      return {
        eligible: false,
        score: 5,
        reason: `Job requires ${b.key} qualification (${job.educationRequirement}).`,
      };
    }
  }

  if (hasBachelors) {
    return { eligible: true, score: 15, reason: `Education (${edu.degree || edu.highestQualification}) satisfies ${job.educationRequirement}.` };
  }

  return { eligible: true, score: 12, reason: 'Education partially aligns with requirement.' };
}

function checkExperienceEligibility(profile, job) {
  const emp = profile?.employment || {};
  const candYears = emp.status === 'Fresher' ? Number(emp.totalExperienceYears || 0) : Number(emp.totalExperienceYears || 0);
  const minExp = Number(job.experienceMin ?? 0);
  const maxExp = Number(job.experienceMax ?? 99);

  if (candYears < minExp) {
    // Allow slight tolerance (0.5 yr) ONLY if minExp <= 1? No, strict check: if minExp >= 1 and candYears === 0, fail!
    return {
      eligible: false,
      score: Math.max(0, Math.round((candYears / Math.max(minExp, 1)) * 10)),
      reason: `Requires at least ${minExp} year(s) of experience; candidate has ${candYears} year(s) (${emp.status || 'Fresher'}).`,
    };
  }

  if (candYears <= maxExp) {
    return {
      eligible: true,
      score: 15,
      reason: `Candidate experience (${candYears} yrs) fits ${job.experienceText || `${minExp}-${maxExp} yrs`}.`,
    };
  }

  // Overqualified slightly still eligible unless internship specifically for students
  if (job.employmentType === 'Internship' && candYears > 2) {
    return {
      eligible: false,
      score: 6,
      reason: 'Internship role targeted at freshers/students (0-2 years experience).',
    };
  }

  return {
    eligible: true,
    score: 12,
    reason: `Candidate has ${candYears} yrs experience (above ${maxExp} yrs range).`,
  };
}

export function evaluateJobMatch({ profile, resume = null, job }) {
  const { set: candSkills } = extractCandidateSkills(profile, resume);
  const requiredSkills = (job.requiredSkills && job.requiredSkills.length > 0)
    ? job.requiredSkills
    : extractSkillsFromText(job.description);
  const preferredSkills = job.preferredSkills || [];

  // 1. Mandatory Technical Skills (35%)
  const strongMatches = [];
  const missingSkills = [];
  for (const reqSkill of requiredSkills) {
    if (skillMatches(candSkills, reqSkill)) {
      strongMatches.push(reqSkill);
    } else {
      missingSkills.push(reqSkill);
    }
  }
  const reqRatio = requiredSkills.length > 0 ? strongMatches.length / requiredSkills.length : 0.5;
  const mandatorySkillsScore = Math.round(reqRatio * 35);

  // 2. Preferred Skills (15%)
  const preferredMatches = [];
  for (const pref of preferredSkills) {
    if (skillMatches(candSkills, pref)) {
      preferredMatches.push(pref);
    }
  }
  const prefRatio = preferredSkills.length > 0 ? preferredMatches.length / preferredSkills.length : reqRatio;
  const preferredSkillsScore = Math.round(prefRatio * 15);

  // 3. Education (15%)
  const eduResult = checkEducationEligibility(profile, job);

  // 4. Experience (15%)
  const expResult = checkExperienceEligibility(profile, job);

  // 5. Job Role Compatibility (10%)
  const preferredRoles = (profile?.additionalInfo?.preferredJobRoles || []).map((r) => r.toLowerCase());
  const titleLower = String(job.title || '').toLowerCase();
  let roleScore = 6;
  if (preferredRoles.length === 0) {
    roleScore = 8;
  } else {
    const exactOrClose = preferredRoles.some(
      (role) => titleLower.includes(role) || role.includes(titleLower) ||
        role.split(/\s+/).some((w) => w.length > 3 && titleLower.includes(w))
    );
    roleScore = exactOrClose ? 10 : 4;
  }

  // 6. Location & Work Mode Preferences (5%)
  const prefLocs = (profile?.personalInfo?.preferredLocations || []).map((l) => l.toLowerCase());
  const currLoc = String(profile?.personalInfo?.currentLocation || '').toLowerCase();
  const jobLoc = String(job.location || '').toLowerCase();
  const prefModes = (profile?.additionalInfo?.workMode || []).map((m) => m.toLowerCase());
  const jobMode = String(job.workMode || '').toLowerCase();

  let locModeScore = 3;
  const locMatch =
    jobMode === 'remote' ||
    jobLoc.includes('remote') ||
    prefLocs.length === 0 ||
    prefLocs.some((l) => jobLoc.includes(l) || l.includes(jobLoc)) ||
    (currLoc && jobLoc.includes(currLoc));
  const modeMatch = prefModes.length === 0 || prefModes.includes(jobMode);
  if (locMatch && modeMatch) locModeScore = 5;
  else if (locMatch || modeMatch) locModeScore = 3;
  else locModeScore = 1;

  // 7. Other Preferences (Salary & Employment Type) (5%)
  const prefSalary = Number(profile?.additionalInfo?.preferredSalaryMin || 0);
  const prefTypes = (profile?.additionalInfo?.employmentType || []).map((t) => t.toLowerCase());
  const salaryOk = !prefSalary || !job.salaryMax || job.salaryMax >= prefSalary;
  const typeOk = prefTypes.length === 0 || prefTypes.includes(String(job.employmentType || '').toLowerCase());
  const otherScore = salaryOk && typeOk ? 5 : salaryOk || typeOk ? 3 : 1;

  const overallScore = Math.min(
    100,
    mandatorySkillsScore +
      preferredSkillsScore +
      eduResult.score +
      expResult.score +
      roleScore +
      locModeScore +
      otherScore
  );

  // Unknown mandatory conditions
  const unknownRequirements = detectUnknownMandatoryConditions(job);

  // Mandatory Eligibility Decision (high score NEVER overrides mandatory failure!)
  let eligibilityStatus = 'Eligible';
  let mandatoryFailureReason = '';

  if (!eduResult.eligible) {
    eligibilityStatus = 'Not Eligible';
    mandatoryFailureReason = eduResult.reason;
  } else if (!expResult.eligible) {
    eligibilityStatus = 'Not Eligible';
    mandatoryFailureReason = expResult.reason;
  } else if (requiredSkills.length > 0 && reqRatio < 0.5) {
    eligibilityStatus = 'Not Eligible';
    mandatoryFailureReason = `Missing majority of mandatory skills (${missingSkills.join(', ')}).`;
  } else if (unknownRequirements.length > 0) {
    eligibilityStatus = 'Needs Review';
    mandatoryFailureReason = `Contains unverified mandatory conditions: ${unknownRequirements.join('; ')}`;
  }

  const explanationParts = [
    `Match Score: ${overallScore}% (${strongMatches.length}/${requiredSkills.length || 0} required skills matched).`,
    eduResult.reason,
    expResult.reason,
  ];
  if (missingSkills.length > 0) {
    explanationParts.push(`Missing/unverified skills: ${missingSkills.join(', ')}.`);
  }
  if (mandatoryFailureReason) {
    explanationParts.push(`Eligibility blocker: ${mandatoryFailureReason}`);
  }

  return {
    overallScore,
    breakdown: {
      mandatorySkills: mandatorySkillsScore,
      preferredSkills: preferredSkillsScore,
      education: eduResult.score,
      experience: expResult.score,
      role: roleScore,
      locationWorkMode: locModeScore,
      otherPreferences: otherScore,
    },
    strongMatches,
    missingSkills,
    preferredMatches,
    educationEligible: eduResult.eligible,
    educationReason: eduResult.reason,
    experienceEligible: expResult.eligible,
    experienceReason: expResult.reason,
    preferenceEligible: locMatch && salaryOk && typeOk,
    preferenceReason:
      locMatch && salaryOk && typeOk
        ? 'Location, salary, and work mode align with preferences.'
        : 'Partial mismatch with location, salary, or employment type preferences.',
    mandatoryFailureReason,
    unknownRequirements,
    eligibilityStatus,
    explanation: explanationParts.join(' '),
  };
}
