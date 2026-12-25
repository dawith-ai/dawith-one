// Runs before the first paint, so the page never flashes in the wrong colours or size.
const root = document.documentElement, night = matchMedia('(prefers-color-scheme: dark)');
const look = () => { const t = localStorage.theme || 'light', z = { 2: 1.15, 3: 1.3 }[localStorage.zoom] || 1; root.dataset.theme = t === 'auto' ? (night.matches ? 'dark' : 'light') : t; root.style.zoom = z === 1 ? '' : z; root.style.setProperty('--z', z); };
look(); night.addEventListener('change', look); addEventListener('look', look);
