import { describe, expect, it, vi } from 'vitest'
import { BrowserSubagentTools } from './browser-subagent-tool'

describe('BrowserSubagentTools', () => {
  it('rejects calls when disabled or when called recursively by a browser subagent', async () => {
    const run = vi.fn()
    const disabled = new BrowserSubagentTools({
      enabled: () => false,
      isSubagent: () => false,
      run,
    })
    const res1 = await disabled.call({ sessionId: 'p1', project: '' }, 'browser_run_task', {
      task: 'Open home',
    })
    expect(res1.isError).toBe(true)

    const recursive = new BrowserSubagentTools({
      enabled: () => true,
      isSubagent: () => true,
      run,
    })
    const res2 = await recursive.call({ sessionId: 'sub-1', project: '' }, 'browser_run_task', {
      task: 'Nested',
    })
    expect(res2.isError).toBe(true)
    expect(run).not.toHaveBeenCalled()
  })

  it('validates arguments and returns structured summary on success', async () => {
    const run = vi.fn(async () => ({
      status: 'completed' as const,
      summary: 'Verified login button.',
      durationMs: 1200,
      childSessionId: 'sub-1',
      agentId: 'claude',
      model: 'claude-haiku',
      reusedSession: false,
    }))
    const tools = new BrowserSubagentTools({
      enabled: () => true,
      isSubagent: () => false,
      run,
    })
    const res = await tools.call({ sessionId: 'p1', project: '' }, 'browser_run_task', {
      task: 'Check login button',
      url: 'http://localhost:3000',
    })
    expect(res.isError).toBeUndefined()
    expect(run).toHaveBeenCalledWith(
      'p1',
      { task: 'Check login button', url: 'http://localhost:3000', keepSession: true },
      undefined,
    )
    expect((res.content[0] as { text: string }).text).toContain('Verified login button.')
  })
})
