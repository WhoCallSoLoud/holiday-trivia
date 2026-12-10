// Holiday Trivia. Edit this file when you deploy.
//   apiUrl: the web app URL of the NEW v2 Apps Script project ("Deploy > Web app", ends in /exec).
//           Do NOT reuse the v1 URL: v2 has its own sheet and its own backend.
//           On localhost the dev server (`npm run dev`, port 8081) answers at '/api'.
// The deadline, game date and host passcode are NOT here: they live in the sheet's "v2 Config" tab.
window.TRIVIA_CONFIG = {
  apiUrl: (location.hostname === 'localhost' || location.hostname === '127.0.0.1') ? '/api' : 'https://script.google.com/macros/s/AKfycbwHVGrmqLh8rJa2TbQfbWqj6QW18PPeJIOBFWaXT0oXhkKvYvvWyjLY290XysKrQtJqsw/exec',
};
