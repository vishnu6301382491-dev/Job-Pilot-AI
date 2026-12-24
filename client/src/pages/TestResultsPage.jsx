import { useEffect, useState } from 'react';
import { api, getApiErrorMessage } from '../services/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { FlaskConical, Play } from 'lucide-react';

export function TestResultsPage() {
  const [results, setResults] = useState(null);
  const [runningSuite, setRunningSuite] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get('/tests/results');
        if (data.hasRun) setResults(data.results);
      } catch (err) {
        setError(getApiErrorMessage(err));
      }
    })();
  }, []);

  const runSuite = async (suite) => {
    setRunningSuite(suite);
    setError('');
    try {
      const { data } = await api.post('/tests/run', { suite }, { timeout: 120000 });
      setResults(data.results);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to execute test suite'));
    } finally {
      setRunningSuite('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="glass-card rounded-3xl p-6 space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2 text-white">
            <FlaskConical className="h-6 w-6 text-[#8ef0d6]" /> Automated Test Suite Runner
          </h1>
          <p className="text-sm text-[#E2E8E5]">
            Executes the real Vitest + Supertest suite on the backend and reports genuine pass/fail timings and error diagnostics.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {[
            { key: 'all', label: 'Run All Tests' },
            { key: 'matching', label: 'Run Job Matching Tests' },
            { key: 'agent', label: 'Run Agent Tests' },
            { key: 'application', label: 'Run Application Tests' },
            { key: 'finder', label: 'Run Job Finder Tests' },
            { key: 'autoapply', label: 'Run Auto-Apply Tests' },
            { key: 'email', label: 'Run Email Alert Tests' },
            { key: 'integration', label: 'Run Integration Tests' },
          ].map((btn) => (
            <button
              key={btn.key}
              type="button"
              disabled={Boolean(runningSuite)}
              onClick={() => runSuite(btn.key)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white"
            >
              <Play className="h-3.5 w-3.5" />
              {runningSuite === btn.key ? 'Executing...' : btn.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-400/35 p-3 text-sm text-rose-100">
          {error}
        </div>
      )}

      {results && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-[#E2E8E5]">Total Tests</div>
              <div className="text-2xl font-bold text-white">{results.numTotalTests}</div>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-[#E2E8E5]">Passed</div>
              <div className="text-2xl font-bold text-[#8ef0d6]">{results.numPassedTests}</div>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-[#E2E8E5]">Failed</div>
              <div className="text-2xl font-bold text-rose-200">{results.numFailedTests}</div>
            </div>
            <div className="glass-card rounded-2xl p-4">
              <div className="text-xs text-[#E2E8E5]">Execution Time</div>
              <div className="text-2xl font-bold text-white">{results.durationMs} ms</div>
            </div>
          </div>

          {results.rawError && (
            <pre className="glass-card rounded-2xl p-4 text-xs text-rose-200 whitespace-pre-wrap">
              {results.rawError}
            </pre>
          )}

          <div className="glass-card rounded-3xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-white">
                <thead className="border-b border-white/20 bg-black/35">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Test Name</th>
                    <th className="px-4 py-3 font-semibold">Description / Suite</th>
                    <th className="px-4 py-3 font-semibold">Result</th>
                    <th className="px-4 py-3 font-semibold">Time</th>
                    <th className="px-4 py-3 font-semibold">Error Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/15">
                  {results.tests.map((t, idx) => (
                    <tr key={idx}>
                      <td className="px-4 py-3 font-medium text-white">{t.name}</td>
                      <td className="px-4 py-3 text-[#E2E8E5]">
                        {t.suite} {t.description ? `• ${t.description}` : ''}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={t.status} size="xs" />
                      </td>
                      <td className="px-4 py-3 text-white">{t.durationMs} ms</td>
                      <td className="px-4 py-3 text-rose-200 max-w-xs truncate">
                        {t.errorDetails || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
