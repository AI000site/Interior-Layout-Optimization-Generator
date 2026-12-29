import type { Room } from '../engine/model'

// Top-view furniture symbols in cm, drawn independently of room labels and walls.
function Plant({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`} stroke="#73977b" strokeWidth="1.5">
      <circle r="22" fill="#f9fbf1" />
      <circle r="18" fill="#dae8cc" />
      {[0, 50, 102, 158, 201, 257, 316].map((a, i) => (
        <g key={a} transform={`rotate(${a}) scale(${i % 3 === 0 ? 1.08 : 0.9})`}>
          <path d="M0 2 Q-21 -10 -5 -31 Q10 -30 0 2Z" fill={i % 2 ? '#bed7a5' : '#a1c78d'} />
          <path d="M0 -2L-4 -24" fill="none" />
        </g>
      ))}
      <circle r="5" fill="#8ab07e" />
    </g>
  )
}
function Cabinet({ x, y, w, h, n = 3 }: { x: number; y: number; w: number; h: number; n?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={w} height={h} rx="2" />
      {Array.from({ length: n }).map((_, i) =>
        w > h ? (
          <path key={i} d={`M${(i * w) / n} 0v${h}l${w / n} -${h} M${((i + 0.5) * w) / n - 5} ${h - 5}h10`} />
        ) : (
          <path
            key={i}
            d={`M0 ${(i * h) / n}h${w}L0 ${((i + 1) * h) / n} M${w - 5} ${((i + 0.5) * h) / n - 5}v10`}
          />
        ),
      )}
    </g>
  )
}
function Bed({ wide = false }: { wide?: boolean }) {
  const h = wide ? 174 : 151
  return (
    <g>
      <rect x="-4" y="-4" width="210" height={h + 8} rx="5" fill="#e4eaf0" />
      <rect width="202" height={h} rx="7" />
      <rect x="191" y="-6" width="16" height={h + 12} rx="3" fill="#d6e0eb" />
      {[0, 1].map((i) => (
        <rect
          key={i}
          x="147"
          y={9 + (i * h) / 2}
          width="37"
          height={h / 2 - 18}
          rx="9"
          transform={`rotate(${i ? 3 : -2} 165 ${h * (i ? 0.75 : 0.25)})`}
          fill="#fdfdfd"
        />
      ))}
      <path d={`M0 3H140Q135 ${h / 2} 140 ${h - 3}H0Z`} fill="#f6f8fb" />
      <path d={`M122 2Q116 ${h / 2} 122 ${h - 2}H142Q136 ${h / 2} 142 2Z`} fill="#e1e8f1" />
      <path
        d={`M7 3L36 30M7 ${h - 3}L29 ${h - 24}M137 4L123 15M137 ${h - 4}L123 ${h - 15}`}
        strokeWidth="1.2"
        strokeOpacity=".6"
      />
      {[-55, h + 9].map((y) => (
        <g key={y}>
          <rect x="159" y={y} width="47" height="46" rx="4" />
          <circle cx="182" cy={y + 23} r="12" fill="#fff9ec" />
          <circle cx="182" cy={y + 23} r="4" />
        </g>
      ))}
    </g>
  )
}
function Bedroom({ master }: { master: boolean }) {
  return master ? (
    <>
      <Cabinet x={10} y={145} w={55} h={178} />
      <g transform="translate(264 78)">
        <Bed wide />
      </g>
      <g transform="translate(141 10)">
        <rect width="121" height="48" rx="3" />
        <rect x="34" y="36" width="49" height="39" rx="11" />
        <path d="M34 68h49" />
      </g>
      <Plant x={111} y={281} size={1.02} />
    </>
  ) : (
    <>
      <Cabinet x={11} y={16} w={51} h={155} />
      <g transform="translate(110 65) scale(.99 .96)">
        <Bed />
      </g>
      <g transform="translate(76 12)">
        <rect width="152" height="34" rx="3" />
        <rect x="23" y="23" width="41" height="28" rx="6" />
        <path d="M23 45h41" fill="none" />
      </g>
    </>
  )
}
function Kitchen() {
  return (
    <>
      <path d="M10 10H290V69H69V283H10Z" />
      <path d="M10 10L69 69 M189 10V69M10 100H69M10 212H69" />
      <rect x="84" y="17" width="77" height="44" rx="6" />
      <rect x="89" y="22" width="44" height="34" rx="4" />
      <circle cx="111" cy="39" r="4" />
      <path d="M141 23v32M147 23v32M153 23v32M110 14v15" strokeWidth="2.7" />
      <rect x="18" y="113" width="43" height="86" rx="4" fill="#ecf4f0" />
      {[135, 176].map((y) => (
        <g key={y}>
          <circle cx="39" cy={y} r="14" />
          <circle cx="39" cy={y} r="7" />
          <path d={`M39 ${y - 17}v34M22 ${y}h34`} fill="none" />
        </g>
      ))}
      <rect x="221" y="10" width="69" height="66" rx="5" />
      <path d="M227 69h56M258 69v7" strokeWidth="3" />
      <Plant x={37} y={255} size={0.57} />
    </>
  )
}
function Bath({ ensuite }: { ensuite: boolean }) {
  return (
    <>
      <g transform={ensuite ? 'translate(12 12) scale(.82 1)' : 'translate(13 14)'}>
        <rect width="84" height="52" rx="3" />
        <rect x="10" y="8" width="64" height="37" rx="12" />
        <circle cx="42" cy="26" r="3.5" />
        <path d="M42 2v14" strokeWidth="3.5" />
      </g>
      <g transform={ensuite ? 'translate(12 256) rotate(-90)' : 'translate(166 37) rotate(90)'}>
        <rect x="-3" width="46" height="16" rx="3" />
        <path d="M0 16H40V43C40 77 0 77 0 43Z" />
        <ellipse cx="20" cy="41" rx="14" ry="19" fill="#eaf5f7" />
      </g>
      {ensuite && (
        <g transform="translate(91 211)">
          <rect width="77" height="91" fill="#eff8f9" />
          <path d="M0 0L77 91M77 0L0 91" strokeWidth="1" />
          <path d="M61 91v-22" strokeWidth="3" />
          <circle cx="61" cy="69" r="8" />
        </g>
      )}
    </>
  )
}
function Dining() {
  return (
    <>
      <g transform="translate(140 198)">
        {[-1, 1].map((s) => (
          <g key={s} transform={`scale(${s} ${s})`}>
            {[-46, 46].map((t) => (
              <g key={t} transform={`translate(36 ${t - 26})`}>
                <rect width="49" height="52" rx="12" />
                <path d="M42 2Q50 26 42 50" fill="none" />
              </g>
            ))}
            <rect x="-26" y="70" width="52" height="49" rx="12" />
            <path d="M-24 110Q0 120 24 110" fill="none" />
          </g>
        ))}
        <rect x="-50" y="-88" width="100" height="176" rx="14" fill="#fffdf8" strokeWidth="2.4" />
        <circle r="18" fill="#f5efe5" />
        <circle r="11" />
        <path d="M-7 1L6 -6L3 7Z" fill="#c6d9ad" />
      </g>
      <Plant x={42} y={434} size={1.05} />
    </>
  )
}
function Living() {
  return (
    <>
      <rect x="44" y="171" width="264" height="266" rx="8" fill="#f7e7ce" strokeOpacity=".6" />
      <rect
        x="50"
        y="178"
        width="251"
        height="252"
        rx="5"
        fill="none"
        strokeDasharray="4 5"
        strokeOpacity=".55"
      />
      <g transform="translate(16 174)">
        <rect width="89" height="253" rx="14" fill="#f6eee2" />
        {[0, 1, 2].map((i) => (
          <rect key={i} x="17" y={14 + i * 76} width={i === 2 ? 127 : 69} height="74" rx="10" />
        ))}
        <rect width="22" height="250" rx="10" fill="#f4ede2" />
        <rect y="-2" width="95" height="22" rx="8" />
        <rect y="232" width="146" height="22" rx="8" />
        <rect x="25" y="29" width="35" height="37" rx="5" transform="rotate(14 42 47)" fill="#eee4d1" />
        <rect x="25" y="183" width="36" height="36" rx="5" transform="rotate(-16 43 201)" fill="#f0e4cc" />
      </g>
      <rect x="169" y="235" width="69" height="119" rx="17" fill="#fffdf6" />
      <circle cx="204" cy="266" r="13" fill="#f5e8d1" />
      <path d="M186 315h31v23h-31z" transform="rotate(-8 201 327)" />
      <rect x="343" y="190" width="45" height="203" rx="3" />
      <rect x="352" y="225" width="10" height="133" rx="2" fill="#b3ac9e" />
      <Plant x={349} y={435} size={1.13} />
    </>
  )
}
function Balcony() {
  return (
    <>
      <Plant x={46} y={46} size={1.1} />
      <Plant x={79} y={85} size={0.66} />
      <g transform="translate(306 66)">
        <circle r="25" />
        <circle r="20" strokeOpacity=".5" />
        <rect x="34" y="-23" width="37" height="46" rx="14" />
        <path d="M62 -22q14 22 0 44" fill="none" />
      </g>
    </>
  )
}
const dims: Record<Room['type'], [number, number]> = {
  master: [485, 335],
  bed: [330, 330],
  kitchen: [300, 295],
  bath: [180, 315],
  ensuite: [180, 315],
  foyer: [190, 295],
  living: [400, 485],
  dining: [280, 485],
  balcony: [400, 135],
  study: [300, 300],
  store: [200, 200],
  laundry: [200, 200],
  hall: [100, 100],
}
export function Furniture({ room: r, screen, flipBath }: { room: Room; screen: boolean; flipBath: boolean }) {
  const [w, h] = dims[r.type]
  const symbol = {
    master: <Bedroom master />,
    bed: <Bedroom master={false} />,
    kitchen: <Kitchen />,
    bath: <Bath ensuite={false} />,
    ensuite: <Bath ensuite />,
    foyer: (
      <>
        <Cabinet x={12} y={115} w={36} h={159} />
        {screen && <path d="M10 250H98" stroke="#836b54" strokeWidth="8" />}
      </>
    ),
    living: <Living />,
    dining: <Dining />,
    balcony: <Balcony />,
    hall: null,
    study: (
      <>
        <Cabinet x={12} y={152} w={47} h={128} />
        <rect x="98" y="10" width="182" height="60" />
        <rect x="150" y="60" width="64" height="45" rx="9" />
      </>
    ),
    store: <Cabinet x={12} y={12} w={176} h={50} />,
    laundry: (
      <>
        <rect x="10" y="10" width="63" height="63" rx="3" />
        <circle cx="41" cy="41" r="23" />
      </>
    ),
  }[r.type]
  const flip = flipBath || (r.type === 'bed' && r.x === 0)
  const ink =
    r.type === 'living' || r.type === 'dining'
      ? '#aa9779'
      : r.type === 'kitchen'
        ? '#83a699'
        : r.type === 'balcony'
          ? '#91aa83'
          : '#8a9db2'
  return (
    <g
      transform={`translate(${r.x + r.w / 2} ${r.y + r.h / 2}) rotate(${r.angle}) scale(${((flip ? -1 : 1) * (r.angle % 180 ? r.h : r.w)) / w} ${(r.angle % 180 ? r.w : r.h) / h}) translate(${-w / 2} ${-h / 2})`}
      fill="#fffffff2"
      stroke={ink}
      strokeWidth="1.85"
      strokeLinejoin="round"
    >
      {symbol}
    </g>
  )
}
