import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchMe = async () => {
    const token = localStorage.getItem('jobpilot_token');
    if (!token) {
      setUser(null);
      setLoading(false);
      return null;
    }
    try {
      const { data } = await api.get('/auth/me');
      setUser(data.user);
      return data.user;
    } catch (err) {
      if (err?.response?.status === 401) {
        if (localStorage.getItem('jobpilot_token') === token) {
          localStorage.removeItem('jobpilot_token');
          setUser(null);
        }
      }
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMe();
  }, []);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    localStorage.setItem('jobpilot_token', data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (name, email, password) => {
    const { data } = await api.post('/auth/register', { name, email, password });
    localStorage.setItem('jobpilot_token', data.token);
    setUser(data.user);
    return data.user;
  };

  const demoLogin = async () => {
    const { data } = await api.post('/auth/demo-login');
    localStorage.setItem('jobpilot_token', data.token);
    setUser(data.user);
    return data.user;
  };

  const logout = async ({ skipApi = false } = {}) => {
    const token = localStorage.getItem('jobpilot_token');
    localStorage.removeItem('jobpilot_token');
    setUser(null);
    if (!skipApi && token) {
      try {
        await api.post('/auth/logout', {}, { headers: { Authorization: `Bearer ${token}` } });
      } catch {
        // ignore
      }
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: Boolean(user),
        login,
        register,
        demoLogin,
        logout,
        refreshUser: fetchMe,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
