/**
 * Full page load, used only when signing in or out. Client-side navigation keeps earlier
 * pages and cached data in memory, which must not cross from one session to another.
 */
export function reloadTo(path: "/" | "/login") {
  window.location.assign(path);
}
