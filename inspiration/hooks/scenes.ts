// Busy and heavy-traffic scenes: a dot-matrix globe with satellites, and a tracked freighter.
// Desktop draws one compact SVG strip that animates itself; the terminal gets braille and blocks.
// Pure: no `$` here.

export type Load = 0 | 1 | 2

/** 0 calm, 1 busy (globe), 2 heavy (globe and cargo ship). */
export function loadLevel(live: number, promptChars: number, toolCalls: number): Load {
  if (live >= 3 || promptChars >= 2000 || toolCalls >= 30) return 2
  if (live >= 2 || promptChars >= 600 || toolCalls >= 12) return 1
  return 0
}

// 40 x 20 equirectangular world, '#' land, from 180°W at the left and the pole at the top.
const WORLD = [
  '                                        ',
  '     #####  ####      ###########       ',
  '  ##########  ##    ################### ',
  ' ###########       #################### ',
  '  ########         #################### ',
  '   #######        ## ################   ',
  '    #####         ###  ############     ',
  '     ###         ########  ######       ',
  '      ##         #########  ###  #      ',
  '       ###       #########    ## #      ',
  '        ####      #######      #  #     ',
  '        #####      #####          ##    ',
  '         ####      ####         ####    ',
  '         ###       ###         ######   ',
  '         ##         ##         ######   ',
  '         #                       ##     ',
  '                                        ',
  '                                        ',
  '       ##########  ##############       ',
  '                                        ',
]

function isLand(lon: number, lat: number): boolean {
  const u = (((lon / (2 * Math.PI)) % 1) + 1) % 1
  const x = Math.floor(u * 40)
  const y = Math.min(19, Math.max(0, Math.floor((0.5 - lat / Math.PI) * 20)))
  return WORLD[y]![x] === '#'
}

/** Where a point of a disc lands on the turning sphere: null outside it. */
function project(nx: number, ny: number, rot: number): { land: boolean; z: number } | null {
  const r2 = nx * nx + ny * ny
  if (r2 > 1) return null
  const z = Math.sqrt(1 - r2)
  return { land: isLand(Math.atan2(nx, z) + rot, Math.asin(-ny)), z }
}

export type Cells = { columns: number; rows: number; words: Uint32Array }

const DEFAULT = 0x01000000

export function blank(columns: number, rows: number): Cells {
  const words = new Uint32Array(columns * rows * 3)
  for (let i = 0; i < columns * rows; i++) {
    words[i * 3] = 0x20
    words[i * 3 + 1] = DEFAULT
    words[i * 3 + 2] = DEFAULT
  }
  return { columns, rows, words }
}

function put(cells: Cells, x: number, y: number, ch: string, fg: number): void {
  if (x < 0 || y < 0 || x >= cells.columns || y >= cells.rows) return
  const i = (y * cells.columns + x) * 3
  cells.words[i] = ch.codePointAt(0)!
  cells.words[i + 1] = fg
}

const PHOSPHOR = 0x3dff7a
const FAINT = 0x1f9e4a

// Braille dot bits, by [row][column] inside one cell.
const DOTS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]

/** The terminal's globe: braille dots, `rows` tall and twice as wide, with room for satellites. */
export function globeCells(rows: number, frame: number, satellites: number): Cells {
  const columns = rows * 2 + 4
  const cells = blank(columns, rows)
  const size = rows * 4
  const rot = frame * 0.12
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < rows * 2; x++) {
      let bits = 0
      let isLandHere = false
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const px = x * 2 + dx
          const py = y * 4 + dy
          const hit = project(((px + 0.5) / size) * 2 - 1, ((py + 0.5) / size) * 2 - 1, rot)
          if (!hit) continue
          // Land is solid; the rim is a thin outline; open sea stays dark.
          if (hit.land) isLandHere = true
          if (hit.land || hit.z < 0.36) bits |= DOTS[dy]![dx]!
        }
      }
      if (bits) put(cells, x + 2, y, String.fromCodePoint(0x2800 + bits), isLandHere ? PHOSPHOR : FAINT)
    }
  }
  for (let s = 0; s < Math.min(4, satellites); s++) {
    const a = frame * (0.18 + s * 0.05) + (s * Math.PI * 2) / Math.max(1, satellites)
    const sx = Math.round(columns / 2 - 0.5 + Math.cos(a) * (columns / 2 - 0.5))
    const sy = Math.round(rows / 2 - 0.5 + Math.sin(a) * (rows / 2 - 0.5) * 0.55)
    put(cells, sx, sy, '▪', Math.sin(a) > 0 ? 0xd8ffe4 : FAINT)
  }
  return cells
}

