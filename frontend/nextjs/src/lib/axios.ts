import axios from 'axios';
import { useAuthStore } from '@/stores/auth';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8080";

const api = axios.create({
  baseURL: API_BASE,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor: Attach customer token
api.interceptors.request.use(
  (config) => {
    const token = useAuthStore.getState().token;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: Handle 401
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      // Clear the (now-invalid) auth state, but don't force-navigate the
      // whole browser to /user/login: browsing is allowed without being
      // logged in, so a 401 here just means "treat the user as logged out"
      // and let whatever triggered this call (e.g. checkout) ask for login
      // inline via LoginSheet instead.
      useAuthStore.getState().logout();
    }
    return Promise.reject(error);
  }
);

export default api;
