// Daily activity heatmap card shown on the New session screen: past 53 weeks of token usage,
// hover/keyboard tooltip per day, and click-through to the Usage page for that day's breakdown.

import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { UsageSummary } from '@shared/usage'
import { ChartTip, TipRow } from '@renderer/features/usage/chart'
import { mergeSummaries } from '@renderer/features/usage/merge'
import {
  addDays,
  dayOf,
  dayStarts,
  dayTotals,
  firstDayOfWeek,
  heatLevels,
  heatmapRange,
  metricValue,
} from '@renderer/features/usage/model'
import { dayText, useMetricText } from '@renderer/features/usage/text'
import { hostAt } from '@renderer/lib/host'
import { currentLocale } from '@renderer/lib/i18n'
import { useClock } from '@renderer/lib/use-now'
import { useOtherHosts } from '@renderer/stores/hosts'
import {
  reachable,
  setUsageFilters,
  setUsageView,
  sidebarUsageHosts,
  useUsageStore,
} from '@renderer/stores/usage'
import { openUsage, useViewStore } from '@renderer/stores/view'

/** Jan 4, 2026 was a Sunday, so offsets 0..6 name each weekday. */
const A_SUNDAY = new Date(2026, 0, 4).getTime()
/** Named weekday rows: Monday, Wednesday and Friday. */
const NAMED_DAYS = [1, 3, 5]
/** Minimum week columns between adjacent month labels so labels never collide. */
const MONTH_COLUMNS = 3
/** Cache window before re-querying unchanged host summaries on remount. */
const CACHE_FRESH_MS = 60_000

interface CachedActivity {
  cacheKey: string
  today: number
  firstDay: number
  fetchedAt: number
  todayTokens: number | null
  days: number[]
  values: number[]
}

let cachedActivity: CachedActivity | null = null

function moveDay(key: string, index: number, count: number): number | null {
  const steps: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }
  const next =
    key === 'Home' ? 0 : key === 'End' ? count - 1 : key in steps ? index + steps[key]! : null
  if (next === null) return null
  return Math.min(count - 1, Math.max(0, next))
}

function openDayBreakdown(day: number): void {
  setUsageView('usage')
  setUsageFilters({ range: { kind: 'custom', from: day, to: day } })
  openUsage()
}

