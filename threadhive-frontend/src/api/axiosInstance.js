import axios from "axios";

// Set VITE_API_BASE_URL at build time (e.g. in threadhive-frontend/.env) to point at
// a deployed backend. Falls back to the local dev backend.
export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || "http://localhost:5000/api";

const axiosInstance = axios.create({
  baseURL: API_BASE_URL,
});

export default axiosInstance;
