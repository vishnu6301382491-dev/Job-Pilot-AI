import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { CheckCircle2, ArrowRight } from 'lucide-react';

export function OnboardingPage() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    fullName: user?.name || '',
    phone: '',
    currentLocation: 'Hyderabad',
    preferredLocations: 'Hyderabad, Bengaluru, Remote',
    degree: 'B.Tech',
    branch: 'Computer Science',
    college: '',
    graduationYear: 2025,
    skills: 'Java, Python, SQL, HTML, CSS, JavaScript, React, Spring Boot',
    preferredRoles: 'Junior Java Developer, Full Stack Developer, Software Engineer',
    keywords: 'Java, Spring Boot, Full Stack, React',
    minSalary: 0,
    maxApplicationsPerDay: 10,
    consentGranted: true,
    enableAutonomous: false,
  });

  const handleFinish = async () => {
    setSaving(true);
    setError('');
    try {
      const parsedRoles = form.preferredRoles
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedLocations = form.preferredLocations
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const parsedKeywords = form.keywords
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await api.put('/profile', {
        personalInfo: {
          fullName: form.fullName,
          email: user?.email,
          phone: form.phone,
          currentLocation: form.currentLocation,
          preferredLocations: parsedLocations,
        },
        education: {
          highestQualification: form.degree,
          degree: form.degree,
          branch: form.branch,
          college: form.college,
          graduationYear: Number(form.graduationYear),
        },
        technicalSkills: {
          languages: form.skills
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
        additionalInfo: {
          preferredJobRoles: parsedRoles,
          keywords: parsedKeywords,
          preferredSalaryMin: Number(form.minSalary || 0),
          workMode: ['Remote', 'Hybrid', 'Work From Office'],
          employmentType: ['Full-time', 'Internship'],
        },
      });

      await api.put('/agent/settings', {
        preferredJobRoles: parsedRoles,
        preferredLocations: parsedLocations,
        keywords: parsedKeywords,
        minSalary: Number(form.minSalary || 0),
        maxApplicationsPerDay: Number(form.maxApplicationsPerDay || 10),
        consentGranted: form.consentGranted,
      });

      if (form.enableAutonomous && form.consentGranted) {
        await api.post('/agent/enable', { consentGranted: true });
      }

      await api.put('/auth/settings', { onboardingCompleted: true });
      await refreshUser();
      navigate('/dashboard');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to save onboarding'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="haven-shell haven-stage relative z-10 min-h-screen flex items-center justify-center px-4 py-8">
      <div className="haven-stage-tilt haven-window w-full max-w-2xl rounded-3xl sm:rounded-[2.4rem] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Candidate Onboarding</h1>
            <p className="text-sm text-[#E2E8E5]">
              Step {step} of 3 — Configure your profile &amp; autonomous preferences once.
            </p>
          </div>
          <div className="flex gap-1.5">
            {[1, 2, 3].map((n) => (
              <span
                key={n}
                className={`h-2 w-8 rounded-full ${
                  n <= step ? 'bg-[#7ee8d0]' : 'bg-white/20'
                }`}
              />
            ))}
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">
            {error}
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <h2 className="font-semibold text-white">Personal &amp; Education Details</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="onboard-full-name" className="block text-xs font-medium mb-1 text-white">
                  Full Name
                </label>
                <input
                  id="onboard-full-name"
                  autoComplete="name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="onboard-phone" className="block text-xs font-medium mb-1 text-white">
                  Phone Number
                </label>
                <input
                  id="onboard-phone"
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+91-90000-00000"
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="onboard-location" className="block text-xs font-medium mb-1 text-white">
                  Current Location
                </label>
                <input
                  id="onboard-location"
                  autoComplete="address-level2"
                  value={form.currentLocation}
                  onChange={(e) => setForm({ ...form, currentLocation: e.target.value })}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="onboard-degree" className="block text-xs font-medium mb-1 text-white">
                  Degree &amp; Branch
                </label>
                <input
                  id="onboard-degree"
                  autoComplete="off"
                  value={form.degree}
                  onChange={(e) => setForm({ ...form, degree: e.target.value })}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="onboard-college" className="block text-xs font-medium mb-1 text-white">
                  College
                </label>
                <input
                  id="onboard-college"
                  autoComplete="organization"
                  value={form.college}
                  onChange={(e) => setForm({ ...form, college: e.target.value })}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="onboard-grad-year" className="block text-xs font-medium mb-1 text-white">
                  Graduation Year
                </label>
                <input
                  id="onboard-grad-year"
                  type="number"
                  autoComplete="off"
                  value={form.graduationYear}
                  onChange={(e) => setForm({ ...form, graduationYear: e.target.value })}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
            </div>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md"
                style={{ background: 'var(--grad)' }}
              >
                Next <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h2 className="font-semibold text-white">Skills &amp; Target Job Roles</h2>
            <div>
              <label htmlFor="onboard-skills" className="block text-xs font-medium mb-1 text-white">
                Verified Technical Skills (comma-separated)
              </label>
              <textarea
                id="onboard-skills"
                rows={3}
                value={form.skills}
                onChange={(e) => setForm({ ...form, skills: e.target.value })}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label htmlFor="onboard-roles" className="block text-xs font-medium mb-1 text-white">
                Preferred Job Roles (comma-separated)
              </label>
              <input
                id="onboard-roles"
                autoComplete="off"
                value={form.preferredRoles}
                onChange={(e) => setForm({ ...form, preferredRoles: e.target.value })}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label htmlFor="onboard-preferred-locations" className="block text-xs font-medium mb-1 text-white">
                Preferred Locations
              </label>
              <input
                id="onboard-preferred-locations"
                autoComplete="off"
                value={form.preferredLocations}
                onChange={(e) => setForm({ ...form, preferredLocations: e.target.value })}
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div>
              <label htmlFor="onboard-keywords" className="block text-xs font-medium mb-1 text-white">
                Search Keywords (comma-separated)
              </label>
              <input
                id="onboard-keywords"
                autoComplete="off"
                value={form.keywords}
                onChange={(e) => setForm({ ...form, keywords: e.target.value })}
                placeholder="Java, Spring Boot, React"
                className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="onboard-min-salary" className="block text-xs font-medium mb-1 text-white">
                  Minimum Salary (Annual)
                </label>
                <input
                  id="onboard-min-salary"
                  type="number"
                  min={0}
                  autoComplete="off"
                  value={form.minSalary}
                  onChange={(e) => setForm({ ...form, minSalary: e.target.value })}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
              <div>
                <label htmlFor="onboard-daily-limit" className="block text-xs font-medium mb-1 text-white">
                  Daily Auto-Apply Limit
                </label>
                <input
                  id="onboard-daily-limit"
                  type="number"
                  min={1}
                  max={100}
                  autoComplete="off"
                  value={form.maxApplicationsPerDay}
                  onChange={(e) => setForm({ ...form, maxApplicationsPerDay: e.target.value })}
                  className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
                />
              </div>
            </div>
            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-full border border-white/25 bg-black/35 px-5 py-2 text-sm font-medium text-white"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md"
                style={{ background: 'var(--grad)' }}
              >
                Next <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <h2 className="font-semibold text-white">Autonomous Workflow Authorization</h2>
            <div className="rounded-2xl border border-[#8ef0d6]/30 bg-[#8ef0d6]/10 p-4 text-sm space-y-2">
              <p className="font-medium text-white">What JobPilot AI is authorized to do:</p>
              <ul className="list-disc pl-5 text-xs text-[#E2E8E5] space-y-1">
                <li>
                  Analyze incoming jobs from your configured sources against your verified profile.
                </li>
                <li>
                  Generate tailored ATS resumes &amp; cover letters without fabricating unverified
                  claims.
                </li>
                <li>
                  Automatically submit eligible applications ONLY via genuinely authorized
                  submission APIs.
                </li>
                <li>
                  Mark unsupported sites as Needs Manual Submission with your prepared packet ready.
                </li>
              </ul>
            </div>

            <label className="flex items-start gap-2.5 text-sm text-white cursor-pointer">
              <input
                type="checkbox"
                checked={form.consentGranted}
                onChange={(e) => setForm({ ...form, consentGranted: e.target.checked })}
                className="mt-1"
              />
              <span>
                I authorize JobPilot AI to prepare and submit eligible applications under my
                configured rules.
              </span>
            </label>

            <label className="flex items-start gap-2.5 text-sm text-white cursor-pointer">
              <input
                type="checkbox"
                checked={form.enableAutonomous}
                onChange={(e) => setForm({ ...form, enableAutonomous: e.target.checked })}
                className="mt-1"
              />
              <span>Enable Autonomous Mode immediately after onboarding.</span>
            </label>

            <div className="flex justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-full border border-white/25 bg-black/35 px-5 py-2 text-sm font-medium text-white"
              >
                Back
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleFinish}
                className="inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-bold text-[#0B1F1A] shadow-md"
                style={{ background: 'var(--grad)' }}
              >
                <CheckCircle2 className="h-4 w-4" />
                {saving ? 'Saving...' : 'Complete Setup'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
