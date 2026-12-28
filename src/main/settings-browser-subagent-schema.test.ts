import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { checkBrowserSubagent } from './settings-browser-subagent-schema'
import { hostSettings, reachesHost } from './settings-schema'

describe('browser.subagent settings schema and host sync', () => {
  it('validates browser.subagent fields and rejects unknown keys', () => {
    expect(
      checkBrowserSubagent(
        { enabled: true, agentId: 'opencode', model: 'google/gemini-2.5-flash' },
        'browser.subagent',
      ),
    ).toBeNull()
    expect(
      checkBrowserSubagent({ enabled: false, agentId: null, model: null }, 'browser.subagent'),
    ).toBeNull()
    expect(
      checkBrowserSubagent(
        { enabled: true, agentId: null, model: null, extra: 1 },
        'browser.subagent',
      ),
    ).toContain('not a valid setting')
    expect(
      checkBrowserSubagent({ enabled: 'yes', agentId: null, model: null }, 'browser.subagent'),
    ).toContain('must be true or false')
  })

  it('pushes browser section changes to agent host and projects browserSubagent', () => {
    expect(reachesHost(new Set(['browser']))).toBe(true)
    const projected = hostSettings(
      {
        ...DEFAULT_SETTINGS,
        browser: {
          ...DEFAULT_SETTINGS.browser,
          subagent: { enabled: true, agentId: 'opencode', model: 'google/gemini-2.5-flash' },
        },
      },
      'en',
    )
    expect(projected.browserSubagent).toEqual({
      enabled: true,
      agentId: 'opencode',
      model: 'google/gemini-2.5-flash',
    })
  })
})
