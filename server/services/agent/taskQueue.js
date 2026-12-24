import os from 'os';
import { AgentTask } from '../../models/AgentTask.js';

export async function enqueueTask({
  userId,
  type,
  payload = {},
  idempotencyKey = undefined,
  maxAttempts = 3,
  isDemo = false,
}) {
  if (idempotencyKey) {
    const existing = await AgentTask.findOne({ idempotencyKey });
    if (existing) {
      return { task: existing, created: false };
    }
  }
  const task = await AgentTask.create({
    userId,
    type,
    payload,
    status: 'Pending',
    idempotencyKey,
    maxAttempts,
    nextRunAt: new Date(),
    isDemo,
  });
  return { task, created: true };
}

export async function claimNextTask(workerId = `${os.hostname()}-${process.pid}`, lockTimeoutMs = 60000) {
  const now = new Date();
  const timeoutAt = new Date(now.getTime() + lockTimeoutMs);

  // First recover any stale locks whose timeout expired
  await AgentTask.updateMany(
    {
      status: 'Processing',
      timeoutAt: { $lt: now },
    },
    {
      $set: {
        status: 'Retry Scheduled',
        lockedBy: null,
        lockedAt: null,
        timeoutAt: null,
        lastError: 'Task lock timed out; rescheduled for recovery',
        nextRunAt: now,
      },
    }
  );

  // Atomically claim next eligible task
  return AgentTask.findOneAndUpdate(
    {
      status: { $in: ['Pending', 'Retry Scheduled'] },
      nextRunAt: { $lte: now },
    },
    {
      $set: {
        status: 'Processing',
        lockedBy: workerId,
        lockedAt: now,
        timeoutAt,
      },
      $inc: { attempts: 1 },
    },
    {
      sort: { nextRunAt: 1, createdAt: 1 },
      new: true,
    }
  );
}

export async function completeTask(taskId, result = {}) {
  return AgentTask.findByIdAndUpdate(
    taskId,
    {
      $set: {
        status: 'Completed',
        lockedBy: null,
        lockedAt: null,
        timeoutAt: null,
        result,
      },
    },
    { new: true }
  );
}

export async function failOrRetryTask(task, errorMessage, { nonRetryable = false } = {}) {
  const shouldRetry = !nonRetryable && task.attempts < task.maxAttempts;
  const backoffMs = Math.min(60000, 2000 * Math.pow(2, Math.max(0, task.attempts - 1)));
  const nextRunAt = new Date(Date.now() + backoffMs);

  return AgentTask.findByIdAndUpdate(
    task._id,
    {
      $set: {
        status: shouldRetry ? 'Retry Scheduled' : 'Failed',
        lockedBy: null,
        lockedAt: null,
        timeoutAt: null,
        lastError: String(errorMessage || 'Unknown task failure'),
        nextRunAt: shouldRetry ? nextRunAt : task.nextRunAt,
      },
      $push: {
        errorLogs: {
          attempt: task.attempts,
          message: String(errorMessage || 'Unknown task failure'),
          at: new Date(),
        },
      },
    },
    { new: true }
  );
}
