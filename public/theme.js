// Light or dark. Follows the computer's setting until someone presses the button. Loaded first, so the page never flashes.
(() => {
  const KEY = 'tv-dashboard-theme', system = matchMedia('(prefers-color-scheme: dark)');
  let chosen = null;
  try { chosen = localStorage.getItem(KEY); } catch { /* storage is turned off */ }
  const isDark = () => (chosen === 'dark' || chosen === 'light' ? chosen === 'dark' : system.matches);
  const show = () => {
    const dark = isDark(), button = document.getElementById('theme');
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    if (!button) return;
    button.textContent = dark ? 'Light theme' : 'Dark theme';
    button.setAttribute('aria-label', `Change to ${dark ? 'light' : 'dark'} theme`);
  };
  show();
  system.addEventListener('change', show);
  document.addEventListener('DOMContentLoaded', () => {
    show();
    document.getElementById('theme').onclick = () => {
      chosen = isDark() ? 'light' : 'dark';
      try { localStorage.setItem(KEY, chosen); } catch { /* it still changes until the page is closed */ }
      show();
    };
  });
})();
