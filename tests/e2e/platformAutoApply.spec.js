import { test, expect } from '@playwright/test';
import http from 'http';

test.describe('LinkedIn & Naukri Browser Auto-Apply E2E (Dummy Profile)', () => {
  test('onboards dummy profile, uploads resume, connects mock LinkedIn session, runs Search & Auto-Apply, and shows application on Dashboard', async ({
    page,
  }) => {
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    let portalBaseUrl = '';
    let submittedForms = 0;

    const mockLinkedInServer = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/jobs') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html>
            <head><title>Mock LinkedIn Jobs</title></head>
            <body>
              <div data-logged-in="true">Logged In</div>
              <div class="job-card-container"
                data-job-card="true"
                data-job-id="e2e-li-101"
                data-job-title="Junior Java Developer"
                data-job-company="Skyline Cloud Corp"
                data-job-location="Hyderabad"
                data-salary-min="500000"
                data-salary-max="750000"
                data-experience-min="0"
                data-experience-max="2"
                data-skills="Java,Spring Boot,SQL"
                data-work-mode="Hybrid"
                data-apply-url="${portalBaseUrl}/jobs/e2e-li-101">
                <h2 data-job-title>Junior Java Developer</h2>
                <div data-job-company>Skyline Cloud Corp</div>
                <div data-job-location>Hyderabad</div>
                <p data-job-description>Hiring Junior Java Developer skilled in Java, Spring Boot, SQL (0-2 years).</p>
                <a href="/jobs/e2e-li-101">Easy Apply</a>
              </div>
              <div class="job-card-container"
                data-job-card="true"
                data-job-id="e2e-li-102"
                data-job-title="Senior Staff Go Engineer"
                data-job-company="MegaScale Labs"
                data-job-location="Bengaluru"
                data-salary-min="2500000"
                data-salary-max="3500000"
                data-experience-min="7"
                data-experience-max="10"
                data-skills="Go,Kafka,Kubernetes"
                data-work-mode="Work From Office"
                data-apply-url="${portalBaseUrl}/jobs/e2e-li-102">
                <h2 data-job-title>Senior Staff Go Engineer</h2>
                <div data-job-company>MegaScale Labs</div>
                <div data-job-location>Bengaluru</div>
                <p data-job-description>Requires 7+ years Go and Kubernetes.</p>
                <a href="/jobs/e2e-li-102">Easy Apply</a>
              </div>
            </body>
          </html>
        `);
        return;
      }

      if (u.pathname === '/jobs/e2e-li-101') {
        if (req.method === 'POST') {
          submittedForms++;
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <!DOCTYPE html>
            <html><body>
              <div data-application-confirmed="true" data-confirmation-id="E2E-LI-CONF-1">
                Application Submitted Successfully
              </div>
            </body></html>
          `);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html><body>
            <form method="POST" action="/jobs/e2e-li-101">
              <input name="fullName" />
              <input name="email" type="email" />
              <input name="phone" type="tel" />
              <textarea name="coverLetter"></textarea>
              <button type="submit" data-submit-application="true">Submit Application</button>
            </form>
          </body></html>
        `);
        return;
      }

      if (u.pathname === '/career/e2e-apply') {
        if (req.method === 'POST') {
          submittedForms++;
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`
            <!DOCTYPE html>
            <html><body>
              <div data-application-confirmed="true" data-confirmation-id="E2E-EXT-CONF-${submittedForms}">
                Application Submitted Successfully
              </div>
            </body></html>
          `);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(`
          <!DOCTYPE html>
          <html><body>
            <form method="POST" action="/career/e2e-apply">
              <input name="fullName" />
              <input name="email" type="email" />
              <input name="phone" type="tel" />
              <label for="expected_ctc">Expected Annual CTC</label>
              <input id="expected_ctc" name="expected_ctc" required />
              <textarea name="coverLetter"></textarea>
              <button type="submit" data-submit-application="true">Submit Application</button>
            </form>
          </body></html>
        `);
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    await new Promise((resolve) => mockLinkedInServer.listen(0, '127.0.0.1', resolve));
    const port = mockLinkedInServer.address().port;
    portalBaseUrl = `http://127.0.0.1:${port}`;

    const uniqueEmail = `dummy.autoapply.${Date.now()}@example.com`;

    try {
      // 1. Register dummy profile & complete onboarding with keywords, salary, daily limit
      await page.goto('/register');
      await page.getByPlaceholder('Aarav Sharma').fill('Dummy AutoApply User');
      await page.getByPlaceholder('you@example.com').fill(uniqueEmail);
      await page.getByPlaceholder('At least 6 characters').fill('Password123!');
      await page.getByRole('button', { name: 'Create Account' }).click();

      await page.waitForURL('**/onboarding');
      await page.getByPlaceholder('+91-90000-00000').fill('+91-91234-56789');
      await page.getByRole('button', { name: 'Next' }).click();
      await expect(page.getByPlaceholder('Java, Spring Boot, React')).toBeVisible();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Complete Setup' }).click();
      await page.waitForURL('**/dashboard');

      // Empty PieChart state should render cleanly when 0 applications exist
      await expect(page.getByTestId('dashboard-pie-empty')).toBeVisible({ timeout: 15000 });

      // 2. Upload dummy resume
      await page.getByRole('link', { name: 'Resume Manager' }).click();
      await page.waitForURL('**/resumes');
      await expect(page.getByRole('heading', { name: 'Resume Manager' })).toBeVisible({
        timeout: 15000,
      });
      await page.locator('input[type="file"]').setInputFiles({
        name: 'dummy_resume.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from(
          'Dummy AutoApply User\nB.Tech Computer Science\nSkills: Java, Spring Boot, SQL, React, Python\nProjects: JobPilot E2E Portal'
        ),
      });
      await page.getByRole('button', { name: /Upload & Parse Resume/i }).click();
      await expect(page.getByText(/Resume uploaded, parsed, and analyzed successfully/i)).toBeVisible({
        timeout: 15000,
      });

      // 3. Verify Demo Center non-demo protection banner is shown for real users
      await page.getByRole('link', { name: 'Demo Center' }).click();
      await page.waitForURL('**/demo');
      await expect(page.getByTestId('non-demo-guard-banner')).toBeVisible();

      // 4. Connect LinkedIn session with ToS acknowledgement against mock portal
      await page.getByRole('link', { name: 'Integrations' }).click();
      await page.waitForURL('**/integrations');
      await expect(page.getByTestId('tos-automation-notice')).toBeVisible();
      await page.getByTestId('tos-automation-checkbox').check();

      await page.getByTestId('import-session-btn-linkedin').click();
      await page.getByPlaceholder(/Account Label/i).fill('Dummy LinkedIn Account');
      await page.getByPlaceholder(/Custom Portal Base URL/i).fill(portalBaseUrl);
      await page
        .getByPlaceholder(/\{"cookies":/i)
        .fill(
          JSON.stringify({
            cookies: [{ name: 'li_at', value: 'dummy-e2e-cookie', domain: '127.0.0.1', path: '/' }],
            origins: [],
          })
        );
      await page.getByRole('button', { name: /Encrypt & Connect Session/i }).click();
      await expect(
        page.getByTestId('platform-card-linkedin').getByText('Connected', { exact: true })
      ).toBeVisible({
        timeout: 15000,
      });

      // 5. Run Search & Auto-Apply (LinkedIn) from Dashboard
      await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
      await page.waitForURL('**/dashboard');
      await page.getByTestId('dashboard-platform-autoapply-btn').click();

      await expect(page.getByTestId('dashboard-recent-applications')).toContainText(
        'Skyline Cloud Corp',
        { timeout: 30000 }
      );
      await expect(page.getByTestId('dashboard-recent-applications')).toContainText('Submitted');
      await expect(page.getByTestId('dashboard-recent-applications')).toContainText('E2E-LI-CONF-1');
      await expect(page.getByTestId('dashboard-recent-applications')).toContainText('Skipped');
      expect(submittedForms).toBe(1);

      // 6. Verify Application Tracker shows both Submitted and Skipped entries
      await page.getByRole('link', { name: 'Application Tracker' }).click();
      await page.waitForURL('**/applications');
      await expect(page.getByText('Skyline Cloud Corp').first()).toBeVisible({ timeout: 15000 });
      await expect(page.getByText('BROWSER_AUTOMATION_CONFIRMED').first()).toBeVisible();
      await expect(page.getByText('MegaScale Labs').first()).toBeVisible();

      // 6b. Import an external career form job with an unknown required question and test Auto-Apply via Agent from Application Prep
      await page.getByRole('link', { name: 'Job Discovery' }).click();
      await page.waitForURL('**/jobs');
      await page.getByRole('button', { name: /Manual \/ LinkedIn Import/i }).click();
      await page.getByPlaceholder(/Job Title/i).fill('Platform Backend Developer');
      await page.getByPlaceholder(/Company Name/i).fill('Horizon Career Portal');
      await page
        .getByPlaceholder(/Original Job \/ LinkedIn URL/i)
        .fill(`${portalBaseUrl}/career/e2e-apply`);
      await page
        .getByPlaceholder(/Paste full job description/i)
        .fill('Java, Spring Boot, SQL backend engineer.');
      await page.getByRole('button', { name: 'Import & Analyze' }).click();
      await expect(page.getByText('Horizon Career Portal').first()).toBeVisible({ timeout: 15000 });

      // Verify Job Finder Agent panel & live search trigger inside Job Discovery
      await expect(page.getByTestId('job-finder-panel')).toBeVisible();
      // Uncheck external internet APIs so E2E relies only on local mock LinkedIn + saved sources
      const finderPanel = page.getByTestId('job-finder-panel');
      await finderPanel.getByLabel('Remotive API').uncheck();
      await finderPanel.getByLabel('Arbeitnow API').uncheck();
      await page.getByTestId('finder-role-input').fill('Junior Java Developer');
      await page.getByTestId('finder-location-input').fill('Hyderabad');
      await page.getByTestId('run-job-finder-btn').click();
      await expect(page.getByTestId('job-finder-channel-stats')).toContainText('linkedin_public', {
        timeout: 25000,
      });

      const prepLink = await page.evaluate(async () => {
        const res = await fetch('/api/jobs', {
          headers: { Authorization: `Bearer ${localStorage.getItem('jobpilot_token')}` },
        });
        const data = await res.json();
        const found = (data.jobs || []).find((j) => j.company === 'Horizon Career Portal');
        return found ? `/applications/prepare/${found._id}` : null;
      });
      expect(prepLink).toBeTruthy();
      await page.goto(prepLink);
      await page.getByRole('button', { name: /Prepare Application Packet/i }).click();
      await expect(page.getByTestId('auto-apply-job-btn')).toBeVisible({ timeout: 15000 });

      // First run captures unknown screening question "Expected Annual CTC"
      await page.getByTestId('auto-apply-job-btn').click();
      await expect(page.getByTestId('prep-error-msg')).toContainText('Expected Annual CTC', {
        timeout: 45000,
      });

      // Fill captured question in UI and click Save Answers & Retry Auto-Apply -> Submitted!
      await expect(page.getByTestId('auto-apply-job-btn')).toContainText(
        'Save Answers & Retry Auto-Apply'
      );
      await page.getByPlaceholder('Enter verified answer...').last().fill('8 LPA');
      await page.getByTestId('auto-apply-job-btn').click();
      await expect(page.getByTestId('prep-status-msg')).toContainText('submitted', {
        timeout: 45000,
      });
      expect(submittedForms).toBe(2);

      // 7. Clean up dummy account
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      await page.getByRole('button', { name: /Delete Account & All Data/i }).click();
      await page.getByRole('button', { name: 'Delete Everything' }).click();
      await page.waitForURL('**/');

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      mockLinkedInServer.closeAllConnections?.();
      await new Promise((resolve) => mockLinkedInServer.close(resolve));
    }
  });
});
