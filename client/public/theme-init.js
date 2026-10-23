// Applies the saved theme before first paint (external file so a strict CSP can forbid inline scripts).
try {
  var t = localStorage.getItem('rf.theme') || 'system';
  var d = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  if (d) document.documentElement.classList.add('dark');
} catch (e) {}
