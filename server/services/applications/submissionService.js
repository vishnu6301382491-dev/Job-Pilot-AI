import crypto from 'crypto';
import { Application } from '../../models/Application.js';
import { ApplicationLog } from '../../models/ApplicationLog.js';
import { AgentSettings } from '../../models/AgentSettings.js';
import { AppError } from '../../middleware/errorHandler.js';
import { assertSafeExternalUrl, safeFetch } from '../../utils/urlValidator.js';

function getTodayDateString() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Modular Authorized Submission Adapter layer.
 * NEVER bypasses CAPTCHAs or fabricates real-world claims.
 */
export async function submitPreparedApplication({
  application,
  job,
  user,
  actor = 'agent',
}) {
  // Always enforce Global Emergency Stop for both agent and manual user triggers
  let settings = await AgentSettings.findOne({ userId: application.userId });
  if (settings?.emergencyStopped) {
    throw new AppError('Submission aborted: Global Emergency Stop is active.', 400);
  }

  // Prevent duplicate submission
  if (application.status === 'Submitted') {
    return {
      submitted: true,
      alreadySubmitted: true,
      application,
    };
  }

  // Block submission if required fields/questions need user input
  if (application.missingRequiredFields && application.missingRequiredFields.length > 0) {
    application.status = 'Preparing';
    application.failureReason = `Requires candidate input for: ${application.missingRequiredFields.join(', ')}`;
    await application.save();
    return {
      submitted: false,
      requiresUserInput: true,
      application,
    };
  }

  const support = job?.submissionSupport || { supported: false, method: 'none' };

  // Case 1: No authorized submission method available -> Manual Submission Fallback
  if (!support.supported || support.method === 'none') {
    const prev = application.status;
    application.status = 'Needs Manual Submission';
    application.submittingAt = null;
    application.submissionMethod = 'Manual';
    application.submissionMode = 'MANUAL_REQUIRED';
    application.failureReason = '';
    await application.save();

    await ApplicationLog.create({
      userId: application.userId,
      applicationId: application._id,
      action: 'MANUAL_SUBMISSION_FALLBACK',
      actor,
      previousStatus: prev,
      newStatus: 'Needs Manual Submission',
      details: { originalUrl: job.originalUrl },
    });

    return {
      submitted: false,
      manualRequired: true,
      application,
    };
  }

  // Enforce and atomically track daily quota for direct user-initiated automated/demo submissions
  // (agentWorkflow reserves its own slot prior to calling submitPreparedApplication)
  let userReservedSlot = false;
  if (actor !== 'agent') {
    if (!settings) {
      settings = await AgentSettings.create({
        userId: application.userId,
        isDemo: Boolean(user?.isDemo),
        dailyCountDate: getTodayDateString(),
      });
    }
    const today = getTodayDateString();
    if (settings.dailyCountDate !== today) {
      await AgentSettings.updateOne(
        { userId: application.userId, dailyCountDate: { $ne: today } },
        { $set: { dailyCountDate: today, dailyApplicationsCount: 0 } }
      );
    }
    const reserved = await AgentSettings.findOneAndUpdate(
      {
        userId: application.userId,
        emergencyStopped: false,
        $expr: { $lt: ['$dailyApplicationsCount', '$maxApplicationsPerDay'] },
      },
      { $inc: { dailyApplicationsCount: 1 } },
      { new: true }
    );
    if (!reserved) {
      const latest = await AgentSettings.findOne({ userId: application.userId });
      if (latest?.emergencyStopped) {
        throw new AppError('Submission aborted: Global Emergency Stop is active.', 400);
      }
      throw new AppError(
        `Daily application limit (${latest?.maxApplicationsPerDay || 10}) reached for today.`,
        429
      );
    }
    userReservedSlot = true;
  }

  const releaseUserSlot = async () => {
    if (userReservedSlot) {
      userReservedSlot = false;
      await AgentSettings.updateOne(
        { userId: application.userId, dailyApplicationsCount: { $gt: 0 } },
        { $inc: { dailyApplicationsCount: -1 } }
      );
    }
  };

  // Atomic in-flight submission claim to prevent concurrent worker + API duplicate submissions
  const lockCutoff = new Date(Date.now() - 30000);
  let claimed = await Application.findOneAndUpdate(
    {
      _id: application._id,
      status: { $ne: 'Submitted' },
      $or: [{ submittingAt: null }, { submittingAt: { $lte: lockCutoff } }],
    },
    { $set: { submittingAt: new Date() } },
    { new: true }
  );

  if (!claimed) {
    await releaseUserSlot();
    for (let i = 0; i < 6; i++) {
      const latest = await Application.findById(application._id);
      if (latest?.status === 'Submitted') {
        return { submitted: true, alreadySubmitted: true, application: latest };
      }
      if (!latest?.submittingAt) break;
      await new Promise((r) => setTimeout(r, 250));
    }
    const finalLatest = await Application.findById(application._id);
    if (finalLatest?.status === 'Submitted') {
      return { submitted: true, alreadySubmitted: true, application: finalLatest };
    }
    return {
      submitted: false,
      alreadyInProgress: true,
      application: finalLatest || application,
    };
  }

  // Case 2: Demo Mode Simulation (explicitly labeled DEMO_SUBMISSION, never sent to real employers)
  if (job.isDemo || user?.isDemo || support.method === 'demo_simulation') {
    const prev = application.status;
    const now = new Date();
    const demoConfId = `DEMO-CONF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    application.status = 'Submitted';
    application.submittingAt = null;
    application.submissionMethod = 'Demo Simulation';
    application.submissionMode = 'DEMO_SUBMISSION';
    application.awaitingReview = false;
    application.appliedAt = now;
    application.failureReason = '';
    application.submissionConfirmation = {
      confirmationId: demoConfId,
      statusCode: 200,
      endpoint: 'demo://authorized-sandbox-ats',
      verifiedAt: now,
      rawSummary: 'DEMO SUBMISSION: Simulated authorized ATS acceptance (no real employer contacted).',
    };
    await application.save();

    await ApplicationLog.create({
      userId: application.userId,
      applicationId: application._id,
      action: 'DEMO_APPLICATION_SUBMITTED',
      actor,
      previousStatus: prev,
      newStatus: 'Submitted',
      details: {
        submissionMode: 'DEMO_SUBMISSION',
        confirmationId: demoConfId,
      },
    });

    return {
      submitted: true,
      isDemoSubmission: true,
      application,
    };
  }

  // Case 3: Real Authorized Employer / Partner ATS REST Submission
  if (!support.endpointUrl) {
    await releaseUserSlot();
    const prev = application.status;
    application.status = 'Needs Manual Submission';
    application.submittingAt = null;
    application.submissionMethod = 'Manual';
    application.submissionMode = 'MANUAL_REQUIRED';
    await application.save();

    await ApplicationLog.create({
      userId: application.userId,
      applicationId: application._id,
      action: 'MISSING_AUTHORIZED_ENDPOINT_FALLBACK',
      actor,
      previousStatus: prev,
      newStatus: 'Needs Manual Submission',
      details: { reason: 'Authorized endpoint URL not configured' },
    });

    return {
      submitted: false,
      manualRequired: true,
      application,
    };
  }

  const prev = application.status;
  try {
    const safeEndpoint = await assertSafeExternalUrl(support.endpointUrl);

    const payload = {
      idempotencyKey: application.idempotencyKey,
      externalJobId: job.externalJobId || String(job._id),
      candidate: {
        fullName: application.mappedProfileFields?.fullName,
        email: application.mappedProfileFields?.email,
        phone: application.mappedProfileFields?.phone,
        location: application.mappedProfileFields?.location,
        linkedinUrl: application.mappedProfileFields?.linkedinUrl,
        githubUrl: application.mappedProfileFields?.githubUrl,
        education: application.mappedProfileFields?.education,
        experience: application.mappedProfileFields?.experience,
        skills: application.mappedProfileFields?.skills || [],
      },
      coverLetter: application.coverLetter,
      answers: application.preparedAnswers.map((a) => ({
        key: a.fieldKey,
        question: a.question,
        answer: a.answer,
      })),
    };

    const res = await safeFetch(safeEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': application.idempotencyKey,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    const responseText = await res.text();
    let parsedJson = {};
    try {
      parsedJson = JSON.parse(responseText);
    } catch {
      parsedJson = { raw: responseText.slice(0, 500) };
    }

    if (!res.ok) {
      await releaseUserSlot();
      application.status = 'Failed';
      application.submittingAt = null;
      application.failureReason = `Authorized API returned HTTP ${res.status}: ${parsedJson.error || responseText.slice(0, 200)}`;
      application.submissionConfirmation = {
        confirmationId: '',
        statusCode: res.status,
        endpoint: safeEndpoint,
        verifiedAt: new Date(),
        rawSummary: application.failureReason,
      };
      await application.save();

      await ApplicationLog.create({
        userId: application.userId,
        applicationId: application._id,
        action: 'AUTHORIZED_SUBMISSION_FAILED',
        actor,
        previousStatus: prev,
        newStatus: 'Failed',
        details: { statusCode: res.status, reason: application.failureReason },
      });

      return {
        submitted: false,
        failed: true,
        error: application.failureReason,
        application,
      };
    }

    const now = new Date();
    const confirmationId =
      parsedJson.confirmationId ||
      parsedJson.applicationId ||
      parsedJson.id ||
      `API-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    application.status = 'Submitted';
    application.submittingAt = null;
    application.submissionMethod =
      support.method === 'employer_ats_api' ? 'Employer ATS Adapter' : 'Authorized API';
    application.submissionMode = 'REAL_API_CONFIRMED';
    application.awaitingReview = false;
    application.appliedAt = now;
    application.failureReason = '';
    application.submissionConfirmation = {
      confirmationId: String(confirmationId),
      statusCode: res.status,
      endpoint: safeEndpoint,
      verifiedAt: now,
      rawSummary: JSON.stringify(parsedJson).slice(0, 500),
    };
    await application.save();

    await ApplicationLog.create({
      userId: application.userId,
      applicationId: application._id,
      action: 'AUTHORIZED_SUBMISSION_CONFIRMED',
      actor,
      previousStatus: prev,
      newStatus: 'Submitted',
      details: {
        submissionMode: 'REAL_API_CONFIRMED',
        confirmationId,
        statusCode: res.status,
      },
    });

    return {
      submitted: true,
      isDemoSubmission: false,
      application,
    };
  } catch (err) {
    await releaseUserSlot();
    application.status = 'Failed';
    application.submittingAt = null;
    application.failureReason = `Submission network/API error: ${err.message}`;
    await application.save();

    await ApplicationLog.create({
      userId: application.userId,
      applicationId: application._id,
      action: 'AUTHORIZED_SUBMISSION_ERROR',
      actor,
      previousStatus: prev,
      newStatus: 'Failed',
      details: { error: err.message },
    });

    return {
      submitted: false,
      failed: true,
      error: err.message,
      application,
    };
  }
}
