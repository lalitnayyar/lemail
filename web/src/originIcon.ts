/** Deterministic icon + color per email address for visual segregation on the board. */
const GLYPHS = ['✈', '🛫', '🛬', '🛩', '🚀', '🛰', '✉', '📮', '📬', '📫', '📨', '🗂'];
const COLORS = ['#f5c542', '#7ecfff', '#4ade80', '#f472b6', '#a78bfa', '#fb923c', '#34d399', '#f87171', '#e879f9', '#38bdf8'];

export function originIcon(email: string): { glyph: string; color: string } {
  let h = 0;
  for (let i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) >>> 0;
  return { glyph: GLYPHS[h % GLYPHS.length], color: COLORS[(h >> 4) % COLORS.length] };
}
