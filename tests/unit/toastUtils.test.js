import { describe, it, expect } from 'vitest';
import {
  MAX_LIVE_TOASTS,
  getToastDedupeKey,
  getToastId,
  mergeToastNotifications,
  pruneExpiredToasts,
  removeToastNotification,
} from '../../client/src/utils/toastUtils.js';

describe('Toast Notification Deduplication Utilities', () => {
  it('deduplicates notifications with identical _id or same type/jobId/title', () => {
    const n1 = {
      _id: 'notif-1',
      type: 'NEW_JOB_DETECTED',
      title: 'NEW JOB DETECTED',
      message: 'Job: Junior Java Developer | Company: CloudBridge Tech',
      metadata: { jobId: 'job-123' },
    };
    const n2SameJob = {
      _id: 'notif-2',
      type: 'NEW_JOB_DETECTED',
      title: 'NEW JOB DETECTED',
      message: 'Job: Junior Java Developer | Company: CloudBridge Tech (updated)',
      metadata: { jobId: 'job-123' },
    };
    const n3ManualSameJob = {
      _id: 'notif-3',
      type: 'MANUAL_SUBMISSION_REQUIRED',
      title: 'APPLICATION READY – MANUAL SUBMISSION REQUIRED',
      message: 'Prepared packet for CloudBridge Tech',
      metadata: { jobId: 'job-123' },
    };

    let list = [];
    list = mergeToastNotifications(list, n1);
    list = mergeToastNotifications(list, n1); // exact duplicate _id
    list = mergeToastNotifications(list, n2SameJob); // semantic duplicate for same job & type
    expect(list).toHaveLength(1);
    expect(list[0]._id).toBe('notif-2');

    // Different notification type for same job is preserved
    list = mergeToastNotifications(list, n3ManualSameJob);
    expect(list).toHaveLength(2);
    expect(list.map((t) => t.type)).toEqual([
      'MANUAL_SUBMISSION_REQUIRED',
      'NEW_JOB_DETECTED',
    ]);
  });

  it('caps stacked live toasts at MAX_LIVE_TOASTS and supports removal by id or key', () => {
    let list = [];
    for (let i = 1; i <= 5; i++) {
      list = mergeToastNotifications(list, {
        _id: `id-${i}`,
        type: 'NEW_JOB_DETECTED',
        title: `Title ${i}`,
        message: `Msg ${i}`,
        metadata: { jobId: `job-${i}` },
      });
    }
    expect(list).toHaveLength(MAX_LIVE_TOASTS);
    expect(list.map((t) => t._id)).toEqual(['id-5', 'id-4', 'id-3']);

    list = removeToastNotification(list, 'id-4');
    expect(list.map((t) => t._id)).toEqual(['id-5', 'id-3']);

    const key5 = getToastDedupeKey(list[0]);
    expect(getToastId(list[0])).toBe('id-5');
    list = removeToastNotification(list, key5);
    expect(list.map((t) => t._id)).toEqual(['id-3']);
  });

  it('handles null/empty inputs and notifications without _id or metadata.jobId safely', () => {
    expect(getToastDedupeKey(null)).toBe('');
    expect(getToastId(null)).toBe('');
    expect(mergeToastNotifications([], null)).toEqual([]);
    expect(removeToastNotification([], null)).toEqual([]);

    const a = { type: 'SYSTEM', title: 'Alert', message: 'Quota reached' };
    const b = { type: 'SYSTEM', title: 'Alert', message: 'Quota reached' };
    let list = mergeToastNotifications([], a);
    list = mergeToastNotifications(list, b);
    expect(list).toHaveLength(1);
    expect(getToastId(list[0])).toBe('SYSTEM:Alert:Quota reached');
    expect(removeToastNotification(list, getToastId(list[0]))).toEqual([]);

    const timed = [
      { _id: '1', _toastExpiresAt: 1000 },
      { _id: '2', _toastExpiresAt: 2000 },
      { _id: '3', _toastExpiresAt: 3500 },
    ];
    expect(pruneExpiredToasts(timed, 2000).map((t) => t._id)).toEqual(['3']);
    expect(pruneExpiredToasts(timed, 4000)).toEqual([]);
  });
});
