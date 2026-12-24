import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import http from 'http';
import request from 'supertest';
import app from '../../server/app.js';
import { AgentTask } from '../../server/models/AgentTask.js';
import { Job } from '../../server/models/Job.js';
import { JobSource } from '../../server/models/JobSource.js';
import { Notification } from '../../server/models/Notification.js';
import { runJobFinderAgent } from '../../server/services/agent/jobFinderAgent.js';
import {
  fetchArbeitnowJobs,
  fetchCompanyBoardJobs,
  fetchRemotiveJobs,
} from '../../server/services/job-sources/publicJobBoardsAdapter.js';
import { runWorkerTick } from '../../worker/index.js';
import { connectTestDb, clearTestDb, teardownTestDb } from '../helpers/testDb.js';

describe('Job Finder Agent & Public Job Board Adapters', () => {
  let mockServer;
  let baseUrl = '';

  beforeAll(async () => {
    await connectTestDb('job_finder_agent');
    const nowIso = new Date().toISOString();
    const oldIso = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();

    mockServer = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');

      if (u.pathname === '/remotive') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jobs: [
              {
                id: 'rem-101',
                title: 'Junior Java Developer',
                company_name: 'Orbit Remote Tech',
                candidate_required_location: 'Remote',
                description: '<p>Build REST APIs with Java, Spring Boot, and SQL (0-2 years).</p>',
                tags: ['Java', 'Spring Boot', 'SQL'],
                salary: '$65k - $85k',
                job_type: 'full_time',
                url: `${baseUrl}/job/rem-101`,
                publication_date: nowIso,
              },
              {
                id: 'rem-old',
                title: 'Junior Java Developer Legacy',
                company_name: 'Old Corp',
                candidate_required_location: 'Remote',
                description: '<p>Posted 10 days ago</p>',
                tags: ['Java'],
                url: `${baseUrl}/job/rem-old`,
                publication_date: oldIso,
              },
              {
                id: 'rem-noise',
                title: 'Remote Office Assistant',
                company_name: 'Noise Corp',
                candidate_required_location: 'Worldwide',
                description: '<p>Assist executives with software spreadsheets and scheduling.</p>',
                tags: ['Operations', 'Admin'],
                url: `${baseUrl}/job/rem-noise`,
                publication_date: nowIso,
              },
            ],
          })
        );
        return;
      }

      if (u.pathname === '/arbeitnow') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              {
                slug: 'arb-201',
                title: 'Junior Java Backend Engineer',
                company_name: 'EuroCloud GmbH',
                location: 'Remote',
                remote: true,
                description: '<p>Java, Spring Boot, REST APIs, PostgreSQL.</p>',
                tags: ['Java', 'Spring Boot'],
                url: `${baseUrl}/job/arb-201`,
                created_at: Math.floor(Date.now() / 1000),
              },
              {
                slug: 'arb-noise',
                title: 'Senior Account Executive, Growth',
                company_name: 'SalesNoise GmbH',
                location: 'Remote',
                remote: true,
                description: '<p>Sell enterprise Java software solutions to Fortune 500.</p>',
                tags: ['Sales', 'Enterprise'],
                url: `${baseUrl}/job/arb-noise`,
                created_at: Math.floor(Date.now() / 1000),
              },
            ],
          })
        );
        return;
      }

      if (u.pathname === '/greenhouse') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jobs: [
              {
                id: 9001,
                title: 'Full Stack Java & React Developer',
                company: { name: 'GreenStack Inc' },
                location: { name: 'Hyderabad' },
                content: '<p>Java, React, Node.js, MongoDB fresher friendly.</p>',
                absolute_url: `${baseUrl}/job/gh-9001`,
                updated_at: nowIso,
              },
            ],
          })
        );
        return;
      }

      if (u.pathname === '/lever') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify([
            {
              id: 'lev-55',
              text: 'Junior Software Engineer',
              categories: { team: 'LeverMock', location: 'Remote', commitment: 'Full-time' },
              workplaceType: 'remote',
              descriptionPlain: 'Java, SQL, REST APIs engineer.',
              applyUrl: `${baseUrl}/job/lev-55`,
              createdAt: Date.now(),
            },
          ])
        );
        return;
      }

      if (u.pathname === '/linkedin-search') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html><body>
            <div class="base-search-card" data-job-id="li-pub-1" data-job-title="Junior Java Developer" data-job-company="PublicBoard Co" data-job-location="Hyderabad" data-skills="Java,Spring Boot,SQL">
              <a href="/job/li-pub-1">Junior Java Developer</a>
            </div>
          </body></html>
        `);
        return;
      }

      if (u.pathname === '/broken-feed') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Upstream unavailable' }));
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${mockServer.address().port}`;
  });

  beforeEach(async () => {
    await clearTestDb();
  });

  afterAll(async () => {
    await new Promise((resolve) => mockServer.close(resolve));
    await teardownTestDb();
  });

  it('normalizes Remotive, Arbeitnow, Greenhouse, and Lever payloads and rejects SSRF URLs', async () => {
    const [rem, arb, boards] = await Promise.all([
      fetchRemotiveJobs({ queries: ['Java'], baseUrl: `${baseUrl}/remotive` }),
      fetchArbeitnowJobs({ queries: ['Java'], baseUrl: `${baseUrl}/arbeitnow` }),
      fetchCompanyBoardJobs([`${baseUrl}/greenhouse`, `lever:${baseUrl}/lever`], {
        queries: ['Developer', 'Engineer'],
      }),
    ]);

    expect(rem.length).toBe(2);
    expect(rem[0].company).toBe('Orbit Remote Tech');
    expect(rem[0].workMode).toBe('Remote');

    expect(arb.length).toBe(1);
    expect(arb[0].company).toBe('EuroCloud GmbH');

    expect(boards.length).toBe(2);
    expect(boards.map((b) => b.company)).toEqual(['GreenStack Inc', 'LeverMock']);

    await expect(
      fetchRemotiveJobs({ baseUrl: 'http://169.254.169.254/latest/meta-data' })
    ).rejects.toThrow();
  });

  it('discovers fresh jobs across channels, filters out stale roles, isolates broken channels, deduplicates, and queues only when enqueueForApply=true', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Finder Candidate',
      email: 'finder@example.com',
      password: 'Password123!',
    });
    const token = reg.body.token;
    const userId = reg.body.user._id;

    await request(app)
      .put('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({
        personalInfo: {
          fullName: 'Finder Candidate',
          email: 'finder@example.com',
          currentLocation: 'Hyderabad',
          preferredLocations: ['Hyderabad', 'Remote'],
        },
        education: { degree: 'B.Tech', branch: 'CS', scoreValue: 8.5, scoreType: 'CGPA' },
        employment: { status: 'Fresher', totalExperienceYears: 0 },
        technicalSkills: {
          languages: ['Java', 'SQL'],
          backend: ['Spring Boot'],
        },
      });

    await request(app)
      .put('/api/agent/settings')
      .set('Authorization', `Bearer ${token}`)
      .send({
        preferredJobRoles: ['Junior Java Developer', 'Full Stack Developer'],
        preferredLocations: ['Hyderabad', 'Remote'],
        postedWithinHours: 24,
        minMatchPercentage: 50,
      });

    // Broken custom API source should not stop healthy channels
    await JobSource.create({
      userId,
      name: 'Broken Feed',
      type: 'authorized_api',
      status: 'Connected',
      enabled: true,
      config: { apiEndpoint: `${baseUrl}/broken-feed` },
    });

    const first = await runJobFinderAgent({
      userId,
      channels: ['remotive', 'arbeitnow', 'company_boards', 'linkedin_public', 'rss_and_apis'],
      companyBoards: [`${baseUrl}/greenhouse`],
      postedWithinHours: 24,
      enqueueForApply: false,
      overrides: {
        remotiveBaseUrl: `${baseUrl}/remotive`,
        arbeitnowBaseUrl: `${baseUrl}/arbeitnow`,
        linkedinTargets: [`${baseUrl}/linkedin-search`],
      },
    });

    expect(first.outcome).toBe('COMPLETED');
    // Old 10-day-old job from /remotive must be filtered out by 24h freshness
    expect(first.newlyImportedCount).toBe(4);
    expect(first.eligibleCount).toBeGreaterThanOrEqual(3);
    expect(first.queuedForApplyCount).toBe(0);

    const brokenStat = first.channelStats.find((c) => c.channel === 'source:Broken Feed');
    expect(brokenStat?.status).toBe('error');
    const remStat = first.channelStats.find((c) => c.channel === 'remotive');
    expect(remStat?.status).toBe('ok');

    const storedJobs = await Job.find({ userId });
    expect(storedJobs.length).toBe(4);
    expect(storedJobs.some((j) => j.title.includes('Legacy'))).toBe(false);

    const notifs = await Notification.find({ userId, type: 'NEW_JOB_DETECTED' });
    expect(notifs.length).toBeGreaterThanOrEqual(3);

    // Repeat run deduplicates cleanly without creating duplicate jobs or notifications
    await request(app)
      .post('/api/agent/enable')
      .set('Authorization', `Bearer ${token}`)
      .send({ consentGranted: true });

    const second = await runJobFinderAgent({
      userId,
      channels: ['remotive', 'arbeitnow'],
      enqueueForApply: true,
      overrides: {
        remotiveBaseUrl: `${baseUrl}/remotive`,
        arbeitnowBaseUrl: `${baseUrl}/arbeitnow`,
      },
    });
    expect(second.newlyImportedCount).toBe(0);
    expect(second.duplicateCount).toBe(2);
    expect(second.queuedForApplyCount).toBe(2);
  });

  it('queues DISCOVER_JOBS task via POST /api/agent/find-jobs and runs cleanly in worker', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Finder Queue User',
      email: 'finder.queue@example.com',
      password: 'Password123!',
    });
    const token = reg.body.token;
    const userId = reg.body.user._id;

    const apiRes = await request(app)
      .post('/api/agent/find-jobs')
      .set('Authorization', `Bearer ${token}`)
      .send({
        role: 'Java Developer',
        location: 'Hyderabad',
        postedWithinHours: 24,
        channels: ['rss_and_apis'],
        enqueueOnly: true,
      });
    expect(apiRes.status).toBe(202);
    expect(apiRes.body.queued).toBe(true);
    expect(apiRes.body.task.type).toBe('DISCOVER_JOBS');

    const tick = await runWorkerTick();
    expect(tick.status).toBe('Completed');
    expect(tick.result.outcome).toBe('COMPLETED');

    const taskDoc = await AgentTask.findById(apiRes.body.task._id);
    expect(taskDoc.status).toBe('Completed');
    expect(String(taskDoc.userId)).toBe(String(userId));
  });

  it('enforces JobSource filterKeywords and maxItems inside jobFinderAgent', async () => {
    const reg = await request(app).post('/api/auth/register').send({
      name: 'Filter Keyword User',
      email: 'filter.kw@example.com',
      password: 'Password123!',
    });
    const userId = reg.body.user._id;

    await JobSource.create({
      userId,
      name: 'Arbeitnow Filtered Test',
      type: 'authorized_api',
      status: 'Connected',
      enabled: true,
      config: {
        apiEndpoint: `${baseUrl}/arbeitnow`,
        filterKeywords: ['backend', 'engineer'],
        maxItems: 1,
      },
    });

    const result = await runJobFinderAgent({
      userId,
      channels: ['rss_and_apis'],
      postedWithinHours: 24,
      enqueueForApply: false,
    });

    expect(result.outcome).toBe('COMPLETED');
    expect(result.newlyImportedCount).toBe(1);
    const saved = await Job.find({ userId });
    expect(saved).toHaveLength(1);
    expect(saved[0].title).toBe('Junior Java Backend Engineer');
  });
});
