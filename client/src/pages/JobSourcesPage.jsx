import { useEffect, useState } from 'react';
import { api, getApiErrorMessage } from '../services/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { PlatformSessionPanel } from '../components/PlatformSessionPanel.jsx';
import { Mail, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';

export function JobSourcesPage() {
  const [sources, setSources] = useState([]);
  const [gmailConfigured, setGmailConfigured] = useState(false);
  const [alertEmail, setAlertEmail] = useState({
    subject: 'New jobs similar to Junior Java Developer',
    body: `Job Title: Junior Java Developer\nCompany: CloudBridge Tech\nLocation: Hyderabad\nURL: https://www.linkedin.com/jobs/view/3988123456\nDescription: Looking for a fresher/junior Java Developer skilled in Java, Spring Boot, SQL, and REST APIs (0-2 years experience).`,
  });
  const [newSource, setNewSource] = useState({
    name: '',
    type: 'rss_feed',
    feedUrl: '',
    apiEndpoint: '',
  });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const { data } = await api.get('/integrations');
      setSources(data.sources || []);
      setGmailConfigured(Boolean(data.gmailOAuthConfigured));
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleImportAlertEmail = async (e) => {
    e.preventDefault();
    setMsg('');
    setError('');
    try {
      const { data } = await api.post('/integrations/email/import', alertEmail);
      setMsg(
        `Extracted ${data.extractedCount} job(s), imported ${data.importedCount} new job(s) (${data.duplicateCount} duplicate skipped).`
      );
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleAddSource = async (e) => {
    e.preventDefault();
    setMsg('');
    setError('');
    const targetUrl = (newSource.type === 'rss_feed' ? newSource.feedUrl : newSource.apiEndpoint).trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      setError('Please enter a valid http:// or https:// feed or API URL.');
      return;
    }
    try {
      await api.post('/integrations/sources', {
        name: newSource.name,
        type: newSource.type,
        config: {
          feedUrl: newSource.type === 'rss_feed' ? targetUrl : '',
          apiEndpoint: newSource.type !== 'rss_feed' ? targetUrl : '',
        },
      });
      setNewSource({ name: '', type: 'rss_feed', feedUrl: '', apiEndpoint: '' });
      setMsg('New modular job source registered.');
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleSync = async (id) => {
    setMsg('');
    setError('');
    try {
      const { data } = await api.post(`/integrations/sources/${id}/sync`);
      setMsg(`Synced "${data.source.name}": ${data.importedCount} imported, ${data.duplicateCount} duplicates.`);
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
      await load();
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 space-y-3">
        <h1 className="text-2xl font-bold tracking-tight text-white">Job Sources & Integrations</h1>
        <p className="text-sm text-[#E2E8E5]">
          Connect authorized discovery channels. Discovery and application submission are separate capabilities.
        </p>
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 p-3.5 text-xs flex items-start gap-2.5 text-amber-100">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-200" />
          <div>
            <strong>Security &amp; Consent Policy:</strong> JobPilot AI never asks for or stores
            your raw LinkedIn/Naukri passwords. You can use read-only Gmail OAuth, manual job alert
            import, RSS feeds, authorized employer ATS APIs, or opt into AES-256-GCM encrypted
            user-session browser automation after acknowledging the Terms-of-Service risk notice below.
          </div>
        </div>
      </div>

      {msg && <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-sm text-emerald-100">{msg}</div>}
      {error && <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">{error}</div>}

      <PlatformSessionPanel onConnectedChange={load} />

      {/* LinkedIn Job Alert Email Parser */}
      <form onSubmit={handleImportAlertEmail} className="glass-card rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold flex items-center gap-2 text-white">
            <Mail className="h-4 w-4 text-[#8ef0d6]" />
            LinkedIn Job Alert Email Import (Read-Only)
          </h2>
          <span className="text-xs text-[#E2E8E5]">
            Gmail OAuth Status: {gmailConfigured ? 'Ready to Authorize' : 'Env Credentials Not Set (Paste Import Active)'}
          </span>
        </div>
        <input
          aria-label="Job alert email subject"
          value={alertEmail.subject}
          onChange={(e) => setAlertEmail({ ...alertEmail, subject: e.target.value })}
          placeholder="Email Subject"
          className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
        />
        <textarea
          aria-label="Job alert email body"
          rows={5}
          value={alertEmail.body}
          onChange={(e) => setAlertEmail({ ...alertEmail, body: e.target.value })}
          placeholder="Paste LinkedIn job alert email text..."
          className="w-full rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm font-mono text-white placeholder:text-[#CBD5D1]"
        />
        <button
          type="submit"
          className="rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2 text-sm font-semibold text-white"
        >
          Parse Alert Email & Import to Matching Engine
        </button>
      </form>

      {/* Add Modular Job Source */}
      <form onSubmit={handleAddSource} className="glass-card rounded-3xl p-6 space-y-4">
        <h2 className="font-semibold flex items-center gap-2 text-white">
          <Plus className="h-4 w-4 text-[#8ef0d6]" /> Add Permitted RSS / Authorized API / Career Feed
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            required
            aria-label="Source name"
            placeholder="Source Name"
            value={newSource.name}
            onChange={(e) => setNewSource({ ...newSource, name: e.target.value })}
            className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
          <select
            aria-label="Source type"
            value={newSource.type}
            onChange={(e) => setNewSource({ ...newSource, type: e.target.value })}
            className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          >
            <option value="rss_feed" className="text-slate-900">Permitted RSS Job Feed</option>
            <option value="authorized_api" className="text-slate-900">Authorized Job API</option>
            <option value="company_career" className="text-slate-900">Company Career Integration</option>
            <option value="employer_ats" className="text-slate-900">Employer ATS API</option>
          </select>
          <input
            required
            aria-label="Feed or API URL"
            type="url"
            placeholder={newSource.type === 'rss_feed' ? 'https://.../jobs.rss' : 'https://.../api/jobs'}
            value={newSource.type === 'rss_feed' ? newSource.feedUrl : newSource.apiEndpoint}
            onChange={(e) =>
              setNewSource(
                newSource.type === 'rss_feed'
                  ? { ...newSource, feedUrl: e.target.value }
                  : { ...newSource, apiEndpoint: e.target.value }
              )
            }
            className="rounded-xl border border-white/25 bg-black/35 px-3 py-2 text-sm text-white placeholder:text-[#CBD5D1]"
          />
        </div>
        <button
          type="submit"
          className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-semibold text-white"
        >
          Add Source
        </button>
      </form>

      {/* Configured Sources List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sources.map((src) => (
          <div key={src._id} className="glass-card rounded-3xl p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-sm text-white">{src.name}</h3>
                <p className="text-xs text-[#E2E8E5]">{src.type}</p>
              </div>
              <StatusBadge status={src.status} size="xs" />
            </div>
            <div className="text-xs text-[#E2E8E5] space-y-1">
              <div>Imported Jobs: {src.importedCount || 0}</div>
              <div>
                Last Sync: {src.lastSyncAt ? new Date(src.lastSyncAt).toLocaleString() : 'Never'}
              </div>
              {src.lastSyncError && <div className="text-rose-200">Error: {src.lastSyncError}</div>}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleSync(src._id)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Sync Now
              </button>
              <button
                type="button"
                onClick={async () => {
                  setError('');
                  try {
                    await api.delete(`/integrations/${src._id}`);
                    await load();
                  } catch (err) {
                    setError(getApiErrorMessage(err));
                  }
                }}
                className="ml-auto rounded-xl p-1.5 text-rose-200 hover:bg-rose-500/20"
                aria-label="Remove source"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
