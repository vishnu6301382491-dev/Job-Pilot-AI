import { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

function applyScheme(preference) {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolved = preference === 'system' ? (systemDark ? 'dark' : 'light') : preference;

  if (meta) {
    meta.setAttribute('content', preference === 'system' ? 'light dark' : preference);
  }
  document.documentElement.dataset.theme = resolved;
  if (resolved === 'dark') {
    document.documentElement.classList.add('dark');
  } else {
    document.documentElement.classList.remove('dark');
  }
  return resolved;
}

export function ThemeProvider({ children }) {
  const [preference, setPreference] = useState(() => {
    try {
      const stored = localStorage.getItem('color-scheme');
      return stored === 'light' || stored === 'dark' ? stored : 'system';
    } catch {
      return 'system';
    }
  });
  const [resolvedTheme, setResolvedTheme] = useState(() => applyScheme(preference));

  useEffect(() => {
    setResolvedTheme(applyScheme(preference));
    try {
      if (preference === 'system') {
        localStorage.removeItem('color-scheme');
      } else {
        localStorage.setItem('color-scheme', preference);
      }
    } catch {
      // ignore storage quota/privacy block
    }
  }, [preference]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onMqChange = () => {
      if (preference === 'system') {
        setResolvedTheme(applyScheme('system'));
      }
    };
    mq.addEventListener('change', onMqChange);

    const onStorage = (e) => {
      if (e.key === 'color-scheme') {
        const next = e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system';
        setPreference(next);
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      mq.removeEventListener('change', onMqChange);
      window.removeEventListener('storage', onStorage);
    };
  }, [preference]);

  const toggleQuick = () => {
    const systemIsDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const target = resolvedTheme === 'dark' ? 'light' : 'dark';
    if ((target === 'dark') === systemIsDark) {
      setPreference('system');
    } else {
      setPreference(target);
    }
  };

  return (
    <ThemeContext.Provider value={{ preference, resolvedTheme, setPreference, toggleQuick }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