// The terminal's freighter, two rows: bridge and containers over the hull.
const SHIP_CELLS = ['▟▙ ▄▄ ▄▄ ▄▄  ', '▜████████████▶']

/** Paints the freighter over a grid, crossing every ~14 seconds at `FRAME_MS` 200. */
export function paintShip(cells: Cells, frame: number, top: number): void {
  const width = SHIP_CELLS[1]!.length
  const lap = cells.columns + width + 30
  const left = (frame % lap) - width
  SHIP_CELLS.forEach((row, dy) => {
    Array.from(row).forEach((ch, dx) => {
      if (ch !== ' ') put(cells, left + dx, top + dy, ch, dy === 0 ? PHOSPHOR : FAINT)
    })
  })
}

/** The spinner's lane: a tiny ship sliding along a dotted line. */
export function shipLane(frame: number, width: number): string {
  const lane = Array.from({ length: width }, () => '·')
  const at = frame % (width + 3)
  ;['▟', '▄', '▶'].forEach((ch, k) => {
    const i = at - 2 + k
    if (i >= 0 && i < width) lane[i] = ch
  })
  return lane.join('')
}

// ---- The vector strip ----

export const HUD_WIDTH = 420
export const HUD_HEIGHT = 56

const GLOBE_FRAMES = 32
const GLOBE_SECONDS = 16
const GX = 32
const GY = 28
const R = 22

/** One turn of the globe as dot paths, shown one at a time. */
const GLOBE: string = (() => {
  let out = ''
  for (let f = 0; f < GLOBE_FRAMES; f++) {
    const rot = (f / GLOBE_FRAMES) * Math.PI * 2
    let land = ''
    let sea = ''
    for (let y = -R + 1; y < R; y += 3) {
      for (let x = -R + 1; x < R; x += 3) {
        const hit = project(x / R, y / R, rot)
        if (!hit) continue
        const dot = `M${GX + x - 1} ${GY + y - 1}h2v2h-2z`
        if (hit.land) land += dot
        else if ((x + y) % 2 === 0) sea += dot
      }
    }
    const values = Array.from({ length: GLOBE_FRAMES }, (_, k) => (k === f ? 'inline' : 'none')).join(';')
    out +=
      `<g display="${f === 0 ? 'inline' : 'none'}">` +
      `<animate attributeName="display" values="${values}" calcMode="discrete" dur="${GLOBE_SECONDS}s" repeatCount="indefinite"/>` +
      `<path d="${sea}" fill="#14512b"/><path d="${land}" fill="#3dff7a"/></g>`
  }
  return out
})()

// A satellite in pixels: two solar panels and a body.
const SATELLITE =
  '<path d="M-6-2h4v4h-4zM2-2h4v4H2z" fill="#1f9e4a"/><path d="M-2-1h4v2h-4z" fill="#d8ffe4"/>'
const ORBIT = `M${GX - 25} ${GY}a25 9 0 1 0 50 0a25 9 0 1 0 -50 0`

/** A satellite on the tilted orbit; `front` draws the near half of its pass, else the far half. */
function satellite(k: number, count: number, front: boolean): string {
  const period = 7 + k * 1.5
  const begin = -((k / count) * period).toFixed(2)
  // The path starts at the left and runs under the globe first: near half, then far half.
  const show = front ? 'inline;none' : 'none;inline'
  return (
    `<g>${SATELLITE}` +
    `<animateMotion path="${ORBIT}" dur="${period}s" begin="${begin}s" repeatCount="indefinite"/>` +
    `<animate attributeName="display" values="${show}" calcMode="discrete" dur="${period}s" begin="${begin}s" repeatCount="indefinite"/>` +
    '</g>'
  )
}

