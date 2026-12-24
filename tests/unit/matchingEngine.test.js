import { describe, it, expect } from 'vitest';
import { evaluateJobMatch } from '../../server/services/ai/matchingEngine.js';
import { extractJobRequirementsLocal } from '../../server/services/ai/localAiEngine.js';

const sampleProfile = {
  personalInfo: {
    fullName: 'Aarav Sharma',
    email: 'aarav@example.com',
    currentLocation: 'Hyderabad',
    preferredLocations: ['Hyderabad', 'Remote'],
  },
  education: {
    highestQualification: 'Bachelor of Technology',
    degree: 'B.Tech',
    branch: 'Computer Science',
    college: 'Demo Institute',
    graduationYear: 2025,
    scoreType: 'CGPA',
    scoreValue: 8.5,
  },
  employment: {
    status: 'Fresher',
    totalExperienceYears: 0,
  },
  technicalSkills: {
    languages: ['Java', 'Python', 'SQL', 'HTML', 'CSS', 'JavaScript'],
    frontend: ['React'],
    backend: ['Basic Spring Boot', 'Spring Boot'],
  },
  additionalInfo: {
    preferredJobRoles: ['Junior Java Developer', 'Full Stack Developer'],
    preferredSalaryMin: 400000,
    workMode: ['Remote', 'Hybrid', 'Work From Office'],
    employmentType: ['Full-time'],
  },
};

