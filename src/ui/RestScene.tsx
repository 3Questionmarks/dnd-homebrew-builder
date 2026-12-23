import { useId } from 'react'
import type { RestKind } from './RestPanel'

// A picture for each kind of rest, drawn in the theme's colours (.rs- in index.css): a campfire at dusk, a tent under
// the moon, and an inn at sunrise.

const STARS = [[18, 14, 1], [38, 26, .7], [58, 10, .9], [80, 22, .7], [96, 8, 1], [30, 42, .6], [146, 44, .8], [70, 36, .6], [150, 12, .7], [8, 34, .7]]

export function RestScene({ kind }: { kind: RestKind }) {
  const id = useId(), sky = `${id}sky`, glow = `${id}glow`
  return (
    <svg className="rest-scene" viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="rs-sky1" /><stop offset={kind === 'full' ? .4 : .8} className="rs-sky2" />{kind !== 'long' && <stop offset={kind === 'full' ? .8 : 1} className="rs-dawn" />}
        </linearGradient>
        <radialGradient id={glow}><stop offset="0" className="rs-glow1" /><stop offset="1" className="rs-glow2" /></radialGradient>
      </defs>
      <rect width="160" height="100" fill={`url(#${sky})`} />
      {kind === 'short' && <>
        <path className="rs-far" d="M0 62 L22 44 L40 57 L66 34 L92 58 L116 42 L138 56 L160 46 V100 H0Z" />
        <path className="rs-mid" d="M0 100 V72 l7 -17 7 14 6 -20 8 22 6 -12 7 16 H118 l6 -15 7 13 7 -22 8 20 6 -12 8 18 V100Z" />
        <path className="rs-near" d="M0 82 Q80 70 160 82 V100 H0Z" />
        <circle cx="80" cy="72" r="38" fill={`url(#${glow})`} />
        <g className="rs-flame">
          <path className="rs-warm" d="M80 46 C84 56 94 62 92 73 C91 81 86 84 80 84 C74 84 69 81 68 73 C67 66 73 64 74 57 C77 59 78 61 78 63 C81 58 81 52 80 46Z" />
          <path className="rs-light" d="M81 63 C83 69 87 72 86 77 C85 82 83 84 80 84 C77 84 74 82 74 77 C74 73 78 71 81 63Z" />
        </g>
        <path className="rs-near" d="M62 82 l35 6 -1 5 -35 -6Z M98 82 l-35 6 1 5 35 -6Z" />
      </>}
      {kind === 'long' && <>
        <g>{STARS.map(([x, y, r]) => <circle key={x} className="rs-light rs-star" cx={x} cy={y} r={r * 1.3} />)}</g>
        <circle cx="123" cy="26" r="30" fill={`url(#${glow})`} opacity=".45" />
        <path className="rs-light" d="M126 12 A15 15 0 1 0 137 34 A12.5 12.5 0 0 1 126 12Z" />
        <path className="rs-far" d="M0 70 L28 50 L52 66 L84 46 L118 68 L142 54 L160 64 V100 H0Z" />
        <path className="rs-near" d="M0 82 Q80 74 160 82 V100 H0Z" />
        <circle cx="70" cy="78" r="34" fill={`url(#${glow})`} opacity=".6" />
        <path className="rs-mid" d="M70 48 L104 87 H36Z" />
        <path className="rs-warm" d="M70 56 L82 87 H58Z" /><path className="rs-light" d="M70 66 L76 87 H64Z" />
        <path className="rs-near" d="M69 44 h2 v12 h-2Z M126 87 l8 -26 8 26Z M138 88 l7 -20 7 20Z" />
      </>}
      {kind === 'full' && <>
        <g className="rs-sun"><circle cx="112" cy="58" r="44" fill={`url(#${glow})`} /><circle className="rs-light" cx="112" cy="58" r="15" /></g>
        <path className="rs-far" d="M0 66 Q34 48 70 62 T160 58 V100 H0Z" />
        <path className="rs-smoke" d="M69 34 q-5 -6 0 -11 t1 -12" />
        <path className="rs-near" d="M65 37 h8 v16 h-8Z M20 62 L49 36 L78 62 H73 V90 H25 V62Z" />
        <path className="rs-mid" d="M73 66 H97 L103 76 H98 V90 H73Z" />
        <path className="rs-warm" d="M32 66 h9 v9 h-9Z M57 66 h9 v9 h-9Z M83 79 h8 v7 h-8Z M45 50 h8 v7 h-8Z" />
        <path className="rs-light" d="M45 90 V79 a4.5 4.5 0 0 1 9 0 V90Z" />
        <path className="rs-near" d="M0 86 Q80 78 160 88 V100 H0Z" />
      </>}
    </svg>
  )
}
