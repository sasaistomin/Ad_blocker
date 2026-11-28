'use strict';
(function () {
  const target = new URLSearchParams(location.search).get('url') || '';
  let valid = false;
  try {
    valid = /^https?:$/.test(new URL(target).protocol);
  } catch (_) {
    valid = false;
  }
  document.getElementById('url').textContent = target || '—';

  document.getElementById('back').addEventListener('click', () => {
    if (history.length > 1) history.back();
    else window.close();
  });

  const open = document.getElementById('open');
  open.disabled = !valid;
  open.addEventListener('click', async () => {
    if (!valid) return;
    await browser.runtime.sendMessage({ type: 'allowOnce', url: target });
    location.replace(target);
  });
})();