export const StartActivityCard = memo(function StartActivityCard() {
  const { t, i18n } = useTranslation('usage')
  const tokenText = useMetricText('tokens')
  const today = useClock((now) => dayOf(now))
  const firstDay = firstDayOfWeek(currentLocale())
  const hostFilter = useViewStore((s) => s.hostFilter)
  const otherHostCount = useOtherHosts().length
  const todayTokens = useUsageStore((s) => s.today)

  const heat = useMemo(() => heatmapRange(today, firstDay), [today, firstDay])
  const defaultDays = useMemo(() => dayStarts(heat).slice(0, -1), [heat])
  const cacheKey = `${hostFilter ?? '*'}:${otherHostCount}:${today}:${firstDay}`

  const [data, setData] = useState<{ days: number[]; values: number[] }>(() => {
    if (cachedActivity && cachedActivity.cacheKey === cacheKey) {
      return { days: cachedActivity.days, values: cachedActivity.values }
    }
    return { days: defaultDays, values: defaultDays.map(() => 0) }
  })

  useEffect(() => {
    let active = true
    const now = Date.now()
    if (
      cachedActivity &&
      cachedActivity.cacheKey === cacheKey &&
      cachedActivity.todayTokens === todayTokens &&
      now - cachedActivity.fetchedAt < CACHE_FRESH_MS
    ) {
      setData({ days: cachedActivity.days, values: cachedActivity.values })
      return
    }

    const targets = sidebarUsageHosts().filter(reachable)
    if (targets.length === 0) return

    const boundaries = dayStarts(heat)
    const load = async () => {
      const settled = await Promise.allSettled(
        targets.map((hostId) =>
          hostAt(hostId, 'usage.summary', {
            dayStarts: boundaries,
            from: heat.from,
            to: heat.to,
            scope: 'computer',
          }),
        ),
      )
      if (!active) return
      const summaries: UsageSummary[] = settled.flatMap((res) =>
        res.status === 'fulfilled' ? [res.value] : [],
      )
      if (summaries.length === 0) return
      const merged = mergeSummaries(summaries)
      const totals = dayTotals(merged, boundaries, 'all')
      const days = totals.map((d) => d.day)
      const values = totals.map((d) => metricValue(d.parts, 'tokens', 'computer') ?? 0)
      cachedActivity = {
        cacheKey,
        today,
        firstDay,
        fetchedAt: Date.now(),
        todayTokens,
        days,
        values,
      }
      setData({ days, values })
    }

    void load().catch(() => {})
    return () => {
      active = false
    }
  }, [cacheKey, heat, today, firstDay, todayTokens])

  const { days, values } = data
  const levels = useMemo(() => heatLevels(values), [values])
  const { totalTokens, activeDays } = useMemo(() => {
    let total = 0
    let active = 0
    for (const v of values) {
      if (v > 0) {
        total += v
        active += 1
      }
    }
    return { totalTokens: total, activeDays: active }
  }, [values])

  const gridRef = useRef<HTMLDivElement>(null)
  const [chosen, setChosen] = useState<number | null>(null)
  const [at, setAt] = useState<DOMRect | null>(null)

  const busiest = useMemo(
    () =>
      values.reduce((best, value, i) => (value > (values[best] ?? 0) ? i : best), days.length - 1),
    [values, days.length],
  )
  const future = (7 - (days.length % 7)) % 7
  const columns = Math.ceil(days.length / 7)

  const months = useMemo(() => {
    const format = new Intl.DateTimeFormat(i18n.language, { month: 'short' })
    const out: { column: number; text: string }[] = []
    for (let column = 0; column < columns; column++) {
      const first = days[column * 7]
      if (first === undefined) continue
      const date = new Date(first)
      if (date.getDate() > 7) continue
      const last = out[out.length - 1]
      if (last && column - last.column < MONTH_COLUMNS) continue
      out.push({ column, text: format.format(first) })
    }
    if (out.length > 1 && out[1]!.column - out[0]!.column < MONTH_COLUMNS) out.shift()
    return out
  }, [days, columns, i18n.language])

  const weekdayName = (day: number) =>
    new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(addDays(A_SUNDAY, day))

  const choose = (index: number | null) => {
    setChosen(index)
    const cell =
      index === null ? null : gridRef.current?.querySelector<HTMLElement>(`[data-i="${index}"]`)
    setAt(cell ? cell.getBoundingClientRect() : null)
  }

  const handlePointerOver = (event: PointerEvent<HTMLDivElement>) => {
    const index = (event.target as HTMLElement).dataset.i
    if (index !== undefined && Number(index) !== chosen) choose(Number(index))
  }

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const index = (event.target as HTMLElement).dataset.i
    if (index === undefined) return
    const day = days[Number(index)]
    if (day !== undefined) openDayBreakdown(day)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      const target = chosen ?? busiest
      const day = days[target]
      if (day !== undefined) {
        event.preventDefault()
        openDayBreakdown(day)
      }
      return
    }
    const next = moveDay(event.key, chosen ?? busiest, days.length)
    if (next === null) return
    event.preventDefault()
    choose(next)
  }

  const summaryLine =
    totalTokens > 0
      ? t('activity.yearSummary', {
          tokens: tokenText.short(totalTokens),
          count: activeDays,
        })
      : t('activity.yearSummaryEmpty')

  return (
    <section
      aria-labelledby="kettu-start-activity-title"
      className="kettu-start-act"
      data-kettu-slot="start-activity"
    >
      <header className="kettu-start-act__head">
        <div className="kettu-start-act__titles">
          <h2 id="kettu-start-activity-title">{t('activity.dailyTitle')}</h2>
          <p className="kettu-start-act__sub">{summaryLine}</p>
        </div>
        <button
          type="button"
          className="kettu-start-act__more"
          onClick={() => {
            setUsageView('usage')
            openUsage()
          }}
        >
          {t('activity.viewUsage')}
        </button>
      </header>
      <div className="kettu-start-act__heat" style={{ '--weeks': columns } as CSSProperties}>
        <span aria-hidden className="kettu-start-act__months">
          {months.map((month) => (
            <span key={month.column} style={{ gridColumnStart: month.column + 1 }}>
              {month.text}
            </span>
          ))}
        </span>
        <span aria-hidden className="kettu-start-act__days">
          {Array.from({ length: 7 }, (_, row) => {
            const day = (firstDay + row) % 7
            return <span key={row}>{NAMED_DAYS.includes(day) ? weekdayName(day) : ''}</span>
          })}
        </span>
        <div
          ref={gridRef}
          role="group"
          tabIndex={0}
          aria-label={t('activity.label')}
          className="kettu-start-act__grid"
          onPointerOver={handlePointerOver}
          onPointerLeave={() => choose(null)}
          onClick={handleClick}
          onFocus={(event) => {
            if (event.target.matches(':focus-visible') && days.length > 0) choose(busiest)
          }}
          onBlur={() => choose(null)}
          onKeyDown={handleKeyDown}
        >
          {levels.map((level, i) => (
            <i
              key={i}
              data-i={i}
              data-v={level}
              data-today={days[i] === today || undefined}
              data-on={chosen === i || undefined}
            />
          ))}
          {Array.from({ length: future }, (_, i) => (
            <i key={`f${i}`} data-later />
          ))}
        </div>
        <ChartTip at={at}>
          {chosen !== null && days[chosen] !== undefined && (
            <TipRow
              label={dayText(days[chosen]!)}
              value={
                (values[chosen] ?? 0) > 0 ? tokenText.short(values[chosen]!) : t('figures.none')
              }
            />
          )}
        </ChartTip>
      </div>
      <footer className="kettu-start-act__foot">
        <span className="kettu-start-act__hint">{t('activity.clickHint')}</span>
        <span aria-hidden className="kettu-start-act__legend">
          {t('activity.less')}
          {[0, 1, 2, 3, 4].map((v) => (
            <i key={v} data-v={v} />
          ))}
          {t('activity.more')}
        </span>
      </footer>
    </section>
  )
})
