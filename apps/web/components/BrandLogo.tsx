import type { CSSProperties } from 'react';

type BrandLogoProps = {
  /** Wordmark cap size in px. The slogan and divider scale with it. */
  size?: number;
  /** Show the divider + "Split · Spend · Save" stack. Drop it below ~360px of width. */
  slogan?: boolean;
  /** `dark` = for dark backgrounds (green + orange). `light` = all brand black, for light backgrounds. */
  tone?: 'dark' | 'light';
  className?: string;
};

const GREEN = '#A3C559';
const ORANGE = '#F58A1F';
const BLACK = '#11150F';
const SAGE = '#9CA88A';
const LINE = '#3A4130';

/** The Richingness wordmark: R mark + "ichingness", with the orange i dot. */
export function BrandLogo({ size = 32, slogan = false, tone = 'dark', className = '' }: BrandLogoProps) {
  const light = tone === 'light';
  const ink = light ? BLACK : GREEN;
  const accent = light ? BLACK : ORANGE;

  const wordmark: CSSProperties = {
    fontFamily: 'var(--font-brand)',
    fontWeight: 700,
    letterSpacing: '-0.015em',
    fontSize: size,
    lineHeight: 1,
    whiteSpace: 'nowrap',
    color: ink,
  };

  const sloganLine: CSSProperties = {
    display: 'block',
    fontSize: size * 0.25,
    lineHeight: 1,
    letterSpacing: size * 0.081,
    marginRight: -size * 0.081,
    whiteSpace: 'nowrap',
  };

  return (
    <span
      role="img"
      aria-label={slogan ? 'Richingness. Split. Spend. Save.' : 'Richingness'}
      className={`inline-flex items-start select-none ${className}`}
    >
      <span style={wordmark} aria-hidden="true">
        <img
          src={light ? '/brand/r-mark-black.png' : '/brand/r-mark.png'}
          alt=""
          draggable={false}
          style={{ height: '1.06em', width: 'auto', verticalAlign: 'baseline', marginRight: '0.02em', display: 'inline' }}
        />
        <span>ich</span>
        <span style={{ position: 'relative', display: 'inline-block', color: accent }}>
          i
          <span style={{ position: 'absolute', left: 0, top: 0, color: ink, WebkitTextStroke: `0.012em ${ink}` }}>ı</span>
        </span>
        <span>ngness</span>
      </span>

      {slogan && (
        <>
          <span
            aria-hidden="true"
            style={{ flex: 'none', width: 1, height: size * 1.06, margin: `0 ${size * 0.3}px`, background: light ? '#B7BBAE' : LINE }}
          />
          <span
            aria-hidden="true"
            style={{
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              height: size * 1.133,
              marginTop: -size * 0.03,
              fontFamily: 'var(--font-brand)',
              fontWeight: 500,
              textTransform: 'uppercase',
              color: light ? BLACK : SAGE,
            }}
          >
            {['plit', 'pend', 'ave'].map((rest) => (
              <span key={rest} style={sloganLine}>
                <span style={{ color: accent }}>S</span>
                <span style={{ fontSize: size * 0.18 }}>{rest}</span>
              </span>
            ))}
          </span>
        </>
      )}
    </span>
  );
}

/** The square app icon (black R on green), for compact spots like the sidebar. */
export function BrandMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src="/brand/app-icon.png"
      alt="Richingness"
      width={size}
      height={size}
      draggable={false}
      className={`shrink-0 select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
