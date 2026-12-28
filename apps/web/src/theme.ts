// Runs before the page is painted, so nobody sees a flash of the wrong colours.
// Dark unless this browser chose light. No imports: it loads as a plain script.
try {
  if (localStorage.getItem('st:theme') === '"light"') document.documentElement.dataset.theme = 'light'
} catch {
  // Storage is refused in some private windows. Dark it is.
}
