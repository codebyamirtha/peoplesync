/*
 * PeopleSync runtime settings. Edit this file, no rebuild needed.
 *
 * demo:   true  → everything runs in the browser (no Node.js / MySQL needed).
 *         false → use the real backend at apiUrl.
 *         (leave unset to use the build default: Go Live build = demo, Vercel build = real backend)
 * apiUrl: address of the real backend when demo is false,
 *         e.g. 'http://localhost:5000' or 'https://your-api.onrender.com'
 */
window.PEOPLESYNC_CONFIG = {
  // demo: true,
  apiUrl: '',
};
