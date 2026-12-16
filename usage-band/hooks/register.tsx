import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Limit } from '../types'

const limits = atom({ plugin: 'usage-band', key: 'limits' } as const, [] as Limit[])
const now = atom({ plugin: 'usage-band', key: 'now' } as const, 0)

const LABELS: Record<string, string> = {
  five_hour: 'Session',
  seven_day: 'Week',
  spend_limit: 'Spend',
}

const ORDER = ['five_hour', 'seven_day', 'spend_limit']

export function bar(percent: number, width = 6): string {
  const filled = Math.max(0, Math.min(width, Math.round((percent / 100) * width)))
  return '━'.repeat(filled) + '─'.repeat(width - filled)
}

export function colorFor(percent: number): string {
  if (percent >= 90) return 'red'
  if (percent >= 70) return 'yellow'
  return 'green'
}

export function untilText(resetsAt: string | undefined, nowMs: number): string {
  if (!resetsAt) return ''
  const ms = Date.parse(resetsAt) - nowMs
  if (!Number.isFinite(ms)) return ''
  if (ms <= 0) return 'resetting'
  const minutes = Math.ceil(ms / 60000)
  const days = Math.floor(minutes / 1440)
  const hours = Math.floor((minutes % 1440) / 60)
  const mins = minutes % 60
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${mins}m`
  return `${mins}m`
}

// A slim pill meter for the surfaces that draw vectors (the terminal does not).
const FILL: Record<string, string> = { green: '#4caf6a', yellow: '#d9a441', red: '#e0605a' }

export function meterSvg(percent: number): string {
  const clamped = Math.max(0, Math.min(100, percent))
  // Never thinner than the rounded end, so a few percent still shows.
  const width = clamped === 0 ? 0 : Math.max(4, Math.round((clamped / 100) * 40))
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="4" viewBox="0 0 40 4">' +
    '<rect width="40" height="4" rx="2" fill="#888" fill-opacity="0.3"/>' +
    `<rect width="${width}" height="4" rx="2" fill="${FILL[colorFor(clamped)]}"/>` +
    '</svg>'
  )
}

async function store($: EngineInterface, next: Limit[]) {
  const sorted = [...next].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  await update($, limits, () => sorted.map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt })))
  await update($, now, () => Date.now())
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    try {
      const usage = await $.session.usage()
      if (usage.rateLimits.length > 0) await store($, usage.rateLimits)
    } catch {}
    await update($, now, () => Date.now())
    // Keep the "resets in …" countdown fresh.
    $.clock.every(60_000, () => {
      void update($, now, () => Date.now())
    })
    return result
  })

  on('session.measure', async ($, e, next) => {
    if (e.changed.includes('rateLimits')) await store($, e.rateLimits)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const list = await read($, limits)
    const nowMs = (await read($, now)) || Date.now()
    const { Box, Text } = $.ui.resolve(e)
    // The band has one slot: keep whatever another plugin (e.g. servers) draws beneath us.
    const beneath = await next(e)

    if (list.length === 0) {
      return (
        <Box flexDirection="column">
          <Text size="caption" dimColor>Usage: waiting for the first response…</Text>
          {beneath}
        </Box>
      )
    }

    const meter = (pct: number, label: string) => {
      if (e.surface === 'terminal') return <Text color={colorFor(pct)}>{bar(pct)}</Text>
      const { Svg } = $.ui.resolve(e)
      return <Svg source={meterSvg(pct)} alt={`${label} ${pct}% used`} width={40} height={4} />
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
          {list.map(l => {
            const pct = Math.round(l.percentUsed)
            const label = LABELS[l.kind] ?? l.kind
            const until = untilText(l.resetsAt, nowMs)
            return (
              <Box key={l.kind} flexDirection="row" alignItems="center" columnGap={1}>
                <Text size="caption" dimColor>{label}</Text>
                {meter(pct, label)}
                <Text size="caption" weight="semibold" tabular color={colorFor(pct)}>{`${pct}%`}</Text>
                {until ? <Text size="caption" dimColor tabular>{`↻ ${until}`}</Text> : null}
              </Box>
            )
          })}
        </Box>
        {beneath}
      </Box>
    )
  })
}