// The freighter in pixels, bow to the right: h hull, s superstructure, w windows, g and a containers.
const SHIP_ART = [
  '...ss.......................',
  '..ssss......................',
  '..swws.aaa.ggg.aaa..........',
  '..ssss.aaa.ggg.aaa.ggg......',
  '..ssss.ggg.aaa.ggg.aaa......',
  'hhhhhhhhhhhhhhhhhhhhhhhhhhhh',
  '.hhhhhhhhhhhhhhhhhhhhhhhhhh.',
  '..hhhhhhhhhhhhhhhhhhhhhhhh..',
]
const SHIP_FILL: Record<string, string> = { h: '#1f9e4a', s: '#3dff7a', w: '#d8ffe4', g: '#2bc761', a: '#ffcc33' }

const SHIP: string = Object.entries(SHIP_FILL)
  .map(([key, fill]) => {
    let d = ''
    SHIP_ART.forEach((row, y) => {
      for (const run of row.matchAll(new RegExp(`${key}+`, 'g'))) d += `M${run.index! * 2} ${y * 2}h${run[0].length * 2}v2h-${run[0].length * 2}z`
    })
    return `<path d="${d}" fill="${fill}"/>`
  })
  .join('')

const label = (x: number, y: number, text: string, fill: string, anchor = 'start') =>
  `<text x="${x}" y="${y}" fill="${fill}" text-anchor="${anchor}" font-family="ui-monospace,Consolas,monospace" font-size="10" letter-spacing="1">${text}</text>`

/**
 * The whole scene as one small HUD. The markup depends only on the load and the satellite
 * count, so redraws hand the app the same drawing and its animation carries on.
 */
export function hudSvg(load: 1 | 2, satellites: number): string {
  const count = Math.max(0, Math.min(4, satellites))
  const sats = Array.from({ length: count }, (_, k) => k)
  const lane =
    load === 2
      ? // The freighter, boxed by a tracking reticle that travels with it.
        '<g clip-path="url(#lane)"><g>' +
        `<g transform="translate(0 30)">${SHIP}</g>` +
        '<path d="M-4 30v-4h6M54 26h6v4M60 44v4h-6M2 48h-6v-4" fill="none" stroke="#ffcc33" stroke-width="1">' +
        '<animate attributeName="opacity" values="1;0.35" calcMode="discrete" dur="1s" repeatCount="indefinite"/></path>' +
        '<animateTransform attributeName="transform" type="translate" from="8 0" to="420 0" dur="14s" repeatCount="indefinite"/>' +
        '</g></g>'
      : // Busy only: packets running down the link.
        '<path d="M72 38H408" stroke="#3dff7a" stroke-width="3" stroke-dasharray="3 25">' +
        '<animate attributeName="stroke-dashoffset" values="28;0" dur="1s" repeatCount="indefinite"/></path>'
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${HUD_WIDTH}" height="${HUD_HEIGHT}" viewBox="0 0 ${HUD_WIDTH} ${HUD_HEIGHT}" shape-rendering="crispEdges">` +
    '<defs><clipPath id="lane"><rect x="70" y="20" width="342" height="34"/></clipPath></defs>' +
    sats.map(k => satellite(k, count, false)).join('') +
    `<circle cx="${GX}" cy="${GY}" r="${R}" fill="#07140d" stroke="#1f9e4a" shape-rendering="geometricPrecision"/>` +
    GLOBE +
    sats.map(k => satellite(k, count, true)).join('') +
    label(72, 15, `UPLINK // ${satellites} SAT`, '#3dff7a') +
    label(410, 15, load === 2 ? 'CARGO TRACKED' : 'LINK ACTIVE', load === 2 ? '#ffcc33' : '#1f9e4a', 'end') +
    '<path d="M72 50H410" stroke="#14512b" stroke-dasharray="6 4"/>' +
    lane +
    '</svg>'
  )
}
