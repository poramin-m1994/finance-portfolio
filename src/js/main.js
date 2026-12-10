// importing Hummingbird also wires up every data-bs-* component on the page
import '@hummingbirdui/hummingbird';

// placeholder links (href="#") shouldn't jump to the top of the page
document.addEventListener('click', (event) => {
  if (event.target.closest('a[href="#"]')) event.preventDefault();
});

/* ---------- Theme switcher (Light / Dark) ---------- */

const THEME_STORAGE_KEY = 'fp_theme';

function syncThemeToggleUI() {
  const isDark = document.documentElement.classList.contains('dark');
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(isDark));
    btn.setAttribute('title', isDark ? 'สลับเป็นธีมสว่าง' : 'สลับเป็นธีมมืด');
    const moonIcon = btn.querySelector('[data-theme-icon-dark]');
    const sunIcon = btn.querySelector('[data-theme-icon-light]');
    if (moonIcon) moonIcon.classList.toggle('hidden', isDark);
    if (sunIcon) sunIcon.classList.toggle('hidden', !isDark);
  });
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  document.documentElement.classList.toggle('dark', isDark);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
  } catch {
    // ignore storage quota errors
  }
  syncThemeToggleUI();
  window.dispatchEvent(new CustomEvent('fp:theme-changed', { detail: { theme: isDark ? 'dark' : 'light' } }));
}

document.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-theme-toggle]');
  if (!btn) return;
  const isDark = document.documentElement.classList.contains('dark');
  applyTheme(isDark ? 'light' : 'dark');
});

syncThemeToggleUI();
