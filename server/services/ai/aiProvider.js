import { env } from '../../config/env.js';
import { evaluateJobMatch } from './matchingEngine.js';
import {
  extractJobRequirementsLocal,
  generateCoverLetterLocal,
  generateTailoredResumeLocal,
} from './localAiEngine.js';

async function callExternalOpenAICompatible(prompt) {
  if (!env.AI_API_KEY) return null;
  const model = env.AI_MODEL || 'gpt-4o-mini';
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.AI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content:
            'You are JobPilot AI. Never fabricate skills, experience, or education not present in the verified candidate profile.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3,
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.choices?.[0]?.message?.content?.trim() || null;
}

async function callExternalGemini(prompt) {
  if (!env.AI_API_KEY) return null;
  const model = env.AI_MODEL || 'gemini-2.0-flash';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(env.AI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `You are JobPilot AI. Never fabricate skills, experience, or education not present in the verified candidate profile.\n\n${prompt}`,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.3 },
      }),
      signal: AbortSignal.timeout(15000),
    }
  );
  if (!res.ok) return null;
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

export const aiProvider = {
  getMode() {
    if (env.AI_PROVIDER !== 'demo' && env.AI_API_KEY) {
      return env.AI_PROVIDER;
    }
    return 'demo-local-deterministic';
  },

  extractJobRequirements(description, title = '') {
    return extractJobRequirementsLocal(description, title);
  },

  matchCandidateToJob({ profile, resume, job }) {
    const result = evaluateJobMatch({ profile, resume, job });
    return {
      ...result,
      analyzedBy: this.getMode(),
    };
  },

  async generateCoverLetter({ profile, job, match }) {
    const local = generateCoverLetterLocal({ profile, job, match });
    if (env.AI_PROVIDER !== 'demo' && env.AI_API_KEY) {
      try {
        const prompt = `Write a concise, honest cover letter for ${job.title} at ${job.company} using ONLY these verified facts:\nCandidate: ${profile?.personalInfo?.fullName}\nSkills: ${(match?.strongMatches || []).join(', ')}\nEducation: ${profile?.education?.degree} ${profile?.education?.branch}\nProjects: ${(profile?.additionalInfo?.projects || []).map((p) => p.title).join(', ')}`;
        const aiText =
          env.AI_PROVIDER === 'gemini'
            ? await callExternalGemini(prompt)
            : env.AI_PROVIDER === 'openai'
              ? await callExternalOpenAICompatible(prompt)
              : null;
        if (aiText) return aiText;
      } catch {
        // graceful fallback to deterministic engine
      }
    }
    return local;
  },

  generateTailoredResume({ profile, baseResume, job }) {
    return generateTailoredResumeLocal({ profile, baseResume, job });
  },
};
