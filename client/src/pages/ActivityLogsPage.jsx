import { useEffect, useState } from 'react';
import { api, getApiErrorMessage } from '../services/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { Activity, RefreshCw } from 'lucide-react';

export function ActivityLogsPage() {
  const [activities, setActivities] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [actRes, taskRes] = await Promise.all([
        api.get('/agent/activity?limit=100'),
        api.get('/agent/tasks'),
      ]);
      setActivities(actRes.data.activities || []);
      setTasks(taskRes.data.tasks || []);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-white">
            <Activity className="h-6 w-6 text-[#8ef0d6]" /> Agent & Worker Activity Logs
          </h1>
          <p className="text-sm text-[#E2E8E5]">
            Auditable timeline of job detection, AI analysis, eligibility decisions, resume tailoring, and submissions.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-black/35 hover:bg-black/45 px-4 py-2 text-sm font-medium text-white"
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {loading ? (
        <div className="glass-card rounded-3xl p-6 text-sm text-white">Loading audit logs...</div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 glass-card rounded-3xl p-6 space-y-3">
            <h2 className="font-semibold text-white">Agent Audit Trail</h2>
            {activities.length === 0 ? (
              <p className="text-sm text-[#E2E8E5]">No logs recorded yet.</p>
            ) : (
              <div className="space-y-2.5">
                {activities.map((a) => (
                  <div key={a._id} className="rounded-2xl border border-white/20 bg-black/25 p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={a.stage} size="xs" />
                        {a.jobId && (
                          <span className="font-semibold text-white">
                            {a.jobId.title} — {a.jobId.company}
                          </span>
                        )}
                      </div>
                      <span className="text-[#E2E8E5]">{new Date(a.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-1.5 text-white">{a.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-card rounded-3xl p-6 space-y-3">
            <h2 className="font-semibold text-white">Queue Task History</h2>
            {tasks.length === 0 ? (
              <p className="text-sm text-[#E2E8E5]">No background queue tasks yet.</p>
            ) : (
              <div className="space-y-2">
                {tasks.map((t) => (
                  <div key={t._id} className="rounded-2xl border border-white/20 bg-black/25 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">{t.type}</span>
                      <StatusBadge status={t.status} size="xs" />
                    </div>
                    <div className="text-[#E2E8E5]">
                      Attempts: {t.attempts}/{t.maxAttempts}
                    </div>
                    {t.lastError && <div className="text-rose-200">{t.lastError}</div>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
