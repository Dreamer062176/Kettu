import { describe, expect, it, vi } from 'vitest'
import { BrowserSubagentManager, type BrowserSubagentEvent } from './browser-subagent'

describe('BrowserSubagentManager', () => {
  it('ignores initial openNew ready event, completes on running -> ready, and reuses warm session', async () => {
    const listeners = new Set<(event: BrowserSubagentEvent) => void>()
    const emit = (event: BrowserSubagentEvent) => {
      for (const l of listeners) l(event)
    }
    let recognizedDuringStart = false
    const startChild = vi.fn(async (_parentId: string, params: { sessionId: string }) => {
      recognizedDuringStart = mgr.isSubagent(params.sessionId)
      // Simulate real SessionManager.openNew emitting `ready` before the first turn starts.
      emit({ sessionId: params.sessionId, status: 'ready' })
      queueMicrotask(() => {
        emit({ sessionId: params.sessionId, status: 'running' })
        emit({ sessionId: params.sessionId, status: 'running', turnEnded: true })
        emit({ sessionId: params.sessionId, status: 'ready' })
      })
      return params.sessionId
    })
    const sendChild = vi.fn(async (childId: string) => {
      queueMicrotask(() => {
        emit({ sessionId: childId, status: 'running' })
        emit({ sessionId: childId, status: 'ready', turnEnded: true })
      })
    })
    const archiveChild = vi.fn(async () => {})
    const mgr = new BrowserSubagentManager({
      settings: () => ({ enabled: true, agentId: null, model: 'fast-model' }),
      parentInfo: () => ({ agentId: 'claude-code', projectPath: '/repo', title: 'Main' }),
      startChild,
      sendChild,
      lastReply: () => 'Done checking page.',
      stopChild: async () => {},
      archiveChild,
      subscribeEvents: (l) => {
        listeners.add(l)
        return () => listeners.delete(l)
      },
      log: () => {},
      idleTtlMs: 60_000,
    })

    const first = await mgr.run('parent-1', { task: 'First check', keepSession: true })
    expect(recognizedDuringStart).toBe(true)
    expect(first.status).toBe('completed')
    expect(first.reusedSession).toBe(false)
    expect(mgr.isSubagent(first.childSessionId)).toBe(true)
    expect(mgr.parentOf(first.childSessionId)).toBe('parent-1')

    const second = await mgr.run('parent-1', { task: 'Second check', keepSession: true })
    expect(second.status).toBe('completed')
    expect(second.reusedSession).toBe(true)
    expect(startChild).toHaveBeenCalledTimes(1)
    expect(sendChild).toHaveBeenCalledTimes(1)

    await mgr.releaseParent('parent-1')
    expect(archiveChild).toHaveBeenCalledWith(first.childSessionId)
    expect(mgr.isSubagent(first.childSessionId)).toBe(false)
  })

  it('rejects concurrent runs on the same parent while startChild is still in flight', async () => {
    const listeners = new Set<(event: BrowserSubagentEvent) => void>()
    const emit = (event: BrowserSubagentEvent) => {
      for (const l of listeners) l(event)
    }
    let releaseStart!: (id: string) => void
    const startChild = vi.fn(
      (_parentId: string, params: { sessionId: string }) =>
        new Promise<string>((resolve) => {
          releaseStart = () => resolve(params.sessionId)
        }),
    )
    const mgr = new BrowserSubagentManager({
      settings: () => ({ enabled: true, agentId: null, model: null }),
      parentInfo: () => ({ agentId: 'opencode', projectPath: '/repo', title: 'Main' }),
      startChild,
      sendChild: async () => {},
      lastReply: () => 'ok',
      stopChild: async () => {},
      archiveChild: async () => {},
      subscribeEvents: (l) => {
        listeners.add(l)
        return () => listeners.delete(l)
      },
      log: () => {},
    })

    const firstPromise = mgr.run('parent-1', { task: 'Task A', keepSession: true })
    const concurrent = await mgr.run('parent-1', { task: 'Task B', keepSession: true })
    expect(concurrent.status).toBe('failed')
    expect(concurrent.error).toContain('already running')
    expect(startChild).toHaveBeenCalledTimes(1)

    const childId = startChild.mock.calls[0]![1].sessionId
    releaseStart(childId)
    await Promise.resolve()
    emit({ sessionId: childId, status: 'running' })
    emit({ sessionId: childId, status: 'ready', turnEnded: true })

    const first = await firstPromise
    expect(first.status).toBe('completed')
  })

  it('stops and discards timed-out subagents instead of reusing them', async () => {
    const stopChild = vi.fn(async () => {})
    const archiveChild = vi.fn(async () => {})
    const mgr = new BrowserSubagentManager({
      settings: () => ({ enabled: true, agentId: null, model: null }),
      parentInfo: () => ({ agentId: 'opencode', projectPath: '/repo', title: 'Main' }),
      startChild: async (_parentId, params) => params.sessionId,
      sendChild: async () => {},
      lastReply: () => '',
      stopChild,
      archiveChild,
      subscribeEvents: () => () => {},
      log: () => {},
      taskTimeoutMs: 30,
    })

    const res = await mgr.run('parent-1', { task: 'Slow task', keepSession: true })
    expect(res.status).toBe('failed')
    expect(res.error).toContain('timed out')
    expect(stopChild).toHaveBeenCalledWith(res.childSessionId)
    expect(archiveChild).toHaveBeenCalledWith(res.childSessionId)
    expect(mgr.isSubagent(res.childSessionId)).toBe(false)
  })

  it('stops busy subagent and unblocks pending run on disposeAll', async () => {
    const stopChild = vi.fn(async () => {})
    const archiveChild = vi.fn(async () => {})
    const mgr = new BrowserSubagentManager({
      settings: () => ({ enabled: true, agentId: null, model: null }),
      parentInfo: () => ({ agentId: 'opencode', projectPath: '/repo', title: 'Main' }),
      startChild: async (_parentId, params) => params.sessionId,
      sendChild: async () => {},
      lastReply: () => '',
      stopChild,
      archiveChild,
      subscribeEvents: () => () => {},
      log: () => {},
      taskTimeoutMs: 60_000,
    })

    const running = mgr.run('parent-1', { task: 'Long task', keepSession: true })
    await Promise.resolve()
    await mgr.disposeAll()

    const res = await running
    expect(res.status).toBe('aborted')
    expect(stopChild).toHaveBeenCalled()
    expect(archiveChild).toHaveBeenCalled()
  })
})
