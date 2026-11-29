/**
 * Welcome-screen illustration, drawn in the brand palette with no text or numbers:
 * a budget card splitting money into three categories, with a growth chart,
 * a "done" check and a rupee coin floating around it.
 */
export function HeroIllustration({ className = '' }: { className?: string }) {
  // Each row: category dot colour, label-line width, bar fill (0–1), bar colour.
  const rows = [
    { y: 188, dot: '#A3C559', label: 58, fill: 0.82, bar: '#A3C559' },
    { y: 236, dot: '#F58A1F', label: 76, fill: 0.95, bar: '#F58A1F' },
    { y: 284, dot: '#9CA88A', label: 48, fill: 0.46, bar: '#A3C559' },
  ];

  return (
    <svg viewBox="0 0 400 400" className={className} role="img" aria-label="A budget split into three categories">
      <defs>
        <radialGradient id="hero-glow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#A3C559" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#A3C559" stopOpacity="0" />
        </radialGradient>
        <filter id="hero-shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="10" stdDeviation="14" floodColor="#000" floodOpacity="0.45" />
        </filter>
      </defs>

      <circle cx="200" cy="200" r="190" fill="url(#hero-glow)" />

      {/* Budget card */}
      <g filter="url(#hero-shadow)">
        <rect x="88" y="78" width="224" height="250" rx="26" fill="#171C14" stroke="#2A2F25" strokeWidth="1.5" />
      </g>

      {/* Header: small label line + big balance pill + ring showing how much is planned */}
      <rect x="112" y="104" width="64" height="8" rx="4" fill="#3A4130" />
      <rect x="112" y="124" width="112" height="20" rx="10" fill="#EEF3E3" opacity="0.9" />
      <circle cx="270" cy="128" r="18" fill="none" stroke="#2A2F25" strokeWidth="6" />
      <circle
        cx="270" cy="128" r="18" fill="none" stroke="#A3C559" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={`${2 * Math.PI * 18 * 0.72} ${2 * Math.PI * 18}`}
        transform="rotate(-90 270 128)"
      />

      {/* Category rows */}
      {rows.map((r) => (
        <g key={r.y}>
          <circle cx="118" cy={r.y} r="6" fill={r.dot} />
          <rect x="132" y={r.y - 4} width={r.label} height="8" rx="4" fill="#3A4130" />
          <rect x="112" y={r.y + 14} width="176" height="8" rx="4" fill="#2A2F25" />
          <rect x="112" y={r.y + 14} width={176 * r.fill} height="8" rx="4" fill={r.bar} />
        </g>
      ))}

      {/* Growth chart chip */}
      <g filter="url(#hero-shadow)">
        <rect x="266" y="44" width="104" height="72" rx="18" fill="#1E2419" stroke="#3A4130" strokeWidth="1.5" />
      </g>
      <polyline points="282,98 302,84 318,90 340,66 354,60" fill="none" stroke="#A3C559" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="354" cy="60" r="4.5" fill="#A3C559" />

      {/* Done check chip */}
      <g filter="url(#hero-shadow)">
        <circle cx="70" cy="252" r="26" fill="#1E2419" stroke="#3A4130" strokeWidth="1.5" />
      </g>
      <circle cx="70" cy="252" r="14" fill="#A3C559" />
      <path d="M63.5 252.5l4.5 4.5 8.5-9" fill="none" stroke="#11150F" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />

      {/* Rupee coin */}
      <g filter="url(#hero-shadow)">
        <circle cx="312" cy="334" r="30" fill="#F58A1F" />
      </g>
      <circle cx="312" cy="334" r="23" fill="none" stroke="#11150F" strokeOpacity="0.25" strokeWidth="2" />
      <text x="312" y="345" fontSize="30" fontWeight="700" fill="#11150F" textAnchor="middle" style={{ fontFamily: 'var(--font-brand), sans-serif' }}>₹</text>

      {/* Sparkles */}
      <path d="M70 108l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" fill="#A3C559" opacity="0.8" />
      <circle cx="358" cy="176" r="4" fill="#F58A1F" opacity="0.8" />
      <circle cx="52" cy="330" r="3" fill="#9CA88A" opacity="0.6" />
    </svg>
  );
}
