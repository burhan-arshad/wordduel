// Original flat-vector avatars (64x64). Static markup only: the avatar name is used purely as a lookup key.
const A = {
  fox: `<circle cx="32" cy="32" r="32" fill="#2b1209"/>
    <path d="M10 6 27 20 9 31Z" fill="#ea580c"/><path d="M54 6 37 20 55 31Z" fill="#ea580c"/>
    <path d="M13 11 24 20 13 26Z" fill="#fed7aa"/><path d="M51 11 40 20 51 26Z" fill="#fed7aa"/>
    <path d="M9 29Q32 8 55 29Q53 54 32 60Q11 54 9 29Z" fill="#fb923c"/>
    <path d="M9 31Q24 33 32 54Q15 52 9 31Z" fill="#fff7ed"/><path d="M55 31Q40 33 32 54Q49 52 55 31Z" fill="#fff7ed"/>
    <circle cx="22" cy="33" r="3.2" fill="#1c1917"/><circle cx="42" cy="33" r="3.2" fill="#1c1917"/>
    <circle cx="23" cy="32" r="1" fill="#fff"/><circle cx="43" cy="32" r="1" fill="#fff"/>
    <ellipse cx="32" cy="51" rx="4.5" ry="3.2" fill="#1c1917"/>`,
  cat: `<circle cx="32" cy="32" r="32" fill="#18202e"/>
    <path d="M12 26 14 5 31 17Z" fill="#94a3b8"/><path d="M52 26 50 5 33 17Z" fill="#94a3b8"/>
    <path d="M16 20 17 11 25 17Z" fill="#f9a8d4"/><path d="M48 20 47 11 39 17Z" fill="#f9a8d4"/>
    <ellipse cx="32" cy="37" rx="21" ry="19" fill="#cbd5e1"/>
    <path d="M32 18v7M26 19l1 6M38 19l-1 6" stroke="#94a3b8" stroke-width="2.4" stroke-linecap="round"/>
    <ellipse cx="23.5" cy="35" rx="4" ry="5" fill="#4ade80"/><ellipse cx="40.5" cy="35" rx="4" ry="5" fill="#4ade80"/>
    <rect x="22.8" y="30" width="1.4" height="10" rx=".7" fill="#052e16"/><rect x="39.8" y="30" width="1.4" height="10" rx=".7" fill="#052e16"/>
    <path d="M29 43h6l-3 3.4Z" fill="#f472b6"/>
    <path d="M32 46.4v2.4M32 48.8q-3 3-6 1M32 48.8q3 3 6 1" stroke="#475569" stroke-width="1.4" fill="none" stroke-linecap="round"/>
    <path d="M6 39h13M7 45l12-3M58 39H45M57 45l-12-3" stroke="#f8fafc" stroke-width="1.5" stroke-linecap="round"/>`,
  owl: `<circle cx="32" cy="32" r="32" fill="#2a0f4a"/>
    <path d="M11 22 15 8 27 18Z" fill="#78350f"/><path d="M53 22 49 8 37 18Z" fill="#78350f"/>
    <ellipse cx="32" cy="37" rx="23" ry="22" fill="#b45309"/>
    <path d="M20 52Q32 63 44 52Q32 57 20 52Z" fill="#fde68a"/>
    <circle cx="22.5" cy="33" r="10" fill="#fef3c7"/><circle cx="41.5" cy="33" r="10" fill="#fef3c7"/>
    <circle cx="23.5" cy="34" r="5" fill="#111827"/><circle cx="40.5" cy="34" r="5" fill="#111827"/>
    <circle cx="25" cy="32" r="1.6" fill="#fff"/><circle cx="42" cy="32" r="1.6" fill="#fff"/>
    <path d="M27.5 40h9L32 49Z" fill="#f59e0b"/>`,
  panda: `<circle cx="32" cy="32" r="32" fill="#06352a"/>
    <circle cx="14" cy="15" r="9" fill="#111827"/><circle cx="50" cy="15" r="9" fill="#111827"/>
    <ellipse cx="32" cy="37" rx="23" ry="21" fill="#f8fafc"/>
    <ellipse cx="22" cy="34" rx="6.5" ry="8.5" transform="rotate(22 22 34)" fill="#111827"/>
    <ellipse cx="42" cy="34" rx="6.5" ry="8.5" transform="rotate(-22 42 34)" fill="#111827"/>
    <circle cx="23" cy="33" r="2.4" fill="#fff"/><circle cx="41" cy="33" r="2.4" fill="#fff"/>
    <ellipse cx="32" cy="43" rx="4.4" ry="3.2" fill="#111827"/>
    <path d="M27.5 48q4.5 4 9 0" stroke="#111827" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  lion: `<circle cx="32" cy="32" r="32" fill="#3a1503"/>
    <circle cx="14" cy="16" r="7" fill="#fbbf24"/><circle cx="50" cy="16" r="7" fill="#fbbf24"/>
    <circle cx="32" cy="35" r="28" fill="#b45309"/>
    <path d="M32 5l4 6 7-3 1 7 7 1-3 7 6 4-5 5 4 6-7 2 0 7-7-2-3 6-4-6-4 6-3-6-7 2 0-7-7-2 4-6-5-5 6-4-3-7 7-1 1-7 7 3Z" fill="#92400e" opacity=".55"/>
    <circle cx="32" cy="36" r="18" fill="#fbbf24"/>
    <circle cx="25.5" cy="32" r="2.8" fill="#1c1917"/><circle cx="38.5" cy="32" r="2.8" fill="#1c1917"/>
    <ellipse cx="32" cy="43" rx="8" ry="6" fill="#fef3c7"/>
    <path d="M28.5 38.5h7L32 43Z" fill="#7c2d12"/>
    <path d="M32 43v3M32 46q-3 2.6-5.5 0.6M32 46q3 2.6 5.5 0.6" stroke="#7c2d12" stroke-width="1.4" fill="none" stroke-linecap="round"/>`,
  frog: `<circle cx="32" cy="32" r="32" fill="#052e16"/>
    <ellipse cx="32" cy="41" rx="25" ry="18" fill="#4ade80"/>
    <circle cx="19" cy="23" r="10" fill="#4ade80"/><circle cx="45" cy="23" r="10" fill="#4ade80"/>
    <circle cx="19" cy="22" r="6.4" fill="#f0fdf4"/><circle cx="45" cy="22" r="6.4" fill="#f0fdf4"/>
    <circle cx="20" cy="23" r="3.2" fill="#052e16"/><circle cx="44" cy="23" r="3.2" fill="#052e16"/>
    <circle cx="28.5" cy="38" r="1.3" fill="#166534"/><circle cx="35.5" cy="38" r="1.3" fill="#166534"/>
    <path d="M15 42Q32 58 49 42" stroke="#14532d" stroke-width="3" fill="none" stroke-linecap="round"/>
    <circle cx="14" cy="46" r="3.6" fill="#f472b6" opacity=".7"/><circle cx="50" cy="46" r="3.6" fill="#f472b6" opacity=".7"/>`,
  robot: `<circle cx="32" cy="32" r="32" fill="#27272a"/>
    <path d="M32 5v9" stroke="#e5e7eb" stroke-width="3" stroke-linecap="round"/><circle cx="32" cy="5.5" r="4" fill="#ef4444"/>
    <rect x="4" y="27" width="8" height="15" rx="3.5" fill="#64748b"/><rect x="52" y="27" width="8" height="15" rx="3.5" fill="#64748b"/>
    <rect x="9" y="14" width="46" height="40" rx="11" fill="#cbd5e1"/>
    <rect x="15" y="23" width="34" height="16" rx="7" fill="#0f172a"/>
    <circle cx="25" cy="31" r="4.6" fill="#22d3ee"/><circle cx="39" cy="31" r="4.6" fill="#22d3ee"/>
    <circle cx="26.3" cy="29.7" r="1.4" fill="#fff"/><circle cx="40.3" cy="29.7" r="1.4" fill="#fff"/>
    <rect x="21" y="44" width="22" height="6" rx="3" fill="#0f172a"/>
    <path d="M27 44v6M32 44v6M37 44v6" stroke="#cbd5e1" stroke-width="1.4"/>`,
  alien: `<circle cx="32" cy="32" r="32" fill="#1b1442"/>
    <path d="M32 5C51 5 57 24 51 40 47 52 39 59 32 59 25 59 17 52 13 40 7 24 13 5 32 5Z" fill="#a3e635"/>
    <path d="M13 28Q24 22 30 36 17 43 13 28Z" fill="#111827"/><path d="M51 28Q40 22 34 36 47 43 51 28Z" fill="#111827"/>
    <circle cx="22" cy="31" r="2" fill="#fff" opacity=".85"/><circle cx="42" cy="31" r="2" fill="#fff" opacity=".85"/>
    <circle cx="30" cy="46" r="1" fill="#3f6212"/><circle cx="34" cy="46" r="1" fill="#3f6212"/>
    <path d="M27 51q5 3 10 0" stroke="#3f6212" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  ghost: `<circle cx="32" cy="32" r="32" fill="#111827"/>
    <path d="M11 57V28C11 14 20 7 32 7s21 7 21 21v29l-7-6-7 6-7-6-7 6-7-6Z" fill="#f1f5f9"/>
    <ellipse cx="24" cy="29" rx="4" ry="5.6" fill="#0f172a"/><ellipse cx="40" cy="29" rx="4" ry="5.6" fill="#0f172a"/>
    <circle cx="25.2" cy="27" r="1.4" fill="#fff"/><circle cx="41.2" cy="27" r="1.4" fill="#fff"/>
    <ellipse cx="32" cy="41" rx="4" ry="5" fill="#0f172a"/>
    <circle cx="17" cy="38" r="3.4" fill="#fda4af" opacity=".7"/><circle cx="47" cy="38" r="3.4" fill="#fda4af" opacity=".7"/>`,
  dragon: `<circle cx="32" cy="32" r="32" fill="#3b0a0a"/>
    <path d="M17 24 8 5l18 10Z" fill="#fde047"/><path d="M47 24 56 5 38 15Z" fill="#fde047"/>
    <path d="M9 31Q9 13 32 13T55 31Q55 49 45 55L19 55Q9 49 9 31Z" fill="#22c55e"/>
    <path d="M32 14v9M25 16l2 7M39 16l-2 7" stroke="#15803d" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="32" cy="46" rx="15" ry="10" fill="#86efac"/>
    <circle cx="27" cy="45" r="1.7" fill="#14532d"/><circle cx="37" cy="45" r="1.7" fill="#14532d"/>
    <ellipse cx="21" cy="31" rx="5.4" ry="4.4" fill="#fde047"/><ellipse cx="43" cy="31" rx="5.4" ry="4.4" fill="#fde047"/>
    <rect x="20.2" y="27" width="1.7" height="8" rx=".8" fill="#1c1917"/><rect x="42.2" y="27" width="1.7" height="8" rx=".8" fill="#1c1917"/>
    <path d="M15 24l11 4M49 24l-11 4" stroke="#14532d" stroke-width="2.4" stroke-linecap="round"/>`,
  penguin: `<circle cx="32" cy="32" r="32" fill="#0a3a5c"/>
    <ellipse cx="32" cy="36" rx="23" ry="25" fill="#0f172a"/>
    <path d="M32 14C20 14 14 26 15 40 16 53 24 59 32 59S48 53 49 40C50 26 44 14 32 14Z" fill="#f8fafc"/>
    <path d="M15 27Q32 36 49 27 52 16 32 8 12 16 15 27Z" fill="#0f172a"/>
    <circle cx="24" cy="29" r="5.6" fill="#f8fafc"/><circle cx="40" cy="29" r="5.6" fill="#f8fafc"/>
    <circle cx="25" cy="30" r="2.6" fill="#0f172a"/><circle cx="39" cy="30" r="2.6" fill="#0f172a"/>
    <path d="M25.5 37Q32 32 38.5 37 32 46 25.5 37Z" fill="#f59e0b"/>
    <ellipse cx="22" cy="59" rx="7" ry="3" fill="#f59e0b"/><ellipse cx="42" cy="59" rx="7" ry="3" fill="#f59e0b"/>`,
  octopus: `<circle cx="32" cy="32" r="32" fill="#3b0764"/>
    <rect x="8" y="30" width="9" height="27" rx="4.5" fill="#c084fc"/><rect x="19" y="32" width="9" height="28" rx="4.5" fill="#c084fc"/>
    <rect x="30" y="32" width="9" height="28" rx="4.5" fill="#c084fc"/><rect x="41" y="32" width="9" height="28" rx="4.5" fill="#c084fc"/>
    <rect x="52" y="30" width="6" height="22" rx="3" fill="#c084fc"/>
    <path d="M8 36C8 14 19 6 32 6s24 8 24 30Z" fill="#d8b4fe"/>
    <circle cx="23" cy="29" r="7" fill="#faf5ff"/><circle cx="41" cy="29" r="7" fill="#faf5ff"/>
    <circle cx="24" cy="30" r="3.4" fill="#3b0764"/><circle cx="40" cy="30" r="3.4" fill="#3b0764"/>
    <circle cx="25.2" cy="28.6" r="1.2" fill="#fff"/><circle cx="41.2" cy="28.6" r="1.2" fill="#fff"/>
    <path d="M27 41q5 4 10 0" stroke="#6b21a8" stroke-width="2" fill="none" stroke-linecap="round"/>
    <circle cx="16" cy="38" r="3" fill="#f0abfc" opacity=".6"/><circle cx="48" cy="38" r="3" fill="#f0abfc" opacity=".6"/>`,
};
const FALLBACK = '<circle cx="32" cy="32" r="32" fill="#3f3f46"/><circle cx="32" cy="26" r="10" fill="#a1a1aa"/><path d="M12 56Q32 34 52 56Z" fill="#a1a1aa"/>';

export const AVATAR_NAMES = Object.keys(A);

/** Returns a <span class="avatar"> holding an inline SVG. `size` in px. */
export function avatar(name, size = 40) {
  const t = document.createElement('template');
  t.innerHTML = `<span class="avatar" role="img" aria-label="${A[name] ? name : 'player'} avatar" style="--s:${Number(size) || 40}px"><svg viewBox="0 0 64 64" aria-hidden="true">${A[name] || FALLBACK}</svg></span>`;
  return t.content.firstChild;
}
