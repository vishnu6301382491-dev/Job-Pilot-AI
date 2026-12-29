import { test, expect } from '@playwright/test';
import http from 'http';

test.describe('JobPilot AI End-to-End Browser Verification', () => {
  test('Auth & Onboarding Flows (/register, /onboarding, /forgot-password, /login)', async ({
    page,
  }) => {
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const uniqueEmail = `e2e.candidate.${Date.now()}@example.com`;

    // 1. Register a new user -> redirects to /onboarding
    await page.goto('/register');
    await expect(
      page.getByRole('heading', { name: 'Create Candidate Account' })
    ).toBeVisible();
    await expect(page.locator('#register-name')).toHaveAttribute('autocomplete', 'name');
    await expect(page.locator('#register-email')).toHaveAttribute('autocomplete', 'email');
    await expect(page.locator('#register-password')).toHaveAttribute('autocomplete', 'new-password');
    await expect(page.locator('label[for="register-email"]')).toBeVisible();
    await page.getByPlaceholder('Aarav Sharma').fill('E2E Candidate');
    await page.getByPlaceholder('you@example.com').fill(uniqueEmail);
    await page.getByPlaceholder('At least 6 characters').fill('InitialPass123!');
    await page.getByRole('button', { name: 'Create Account' }).click();

    // 2. Complete 3-step Onboarding -> redirects to /dashboard
    await page.waitForURL('**/onboarding');
    await expect(page.getByRole('heading', { name: 'Candidate Onboarding' })).toBeVisible();
    await expect(page.getByText('Step 1 of 3')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Step 2 of 3')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Step 3 of 3')).toBeVisible();
    await page.getByRole('button', { name: 'Complete Setup' }).click();

    await page.waitForURL('**/dashboard');
    await expect(
      page.getByRole('heading', { name: /Autonomous Command Dashboard/i })
    ).toBeVisible({ timeout: 15000 });

    // 3. Sign out -> /login -> /forgot-password -> reset password -> /login
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await page.waitForURL('**/login');
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
    await expect(page.locator('#login-email')).toHaveAttribute('autocomplete', 'email');
    await expect(page.locator('#login-password')).toHaveAttribute('autocomplete', 'current-password');
    await expect(page.locator('label[for="login-email"]')).toBeVisible();
    await expect(page.locator('label[for="login-password"]')).toBeVisible();

    await page.getByRole('link', { name: 'Forgot Password?' }).click();
    await page.waitForURL('**/forgot-password');
    await expect(page.getByRole('heading', { name: 'Reset Password' })).toBeVisible();
    await expect(page.locator('#forgot-email')).toHaveAttribute('autocomplete', 'email');
    await expect(page.locator('label[for="forgot-email"]')).toBeVisible();

    await page.getByPlaceholder('you@example.com').fill(uniqueEmail);
    await page.getByRole('button', { name: 'Send Reset Instructions' }).click();
    await expect(page.getByText(/Local dev reset token prefilled/i)).toBeVisible({
      timeout: 15000,
    });
    await page.locator('input[type="password"]').fill('UpdatedPass123!');
    await page.getByRole('button', { name: 'Reset Password' }).click();
    await expect(page.getByText(/Password reset successful/i)).toBeVisible({ timeout: 15000 });
    await page.getByRole('link', { name: 'Return to Login' }).click();
    await page.waitForURL('**/login');

    // 4. Login with new password -> /dashboard -> clean up temporary test user
    await page.getByPlaceholder('you@example.com').fill(uniqueEmail);
    await page.getByPlaceholder('••••••••').fill('UpdatedPass123!');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await page.waitForURL('**/dashboard');
    await expect(
      page.getByRole('heading', { name: /Autonomous Command Dashboard/i })
    ).toBeVisible({ timeout: 15000 });

    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /Delete Account & All Data/i }).click();
    await page.getByRole('button', { name: 'Delete Everything' }).click();
    await page.waitForURL('**/');

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('Full UI & Backend Demo Workflow + Detail Routes + Navigation + Emergency Stop + Live Test Runner', async ({
    page,
  }) => {
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Apply smarter with AI' })
    ).toBeVisible();

    await page.getByRole('button', { name: /Try Live Demo/i }).click();
    await page.waitForURL('**/demo');
    await expect(page.getByRole('heading', { name: /Demo Center/i })).toBeVisible();

    // Run Full Demo Workflow
    await page.getByTestId('run-full-demo-workflow-btn').click();
    await expect(page.getByText(/Latest Demo Autonomous Workflow Result/i)).toBeVisible({
      timeout: 30000,
    });
    await expect(page.getByText(/Demo Technologies/i).first()).toBeVisible();
    await expect(page.getByText(/DEMO_SUBMISSION/i).first()).toBeVisible();

    // Navigate via SPA sidebar to Job Discovery -> /jobs/:id -> /jobs/:id/match
    await page.getByRole('link', { name: 'Job Discovery' }).click();
    const firstJobLink = page.getByRole('link', { name: /Java Developer/i }).first();
    await expect(firstJobLink).toBeVisible({ timeout: 15000 });
    await firstJobLink.click();

    await page.waitForURL(/\/jobs\/[a-f0-9]+$/);
    await expect(page.getByRole('heading', { name: /Job Description/i })).toBeVisible({
      timeout: 15000,
    });

    await page.getByRole('link', { name: /AI Match/i }).click();
    await page.waitForURL(/\/jobs\/[a-f0-9]+\/match$/);
    await expect(page.getByRole('heading', { name: /AI Match Analysis/i })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByText(/Transparent Scoring Breakdown/i)).toBeVisible();

    // Navigate to Application Preparation Engine (/applications/prepare)
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'App Preparation' }).click();
    await page.waitForURL('**/applications/prepare');
    await expect(
      page.getByRole('heading', { name: /Application Preparation Engine/i })
    ).toBeVisible({ timeout: 15000 });
    await expect(page.locator('select option').first()).toBeAttached({ timeout: 15000 });
    await page.getByRole('button', { name: /Prepare Application Packet/i }).click();
    await expect(page.getByRole('heading', { name: /Prepared Application Answers/i })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByRole('heading', { name: /Tailored Cover Letter/i })).toBeVisible();

    // Navigate to Application Tracker
    await page.getByRole('link', { name: 'Application Tracker' }).click();
    await expect(page.getByText('Demo Technologies').first()).toBeVisible({ timeout: 15000 });

    // Navigate to Dashboard & verify Emergency Stop dialog
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Autonomous Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });
    await page.getByTestId('emergency-stop-btn').click();
    await expect(
      page.getByRole('heading', { name: /Emergency Stop Autonomous Agent/i })
    ).toBeVisible();
    await page.getByRole('button', { name: 'STOP AGENT NOW' }).click();
    await expect(page.getByText('Emergency Stopped').first()).toBeVisible();

    // Navigate to Notifications, Integrations, Profile, Resumes -> /resumes/:id/preview
    await page.getByRole('link', { name: /Notifications/i }).first().click();
    await expect(page.getByRole('heading', { name: /Notification Center/i })).toBeVisible();

    await page.getByRole('link', { name: 'Integrations' }).click();
    await expect(page.getByRole('heading', { name: /Integrations Dashboard/i })).toBeVisible();

    await page.getByRole('link', { name: 'Candidate Profile' }).click();
    await expect(page.getByRole('heading', { name: /Candidate Profile/i })).toBeVisible();

    await page.getByRole('link', { name: 'Resume Manager' }).click();
    await expect(page.getByRole('heading', { name: /Resume Manager/i })).toBeVisible();
    const firstPreviewLink = page.getByRole('link', { name: 'Preview' }).first();
    await expect(firstPreviewLink).toBeVisible({ timeout: 15000 });
    await firstPreviewLink.click();
    await page.waitForURL(/\/resumes\/[a-f0-9]+\/preview$/);
    await expect(page.getByRole('button', { name: /Download ATS PDF/i })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByText(/ATS Score:/i)).toBeVisible();

    await nav.getByRole('link', { name: 'Resume Analyzer' }).click();
    await expect(page.getByRole('heading', { name: /AI Resume Analyzer/i })).toBeVisible();

    await nav.getByRole('link', { name: 'AI Resume Generator' }).click();
    await expect(page.getByRole('heading', { name: /AI ATS Resume Generator/i })).toBeVisible();

    await nav.getByRole('link', { name: 'Autonomous Agent' }).click();
    await expect(page.getByRole('heading', { name: /Autonomous AI Apply Agent/i })).toBeVisible();

    await nav.getByRole('link', { name: 'Agent Settings' }).click();
    await expect(
      page.getByRole('heading', { name: /AUTONOMOUS APPLICATION SETTINGS/i })
    ).toBeVisible();

    await nav.getByRole('link', { name: 'Job Sources' }).click();
    await expect(page.getByRole('heading', { name: /Job Sources & Integrations/i })).toBeVisible();

    await nav.getByRole('link', { name: 'Activity Logs' }).click();
    await expect(page.getByRole('heading', { name: /Agent & Worker Activity Logs/i })).toBeVisible();

    await nav.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Account & Appearance Settings/i })).toBeVisible();

    await nav.getByRole('link', { name: 'Help & Docs' }).click();
    await expect(page.getByRole('heading', { name: /Documentation & Architecture Guide/i })).toBeVisible();

    // Run real matching tests from the UI Test Results page
    await page.getByRole('link', { name: 'Test Results' }).click();
    await page.getByRole('button', { name: 'Run Job Matching Tests' }).click();
    await expect(page.locator('tbody').getByText('Passed').first()).toBeVisible({ timeout: 45000 });
    await expect(page.locator('pre')).toHaveCount(0);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('Manual LinkedIn import, Optional ATS API configuration, Manual Needed dashboard banner, and notification deduplication', async ({
    page,
  }) => {
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const uniqueEmail = `e2e.linkedin.${Date.now()}@example.com`;
    const receivedAtsPayloads = [];
    const mockAtsServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        receivedAtsPayloads.push(JSON.parse(body || '{}'));
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ confirmationId: `E2E-ATS-${receivedAtsPayloads.length}` }));
      });
    });
    await new Promise((resolve) => mockAtsServer.listen(0, '127.0.0.1', resolve));
    const mockAtsPort = mockAtsServer.address().port;

    try {
      await page.goto('/register');
      await page.getByPlaceholder('Aarav Sharma').fill('LinkedIn Flow User');
      await page.getByPlaceholder('you@example.com').fill(uniqueEmail);
      await page.getByPlaceholder('At least 6 characters').fill('Password123!');
      await page.getByRole('button', { name: 'Create Account' }).click();

      await page.waitForURL('**/onboarding');
      await page.getByPlaceholder('+91-90000-00000').fill('+91-98765-43210');
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByRole('button', { name: 'Complete Setup' }).click();

      await page.waitForURL('**/dashboard');
      await expect(
        page.getByRole('heading', { name: /Autonomous Command Dashboard/i })
      ).toBeVisible({ timeout: 15000 });

      // 1. Import LinkedIn job without ATS endpoint via Job Discovery Manual Import dialog
      await page.getByRole('link', { name: 'Job Discovery' }).click();
      await page.waitForURL('**/jobs');
      await page.getByRole('button', { name: /Manual \/ LinkedIn Import/i }).click();
      await expect(page.getByLabel(/Authorized ATS API Endpoint URL/i)).toBeVisible();

      await page.getByPlaceholder(/Job Title/i).fill('Junior Java Developer');
      await page.getByPlaceholder(/Company Name/i).fill('CloudBridge Tech');
      await page
        .getByPlaceholder(/Original Job \/ LinkedIn URL/i)
        .fill('https://www.linkedin.com/jobs/view/3988123456');
      await page
        .getByPlaceholder(/Paste full job description/i)
        .fill('Looking for a Junior Java Developer skilled in Java, Spring Boot, SQL (0-2 years).');

      // Verify validation error when ATS method is chosen without URL, and confirm Cancel clears error on reopen
      await page.getByLabel(/Submission Method/i).selectOption('employer_ats_api');
      await page.getByRole('button', { name: /Import & Analyze/i }).click();
      await expect(
        page.getByText(/Please provide an Authorized ATS API Endpoint URL/i)
      ).toBeVisible();
      await page.getByRole('button', { name: 'Cancel' }).click();

      await page.getByRole('button', { name: /Manual \/ LinkedIn Import/i }).click();
      await expect(
        page.getByText(/Please provide an Authorized ATS API Endpoint URL/i)
      ).toHaveCount(0);
      await page.getByLabel(/Submission Method/i).selectOption('none');
      await page.getByRole('button', { name: /Import & Analyze/i }).click();

      await expect(page.getByText(/CloudBridge Tech/i).first()).toBeVisible({ timeout: 15000 });
      await expect(page.getByText(/Manual Submission Required/i).first()).toBeVisible();

      // 2. Also verify Optional Authorized ATS Endpoint configuration works end-to-end in Manual Import
      await page.getByRole('button', { name: /Manual \/ LinkedIn Import/i }).click();
      await page.getByPlaceholder(/Job Title/i).fill('Junior Java Developer');
      await page.getByPlaceholder(/Company Name/i).fill('PartnerATS Tech');
      await page
        .getByPlaceholder(/Original Job \/ LinkedIn URL/i)
        .fill('https://careers.partnerats.example/jobs/777');
      await page
        .getByPlaceholder(/Paste full job description/i)
        .fill('Java, Spring Boot, SQL developer role (0-2 years).');
      await page
        .getByLabel(/Authorized ATS API Endpoint URL/i)
        .fill(`http://127.0.0.1:${mockAtsPort}/apply`);
      await page.getByLabel(/ATS Adapter Name/i).fill('Partner ATS');
      await page.getByRole('button', { name: /Import & Analyze/i }).click();

      await expect(page.getByText(/PartnerATS Tech/i).first()).toBeVisible({ timeout: 15000 });
      await expect(page.getByText(/Authorized Auto-Apply Supported/i).first()).toBeVisible();

      // 3. Go back to Dashboard, turn on Autonomous Mode, and click Run Agent Cycle
      await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
      await page.waitForURL('**/dashboard');
      await page.getByTestId('toggle-autonomous-btn').click();
      await expect(page.getByTestId('toggle-autonomous-btn')).toContainText('Autonomous Mode: ON');

      // PartnerATS Tech auto-submits via mock ATS server (1 Auto Submitted),
      // while CloudBridge Tech moves safely to Needs Manual Submission (1 Needs Manual Submission)
      await page.getByRole('button', { name: /Run Agent Cycle/i }).click();
      await expect(page.getByTestId('agent-cycle-message')).toContainText('1 Auto Submitted', {
        timeout: 20000,
      });
      await expect(page.getByTestId('agent-cycle-message')).toContainText(
        '1 Needs Manual Submission'
      );
      expect(receivedAtsPayloads).toHaveLength(1);

      // Explanatory banner is shown with links to /applications and /demo
      const banner = page.getByTestId('manual-submission-banner');
      await expect(banner).toBeVisible();
      await expect(banner.getByRole('link', { name: /Review Packet & Apply Link/i })).toHaveAttribute(
        'href',
        '/applications'
      );
      await expect(banner.getByRole('link', { name: /Try Demo Auto-Apply/i })).toHaveAttribute(
        'href',
        '/demo'
      );

      // 4. Verify live toasts appear without duplicates and auto-dismiss after ~5s
      const liveToasts = page.getByTestId('live-toast');
      await expect(liveToasts.first()).toBeVisible({ timeout: 10000 });
      expect(await liveToasts.count()).toBeLessThanOrEqual(3);
      await expect(liveToasts).toHaveCount(0, { timeout: 10000 });

      // 5. Re-run Agent Cycle and verify CloudBridge Tech notifications are NOT duplicated
      await page.getByRole('button', { name: /Run Agent Cycle/i }).click();
      await expect(page.getByTestId('agent-cycle-message')).toContainText(
        '1 Needs Manual Submission',
        { timeout: 20000 }
      );

      await page.getByRole('link', { name: /Review Packet & Apply Link/i }).click();
      await page.waitForURL('**/applications');
      await expect(page.getByText('REAL_API_CONFIRMED').first()).toBeVisible({ timeout: 15000 });
      await expect(page.getByText('E2E-ATS-1').first()).toBeVisible();

      await page.getByRole('link', { name: /Notifications/i }).first().click();
      await page.waitForURL('**/notifications');
      await expect(page.getByRole('heading', { name: 'Notification Center' })).toBeVisible({
        timeout: 15000,
      });
      await expect(page.locator('main').getByText(/CloudBridge Tech/)).toHaveCount(2, {
        timeout: 15000,
      }); // 1 NEW JOB DETECTED + 1 APPLICATION READY – MANUAL SUBMISSION REQUIRED

      // 6. Clean up temporary test user
      await page.getByRole('link', { name: 'Settings', exact: true }).click();
      await page.getByRole('button', { name: /Delete Account & All Data/i }).click();
      await page.getByRole('button', { name: 'Delete Everything' }).click();
      await page.waitForURL('**/');

      expect(pageErrors).toEqual([]);
      expect(consoleErrors).toEqual([]);
    } finally {
      await new Promise((resolve) => mockAtsServer.close(resolve));
    }
  });

  test('Preserves token on transient 429/5xx from /api/auth/me, clears on 401, and skips loopback rate limiting in local dev', async ({
    page,
    request,
  }) => {
    const pageErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Verify local dev loopback does not hit 429 even past authLimiter max (40) or repeated /api/auth/me calls
    for (let i = 0; i < 45; i++) {
      const loginRes = await request.post('/api/auth/login', {
        data: { email: 'nonexistent.ratelimit@example.com', password: 'WrongPassword!' },
      });
      expect(loginRes.status()).toBe(401);

      const meRes = await request.get('/api/auth/me');
      expect(meRes.status()).toBe(401);
    }

    // 2. Load /login, seed a token, and verify 429 & 500 on /api/auth/me preserve jobpilot_token
    await page.goto('/login');
    await page.evaluate(() => localStorage.setItem('jobpilot_token', 'transient-test-token'));

    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Too many requests, please try again later.' }),
      });
    });

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('jobpilot_token'))).toBe(
      'transient-test-token'
    );

    await page.unroute('**/api/auth/me');
    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Internal Server Error' }),
      });
    });

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('jobpilot_token'))).toBe(
      'transient-test-token'
    );

    // 3. Verify 401 on /api/auth/me clears jobpilot_token
    await page.unroute('**/api/auth/me');
    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Unauthorized' }),
      });
    });

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('jobpilot_token'))).toBeNull();

    // 4. Verify active authenticated session refreshUser() preserves token & user on transient 429
    await page.unroute('**/api/auth/me');
    await page.getByTestId('guest-demo-login-btn').click();
    await page.waitForURL('**/demo');
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.waitForURL('**/settings');
    await expect(
      page.getByRole('heading', { name: /Account & Appearance Settings/i })
    ).toBeVisible();

    await page.route('**/api/auth/me', async (route) => {
      await route.fulfill({
        status: 429,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Too many requests, please try again later.' }),
      });
    });

    await page.getByRole('button', { name: 'Save Settings' }).click();
    await expect(page.getByText(/Account & notification preferences saved/i)).toBeVisible();
    await expect(page).toHaveURL(/\/settings$/);
    await expect
      .poll(() => page.evaluate(() => Boolean(localStorage.getItem('jobpilot_token'))))
      .toBe(true);

    expect(pageErrors).toEqual([]);
  });

  test('JobPilot AI spatial job tracker interactions (workspace backdrop, 5 tabs, job feed, match score dial, 4 small cards, cover letter, interview prep, quick form) & responsive 390x844 mobile layout', async ({
    page,
  }) => {
    test.setTimeout(240000);
    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    const forbiddenStrings = [
      'Thermostat',
      'Oven',
      'Robot vacuum',
      'Dishwasher',
      'Ceiling lights',
      'Pendant lights',
      'Slow Bloom',
      'Sea Glass',
      'Fern Light',
      'Floor heat',
      'Towel warmer',
      'Air purifier',
      'Bedside lamps',
      'HAVEN Spatial',
    ];

    // 1. Landing page renders bright workspace backdrop, hero headline, and spatial job tracker deck
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Apply smarter with AI' })).toBeVisible();
    await expect(
      page.getByRole('main').getByRole('link', { name: /Get Started/i })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Try Live Demo/i })).toBeVisible();

    await expect(page.locator('#room')).toBeVisible();
    await expect(page.locator('#room img')).toHaveAttribute('src', '/workspace-bg.jpg');
    await expect(page.getByTestId('haven-spatial-deck')).toBeVisible();
    await expect(page.getByTestId('job-feed-card')).toBeVisible();
    await expect(page.getByTestId('match-score-dial')).toBeVisible();
    await expect(page.getByTestId('haven-brightness-slider')).toBeVisible();

    // Verify zero kitchen/smart-home strings on Landing page
    const landingText = await page.locator('body').innerText();
    for (const term of forbiddenStrings) {
      expect(landingText).not.toContain(term);
    }

    // Verify all 5 tabs, 4 small cards, dial default 92%, cover letter, interview prep, and form on Landing
    for (const tabLabel of ['Favorites', 'Applied', 'Interviews', 'Offers', 'Saved Jobs']) {
      await expect(page.getByRole('tab', { name: tabLabel })).toBeVisible();
    }
    await expect(page.getByTestId('match-score-dial')).toHaveAttribute('aria-valuenow', '92');
    await expect(page.getByTestId('auto-apply-badge')).toContainText('Auto-apply: Active');
    await expect(page.getByTestId('card-resume-optimizer')).toContainText('Resume Optimizer');
    await expect(page.getByTestId('card-resume-optimizer')).toContainText('Active');
    await expect(page.getByTestId('card-auto-apply-bot')).toContainText('Auto-Apply Bot');
    await expect(page.getByTestId('card-auto-apply-bot')).toContainText('Running');
    await expect(page.getByTestId('card-profile-strength')).toContainText('Profile Strength');
    await expect(page.getByTestId('card-profile-strength')).toContainText('82%');
    await expect(page.getByTestId('card-interviews-week')).toContainText('Interviews This Week');
    await expect(page.getByTestId('card-interviews-week')).toContainText('3');

    // Switch through tabs on Landing
    await page.getByTestId('haven-tab-applied').click();
    await expect(page.getByTestId('haven-toast')).toContainText('Switched to Applied');
    await page.getByTestId('haven-tab-interviews').click();
    await expect(page.getByTestId('haven-toast')).toContainText('Switched to Interviews');
    await page.getByTestId('haven-tab-offers').click();
    await expect(page.getByTestId('haven-toast')).toContainText('Switched to Offers');
    await page.getByTestId('haven-tab-saved').click();
    await expect(page.getByTestId('haven-toast')).toContainText('Switched to Saved Jobs');
    await page.getByTestId('haven-tab-favorites').click();

    // Job Feed Expand/Dock & Apply prefill on Landing
    await page.getByTestId('feed-expand-toggle').click();
    await expect(page.getByTestId('feed-expand-toggle')).toContainText('Dock');
    await page.getByTestId('feed-expand-toggle').click();
    await expect(page.getByTestId('feed-expand-toggle')).toContainText('Expand');
    await page.getByTestId('job-feed-apply-btn').first().click();
    await expect(page.getByTestId('quick-app-job-link')).not.toHaveValue('');

    // Dial power toggle on Landing
    await page.getByTestId('match-dial-power-btn').click();
    await expect(page.getByTestId('auto-apply-badge')).toContainText('Auto-apply: Paused');
    await page.getByTestId('match-dial-power-btn').click();
    await expect(page.getByTestId('auto-apply-badge')).toContainText('Auto-apply: Active');

    // 4 small cards interactivity on Landing
    await page.getByTestId('card-resume-optimizer').click();
    await expect(page.getByTestId('card-resume-optimizer')).toContainText('Paused');
    await page.getByTestId('card-resume-optimizer').click();
    await expect(page.getByTestId('card-resume-optimizer')).toContainText('Active');

    await page.getByTestId('card-auto-apply-bot').click();
    await expect(page.getByTestId('card-auto-apply-bot')).toContainText('Idle');
    await page.getByTestId('card-auto-apply-bot').click();
    await expect(page.getByTestId('card-auto-apply-bot')).toContainText('Running');

    await page.getByTestId('card-profile-strength').click();
    await expect(page.getByTestId('haven-toast')).toContainText('Profile Strength: 82% complete');

    await page.getByTestId('card-interviews-week').click();
    await expect(page.getByTestId('haven-toast')).toContainText('Switched to Interviews');
    await page.getByTestId('haven-tab-favorites').click();

    // Job Feed Favorite & Bookmark toggles
    const firstFavBtn = page.getByRole('button', { name: /^Favorite / }).first();
    await firstFavBtn.click();
    await expect(page.getByTestId('haven-toast')).toContainText('Removed');
    await page.getByTestId('haven-tab-saved').click();
    await page.getByRole('button', { name: /^Favorite / }).first().click();
    await page.getByTestId('haven-tab-favorites').click();

    // Agent Fill Apply Link button populates & cycles jobs, focuses Name when empty, and syncs cover letter signature
    await page.getByTestId('agent-fill-link-btn').click();
    const firstAgentLink = await page.getByTestId('quick-app-job-link').inputValue();
    expect(firstAgentLink).toMatch(/^https?:\/\//);
    await expect(page.getByTestId('quick-app-name')).toBeFocused();
    await page.getByTestId('agent-fill-link-btn').click();
    const secondAgentLink = await page.getByTestId('quick-app-job-link').inputValue();
    expect(secondAgentLink).toMatch(/^https?:\/\//);
    expect(secondAgentLink).not.toBe(firstAgentLink);
    await page.getByTestId('quick-app-name').fill('Aarav Sharma');
    await expect(page.getByTestId('quick-app-cover-letter')).toHaveValue(/Best regards,\nAarav Sharma/);
    await page.getByTestId('quick-app-name').fill('');

    // Cover letter Edit & Copy (customized cover letter should not be overwritten by later Name changes)
    await page.getByTestId('cover-letter-edit-btn').click();
    await page.getByTestId('cover-letter-editor').fill('Custom tailored cover letter for JobPilot AI.');
    await page.getByTestId('cover-letter-save-btn').click();
    await expect(page.getByTestId('cover-letter-preview')).toContainText(
      'Custom tailored cover letter for JobPilot AI.'
    );
    await page.getByTestId('cover-letter-copy-btn').click();
    await expect(page.getByTestId('haven-toast')).toContainText('Cover letter copied to clipboard');

    // Interview Prep Previous, Play, Next
    const initialQuestion = await page.getByTestId('interview-prep-question').innerText();
    await page.getByTestId('prep-next-btn').click();
    await expect(page.getByTestId('interview-prep-question')).not.toHaveText(initialQuestion);
    await page.getByTestId('prep-prev-btn').click();
    await expect(page.getByTestId('interview-prep-question')).toHaveText(initialQuestion);
    await page.getByTestId('prep-play-btn').click();
    await expect(page.getByTestId('prep-play-btn')).toContainText('Pause');
    await page.getByTestId('prep-play-btn').click();
    await expect(page.getByTestId('prep-play-btn')).toContainText('Play');

    // Quick Application Form validation & submission on Landing (name, email, resume upload, job link, cover letter)
    await page.getByTestId('quick-app-job-link').fill('');
    await page.getByTestId('quick-app-submit').click();
    await expect(page.getByTestId('quick-app-status')).toContainText(
      'Please enter your name, email, and a valid job link'
    );
    await expect(page.getByTestId('quick-app-name')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('quick-app-email')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('quick-app-job-link')).toHaveAttribute('aria-invalid', 'true');

    await page.getByTestId('quick-app-name').fill('Aarav Sharma');
    await expect(page.getByTestId('quick-app-cover-letter')).toHaveValue(
      'Custom tailored cover letter for JobPilot AI.'
    );
    await page.getByTestId('quick-app-email').fill('aarav@example.com');
    await page.getByTestId('quick-app-job-link').fill('not-a-valid-url');
    await page.getByTestId('quick-app-submit').click();
    await expect(page.getByTestId('quick-app-job-link')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByTestId('quick-app-status')).toContainText(
      'Please enter your name, email, and a valid job link'
    );
    await page.getByTestId('quick-app-resume').setInputFiles({
      name: 'aarav_resume.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Aarav Sharma\nSenior Full-Stack Engineer\nReact, Node.js, MongoDB'),
    });
    await page.getByTestId('quick-app-job-link').fill('https://careers.linearflow.example/jobs/swe');
    await page.getByTestId('quick-app-cover-letter').fill('Excited to contribute to LinearFlow AI.');
    await page.getByTestId('quick-app-submit').click();
    await expect(page.getByTestId('quick-app-status')).toContainText('Preview packet prepared');
    await expect(page.getByTestId('quick-app-login-link')).toHaveAttribute('href', '/login');
    await expect(page.getByTestId('haven-toast')).toBeVisible();
    const landingToastBox = await page.getByTestId('haven-toast').boundingBox();
    const submitBtnBox = await page.getByTestId('quick-app-submit').boundingBox();
    expect(landingToastBox && submitBtnBox).toBeTruthy();
    expect(landingToastBox.y + landingToastBox.height).toBeLessThanOrEqual(submitBtnBox.y);

    // 2. Enter Demo -> Dashboard and verify spatial deck + JobPilot KPIs + zero smart-home strings
    await page.getByRole('button', { name: /Try Live Demo/i }).click();
    await page.waitForURL('**/demo');
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('heading', { name: /Autonomous Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });
    await expect(page.getByTestId('haven-icon-rail')).toBeVisible();
    await expect(page.getByTestId('haven-spatial-deck')).toBeVisible();

    const dashboardText = await page.locator('body').innerText();
    for (const term of forbiddenStrings) {
      expect(dashboardText).not.toContain(term);
    }

    // 3. Adjust Brightness slider -> really updates #room-dim opacity & toggle workspace daylight
    const dimBefore = await page
      .getByTestId('room-dim-layer')
      .evaluate((el) => parseFloat(getComputedStyle(el).opacity));
    await page.getByTestId('haven-brightness-slider').fill('10');
    await page.getByTestId('haven-brightness-slider').dispatchEvent('change');
    await expect
      .poll(async () =>
        page.getByTestId('room-dim-layer').evaluate((el) => parseFloat(el.style.opacity))
      )
      .toBeGreaterThan(dimBefore);

    await page.getByTestId('haven-lights-card').click();
    await expect(page.getByTestId('haven-lights-card')).toContainText('OFF');

    // 4. Dial pointer-capture arc dragging and keyboard interaction
    const dial = page.getByTestId('match-score-dial');
    await dial.scrollIntoViewIfNeeded();
    const dialBox = await dial.boundingBox();
    expect(dialBox).toBeTruthy();
    const startX = dialBox.x + dialBox.width * 0.25;
    const startY = dialBox.y + dialBox.height * 0.35;
    const endX = dialBox.x + dialBox.width * 0.8;
    const endY = dialBox.y + dialBox.height * 0.45;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByTestId('haven-toast')).toContainText('Match Score set to');
    const toastBox = await page.getByTestId('haven-toast').boundingBox();
    expect(toastBox).toBeTruthy();
    expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(800);

    const valAfterDrag = Number(await dial.getAttribute('aria-valuenow'));
    await dial.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('haven-toast')).toContainText(
      `Match Score set to ${valAfterDrag - 1}%`
    );

    // 4b. Dial power toggle on Dashboard wires to Autonomous Mode ON/OFF
    await page.getByTestId('match-dial-power-btn').click();
    await expect(page.getByTestId('auto-apply-badge')).toContainText('Auto-apply: Active');
    await expect(page.getByTestId('toggle-autonomous-btn')).toContainText('Autonomous Mode: ON');
    await page.getByTestId('match-dial-power-btn').click();
    await expect(page.getByTestId('auto-apply-badge')).toContainText('Auto-apply: Paused');

    // 4c. Authenticated Quick Application Form wires to /api/resumes/upload + /api/jobs/import + /api/applications/prepare
    const alphaTag = Date.now()
      .toString(36)
      .replace(/[0-9]/g, (d) => String.fromCharCode(97 + Number(d)));
    const expectedCompany = `Linearflow${alphaTag}`;
    const quickJobUrl = `https://careers.linearflow${alphaTag}.example/jobs/platform-engineer`;
    await page.getByTestId('quick-app-name').fill('Demo Candidate');
    await page.getByTestId('quick-app-email').fill('demo@jobpilot.ai');
    await page.getByTestId('quick-app-resume').setInputFiles({
      name: 'demo_quick_resume.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Demo Candidate\nSkills: Java, Spring Boot, React, SQL, MongoDB'),
    });
    await page.getByTestId('quick-app-job-link').fill(quickJobUrl);
    await page.getByTestId('quick-app-cover-letter').fill('Tailored application via spatial form.');
    await page.getByTestId('quick-app-submit').click();
    await expect(page.getByTestId('quick-app-status')).toContainText(
      `Application packet prepared for Platform Engineer at ${expectedCompany}`,
      { timeout: 15000 }
    );

    // Re-submit duplicate URL -> gracefully updates packet instead of failing
    await page.getByTestId('quick-app-submit').click();
    await expect(page.getByTestId('quick-app-status')).toContainText(
      `Existing job matched — updated application packet for Platform Engineer at ${expectedCompany}`,
      { timeout: 15000 }
    );

    // Live feed refreshes & Applied tab shows the newly prepared job; clicking Apply navigates to prep page
    await page.getByTestId('haven-tab-applied').click();
    await expect(page.getByTestId('job-feed-card')).toContainText('Platform Engineer', {
      timeout: 15000,
    });
    await page.getByTestId('job-feed-apply-btn').first().click();
    await page.waitForURL(/\/applications\/prepare\/[a-f0-9]+$/);
    await expect(
      page.getByRole('heading', { name: /Application Preparation Engine/i })
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await page.waitForURL('**/dashboard');

    // 5. Icon rail navigation & toast on non-dashboard subpages
    await page.getByTestId('haven-icon-rail').getByRole('button', { name: 'Spatial Settings' }).click();
    await page.waitForURL('**/settings');
    await expect(page.getByTestId('haven-toast')).toContainText('Opened Settings');
    await page.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await page.waitForURL('**/dashboard');

    // 6. Mobile 390x844 responsive layout with zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const dashOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(dashOverflow).toBe(false);

    await page.goto('/');
    await expect(page.getByTestId('haven-spatial-deck')).toBeVisible();
    const landingOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(landingOverflow).toBe(false);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
