import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../services/api.js';
import { getApiOrigin } from '../utils/envUtils.js';
import { useAuth } from './AuthContext.jsx';
import {
  MAX_LIVE_TOASTS,
  TOAST_AUTO_DISMISS_MS,
  mergeToastNotifications,
  pruneExpiredToasts,
  removeToastNotification,
} from '../utils/toastUtils.js';

const AgentContext = createContext(null);

export function AgentProvider({ children }) {
  const { user, isAuthenticated } = useAuth();
  const [agentSettings, setAgentSettings] = useState(null);
  const [queueStats, setQueueStats] = useState({ pending: 0, processing: 0, failed: 0, completed: 0 });
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveToasts, setLiveToasts] = useState([]);
  const seenNotifIdsRef = useRef(new Set());

  const dismissToast = useCallback((idOrKey) => {
    setLiveToasts((prev) => removeToastNotification(prev, idOrKey));
  }, []);

  useEffect(() => {
    if (liveToasts.length === 0) return undefined;
    const now = Date.now();
    const nextExpiry = Math.min(
      ...liveToasts.map((t) => t._toastExpiresAt ?? now + TOAST_AUTO_DISMISS_MS)
    );
    const delay = Math.max(0, nextExpiry - now);
    const timer = setTimeout(() => {
      setLiveToasts((prev) => pruneExpiredToasts(prev, Date.now()));
    }, delay + 15);
    return () => clearTimeout(timer);
  }, [liveToasts]);

  const refreshAgentStatus = useCallback(async (signal) => {
    if (!isAuthenticated || !localStorage.getItem('jobpilot_token')) return;
    try {
      const config = signal ? { signal } : undefined;
      const [agentRes, notifRes] = await Promise.all([
        api.get('/agent/status', config),
        api.get('/notifications', config),
      ]);
      if (signal?.aborted) return;
      setAgentSettings(agentRes.data.settings);
      setQueueStats(agentRes.data.queueStats);
      setUnreadCount(notifRes.data.unreadCount || 0);
    } catch {
      // ignore transient or aborted errors
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !localStorage.getItem('jobpilot_token')) {
      seenNotifIdsRef.current.clear();
      setLiveToasts([]);
      setAgentSettings(null);
      setUnreadCount(0);
      return;
    }

    const ac = new AbortController();
    refreshAgentStatus(ac.signal);

    let cancelled = false;
    let es = null;
    let reconnectTimer = null;

    const connectSse = async () => {
      if (cancelled || !localStorage.getItem('jobpilot_token')) return;
      try {
        const { data } = await api.post('/notifications/stream-token', {}, { signal: ac.signal });
        if (cancelled || !data?.ticket) return;

        const base = getApiOrigin();
        es = new EventSource(
          `${base}/api/notifications/stream?ticket=${encodeURIComponent(data.ticket)}`
        );

        es.addEventListener('notification', (event) => {
          try {
            const notif = JSON.parse(event.data);
            const notifId = notif?._id ? String(notif._id) : '';
            if (!notifId || !seenNotifIdsRef.current.has(notifId)) {
              if (notifId) seenNotifIdsRef.current.add(notifId);
              setUnreadCount((c) => c + 1);
            }

            const toastWithExpiry = {
              ...notif,
              _toastExpiresAt: Date.now() + TOAST_AUTO_DISMISS_MS,
            };
            setLiveToasts((prev) =>
              mergeToastNotifications(prev, toastWithExpiry, MAX_LIVE_TOASTS)
            );

            if (
              user?.notificationPrefs?.browser &&
              'Notification' in window &&
              window.Notification.permission === 'granted'
            ) {
              new window.Notification(notif.title, { body: notif.message });
            }
          } catch {
            // ignore parse errors
          }
        });

        es.addEventListener('agent_status', (event) => {
          try {
            const statusData = JSON.parse(event.data);
            setAgentSettings((prev) => (prev ? { ...prev, ...statusData } : prev));
          } catch {
            // ignore
          }
        });

        es.onerror = () => {
          if (es) {
            es.close();
            es = null;
          }
          if (!cancelled && !reconnectTimer && localStorage.getItem('jobpilot_token')) {
            reconnectTimer = setTimeout(() => {
              reconnectTimer = null;
              connectSse();
            }, 3000);
          }
        };
      } catch {
        // ignore if token expired, aborted, or unauthenticated
      }
    };

    connectSse();

    return () => {
      cancelled = true;
      ac.abort();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (es) es.close();
    };
  }, [isAuthenticated, refreshAgentStatus, user?.notificationPrefs?.browser]);

  const enableAgent = async (consentGranted = true) => {
    const { data } = await api.post('/agent/enable', { consentGranted });
    setAgentSettings(data.settings);
    return data.settings;
  };

  const disableAgent = async () => {
    const { data } = await api.post('/agent/disable');
    setAgentSettings(data.settings);
    return data.settings;
  };

  const pauseAgent = async () => {
    const { data } = await api.post('/agent/pause');
    setAgentSettings(data.settings);
    return data.settings;
  };

  const resumeAgent = async () => {
    const { data } = await api.post('/agent/resume');
    setAgentSettings(data.settings);
    return data.settings;
  };

  const emergencyStop = async () => {
    const { data } = await api.post('/agent/emergency-stop');
    setAgentSettings(data.settings);
    return data;
  };

  return (
    <AgentContext.Provider
      value={{
        agentSettings,
        setAgentSettings,
        queueStats,
        unreadCount,
        setUnreadCount,
        liveToasts,
        dismissToast,
        refreshAgentStatus,
        enableAgent,
        disableAgent,
        pauseAgent,
        resumeAgent,
        emergencyStop,
      }}
    >
      {children}
    </AgentContext.Provider>
  );
}

export function useAgent() {
  return useContext(AgentContext);
}
