// The one-line ticker under the chat box: mini versions of The Mainframe's animations,
// so they play even while the side panel is closed. Pure: the caller draws the segments.

import { AMBER, DIM, GREEN, HOT } from './mainframe'

export type Segment = { text: string; color: string }

export type TickerState = {
  frame: number
  live: number
  load: 0 | 1 | 2
  /** The host the Eye is upon while Claude browses, else null. */
  eye: string | null
}

const EYE_ORANGE = '#ff7a1a'
const GLOBE = ['◐', '◓', '◑', '◒']
const SHIP = '▟▄▄▄▶'
const GAZE = ['( ◉ )', '(◉  )', '(◉  )', '(  ◉)', '(  ◉)', '( ◉ )']

/** `sprite` crossing a dotted lane `width` wide and coming round again. */
function lane(sprite: string, frame: number, width: number): string {
  const cells = Array.from({ length: width }, () => '·')
  const at = (frame % (width + sprite.length)) - sprite.length
  Array.from(sprite).forEach((ch, k) => {
    if (at + k >= 0 && at + k < width) cells[at + k] = ch
  })
  return cells.join('')
}

/** The ticker's segments, most eye-catching first; empty when nothing is going on. */
export function tickerSegments(s: TickerState): Segment[] {
  const out: Segment[] = []
  if (s.eye) {
    out.push({ text: `${GAZE[Math.floor(s.frame / 3) % GAZE.length]} THE EYE IS UPON`, color: EYE_ORANGE })
    out.push({ text: s.eye, color: HOT })
  }
  if (s.load === 2) out.push({ text: lane(SHIP, s.frame, 22), color: AMBER })
  if (s.load >= 1) out.push({ text: `${GLOBE[Math.floor(s.frame / 2) % GLOBE.length]} UPLINK ${'◆'.repeat(Math.min(6, s.live))}`, color: GREEN })
  if (s.live > 0) out.push({ text: `ICE ${s.live}`, color: DIM })
  return out
}
