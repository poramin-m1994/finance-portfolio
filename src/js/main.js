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

/* ---------- Collapsible sidebar nav groups ---------- */

const SIDEBAR_COLLAPSE_STORAGE_KEY = 'fp_sidebar_collapsed';

function readCollapsedNavGroups() {
  try {
    const raw = localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function writeCollapsedNavGroups(collapsedSet) {
  try {
    localStorage.setItem(
      SIDEBAR_COLLAPSE_STORAGE_KEY,
      JSON.stringify([...collapsedSet]),
    );
  } catch {
    // ignore storage quota errors
  }
}

function setNavGroupCollapsed(groupId, isCollapsed) {
  const btn = document.querySelector(`[data-nav-group-toggle="${groupId}"]`);
  const panel = document.querySelector(`[data-nav-group-panel="${groupId}"]`);
  const chevron = document.querySelector(`[data-nav-group-chevron="${groupId}"]`);
  if (!btn || !panel) return;

  btn.setAttribute('aria-expanded', String(!isCollapsed));
  panel.classList.toggle('hidden', isCollapsed);
  if (chevron) {
    chevron.classList.toggle('-rotate-90', isCollapsed);
  }
}

function initCollapsibleNavGroups() {
  const collapsed = readCollapsedNavGroups();
  document.querySelectorAll('[data-nav-group-toggle]').forEach((btn) => {
    const groupId = btn.getAttribute('data-nav-group-toggle');
    if (!groupId) return;
    const panel = document.querySelector(`[data-nav-group-panel="${groupId}"]`);
    const hasActiveLink = Boolean(panel && panel.querySelector('[aria-current="page"]'));
    // Always expand the group containing the current active page on load
    const shouldCollapse = !hasActiveLink && collapsed.has(groupId);
    setNavGroupCollapsed(groupId, shouldCollapse);
  });
}

document.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-nav-group-toggle]');
  if (!btn) return;
  const groupId = btn.getAttribute('data-nav-group-toggle');
  if (!groupId) return;

  const isCurrentlyExpanded = btn.getAttribute('aria-expanded') !== 'false';
  const nextCollapsed = isCurrentlyExpanded;
  setNavGroupCollapsed(groupId, nextCollapsed);

  const collapsed = readCollapsedNavGroups();
  if (nextCollapsed) {
    collapsed.add(groupId);
  } else {
    collapsed.delete(groupId);
  }
  writeCollapsedNavGroups(collapsed);
});

initCollapsibleNavGroups();

/* ---------- Desktop collapsible sidebar ---------- */

const DESKTOP_SIDEBAR_STORAGE_KEY = 'fp_sidebar_desktop_collapsed';

function syncDesktopSidebarToggleUI() {
  const isCollapsed = document.documentElement.classList.contains('sidebar-collapsed');
  document.querySelectorAll('[data-sidebar-toggle]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(isCollapsed));
    const label = isCollapsed ? 'แสดงแถบเมนูด้านข้าง' : 'ซ่อนแถบเมนูด้านข้าง';
    btn.setAttribute('title', label);
    btn.setAttribute('aria-label', label);
    const collapseIcon = btn.querySelector('[data-sidebar-icon-collapse]');
    const expandIcon = btn.querySelector('[data-sidebar-icon-expand]');
    if (collapseIcon) collapseIcon.classList.toggle('hidden', isCollapsed);
    if (expandIcon) expandIcon.classList.toggle('hidden', !isCollapsed);
  });
}

document.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-sidebar-toggle]');
  if (!btn) return;
  const nextCollapsed = !document.documentElement.classList.contains('sidebar-collapsed');
  document.documentElement.classList.toggle('sidebar-collapsed', nextCollapsed);
  try {
    localStorage.setItem(DESKTOP_SIDEBAR_STORAGE_KEY, String(nextCollapsed));
  } catch {
    // ignore storage quota errors
  }
  syncDesktopSidebarToggleUI();
  // Trigger resize so ECharts canvases smoothly refit the expanded/collapsed width
  window.dispatchEvent(new Event('resize'));
  window.setTimeout(() => window.dispatchEvent(new Event('resize')), 240);
});

syncDesktopSidebarToggleUI();
