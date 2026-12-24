import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { PlatformSessionPanel } from '../components/PlatformSessionPanel.jsx';
import { Link2, Unplug } from 'lucide-react';

export function IntegrationsPage() {
  const [integrations, setIntegrations] = useState([]);
  const [gmailConfigured, setGmailConfigured] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const { data } = await api.get('/integrations');
      setIntegrations(data.integrations || []);
      setGmailConfigured(Boolean(data.gmailOAuthConfigured));
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleConnectGmail = async () => {
    setMsg('');
    setError('');
    try {
      const { data } = await api.post('/integrations/email/connect');
      if (data.authUrl) {
        window.location.href = data.authUrl;
      } else {
        setMsg(data.message);
        await load();
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleDisconnect = async (id) => {
    setMsg('');
    setError('');
    try {
      const { data } = await api.delete(`/integrations/${id}`);
      setMsg(data.message || 'Disconnected.');
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Integrations Dashboard</h1>
          <p className="text-sm text-[#E2E8E5]">
            Honest real-time connection statuses, least-privilege OAuth scopes, and encrypted token storage.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/settings#email-settings"
            className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
          >
            SMTP Email Alerts
          </Link>
          <Link
            to="/job-sources"
            className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
          >
            Configure Job Sources
          </Link>
        </div>
      </div>

      {msg && <div className="rounded-2xl bg-[#8ef0d6]/15 border border-[#8ef0d6]/35 p-3 text-sm text-[#e3fbb0]">{msg}</div>}
      {error && <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">{error}</div>}

      <PlatformSessionPanel onConnectedChange={load} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {integrations.map((intg) => (
          <div key={intg._id} className="glass-card rounded-3xl p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[#8ef0d6] shrink-0" />
                  <h2 className="font-semibold text-sm text-white">{intg.displayName}</h2>
                </div>
                <StatusBadge status={intg.status} size="xs" />
              </div>

              <div className="text-xs text-[#E2E8E5] space-y-1">
                <div>
                  <strong className="text-white">Permissions:</strong> {(intg.scopes || []).join(', ') || 'None'}
                </div>
                <div>
                  <strong className="text-white">Last Sync:</strong>{' '}
                  {intg.lastSyncAt ? new Date(intg.lastSyncAt).toLocaleString() : 'Never'}
                </div>
                <div>
                  <strong className="text-white">Imported Jobs:</strong> {intg.importedJobCount || 0}
                </div>
                {intg.lastSyncError && (
                  <div className="text-rose-200">
                    <strong>Note / Error:</strong> {intg.lastSyncError}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-white/15">
              {intg.provider === 'gmail_oauth' && (
                <button
                  type="button"
                  onClick={handleConnectGmail}
                  className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {gmailConfigured ? 'Connect Gmail OAuth' : 'Check OAuth Config'}
                </button>
              )}
              <Link
                to="/job-sources"
                className="rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-3 py-1.5 text-xs font-medium text-white"
              >
                Configure
              </Link>
              {intg.status === 'Connected' && (
                <button
                  type="button"
                  onClick={() => handleDisconnect(intg._id)}
                  className="ml-auto inline-flex items-center gap-1 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-100"
                >
                  <Unplug className="h-3.5 w-3.5" /> Disconnect
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
