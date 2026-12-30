import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, getApiErrorMessage } from '../services/api.js';
import { safeExternalHref } from '../utils/urlUtils.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { ExternalLink } from 'lucide-react';

const STATUS_OPTIONS = [
  'New',
  'Analyzing',
  'Eligible',
  'Not Eligible',
  'Preparing',
  'Ready for Submission',
  'Submitted',
  'Needs Manual Submission',
  'Skipped',
  'Failed',
  'Interview',
  'Rejected',
  'Offer Received',
];

export function ApplicationTrackerPage() {
  const [applications, setApplications] = useState([]);
  const [filterStatus, setFilterStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/applications', {
        params: filterStatus ? { status: filterStatus } : {},
      });
      setApplications(data.applications || []);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [filterStatus]);

  const handleStatusChange = async (appId, status) => {
    setError('');
    setMsg('');
    try {
      await api.put(`/applications/${appId}/status`, { status });
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  const handleApproveSubmit = async (appId) => {
    setBusyId(appId);
    setError('');
    setMsg('');
    try {
      const { data } = await api.post(`/applications/${appId}/approve-submit`);
      setMsg(data.message || 'Application approved and submitted.');
      await load();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Application Tracker</h1>
          <p className="text-sm text-[#E2E8E5]">
            Track automated submissions, browser sessions, skipped/failed reasons, manual-submission fallbacks, and interview stages.
          </p>
        </div>
        <select
          aria-label="Filter applications by status"
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-xl border border-white/25 bg-black/35 px-3.5 py-2 text-sm text-white"
        >
          <option value="" className="text-slate-900">All Statuses</option>
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st} className="text-slate-900">{st}</option>
          ))}
        </select>
      </div>

      {msg && (
        <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/35 p-3 text-sm text-emerald-100">
          {msg}
        </div>
      )}
      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      <div className="glass-card rounded-3xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-white">Loading application history...</div>
        ) : applications.length === 0 ? (
          <div className="p-6 text-sm text-[#E2E8E5]">
            No applications recorded yet. Run the Autonomous Agent or Demo Workflow to prepare and submit applications.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-white">
              <thead className="border-b border-white/20 bg-black/35">
                <tr>
                  <th className="px-4 py-3 font-semibold">Company &amp; Role</th>
                  <th className="px-4 py-3 font-semibold">Match</th>
                  <th className="px-4 py-3 font-semibold">Method &amp; Mode</th>
                  <th className="px-4 py-3 font-semibold">Confirmation / Reason</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/15">
                {applications.map((app) => (
                  <tr key={app._id} className="hover:bg-white/10">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-sm text-white">{app.jobId?.title || 'Unknown Role'}</div>
                      <div className="text-[#E2E8E5]">
                        {app.jobId?.company} • {app.jobId?.sourceName}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-bold text-[#8ef0d6]">
                      {app.jobMatchId?.overallScore ?? '-'}%
                    </td>
                    <td className="px-4 py-3 space-y-1 text-white">
                      <div>{app.submissionMethod}</div>
                      {app.submissionMode && app.submissionMode !== 'NONE' && (
                        <StatusBadge status={app.submissionMode} size="xs" />
                      )}
                    </td>
                    <td className="px-4 py-3 max-w-xs">
                      {app.submissionConfirmation?.confirmationId ? (
                        <div>
                          <div className="font-mono text-white">{app.submissionConfirmation.confirmationId}</div>
                          <div className="text-[10px] text-[#E2E8E5]">
                            {app.appliedAt ? new Date(app.appliedAt).toLocaleString() : ''}
                          </div>
                        </div>
                      ) : app.skipReason ? (
                        <span className="text-[#E2E8E5]">{app.skipReason}</span>
                      ) : app.failureReason ? (
                        <span className="text-rose-200">{app.failureReason}</span>
                      ) : (
                        <span className="text-[#E2E8E5]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <select
                        aria-label={`Application status for ${app.jobId?.title || 'role'}`}
                        value={app.status}
                        onChange={(e) => handleStatusChange(app._id, e.target.value)}
                        className="rounded-lg border border-white/25 bg-black/35 px-2 py-1 text-xs text-white"
                      >
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st} className="text-slate-900">{st}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {app.status === 'Ready for Submission' && (
                          <button
                            type="button"
                            disabled={busyId === app._id}
                            onClick={() => handleApproveSubmit(app._id)}
                            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 font-semibold text-white"
                          >
                            {busyId === app._id ? 'Submitting...' : 'Approve & Submit'}
                          </button>
                        )}
                        <Link
                          to={`/applications/prepare/${app.jobId?._id}`}
                          className="rounded-lg border border-white/25 bg-black/35 hover:bg-black/45 px-2.5 py-1 font-medium text-white"
                        >
                          Packet
                        </Link>
                        {app.jobId?.originalUrl && (
                          <a
                            href={safeExternalHref(app.jobId.originalUrl)}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1 text-[#8ef0d6]"
                            aria-label="Original Job URL"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </a>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
