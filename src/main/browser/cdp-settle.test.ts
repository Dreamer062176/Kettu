import { describe, expect, it } from 'vitest'
import { isBackgroundNetworkRequest, settleModeFor, shouldCaptureSnapshot } from './cdp-settle'

describe('cdp-settle', () => {
  it('filters SSE, WebSocket, and Ping background network requests', () => {
    expect(isBackgroundNetworkRequest('EventSource')).toBe(true)
    expect(isBackgroundNetworkRequest('WebSocket')).toBe(true)
    expect(isBackgroundNetworkRequest('Ping')).toBe(true)
    expect(isBackgroundNetworkRequest('Fetch', 'text/event-stream; charset=utf-8')).toBe(true)
    expect(isBackgroundNetworkRequest('Fetch', 'application/json')).toBe(false)
    expect(isBackgroundNetworkRequest('Document', 'text/html')).toBe(false)
  })

  it('chooses light settle for local interactions and full settle for navigations/submits', () => {
    expect(settleModeFor('browser_type', { text: 'hello' })).toBe('light')
    expect(settleModeFor('browser_type', { text: 'hello', submit: true })).toBe('full')
    expect(settleModeFor('browser_scroll', { direction: 'down' })).toBe('light')
    expect(settleModeFor('browser_select_option', { values: ['a'] })).toBe('light')
    expect(settleModeFor('browser_press_key', { key: 'Tab' })).toBe('light')
    expect(settleModeFor('browser_press_key', { key: 'Enter' })).toBe('full')
    expect(settleModeFor('browser_press_key', { key: 'Control+Enter' })).toBe('full')
    expect(settleModeFor('browser_click', { ref: 'e1' })).toBe('full')
    expect(settleModeFor('browser_click', { ref: 'e1', __batchStep: true })).toBe('none')
  })

  it('respects explicit snapshot: false opt-out', () => {
    expect(shouldCaptureSnapshot({})).toBe(true)
    expect(shouldCaptureSnapshot({ snapshot: true })).toBe(true)
    expect(shouldCaptureSnapshot({ snapshot: false })).toBe(false)
  })
})
