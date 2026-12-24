import express from 'express';
import { Notification } from '../models/Notification.js';
import { requireAuth, signSseTicket } from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  getEmailStatusForUser,
  registerSseClient,
  sendAppliedJobsSummaryEmail,
  sendTestEmailForUser,
  verifySaveAndTestSmtpForUser,
} from '../services/notifications/notificationService.js';

const router = express.Router();

router.post('/stream-token', requireAuth, (req, res) => {
  const ticket = signSseTicket(req.user);
  res.json({ ticket, expiresIn: 60 });
});

router.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, time: new Date().toISOString() })}\n\n`);

  const unregister = registerSseClient(req.userId, res);
  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat\n\n`);
    } catch {
      clearInterval(heartbeat);
      unregister();
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    unregister();
  });
});

router.get('/email-status', requireAuth, async (req, res, next) => {
  try {
    const status = await getEmailStatusForUser(req.userId);
    res.json(status);
  } catch (err) {
    next(err);
  }
});

router.post('/test-email', requireAuth, async (req, res, next) => {
  try {
    const result = await sendTestEmailForUser(req.userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/save-and-test-email', requireAuth, async (req, res, next) => {
  try {
    const result = await verifySaveAndTestSmtpForUser(req.userId, req.body || {});
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/send-summary-email', requireAuth, async (req, res, next) => {
  try {
    const result = await sendAppliedJobsSummaryEmail(req.userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/', requireAuth, async (req, res, next) => {
  try {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.userId }).sort({ createdAt: -1 }).limit(100),
      Notification.countDocuments({ userId: req.userId, isRead: false }),
    ]);

    res.json({ notifications, unreadCount });
  } catch (err) {
    next(err);
  }
});

router.put('/read-all', requireAuth, async (req, res, next) => {
  try {
    await Notification.updateMany({ userId: req.userId, isRead: false }, { $set: { isRead: true } });
    res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    next(err);
  }
});

router.put('/:id/read', requireAuth, async (req, res, next) => {
  try {
    const isRead = req.body?.isRead !== undefined ? Boolean(req.body.isRead) : true;
    const notif = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.userId },
      { $set: { isRead } },
      { new: true }
    );
    if (!notif) throw new AppError('Notification not found', 404);
    res.json({ notification: notif });
  } catch (err) {
    next(err);
  }
});

export default router;
