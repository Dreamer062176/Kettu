// Dedicated Browser Subagent runtime: manages warm per-parent browser sub-sessions so parent
// coding sessions delegate browser loops to a fast isolated model without context pollution.

import { randomUUID } from 'node:crypto'
import { DEFAULT_BROWSER_SUBAGENT, type BrowserSubagentSettings } from '@shared/browser'
import { isAgentId, type AgentId, type SessionStatus } from '@shared/thread'
import type {
  BrowserSubagentTaskRequest,
  BrowserSubagentTaskResult,
} from '../artifacts/browser-subagent-tool'

const DEFAULT_IDLE_TTL_MS = 180_000
const DEFAULT_TASK_TIMEOUT_MS = 300_000
const ACTIVE_STATUSES: ReadonlySet<SessionStatus> = new Set(['running', 'awaiting_permission'])
const FAILED_STATUSES: ReadonlySet<SessionStatus> = new Set(['failed', 'auth_required'])
const STOPPED_STATUSES: ReadonlySet<SessionStatus> = new Set(['closed'])

export interface BrowserSubagentEvent {
  sessionId: string
  status: SessionStatus
  turnEnded?: boolean
  error?: string | null
}

export interface BrowserSubagentParentInfo {
  agentId: AgentId
  projectPath: string
  title: string | null
}

export interface BrowserSubagentHost {
  settings(): BrowserSubagentSettings
  parentInfo(sessionId: string): BrowserSubagentParentInfo | null
  startChild(
    parentId: string,
    params: {
      sessionId: string
      agentId: AgentId
      model: string | null
      prompt: string
      title: string
    },
  ): Promise<string>
  sendChild(childId: string, prompt: string, parentId: string): Promise<void>
  lastReply(childId: string): Promise<string | null> | string | null
  stopChild(childId: string): Promise<void>
  archiveChild(childId: string): Promise<void>
  subscribeEvents(listener: (event: BrowserSubagentEvent) => void): () => void
  log(level: 'info' | 'warn' | 'error', message: string): void
  idleTtlMs?: number
  taskTimeoutMs?: number
}

interface PooledSubagent {
  parentId: string
  childId: string
  agentId: AgentId
  model: string | null
  busy: boolean
  starting: boolean
  disposed: boolean
  idleTimer: ReturnType<typeof setTimeout> | null
  cancelWait: ((reason: string) => void) | null
}

function buildBrowserTaskPrompt(request: BrowserSubagentTaskRequest, reused: boolean): string {
  const lines: string[] = []
  if (!reused) {
    lines.push(
      'You are Kettu’s dedicated Browser Subagent operating the parent session’s live browser panel.',
      'Rules:',
      '- Use `browser_batch` whenever chaining multiple form fills, clicks, selections, or scrolls on the same page.',
      '- Pass `snapshot: false` on intermediate actions when you do not need the snapshot yet.',
      '- Only take screenshots when visual verification is needed.',
      '- When a step requires human login, 2FA, or CAPTCHA, call `browser_ask_user`.',
      '- Finish with a concise factual report: outcome, final URL, key observations, and any console/network errors.',
      '',
    )
  }
  lines.push(`Task: ${request.task}`)
  if (request.url) lines.push(`Starting URL: ${request.url}`)
  if (request.doneCriteria) lines.push(`Done criteria: ${request.doneCriteria}`)
  return lines.join('\n')
}

export class BrowserSubagentManager {
  private readonly byParent = new Map<string, PooledSubagent>()
  private readonly childToParent = new Map<string, string>()

  constructor(private readonly host: BrowserSubagentHost) {}

  isEnabled(): boolean {
    return (this.host.settings() ?? DEFAULT_BROWSER_SUBAGENT).enabled === true
  }

  isSubagent(sessionId: string): boolean {
    return this.childToParent.has(sessionId)
  }

  parentOf(sessionId: string): string | null {
    return this.childToParent.get(sessionId) ?? null
  }

