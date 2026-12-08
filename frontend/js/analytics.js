// Google Analytics 4 events. gtag() is defined by the snippet in index.html.
// Analytics must never break the app (e.g. when an ad blocker removes gtag.js),
// so these helpers never throw.

export function trackEvent(name, params = {}) {
  try {
    if (typeof window.gtag === 'function') window.gtag('event', name, params);
  } catch (err) {
    console.warn('analytics:', err);
  }
}

// Custom event: sent after a photo has reached storage successfully.
export function trackUploadPhoto(file) {
  trackEvent('upload_photo', {
    file_type: file.type || 'unknown',
    file_size_kb: Math.round(file.size / 1024),
  });
}

// GA4 recommended event for sign-in.
export function trackLogin() {
  trackEvent('login', { method: 'Microsoft Entra ID' });
}
