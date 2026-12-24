export function analyzeResume({ parsedData, rawText = '', targetRoleSkills = [] }) {
  const skills = parsedData?.technicalSkills || [];
  const personal = parsedData?.personal || {};
  const education = parsedData?.education || [];
  const projects = parsedData?.projects || [];
  const experience = parsedData?.experience || [];
  const internships = parsedData?.internships || [];

  let completeness = 0;
  const suggestions = [];
  const verificationFlags = [];

  if (personal.fullName) completeness += 10;
  else verificationFlags.push('Full name could not be reliably detected; verify in profile.');

  if (personal.email) completeness += 10;
  else suggestions.push('Add a professional email address.');

  if (personal.phone) completeness += 10;
  else suggestions.push('Add a reachable phone number.');

  if (education.length > 0) completeness += 20;
  else suggestions.push('Include degree, college, and graduation year under Education.');

  if (skills.length >= 5) completeness += 20;
  else {
    completeness += Math.min(15, skills.length * 3);
    suggestions.push('List at least 5-8 core technical skills clearly.');
  }

  if (projects.length > 0) completeness += 15;
  else suggestions.push('Add 2+ technical projects with technologies used and outcomes.');

  if (experience.length > 0 || internships.length > 0) completeness += 10;
  else suggestions.push('Include internship or practical experience if applicable.');

  if (personal.githubUrl || personal.linkedinUrl) completeness += 5;
  else suggestions.push('Include GitHub or LinkedIn URL.');

  const defaultBenchmarkSkills =
    targetRoleSkills.length > 0
      ? targetRoleSkills
      : ['git', 'sql', 'rest apis', 'docker', 'unit testing'];

  const lowerSkills = new Set(skills.map((s) => s.toLowerCase()));
  const missingRelevantSkills = defaultBenchmarkSkills.filter(
    (s) => !lowerSkills.has(String(s).toLowerCase())
  );

  // ATS readability checks
  let atsScore = Math.min(100, completeness);
  if (rawText.length < 250) {
    atsScore = Math.max(20, atsScore - 20);
    suggestions.push('Resume text appears very short; expand project and skill descriptions.');
  }
  if (!/education/i.test(rawText)) {
    atsScore = Math.max(0, atsScore - 5);
  }

  if (skills.length === 0) {
    verificationFlags.push('No technical skills automatically parsed; review and confirm skills manually.');
  }

  return {
    completenessScore: Math.min(100, completeness),
    atsScore: Math.min(100, atsScore),
    missingRelevantSkills,
    suggestions,
    verificationFlags,
  };
}
