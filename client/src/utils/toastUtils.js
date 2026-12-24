export const TOAST_AUTO_DISMISS_MS = 5000;
export const MAX_LIVE_TOASTS = 3;

export function getToastDedupeKey(notif) {
  if (!notif) return '';
  const jobId = notif.metadata?.jobId ? String(notif.metadata.jobId) : '';
  const type = String(notif.type || '');
  const title = String(notif.title || '');
  const message = String(notif.message || '');
  if (type && jobId) {
    return `${type}:${jobId}:${title}`;
  }
  return `${type}:${title}:${message}`;
}

export function getToastId(notif) {
  if (!notif) return '';
  return notif._id ? String(notif._id) : getToastDedupeKey(notif);
}

export function mergeToastNotifications(prev = [], notif, maxToasts = MAX_LIVE_TOASTS) {
  if (!notif) return prev;
  const incomingId = notif._id ? String(notif._id) : null;
  const incomingKey = getToastDedupeKey(notif);

  const filtered = prev.filter((item) => {
    const itemId = item?._id ? String(item._id) : null;
    if (incomingId && itemId && itemId === incomingId) {
      return false;
    }
    return getToastDedupeKey(item) !== incomingKey;
  });

  return [notif, ...filtered].slice(0, maxToasts);
}

export function removeToastNotification(prev = [], idOrKey) {
  if (!idOrKey) return prev;
  const target = String(idOrKey);
  return prev.filter((item) => {
    const itemId = item?._id ? String(item._id) : '';
    return (
      itemId !== target &&
      getToastId(item) !== target &&
      getToastDedupeKey(item) !== target
    );
  });
}

export function pruneExpiredToasts(prev = [], now = Date.now()) {
  return prev.filter((item) => (item?._toastExpiresAt ?? 0) > now);
}
