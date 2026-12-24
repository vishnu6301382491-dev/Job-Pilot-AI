import { HelpCircle, ShieldCheck, Server, Cpu } from 'lucide-react';

export function HelpDocsPage() {
  return (
    <div className="space-y-6 max-w-4xl">
      <div className="glass-card rounded-3xl p-6">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-white">
          <HelpCircle className="h-6 w-6 text-[#8ef0d6]" /> Documentation & Architecture Guide
        </h1>
        <p className="mt-1 text-sm text-[#E2E8E5]">
          How JobPilot AI operates autonomously, securely, and transparently.
        </p>
      </div>

      <div className="glass-card rounded-3xl p-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2 text-white">
          <ShieldCheck className="h-5 w-5 text-[#7ee8d0]" /> Authorized Integrations, LinkedIn &amp; Naukri Policy
        </h2>
        <ul className="list-disc pl-5 text-sm text-[#E2E8E5] space-y-1.5">
          <li>JobPilot AI never asks for or stores raw LinkedIn or Naukri passwords.</li>
          <li>When you opt into LinkedIn/Naukri browser automation, your own session (<code>storageState</code> / cookies) is captured via interactive login or user-supplied JSON and encrypted at rest using AES-256-GCM.</li>
          <li><strong className="text-white">Terms-of-Service Risk Notice:</strong> Automating job search or applications on LinkedIn and Naukri may breach their Terms of Service and risk rate-limiting or account restriction. Explicit acknowledgement is required before connecting sessions or running browser automation.</li>
          <li><strong className="text-white">No CAPTCHA Bypass Policy:</strong> JobPilot AI never solves, clicks through, waits out, or bypasses CAPTCHAs (reCAPTCHA, hCaptcha, Cloudflare Turnstile, or LinkedIn checkpoints). If detected, the agent immediately pauses and notifies you to handle it manually.</li>
          <li>You can also use read-only Gmail OAuth (<code>gmail.readonly</code>), manual alert import, RSS feeds, authorized employer ATS APIs, or Demo Mode (<code>DEMO_SUBMISSION</code>).</li>
        </ul>
      </div>

      <div className="glass-card rounded-3xl p-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2 text-white">
          <Cpu className="h-5 w-5 text-[#8ef0d6]" /> AI Matching & Zero-Fabrication Rules
        </h2>
        <p className="text-sm text-[#E2E8E5]">
          Every job is scored out of 100 points: Mandatory Skills (35%), Preferred Skills (15%), Education (15%), Experience (15%), Role Compatibility (10%), Location/Work Mode (5%), Other Preferences (5%). A high score never overrides a mandatory education, experience, or core-skill failure. Tailored resumes and answers strictly use verified profile facts.
        </p>
      </div>

      <div className="glass-card rounded-3xl p-6 space-y-3">
        <h2 className="font-semibold flex items-center gap-2 text-white">
          <Server className="h-5 w-5 text-[#a5f3fc]" /> Background Worker & Free-Tier Hosting Caveats
        </h2>
        <p className="text-sm text-[#E2E8E5]">
          The standalone worker (`worker/index.js`) processes a MongoDB-backed persistent queue (`AgentTask`) with atomic locking, exponential backoff, timeouts, and idempotency keys independently of your browser. Note: free-tier web services (such as Render Free Web Service) spin down after inactivity and cannot guarantee uninterrupted 24/7 background polling—use an always-on worker dyno/VPS for uninterrupted autonomous execution.
        </p>
      </div>
    </div>
  );
}
