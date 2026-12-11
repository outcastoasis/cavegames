import axios from "axios";
import { isTestModeEnabled } from "../context/testMode";
import {
  getAccessToken,
  notifySessionExpired,
  refreshSession,
} from "./authSession";

const API = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
  withCredentials: true, // wichtig, damit Cookies / Tokens übertragen werden
  timeout: 20_000,
});
const activeWrites = new Set();
let writeSequence = 0;
export const hasActiveWrites = () => activeWrites.size > 0;
export const getWriteSequence = () => writeSequence;

// Das kurzlebige Zugriffstoken bleibt ausschliesslich im Arbeitsspeicher.
API.interceptors.request.use((config) => {
  if (!["get", "head", "options"].includes(config.method || "get")) {
    config._writeId ||= ++writeSequence;
    activeWrites.add(config._writeId);
  }
  // A finite signal also bounds stalled connections, not only response waits.
  if (config.data instanceof FormData && config.timeout === 20_000) {
    config.timeout = 120_000;
  }
  const duration = config.timeout || 20_000;
  const deadline = AbortSignal.timeout(duration);
  config.signal = config.signal ? AbortSignal.any([config.signal, deadline]) : deadline;
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (isTestModeEnabled()) {
    config.headers["X-Test-Mode"] = "true";
  }
  return config;
});

API.interceptors.response.use(
  (response) => {
    activeWrites.delete(response.config._writeId);
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    try {
      if (originalRequest?.signal?.aborted) return Promise.reject(error);
      if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
        originalRequest._retry = true;
        try {
          const auth = await refreshSession();
          if (originalRequest.signal?.aborted) return Promise.reject(error);
          originalRequest.headers = originalRequest.headers || {};
          originalRequest.headers.Authorization = `Bearer ${auth.token}`;
          return API(originalRequest);
        } catch (refreshError) {
          if ([401, 403].includes(refreshError?.status)) {
            notifySessionExpired();
          }
        }
      }

      return Promise.reject(error);
    } finally {
      activeWrites.delete(originalRequest?._writeId);
    }
  },
);

export default API;
