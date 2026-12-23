/* Shared external filter script for compare/index.html and pricing/index.html (CSP-safe) */
(() => {
  'use strict';
  const input = document.getElementById('dir-search');
  const count = document.getElementById('dir-count');
  const cards = Array.from(document.querySelectorAll('#dir-grid .compare-dir-card'));
  const unitLabel = count ? count.dataset.unit || 'items' : 'items';

  if (!input) return;

  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    let visible = 0;
    cards.forEach((card) => {
      const hay = (card.dataset.search || '').toLowerCase();
      const show = !q || hay.includes(q);
      card.style.display = show ? '' : 'none';
      if (show) visible += 1;
    });
    if (count) {
      count.textContent = `${visible} ${unitLabel}`;
    }
  });
})();
