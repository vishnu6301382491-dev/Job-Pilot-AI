import express from 'express';
import {
  Job,
  JobMatch,
  Application,
  AgentSettings,
  AgentActivity,
  Notification,
  Resume,
  PlatformSession,
} from '../models/index.js';
import { requireAuth } from '../middleware/auth.js';
import { getEmailStatusForUser } from '../services/notifications/notificationService.js';

const router = express.Router();

router.get('/summary', requireAuth, async (req, res, next) => {
  try {
    const userId = req.userId;
    const [
      totalJobs,
      matches,
      applications,
      agentSettings,
      recentActivities,
      recentNotifications,
      unreadNotifications,
      resumeCount,
      platformSessions,
      emailAlertStatus,
    ] = await Promise.all([
      Job.countDocuments({ userId }),
      JobMatch.find({ userId }),
      Application.find({ userId }).populate('jobId', 'title company location originalUrl').sort({ updatedAt: -1 }),
      AgentSettings.findOne({ userId }),
      AgentActivity.find({ userId }).populate('jobId', 'title company').sort({ createdAt: -1 }).limit(15),
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(10),
      Notification.countDocuments({ userId, isRead: false }),
      Resume.countDocuments({ userId }),
      PlatformSession.find({ userId }),
      getEmailStatusForUser(userId).catch(() => ({
        emailEnabled: false,
        configured: false,
        source: 'none',
        recipientEmail: '',
      })),
    ]);

    const eligibleJobs = matches.filter((m) => m.eligibilityStatus === 'Eligible').length;
    const notEligibleJobs = matches.filter((m) => m.eligibilityStatus === 'Not Eligible').length;
    const needsReviewJobs = matches.filter((m) => m.eligibilityStatus === 'Needs Review').length;

    const appCounts = {
      prepared: applications.filter((a) => ['Preparing', 'Ready for Submission'].includes(a.status)).length,
      pendingReview: applications.filter((a) => a.status === 'Ready for Submission' && a.awaitingReview).length,
      submitted: applications.filter((a) => a.status === 'Submitted').length,
      manualRequired: applications.filter((a) => a.status === 'Needs Manual Submission').length,
      skipped: applications.filter((a) => a.status === 'Skipped').length,
      failed: applications.filter((a) => a.status === 'Failed').length,
      interviews: applications.filter((a) => a.status === 'Interview').length,
      rejections: applications.filter((a) => a.status === 'Rejected').length,
      offers: applications.filter((a) => a.status === 'Offer Received').length,
    };

    // Match score distribution buckets for Recharts
    const buckets = [
      { range: '0-39%', count: 0 },
      { range: '40-59%', count: 0 },
      { range: '60-74%', count: 0 },
      { range: '75-89%', count: 0 },
      { range: '90-100%', count: 0 },
    ];
    for (const m of matches) {
      if (m.overallScore < 40) buckets[0].count++;
      else if (m.overallScore < 60) buckets[1].count++;
      else if (m.overallScore < 75) buckets[2].count++;
      else if (m.overallScore < 90) buckets[3].count++;
      else buckets[4].count++;
    }

    const statusDistribution = [
      { name: 'Submitted', value: appCounts.submitted },
      { name: 'Manual Needed', value: appCounts.manualRequired },
      { name: 'Prepared', value: appCounts.prepared },
      { name: 'Skipped', value: appCounts.skipped },
      { name: 'Interview', value: appCounts.interviews },
      { name: 'Failed', value: appCounts.failed },
      { name: 'Offers', value: appCounts.offers },
    ];

    res.json({
      stats: {
        totalJobs,
        analyzedJobs: matches.length,
        eligibleJobs,
        notEligibleJobs,
        needsReviewJobs,
        resumeCount,
        ...appCounts,
      },
      agentSettings,
      platformSessions: platformSessions.map((ps) => ps.toSafeJSON()),
      matchDistribution: buckets,
      statusDistribution,
      recentActivities,
      recentNotifications,
      unreadNotifications,
      recentApplications: applications.slice(0, 15),
      appliedApplications: applications.filter((a) => a.status === 'Submitted').slice(0, 25),
      emailAlertStatus,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
