import os from 'os';
import { pathToFileURL } from 'url';
import { connectDB, disconnectDB } from '../server/config/db.js';
import { env } from '../server/config/env.js';
import { logger } from '../server/utils/logger.js';
import {
  claimNextTask,
  completeTask,
  extendTaskLock,
  failOrRetryTask,
} from '../server/services/agent/taskQueue.js';
import { processQueuedTask } from './processors/taskProcessor.js';
import { scheduleDueSourceSyncs } from './schedulers/sourceScheduler.js';

const workerId = `${os.hostname()}-${process.pid}`;
let isShuttingDown = false;
let activeCount = 0;
const activeUserIds = new Set();

async function executeClaimedTask(task) {
  const userKey = String(task.userId);
  activeCount++;
  activeUserIds.add(userKey);
  const heartbeat = setInterval(() => {
    extendTaskLock(task._id, workerId, 180000).catch((err) => {
      logger.warn('Failed to extend task lock', {
        taskId: String(task._id),
        error: err.message,
      });
    });
  }, 30000);
  heartbeat.unref?.();
  try {
    const result = await processQueuedTask(task);
    await completeTask(task._id, result);
    return { taskId: task._id, status: 'Completed', result };
  } catch (err) {
    const statusCode = Number(err?.statusCode || 0);
    const nonRetryable =
      Boolean(err?.nonRetryable) ||
      [400, 401, 403, 404, 409].includes(statusCode);
    logger.error('Worker task execution failed', {
      taskId: String(task._id),
      type: task.type,
      nonRetryable,
      error: err.message,
    });
    await failOrRetryTask(task, err.message, { nonRetryable });
    return { taskId: task._id, status: nonRetryable ? 'Failed' : 'RetryOrFailed', error: err.message };
  } finally {
    clearInterval(heartbeat);
    activeUserIds.delete(userKey);
    activeCount--;
  }
}

export async function runWorkerTick() {
  if (isShuttingDown) return null;
  const task = await claimNextTask(workerId, 180000, {
    excludeUserIds: Array.from(activeUserIds),
  });
  if (!task) return null;
  return executeClaimedTask(task);
}

async function startWorker() {
  if (!env.APPLICATION_WORKER_ENABLED) {
    logger.info('Background worker disabled via APPLICATION_WORKER_ENABLED=false');
    return;
  }

  await connectDB();
  logger.info(`JobPilot AI Background Worker started (${workerId})`);

  const pollInterval = env.WORKER_POLL_INTERVAL_MS;
  let lastScheduleCheck = 0;

  const loop = async () => {
    while (!isShuttingDown) {
      try {
        if (Date.now() - lastScheduleCheck > 15000) {
          await scheduleDueSourceSyncs();
          lastScheduleCheck = Date.now();
        }
        if (activeCount < env.WORKER_MAX_CONCURRENCY) {
          const task = await claimNextTask(workerId, 180000, {
            excludeUserIds: Array.from(activeUserIds),
          });
          if (task) {
            const p = executeClaimedTask(task).catch((err) => {
              logger.error('Worker background task crashed', {
                taskId: String(task._id),
                error: err.message,
              });
            });
            void p;
            continue; // fill remaining concurrency slots immediately for other users
          }
        }
      } catch (err) {
        logger.error('Worker loop error', { error: err.message });
      }
      await new Promise((r) => setTimeout(r, pollInterval));
    }
  };

  const shutdown = async (signal) => {
    logger.info(`Worker received ${signal}. Waiting for ${activeCount} active task(s)...`);
    isShuttingDown = true;
    const waitStart = Date.now();
    while (activeCount > 0 && Date.now() - waitStart < 10000) {
      await new Promise((r) => setTimeout(r, 200));
    }
    await disconnectDB();
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  await loop();
}

const isDirectExecution =
  process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirectExecution) {
  startWorker().catch((err) => {
    logger.error('Fatal worker startup error', { error: err.message });
    process.exit(1);
  });
}
