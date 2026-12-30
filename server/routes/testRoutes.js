import express from 'express';
import { spawn } from 'child_process';
import path from 'path';
import { requireAuth } from '../middleware/auth.js';
import { env } from '../config/env.js';

const router = express.Router();

let lastTestRun = null;
let activeTestRunPromise = null;

const SUITE_MAP = {
  all: ['tests/unit', 'tests/integration'],
  matching: ['tests/unit/matchingEngine.test.js'],
  agent: ['tests/integration/agent.test.js'],
  application: ['tests/unit/applicationPrep.test.js', 'tests/integration/demoWorkflow.test.js'],
  finder: ['tests/integration/jobFinderAgent.test.js'],
  autoapply: ['tests/integration/platformAutoApply.test.js'],
  email: ['tests/integration/emailNotifications.test.js'],
  integration: ['tests/integration'],
};

function runVitestSuite(suiteKey = 'all') {
  return new Promise((resolve) => {
    const targets = SUITE_MAP[suiteKey] || SUITE_MAP.all;
    const vitestBin = path.join(env.ROOT_DIR, 'node_modules', 'vitest', 'vitest.mjs');
    const startedAt = Date.now();

    const childEnv = { ...process.env, NODE_ENV: 'test' };
    delete childEnv.WATCH_REPORT_DEPENDENCIES;
    delete childEnv.NODE_CHANNEL_FD;
    delete childEnv.NODE_CHANNEL_SERIALIZATION_MODE;

    const child = spawn(
      process.execPath,
      [vitestBin, 'run', '--reporter=json', ...targets],
      {
        cwd: env.ROOT_DIR,
        env: childEnv,
      }
    );

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString();
    });

    child.on('close', (code) => {
      const durationMs = Date.now() - startedAt;
      let parsed = null;

      try {
        const jsonStart = stdout.indexOf('{');
        const jsonEnd = stdout.lastIndexOf('}');
        if (jsonStart !== -1 && jsonEnd !== -1) {
          parsed = JSON.parse(stdout.slice(jsonStart, jsonEnd + 1));
        }
      } catch {
        parsed = null;
      }

      const tests = [];
      if (parsed && Array.isArray(parsed.testResults)) {
        for (const fileResult of parsed.testResults) {
          const relFile = path.relative(env.ROOT_DIR, fileResult.name || '');
          for (const assertion of fileResult.assertionResults || []) {
            tests.push({
              name: assertion.title || assertion.fullName,
              suite: relFile,
              description: (assertion.ancestorTitles || []).join(' > '),
              status: assertion.status === 'passed' ? 'Passed' : 'Failed',
              durationMs: Math.round(assertion.duration || 0),
              errorDetails: (assertion.failureMessages || []).join('\n'),
            });
          }
        }
      }

      const summary = {
        suite: suiteKey,
        ranAt: new Date().toISOString(),
        durationMs,
        exitCode: code,
        numTotalTests: parsed?.numTotalTests ?? tests.length,
        numPassedTests:
          parsed?.numPassedTests ?? tests.filter((t) => t.status === 'Passed').length,
        numFailedTests:
          parsed?.numFailedTests ?? tests.filter((t) => t.status === 'Failed').length,
        success: code === 0,
        tests,
        rawError: code !== 0 && tests.length === 0 ? stderr || stdout : '',
      };

      lastTestRun = summary;
      resolve(summary);
    });
  });
}

router.get('/results', requireAuth, (_req, res) => {
  res.json({
    hasRun: Boolean(lastTestRun),
    results: lastTestRun,
  });
});

router.post('/run', requireAuth, async (req, res) => {
  if (env.NODE_ENV === 'production') {
    return res.status(403).json({
      error: 'Running server test suites via HTTP is disabled in production.',
    });
  }
  if (activeTestRunPromise) {
    return res.status(409).json({
      error: 'A test suite run is already in progress. Please wait for it to finish.',
    });
  }
  const suite = String(req.body?.suite || 'all');
  if (!Object.prototype.hasOwnProperty.call(SUITE_MAP, suite)) {
    return res.status(400).json({ error: `Unknown test suite: ${suite}` });
  }
  activeTestRunPromise = runVitestSuite(suite);
  try {
    const results = await activeTestRunPromise;
    res.json({ results });
  } finally {
    activeTestRunPromise = null;
  }
});

export default router;