describe('AI Job Matching & Eligibility Engine', () => {
  it('calculates high match score and Eligible status for Junior Java Developer', () => {
    const job = {
      title: 'Junior Java Developer',
      company: 'Demo Technologies',
      location: 'Hyderabad',
      workMode: 'Hybrid',
      employmentType: 'Full-time',
      salaryMax: 700000,
      experienceMin: 0,
      experienceMax: 2,
      educationRequirement: 'B.Tech in Computer Science',
      requiredSkills: ['Java', 'Spring Boot', 'SQL', 'REST APIs'],
      preferredSkills: ['React'],
    };

    const result = evaluateJobMatch({ profile: sampleProfile, job });
    expect(result.overallScore).toBeGreaterThanOrEqual(80);
    expect(result.eligibilityStatus).toBe('Eligible');
    expect(result.educationEligible).toBe(true);
    expect(result.experienceEligible).toBe(true);
    expect(result.strongMatches).toEqual(expect.arrayContaining(['Java', 'Spring Boot', 'SQL']));
    expect(result.missingSkills).toContain('REST APIs');
  });

  it('enforces mandatory experience failure even when skills match', () => {
    const job = {
      title: 'Senior Java Developer',
      company: 'Enterprise Corp',
      location: 'Hyderabad',
      workMode: 'Hybrid',
      employmentType: 'Full-time',
      experienceMin: 4,
      experienceMax: 7,
      educationRequirement: 'B.Tech in Computer Science',
      requiredSkills: ['Java', 'Spring Boot', 'SQL'],
    };

    const result = evaluateJobMatch({ profile: sampleProfile, job });
    expect(result.experienceEligible).toBe(false);
    expect(result.eligibilityStatus).toBe('Not Eligible');
    expect(result.mandatoryFailureReason).toMatch(/experience/i);
  });

  it('enforces mandatory education failure for strict Masters/CGPA requirements', () => {
    const job = {
      title: 'Research Engineer',
      company: 'LabX',
      location: 'Hyderabad',
      workMode: 'Work From Office',
      employmentType: 'Full-time',
      experienceMin: 0,
      experienceMax: 2,
      educationRequirement: "Master's degree in Computer Science strictly required",
      requiredSkills: ['Python', 'SQL'],
    };

    const result = evaluateJobMatch({ profile: sampleProfile, job });
    expect(result.educationEligible).toBe(false);
    expect(result.eligibilityStatus).toBe('Not Eligible');
  });

  it('marks job as Needs Review when unknown mandatory conditions exist', () => {
    const job = {
      title: 'Java Developer',
      company: 'Defense Corp',
      location: 'Hyderabad',
      workMode: 'Work From Office',
      employmentType: 'Full-time',
      experienceMin: 0,
      experienceMax: 2,
      educationRequirement: 'B.Tech in Computer Science',
      requiredSkills: ['Java', 'SQL'],
      description: 'Must hold active security clearance before onboarding.',
    };

    const result = evaluateJobMatch({ profile: sampleProfile, job });
    expect(result.eligibilityStatus).toBe('Needs Review');
    expect(result.unknownRequirements.length).toBeGreaterThan(0);
  });

  it('marks Not Eligible when majority of mandatory skills are missing', () => {
    const job = {
      title: 'Embedded Rust Firmware Engineer',
      company: 'ChipWorks',
      location: 'Hyderabad',
      workMode: 'Work From Office',
      employmentType: 'Full-time',
      experienceMin: 0,
      experienceMax: 2,
      educationRequirement: 'B.Tech in Computer Science',
      requiredSkills: ['Rust', 'C++', 'Kubernetes', 'RTOS'],
    };

    const result = evaluateJobMatch({ profile: sampleProfile, job });
    expect(result.eligibilityStatus).toBe('Not Eligible');
    expect(result.missingSkills).toEqual(expect.arrayContaining(['Rust', 'C++']));
  });

  it('enforces percentage cutoffs and rejects unrelated degree branches', () => {
    const highPctJob = {
      title: 'Java Developer',
      company: 'StrictMarks Corp',
      experienceMin: 0,
      experienceMax: 2,
      educationRequirement: 'B.Tech Computer Science with minimum 90%',
      requiredSkills: ['Java', 'SQL'],
    };
    const pctResult = evaluateJobMatch({ profile: sampleProfile, job: highPctJob });
    expect(pctResult.educationEligible).toBe(false);
    expect(pctResult.eligibilityStatus).toBe('Not Eligible');

    const mechJob = {
      title: 'CAD Java Tooling Engineer',
      company: 'MechWorks',
      experienceMin: 0,
      experienceMax: 2,
      educationRequirement: 'B.Tech in Mechanical Engineering',
      requiredSkills: ['Java', 'SQL'],
    };
    const mechResult = evaluateJobMatch({ profile: sampleProfile, job: mechJob });
    expect(mechResult.educationEligible).toBe(false);
    expect(mechResult.eligibilityStatus).toBe('Not Eligible');
  });

  it('infers seniority experience minimums from Senior/Lead/Principal titles when descriptions omit years', () => {
    const seniorReq = extractJobRequirementsLocal('Java, Spring Boot, SQL backend role', 'Senior Full Stack Engineer');
    expect(seniorReq.experienceMin).toBeGreaterThanOrEqual(4);
    const leadReq = extractJobRequirementsLocal('Java, React, Spring Boot', 'Lead Software Engineer');
    expect(leadReq.experienceMin).toBeGreaterThanOrEqual(5);
    const principalReq = extractJobRequirementsLocal('Distributed systems', 'Principal Java Architect');
    expect(principalReq.experienceMin).toBeGreaterThanOrEqual(7);
    const sde3Req = extractJobRequirementsLocal('Java, Spring Boot', 'SDE-3');
    expect(sde3Req.experienceMin).toBeGreaterThanOrEqual(5);
    const sdeIiiReq = extractJobRequirementsLocal('Java, Microservices', 'SDE III');
    expect(sdeIiiReq.experienceMin).toBeGreaterThanOrEqual(5);
    const sde2Req = extractJobRequirementsLocal('Java, Spring Boot', 'SDE-2');
    expect(sde2Req.experienceMin).toBeGreaterThanOrEqual(2);
    const juniorReq = extractJobRequirementsLocal('Java, SQL', 'Junior Java Developer');
    expect(juniorReq.experienceMin).toBe(0);

    const matchSenior = evaluateJobMatch({
      profile: sampleProfile,
      job: {
        title: 'Senior Full Stack Engineer',
        company: 'Growth Co',
        experienceMin: seniorReq.experienceMin,
        experienceMax: seniorReq.experienceMax,
        requiredSkills: ['Java', 'Spring Boot', 'SQL'],
      },
    });
    expect(matchSenior.experienceEligible).toBe(false);
    expect(matchSenior.eligibilityStatus).toBe('Not Eligible');

    expect(extractJobRequirementsLocal('Support escalations', 'Manager, Support Engineering (EMEA)').experienceMin).toBeGreaterThanOrEqual(5);
    expect(extractJobRequirementsLocal('Commercial contracts', 'Legal Counsel, Commercial').experienceMin).toBeGreaterThanOrEqual(7);
    expect(extractJobRequirementsLocal('Quota carrying', 'Strategic Account Executive').experienceMin).toBeGreaterThanOrEqual(5);
    expect(extractJobRequirementsLocal('Backend services', 'Intermediate Backend Engineer').experienceMin).toBeGreaterThanOrEqual(2);

    const stubMatch = evaluateJobMatch({
      profile: sampleProfile,
      job: {
        title: 'Software Engineer',
        company: 'StubBoard',
        experienceMin: 0,
        experienceMax: 2,
        requiredSkills: [],
      },
    });
    expect(stubMatch.overallScore).toBeLessThan(85);
  });
});
