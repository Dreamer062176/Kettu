// Browser Subagent settings catalog entries.

import { DEFAULT_BROWSER_SUBAGENT } from './browser'
import type { CatalogEntry } from './settings-catalog'

function normalizeOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

export const browserSubagentEntries = {
  'browser.subagent-enabled': {
    section: 'browser',
    row: 'subagent-enabled',
    group: 'browser.groups.subagent',
    name: 'browser.subagent.enabled.name',
    description: 'browser.subagent.enabled.description',
    keywords: 'browser.subagent.enabled.keywords',
    part: 'desktop',
    access: 'change',
    kind: 'switch',
    get: (file) => (file.browser.subagent ?? DEFAULT_BROWSER_SUBAGENT).enabled,
    patch: (value, file) => ({
      browser: {
        subagent: {
          ...(file.browser.subagent ?? DEFAULT_BROWSER_SUBAGENT),
          enabled: Boolean(value),
        },
      },
    }),
  },
  'browser.subagent-agent': {
    section: 'browser',
    row: 'subagent-agent',
    group: 'browser.groups.subagent',
    name: 'browser.subagent.agent.name',
    description: 'browser.subagent.agent.description',
    keywords: 'browser.subagent.agent.keywords',
    part: 'desktop',
    access: 'change',
    kind: 'text',
    get: (file) => (file.browser.subagent ?? DEFAULT_BROWSER_SUBAGENT).agentId ?? '',
    patch: (value, file) => ({
      browser: {
        subagent: {
          ...(file.browser.subagent ?? DEFAULT_BROWSER_SUBAGENT),
          agentId: normalizeOptionalString(value),
        },
      },
    }),
  },
  'browser.subagent-model': {
    section: 'browser',
    row: 'subagent-model',
    group: 'browser.groups.subagent',
    name: 'browser.subagent.model.name',
    description: 'browser.subagent.model.description',
    keywords: 'browser.subagent.model.keywords',
    part: 'desktop',
    access: 'change',
    kind: 'text',
    get: (file) => (file.browser.subagent ?? DEFAULT_BROWSER_SUBAGENT).model ?? '',
    patch: (value, file) => ({
      browser: {
        subagent: {
          ...(file.browser.subagent ?? DEFAULT_BROWSER_SUBAGENT),
          model: normalizeOptionalString(value),
        },
      },
    }),
  },
} satisfies Record<string, CatalogEntry>
