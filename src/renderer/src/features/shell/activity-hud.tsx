// Top-right live activity & subagent HUD popover: shows running sessions/subagents, 7-day token
// & request totals, and per-model consumption breakdown in a frosted glass panel.

import { useEffect, useMemo, useState } from 'react'
import { Activity01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { useTranslation } from 'react-i18next'
import type { SessionSummary } from '@shared/agent-host'
import { partsTotal, type UsageSummary } from '@shared/usage'
import { AgentMark } from '@renderer/components/agents/agent-mark'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { mergeSummaries } from '@renderer/features/usage/merge'
import { addDays, dayOf, dayStarts } from '@renderer/features/usage/model'
import { useTokenUnit } from '@renderer/hooks/use-token-unit'
import { exactCount, tokens } from '@renderer/lib/format'
import { hostAt } from '@renderer/lib/host'
import { useClock } from '@renderer/lib/use-now'
import { useOtherHosts } from '@renderer/stores/hosts'
import { hostOfSession, sessionTitle, useSessionsStore } from '@renderer/stores/sessions'
import { reachable, setUsageView, sidebarUsageHosts, useUsageStore } from '@renderer/stores/usage'
import { openSession, openUsage, useViewStore } from '@renderer/stores/view'
import { PaneIcon } from './panel-button'
import './activity-hud.css'

const CACHE_FRESH_MS = 30_000
const MAX_MODELS = 5
const MAX_TASKS = 5

interface ModelRow {
  model: string
  tokens: number
  requests: number
}

interface SevenDayStats {
  cacheKey: string
  fetchedAt: number
  todayTokens: number | null
  totalTokens: number
  totalRequests: number
  models: ModelRow[]
}

let cachedStats: SevenDayStats | null = null

function isActiveStatus(status: SessionSummary['status']): boolean {
  return status === 'running' || status === 'awaiting_permission'
}

function summarizeSevenDays(summary: UsageSummary): {
  totalTokens: number
  totalRequests: number
  models: ModelRow[]
} {
  let totalTokens = 0
  let totalRequests = 0
  for (const row of summary.days) {
    totalTokens += partsTotal(row)
    totalRequests += row.requests
  }
  const byModel = new Map<string, { tokens: number; requests: number }>()
  for (const row of summary.models) {
    const key = row.model.trim() || 'unknown'
    const prev = byModel.get(key)
    const rowTokens = partsTotal(row)
    if (prev) {
      prev.tokens += rowTokens
      prev.requests += row.requests
    } else {
      byModel.set(key, { tokens: rowTokens, requests: row.requests })
    }
  }
  const models: ModelRow[] = [...byModel.entries()]
    .map(([model, v]) => ({ model, tokens: v.tokens, requests: v.requests }))
    .filter((row) => row.tokens > 0 || row.requests > 0)
    .sort((a, b) => b.tokens - a.tokens || b.requests - a.requests)
    .slice(0, MAX_MODELS)
  return { totalTokens, totalRequests, models }
}

function modelTone(index: number): string {
  const tones = ['blue', 'violet', 'green', 'amber', 'blue'] as const
  return tones[index % tones.length]!
}

function itemKindLabel(
  t: ReturnType<typeof useTranslation<'shell'>>['t'],
  session: SessionSummary,
): string | null {
  if (session.origin === 'subagent') return t('activityHud.kind.subagent')
  if (session.origin === 'task') return t('activityHud.kind.workflow')
  if (session.origin === 'routine') return t('activityHud.kind.routine')
  return null
}

function ActivityHudPanel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('shell')
  const tokenUnit = useTokenUnit()
  const byId = useSessionsStore((s) => s.byId)
  const today = useClock((now) => dayOf(now))
  const hostFilter = useViewStore((s) => s.hostFilter)
  const otherHostCount = useOtherHosts().length
  const todayTokens = useUsageStore((s) => s.today)

  const cacheKey = `${hostFilter ?? '*'}:${otherHostCount}:${today}`
  const [stats, setStats] = useState<{
    totalTokens: number
    totalRequests: number
    models: ModelRow[]
    loaded: boolean
  }>(() => {
    if (cachedStats && cachedStats.cacheKey === cacheKey) {
      return {
        totalTokens: cachedStats.totalTokens,
        totalRequests: cachedStats.totalRequests,
        models: cachedStats.models,
        loaded: true,
      }
    }
    return { totalTokens: 0, totalRequests: 0, models: [], loaded: false }
  })

  useEffect(() => {
    let active = true
    const now = Date.now()
    if (
      cachedStats &&
      cachedStats.cacheKey === cacheKey &&
      cachedStats.todayTokens === todayTokens &&
      now - cachedStats.fetchedAt < CACHE_FRESH_MS
    ) {
      return
    }

    const targets = sidebarUsageHosts().filter(reachable)
    const from = addDays(today, -6)
    const to = addDays(today, 1)
    const boundaries = dayStarts({ from, to })

    const load = async () => {
      if (targets.length === 0) {
        if (active) setStats((prev) => ({ ...prev, loaded: true }))
        return
      }
      const settled = await Promise.allSettled(
        targets.map((hostId) =>
          hostAt(hostId, 'usage.summary', {
            dayStarts: boundaries,
            from,
            to,
            scope: 'computer',
          }),
        ),
      )
      if (!active) return
      const summaries = settled.flatMap((res) => (res.status === 'fulfilled' ? [res.value] : []))
      if (summaries.length === 0) {
        setStats((prev) => ({ ...prev, loaded: true }))
        return
      }
      const next = summarizeSevenDays(mergeSummaries(summaries))
      cachedStats = {
        cacheKey,
        fetchedAt: Date.now(),
        todayTokens,
        ...next,
      }
      setStats({ ...next, loaded: true })
    }

    void load().catch(() => {
      if (active) setStats((prev) => ({ ...prev, loaded: true }))
    })
    return () => {
      active = false
    }
  }, [cacheKey, today, todayTokens])

  const { runningItems, subagentCount, awaitingCount, activeModels, taskRows } = useMemo(() => {
    const all = Object.values(byId).filter((s) => !s.archivedAt && !s.missing)
    const running: SessionSummary[] = []
    const subagents: SessionSummary[] = []
    let awaiting = 0
    const models = new Set<string>()
    for (const s of all) {
      if (s.origin === 'subagent') subagents.push(s)
      if (isActiveStatus(s.status)) {
        running.push(s)
        if (s.status === 'awaiting_permission') awaiting += 1
        if (s.model) models.add(s.model)
      }
    }
    running.sort((a, b) => b.updatedAt - a.updatedAt)
    subagents.sort((a, b) => b.updatedAt - a.updatedAt)
    // Show live running sessions/subagents first, then recent subagents if room remains.
    const seen = new Set<string>()
    const rows: SessionSummary[] = []
    for (const s of running) {
      if (rows.length >= MAX_TASKS) break
      seen.add(s.id)
      rows.push(s)
    }
    for (const s of subagents) {
      if (rows.length >= MAX_TASKS) break
      if (seen.has(s.id)) continue
      seen.add(s.id)
      rows.push(s)
    }
    return {
      runningItems: running,
      subagentCount: subagents.filter((s) => isActiveStatus(s.status)).length,
      awaitingCount: awaiting,
      activeModels: models,
      taskRows: rows,
    }
  }, [byId])

  const activePills = useMemo(() => {
    const out: { key: string; label: string }[] = []
    const seen = new Set<string>()
    for (const s of runningItems) {
      const label = [s.model || s.agentId, s.effort].filter(Boolean).join(' · ')
      if (!label || seen.has(label)) continue
      seen.add(label)
      out.push({ key: `${s.id}:${label}`, label })
      if (out.length >= 2) break
    }
    return out
  }, [runningItems])

  const scopeBadge =
    otherHostCount > 0 && hostFilter === null
      ? t('activityHud.liveAll')
      : t('activityHud.liveLocal')

  return (
    <div className="k-hud">
      <header className="k-hud__head">
        <span className="k-hud__title">{t('activityHud.title')}</span>
        <span className="k-hud__meta">{scopeBadge}</span>
      </header>

      {activePills.length > 0 && (
        <div className="k-hud__pills">
          {activePills.map((pill, i) => (
            <span key={pill.key} className="k-hud__pill">
              <i className="k-hud__dot" data-tone={modelTone(i)} />
              <span>{pill.label}</span>
            </span>
          ))}
        </div>
      )}

      <div className="k-hud__metrics">
        <div className="k-hud__metric">
          <span className="k-hud__metric-label">{t('activityHud.status')}</span>
          <span
            className="k-hud__metric-value"
            data-state={
              awaitingCount > 0 ? 'waiting' : runningItems.length > 0 ? 'running' : 'idle'
            }
          >
            {runningItems.length > 0 && <i className="k-hud__live-dot" />}
            {runningItems.length > 0
              ? t('activityHud.runningCount', { count: runningItems.length })
              : t('activityHud.idle')}
          </span>
        </div>
        <div className="k-hud__metric">
          <span className="k-hud__metric-label">{t('activityHud.usage7d')}</span>
          <span className="k-hud__metric-value k-hud__num">
            {stats.loaded ? tokens(stats.totalTokens, tokenUnit) : '—'}
          </span>
        </div>
        <div className="k-hud__metric">
          <span className="k-hud__metric-label">{t('activityHud.requests7d')}</span>
          <span className="k-hud__metric-value k-hud__num">
            {stats.loaded ? exactCount(stats.totalRequests) : '—'}
          </span>
        </div>
      </div>

      <section className="k-hud__section">
        <div className="k-hud__section-head">
          <span>{t('activityHud.tasksTitle')}</span>
          {subagentCount > 0 && (
            <span className="k-hud__section-meta">
              {t('activityHud.subagentsActive', { count: subagentCount })}
            </span>
          )}
        </div>
        {taskRows.length === 0 ? (
          <p className="k-hud__empty">{t('activityHud.noTasks')}</p>
        ) : (
          <div className="k-hud__list">
            {taskRows.map((item) => {
              const kind = itemKindLabel(t, item)
              const active = isActiveStatus(item.status)
              const waiting = item.status === 'awaiting_permission'
              const label = item.description?.trim() || sessionTitle(item)
              return (
                <button
                  key={item.id}
                  type="button"
                  className="k-hud__task"
                  onClick={() => {
                    onClose()
                    openSession(item.id, item.projectPath)
                  }}
                >
                  <AgentMark
                    agent={item.agentId}
                    size={14}
                    className="shrink-0"
                    hostId={hostOfSession(item)}
                  />
                  <span className="k-hud__task-name" title={label}>
                    {label}
                  </span>
                  {kind && <span className="k-hud__badge">{kind}</span>}
                  {active && (
                    <span className="k-hud__badge" data-state={waiting ? 'waiting' : 'running'}>
                      {waiting ? t('activityHud.waiting') : t('activityHud.running')}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </section>

      <section className="k-hud__section">
        <div className="k-hud__section-head">
          <span>{t('activityHud.modelsTitle')}</span>
        </div>
        {stats.models.length === 0 ? (
          <p className="k-hud__empty">
            {stats.loaded ? t('activityHud.noModels') : t('activityHud.loading')}
          </p>
        ) : (
          <div className="k-hud__models">
            {stats.models.map((row, index) => {
              const isRunning = activeModels.has(row.model)
              return (
                <div key={row.model} className="k-hud__model">
                  <i className="k-hud__dot" data-tone={modelTone(index)} />
                  <span className="k-hud__model-name" title={row.model}>
                    {row.model}
                  </span>
                  {isRunning && (
                    <span className="k-hud__badge" data-state="running">
                      {t('activityHud.running')}
                    </span>
                  )}
                  <span className="k-hud__model-val k-hud__num">
                    {t('activityHud.modelStat', {
                      tokens: tokens(row.tokens, tokenUnit),
                      requests: exactCount(row.requests),
                    })}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <footer className="k-hud__foot">
        <button
          type="button"
          className="k-hud__foot-btn"
          onClick={() => {
            onClose()
            setUsageView('usage')
            openUsage()
          }}
        >
          <span>{t('activityHud.openUsage')}</span>
          <PaneIcon icon={ArrowRight01Icon} size={13} />
        </button>
      </footer>
    </div>
  )
}

export function ActivityHudButton() {
  const { t } = useTranslation('shell')
  const [open, setOpen] = useState(false)
  const runningCount = useSessionsStore((s) => {
    let count = 0
    for (const item of Object.values(s.byId)) {
      if (!item.archivedAt && !item.missing && isActiveStatus(item.status)) count += 1
    }
    return count
  })
  const awaitingCount = useSessionsStore((s) => {
    let count = 0
    for (const item of Object.values(s.byId)) {
      if (!item.archivedAt && !item.missing && item.status === 'awaiting_permission') count += 1
    }
    return count
  })

  const label =
    runningCount > 0
      ? `${t('activityHud.title')} · ${t('activityHud.runningCount', { count: runningCount })}`
      : t('activityHud.title')

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button type="button" aria-label={label} aria-pressed={open} className="kp-tool" />
              }
            />
          }
        >
          <PaneIcon icon={Activity01Icon} size={16} />
          {runningCount > 0 && (
            <span
              aria-hidden
              className={
                awaitingCount > 0 ? 'kp-bar-dot kp-bar-dot--needs' : 'kp-bar-dot k-hud__trigger-dot'
              }
            />
          )}
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <PopoverContent side="bottom" align="end" sideOffset={8} className="k-hud-pop">
        {open && <ActivityHudPanel onClose={() => setOpen(false)} />}
      </PopoverContent>
    </Popover>
  )
}
