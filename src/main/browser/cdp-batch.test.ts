import { describe, expect, it, vi } from 'vitest'
import { runBrowserBatch, type BrowserBatchHost } from './cdp-batch'
import { callTimeoutFor } from './cdp'

describe('runBrowserBatch', () => {
  it('runs all steps with intermediate snapshots disabled and finishes with one settle/snapshot', async () => {
    const calls: Array<{ tool: string; args: Record<string, unknown> }> = []
    const finishBatch = vi.fn(async (_id, summary, extra, opts) => ({
      text: summary,
      value: { ...extra, url: 'http://localhost:3000', title: 'Form', snapshot: 'snap' },
      opts,
    }))
    const host: BrowserBatchHost = {
      navOf: () => 1,
      navYieldMs: 0,
      runStep: async (_id, tool, args) => {
        calls.push({ tool, args })
        return { text: `did ${tool}`, value: {} }
      },
      finishBatch,
    }

    const res = await runBrowserBatch(host, 'sess-1', {
      steps: [
        { action: 'type', ref: 'e1', text: 'alice' },
        { action: 'type', ref: 'e2', text: 'secret' },
        { action: 'click', ref: 'e3' },
      ],
    })

    expect(calls).toHaveLength(3)
    expect(calls.every((c) => c.args.snapshot === false && c.args.__batchStep === true)).toBe(true)
    expect(finishBatch).toHaveBeenCalledTimes(1)
    expect(finishBatch.mock.calls[0]?.[3]).toEqual({ settleMode: 'full', includeSnapshot: true })
    expect(res.value).toMatchObject({ completed: 3, total: 3 })
  })

  it('stops early when a step triggers top-level navigation so stale refs are not reused', async () => {
    let nav = 1
    const host: BrowserBatchHost = {
      navOf: () => nav,
      runStep: async (_id, tool) => {
        if (tool === 'browser_click') nav = 2
        return { text: `did ${tool}`, value: {} }
      },
      finishBatch: async (_id, summary, extra) => ({
        text: summary,
        value: { ...extra, url: 'http://localhost:3000/next', title: 'Next' },
      }),
    }

    const res = await runBrowserBatch(host, 'sess-1', {
      steps: [
        { action: 'click', ref: 'e1' },
        { action: 'type', ref: 'e2', text: 'never' },
      ],
    })

    expect(res.value).toMatchObject({ completed: 1, total: 2, stoppedAt: 1 })
    expect(String(res.value.stopReason)).toContain('navigated')
  })

  it('stops early and reports error index when a step fails', async () => {
    const host: BrowserBatchHost = {
      navOf: () => 1,
      runStep: async (_id, tool) => {
        if (tool === 'browser_click') throw new Error('Element covered')
        return { text: `did ${tool}`, value: {} }
      },
      finishBatch: async (_id, summary, extra) => ({
        text: summary,
        value: { ...extra, url: 'http://localhost:3000', title: 'Page' },
      }),
    }

    const res = await runBrowserBatch(host, 'sess-1', {
      steps: [
        { action: 'type', ref: 'e1', text: 'ok' },
        { action: 'click', ref: 'e2' },
        { action: 'scroll', direction: 'down' },
      ],
    })

    expect(res.value).toMatchObject({
      completed: 1,
      total: 3,
      stoppedAt: 1,
      stopReason: 'Element covered',
    })
  })

  it('checks origin before every step and stops when loading starts asynchronously after click', async () => {
    let loading = false
    const originsChecked: string[] = []
    const host: BrowserBatchHost = {
      navOf: () => 1,
      isLoading: () => loading,
      navYieldMs: 100,
      checkOriginBefore: async (_id, tool) => {
        originsChecked.push(tool)
      },
      runStep: async (_id, tool) => {
        if (tool === 'browser_click') {
          setTimeout(() => {
            loading = true
          }, 35)
        }
        return { text: `did ${tool}`, value: {} }
      },
      finishBatch: async (_id, summary, extra) => ({
        text: summary,
        value: { ...extra, url: 'http://localhost:3000/loading', title: 'Loading' },
      }),
    }

    const res = await runBrowserBatch(host, 'sess-1', {
      steps: [
        { action: 'click', ref: 'e1' },
        { action: 'type', ref: 'e2', text: 'stale' },
      ],
    })
    expect(originsChecked).toEqual(['browser_click'])
    expect(res.value).toMatchObject({ completed: 1, total: 2, stoppedAt: 1 })
  })

  it('catches navigation triggered by light steps such as select_option', async () => {
    let nav = 1
    const host: BrowserBatchHost = {
      navOf: () => nav,
      runStep: async (_id, tool) => {
        if (tool === 'browser_select_option') {
          queueMicrotask(() => {
            nav = 2
          })
        }
        return { text: `did ${tool}`, value: {} }
      },
      finishBatch: async (_id, summary, extra) => ({
        text: summary,
        value: { ...extra, url: 'http://localhost:3000/filtered', title: 'Filtered' },
      }),
    }

    const res = await runBrowserBatch(host, 'sess-1', {
      steps: [
        { action: 'select_option', ref: 'e1', values: ['en'] },
        { action: 'click', ref: 'e2' },
      ],
    })
    expect(res.value).toMatchObject({ completed: 1, total: 2, stoppedAt: 1 })
  })

  it('scales callTimeoutFor browser_batch with wait steps up to cap', () => {
    expect(callTimeoutFor('browser_batch', { steps: [{ action: 'click', ref: 'e1' }] })).toBe(
      29_000,
    )
    expect(
      callTimeoutFor('browser_batch', {
        steps: [
          { action: 'wait', time: 20 },
          { action: 'wait', time: 25 },
        ],
      }),
    ).toBe(74_000)
    expect(
      callTimeoutFor('browser_batch', {
        steps: Array.from({ length: 5 }, () => ({ action: 'wait', time: 30 })),
      }),
    ).toBe(120_000)
  })
})