  async run(
    parentId: string,
    request: BrowserSubagentTaskRequest,
    signal?: AbortSignal,
  ): Promise<BrowserSubagentTaskResult> {
    const startedAt = Date.now()
    const cfg = this.host.settings() ?? DEFAULT_BROWSER_SUBAGENT
    const parent = this.host.parentInfo(parentId)
    if (!parent) {
      return {
        status: 'failed',
        summary: '',
        durationMs: 0,
        childSessionId: '',
        agentId: 'unknown',
        model: null,
        reusedSession: false,
        error: 'Parent session no longer exists.',
      }
    }
    const agentId: AgentId = cfg.agentId && isAgentId(cfg.agentId) ? cfg.agentId : parent.agentId
    const model = cfg.model && cfg.model.trim() !== '' ? cfg.model.trim() : null

    const existing = this.byParent.get(parentId)
    if (existing?.busy) {
      return {
        status: 'failed',
        summary: '',
        durationMs: 0,
        childSessionId: existing.childId,
        agentId: existing.agentId,
        model: existing.model,
        reusedSession: true,
        error: 'A browser subagent task is already running for this session.',
      }
    }

    const canReuse =
      existing !== undefined &&
      !existing.disposed &&
      request.keepSession &&
      existing.agentId === agentId &&
      existing.model === model

    // Reserve the parent slot synchronously before any await so concurrent calls cannot race.
    let entry: PooledSubagent
    let reusedSession = false
    let staleToDispose: PooledSubagent | null = null
    if (canReuse && existing) {
      this.clearIdleTimer(existing)
      existing.busy = true
      entry = existing
      reusedSession = true
    } else {
      staleToDispose = existing ?? null
      const allocatedId = randomUUID()
      entry = {
        parentId,
        childId: allocatedId,
        agentId,
        model,
        busy: true,
        starting: true,
        disposed: false,
        idleTimer: null,
        cancelWait: null,
      }
      this.byParent.set(parentId, entry)
      this.childToParent.set(allocatedId, parentId)
    }

    if (staleToDispose) {
      await this.disposeEntry(staleToDispose, { keepParentSlot: true })
    }

    if (entry.disposed) {
      return {
        status: 'aborted',
        summary: '',
        durationMs: Date.now() - startedAt,
        childSessionId: entry.childId,
        agentId,
        model,
        reusedSession,
        error: 'Browser subagent was released before starting.',
      }
    }

    const prompt = buildBrowserTaskPrompt(request, reusedSession)
    // Subscribe before starting or sending so fast turns cannot settle before the listener attaches.
    const buffered: BrowserSubagentEvent[] = []
    let onEvent: ((event: BrowserSubagentEvent) => void) | null = null
    const unsubscribeEarly = this.host.subscribeEvents((event) => {
      if (onEvent) onEvent(event)
      else buffered.push(event)
    })

    try {
      if (reusedSession) {
        try {
          await this.host.sendChild(entry.childId, prompt, parentId)
        } catch (error) {
          entry.busy = false
          await this.disposeEntry(entry)
          return {
            status: 'failed',
            summary: '',
            durationMs: Date.now() - startedAt,
            childSessionId: entry.childId,
            agentId,
            model,
            reusedSession: true,
            error: error instanceof Error ? error.message : String(error),
          }
        }
      } else {
        let childId: string
        try {
          childId = await this.host.startChild(parentId, {
            sessionId: entry.childId,
            agentId,
            model,
            prompt,
            title: 'Browser subagent',
          })
        } catch (error) {
          entry.busy = false
          entry.starting = false
          if (this.byParent.get(parentId) === entry) this.byParent.delete(parentId)
          this.childToParent.delete(entry.childId)
          return {
            status: 'failed',
            summary: '',
            durationMs: Date.now() - startedAt,
            childSessionId: '',
            agentId,
            model,
            reusedSession: false,
            error: error instanceof Error ? error.message : String(error),
          }
        }
        entry.starting = false
        if (childId !== entry.childId) {
          this.childToParent.delete(entry.childId)
          entry.childId = childId
          this.childToParent.set(childId, parentId)
        }
        if (entry.disposed) {
          await this.disposeEntry(entry)
          return {
            status: 'aborted',
            summary: '',
            durationMs: Date.now() - startedAt,
            childSessionId: entry.childId,
            agentId,
            model,
            reusedSession: false,
            error: 'Browser subagent was released while starting.',
          }
        }
      }

      const outcome = await this.waitForTurn(
        entry,
        buffered,
        (handler) => {
          onEvent = handler
        },
        signal,
      )
      entry.busy = false
      entry.cancelWait = null

      const summary = (await this.host.lastReply(entry.childId))?.trim() ?? ''
      if (outcome.status !== 'completed' || entry.disposed) {
        // Stop and discard failed, timed-out, or aborted subagents so a still-running turn is
        // never reused by a later task.
        await this.disposeEntry(entry, { stopFirst: true })
      } else {
        this.armIdleTimer(entry)
      }

      return {
        status: outcome.status,
        summary,
        durationMs: Date.now() - startedAt,
        childSessionId: entry.childId,
        agentId,
        model,
        reusedSession,
        ...(outcome.error ? { error: outcome.error } : {}),
      }
    } finally {
      unsubscribeEarly()
    }
  }

