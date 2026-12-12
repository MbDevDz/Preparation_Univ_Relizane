(function () {
  var KEY = 'relizane-theme';
  var root = document.documentElement;
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function preferred() {
    var s = stored();
    if (s === 'dark' || s === 'light') { return s; }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function apply(theme) {
    root.setAttribute('data-theme', theme);
    root.style.colorScheme = theme;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) { meta.setAttribute('content', theme === 'dark' ? '#0f1822' : '#17344f'); }
    document.querySelectorAll('.theme-toggle').forEach(function (b) {
      b.setAttribute('aria-pressed', theme === 'dark' ? 'true' : 'false');
      b.textContent = theme === 'dark' ? '☀' : '☾';
      b.setAttribute('title', theme === 'dark' ? 'Light mode' : 'Dark mode');
      b.setAttribute('aria-label', theme === 'dark' ? 'Light mode' : 'Dark mode');
    });
  }
  apply(preferred());
  document.addEventListener('DOMContentLoaded', function () {
    var header = document.querySelector('.site-header, .admin-topbar, .login-header');
    if (!header || header.querySelector('.theme-toggle')) { return; }
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-toggle';
    btn.setAttribute('data-no-translate', '');
    var picker = header.querySelector('.language-picker');
    if (picker) { picker.insertAdjacentElement('beforebegin', btn); }
    else { (header.querySelector('.main-nav, .partner-logos, .admin-partners') || header).append(btn); }
    btn.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, next); } catch (e) {}
      apply(next);
    });
    apply(root.getAttribute('data-theme') || 'light');
  });
})();