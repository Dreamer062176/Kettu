// Tiered settle policy and background network filtering for BrowserCdp actions.

import type { BrowserToolName } from '@shared/browser'

export type SettleMode = 'full' | 'light' | 'none'

/** Brief quiet delay for local UI interactions (typing without submit, scrolling, selecting). */
export const LIGHT_SETTLE_MS = 80

const BACKGROUND_RESOURCE_TYPES = new Set(['EventSource', 'WebSocket', 'Ping'])

/**
 * Returns true for long-lived or fire-and-forget network traffic (SSE, WebSockets, beacons) that
 * should never pin `page.inFlight` and stall post-action settle for 5 seconds.
 */
export function isBackgroundNetworkRequest(type: string, mimeType?: string): boolean {
  if (BACKGROUND_RESOURCE_TYPES.has(type)) return true
  if (typeof mimeType === 'string') {
    const lower = mimeType.toLowerCase().split(';')[0]?.trim()
    if (lower === 'text/event-stream') return true
  }
  return false
}

/**
 * Picks how strictly BrowserCdp should wait after an action:
 * - `none`: intermediate steps inside `browser_batch`.
 * - `light`: local interactions that rarely trigger full page loads.
 * - `full`: navigations, clicks, form submits, Enter key, and file uploads.
 */
export function settleModeFor(tool: BrowserToolName, args: Record<string, unknown>): SettleMode {
  if (args.__batchStep === true) return 'none'
  switch (tool) {
    case 'browser_scroll':
    case 'browser_select_option':
      return 'light'
    case 'browser_type':
      return args.submit === true ? 'full' : 'light'
    case 'browser_press_key': {
      const key = typeof args.key === 'string' ? args.key.trim().toLowerCase() : ''
      return key === 'enter' || key.endsWith('+enter') ? 'full' : 'light'
    }
    default:
      return 'full'
  }
}

/** Whether an action should capture and return a full accessibility snapshot. */
export function shouldCaptureSnapshot(args: Record<string, unknown>): boolean {
  return args.snapshot !== false
}