  /** Releases any pooled browser subagent owned by `parentId` (e.g. on parent close/archive). */
  async releaseParent(parentId: string): Promise<void> {
    const entry = this.byParent.get(parentId)
    if (!entry) return
    await this.disposeEntry(entry, { stopFirst: entry.busy })
  }

  /** Disposes all pooled browser subagents on disable or host shutdown. */
  async disposeAll(): Promise<void> {
    const entries = [...this.byParent.values()]
    await Promise.all(entries.map((entry) => this.disposeEntry(entry, { stopFirst: entry.busy })))
  }

  private waitForTurn(
    entry: PooledSubagent,
    buffered: BrowserSubagentEvent[],
    attach: (handler: (event: BrowserSubagentEvent) => void) => void,
    signal?: AbortSignal,
  ): Promise<{ status: 'completed' | 'failed' | 'aborted'; error?: string }> {
    const timeoutMs = this.host.taskTimeoutMs ?? DEFAULT_TASK_TIMEOUT_MS
    return new Promise((resolve) => {
      if (signal?.aborted) {
        resolve({ status: 'aborted', error: 'Cancelled by caller.' })
        return
      }
      if (entry.disposed) {
        resolve({ status: 'aborted', error: 'Browser subagent was disposed.' })
        return
      }
      let settled = false
      let sawActive = false
      let sawTurnEnded = false
      const finish = (res: { status: 'completed' | 'failed' | 'aborted'; error?: string }) => {
        if (settled) return
        settled = true
        entry.cancelWait = null
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve(res)
      }
      entry.cancelWait = (reason) => finish({ status: 'aborted', error: reason })
      const handle = (event: BrowserSubagentEvent) => {
        if (event.sessionId !== entry.childId) return
        if (FAILED_STATUSES.has(event.status)) {
          finish({ status: 'failed', error: event.error ?? 'Browser subagent turn failed.' })
          return
        }
        if (STOPPED_STATUSES.has(event.status)) {
          finish({ status: 'aborted', error: 'Browser subagent was closed.' })
          return
        }
        if (ACTIVE_STATUSES.has(event.status)) {
          sawActive = true
        }
        if (event.turnEnded) {
          sawTurnEnded = true
        }
        // Only treat `ready` as completion after the turn has actually started or ended, ignoring
        // the initial `ready` transition emitted during `openNew` before the first prompt runs.
        if (event.status === 'ready' && (sawActive || sawTurnEnded)) {
          finish({ status: 'completed' })
        }
      }
      const onAbort = () => finish({ status: 'aborted', error: 'Cancelled by caller.' })
      signal?.addEventListener('abort', onAbort, { once: true })
      const timer = setTimeout(() => {
        finish({
          status: 'failed',
          error: `Browser subagent timed out after ${Math.round(timeoutMs / 1000)}s.`,
        })
      }, timeoutMs)
      timer.unref?.()

      for (const event of buffered) {
        handle(event)
        if (settled) return
      }
      attach(handle)
    })
  }

  private clearIdleTimer(entry: PooledSubagent): void {
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer)
      entry.idleTimer = null
    }
  }

  private armIdleTimer(entry: PooledSubagent): void {
    this.clearIdleTimer(entry)
    const ttl = this.host.idleTtlMs ?? DEFAULT_IDLE_TTL_MS
    entry.idleTimer = setTimeout(() => {
      if (!entry.busy) void this.disposeEntry(entry)
    }, ttl)
    entry.idleTimer.unref?.()
  }

  private async disposeEntry(
    entry: PooledSubagent,
    options?: { stopFirst?: boolean; keepParentSlot?: boolean },
  ): Promise<void> {
    this.clearIdleTimer(entry)
    const alreadyDisposed = entry.disposed
    entry.disposed = true
    entry.cancelWait?.('Browser subagent was disposed.')
    if (!options?.keepParentSlot && this.byParent.get(entry.parentId) === entry) {
      this.byParent.delete(entry.parentId)
    }
    this.childToParent.delete(entry.childId)
    if (entry.starting) return
    if (options?.stopFirst) {
      await this.host.stopChild(entry.childId).catch(() => {})
    }
    if (alreadyDisposed && !options?.stopFirst) return
    try {
      await this.host.archiveChild(entry.childId)
    } catch (error) {
      this.host.log(
        'warn',
        `Could not archive browser subagent ${entry.childId}: ${(error as Error).message}`,
      )
    }
  }
}
