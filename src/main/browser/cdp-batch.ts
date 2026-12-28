// Sequential multi-step batch runner for BrowserCdp (`browser_batch`).

import {
  MAX_BATCH_STEPS,
  type BrowserBatchStep,
  type BrowserCallResult,
  type BrowserToolName,
} from '@shared/browser'
import type { SettleMode } from './cdp-settle'
import { settleModeFor, shouldCaptureSnapshot } from './cdp-settle'

/** Polling interval while watching for a navigation triggered by a batch step. */
export const BATCH_NAV_POLL_MS = 15
/** Maximum bounded wait after a navigation-capable step before continuing to the next batch step. */
export const BATCH_NAV_MAX_WAIT_MS = 120

export interface BrowserBatchHost {
  navOf(sessionId: string): number
  isLoading?(sessionId: string): boolean
  checkOriginBefore?(sessionId: string, tool: BrowserToolName): Promise<void>
  navYieldMs?: number
  runStep(
    sessionId: string,
    tool: BrowserToolName,
    args: Record<string, unknown>,
  ): Promise<BrowserCallResult>
  finishBatch(
    sessionId: string,
    summary: string,
    extra: Record<string, unknown>,
    options: { settleMode: SettleMode; includeSnapshot: boolean },
  ): Promise<BrowserCallResult>
}

async function detectNavigation(
  host: BrowserBatchHost,
  sessionId: string,
  startNav: number,
  stepSettle: SettleMode,
): Promise<boolean> {
  const navigated = () => host.navOf(sessionId) !== startNav || host.isLoading?.(sessionId) === true
  if (navigated()) return true
  const budget = host.navYieldMs ?? (stepSettle === 'full' ? BATCH_NAV_MAX_WAIT_MS : 0)
  if (budget <= 0) {
    // Yield one macrotask even for light steps so synchronous SPA/history navigations land.
    await new Promise((done) => setTimeout(done, 0))
    return navigated()
  }
  const deadline = Date.now() + budget
  while (Date.now() < deadline) {
    const remaining = deadline - Date.now()
    await new Promise((done) =>
      setTimeout(done, Math.min(BATCH_NAV_POLL_MS, Math.max(1, remaining))),
    )
    if (navigated()) return true
  }
  return false
}

function stepToTool(step: BrowserBatchStep): {
  tool: BrowserToolName
  args: Record<string, unknown>
} {
  switch (step.action) {
    case 'click':
      return {
        tool: 'browser_click',
        args: {
          ref: step.ref,
          ...(step.element !== undefined ? { element: step.element } : {}),
          ...(step.double !== undefined ? { double: step.double } : {}),
          ...(step.button !== undefined ? { button: step.button } : {}),
        },
      }
    case 'type':
      return {
        tool: 'browser_type',
        args: {
          ref: step.ref,
          text: step.text,
          ...(step.element !== undefined ? { element: step.element } : {}),
          ...(step.submit !== undefined ? { submit: step.submit } : {}),
          ...(step.slowly !== undefined ? { slowly: step.slowly } : {}),
        },
      }
    case 'press_key':
      return { tool: 'browser_press_key', args: { key: step.key } }
    case 'scroll':
      return {
        tool: 'browser_scroll',
        args: {
          direction: step.direction,
          ...(step.ref !== undefined ? { ref: step.ref } : {}),
          ...(step.amount !== undefined ? { amount: step.amount } : {}),
        },
      }
    case 'select_option':
      return {
        tool: 'browser_select_option',
        args: {
          ref: step.ref,
          values: step.values,
          ...(step.element !== undefined ? { element: step.element } : {}),
        },
      }
    case 'wait':
      return {
        tool: 'browser_wait_for',
        args: {
          ...(step.text !== undefined ? { text: step.text } : {}),
          ...(step.text_gone !== undefined ? { text_gone: step.text_gone } : {}),
          ...(step.time !== undefined ? { time: step.time } : {}),
        },
      }
  }
}

/**
 * Runs a validated list of browser actions in one round-trip, skipping intermediate settles and
 * snapshots. Stops early if a step fails or triggers a top-level navigation (invalidating refs).
 */
export async function runBrowserBatch(
  host: BrowserBatchHost,
  sessionId: string,
  args: Record<string, unknown>,
): Promise<BrowserCallResult> {
  const steps = Array.isArray(args.steps) ? (args.steps as BrowserBatchStep[]) : []
  if (steps.length === 0 || steps.length > MAX_BATCH_STEPS) {
    throw new Error(`steps must list 1 to ${MAX_BATCH_STEPS} actions.`)
  }
  const includeSnapshot = shouldCaptureSnapshot(args)
  let completed = 0
  let stoppedAt: number | null = null
  let stopReason: string | null = null
  let finalSettle: SettleMode = 'light'
  const notes: string[] = []
  const startNav = host.navOf(sessionId)

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!
    const { tool, args: stepArgs } = stepToTool(step)
    const stepSettle = settleModeFor(tool, stepArgs)
    if (stepSettle === 'full') finalSettle = 'full'
    const isWait = tool === 'browser_wait_for'
    try {
      await host.checkOriginBefore?.(sessionId, tool)
      const res = await host.runStep(sessionId, tool, {
        ...stepArgs,
        __batchStep: !isWait,
        snapshot: false,
      })
      completed += 1
      notes.push(`${i + 1}. ${res.text}`)
    } catch (error) {
      stoppedAt = i
      stopReason = error instanceof Error ? error.message : String(error)
      finalSettle = 'full'
      break
    }
    if (i < steps.length - 1 && (await detectNavigation(host, sessionId, startNav, stepSettle))) {
      stoppedAt = i + 1
      stopReason = 'Page navigated; remaining steps were skipped because earlier refs are stale.'
      finalSettle = 'full'
      break
    }
  }

  const head =
    stoppedAt === null
      ? `Completed ${completed}/${steps.length} batched browser actions.`
      : `Completed ${completed}/${steps.length} batched browser actions (stopped at step ${stoppedAt + 1}: ${stopReason}).`
  const summary = notes.length > 0 ? `${head}\n${notes.join('\n')}` : head
  return host.finishBatch(
    sessionId,
    summary,
    {
      completed,
      total: steps.length,
      ...(stoppedAt !== null ? { stoppedAt, stopReason } : {}),
    },
    { settleMode: finalSettle, includeSnapshot },
  )
}
