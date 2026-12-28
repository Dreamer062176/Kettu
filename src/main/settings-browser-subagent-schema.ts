// Validation helpers for browser.subagent settings.

import { isAgentId } from '@shared/thread'

const MAX_MODEL_LENGTH = 200

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function checkBrowserSubagent(value: unknown, path: string): string | null {
  if (!isRecord(value)) return `"${path}" must be an object`
  const keys = Object.keys(value)
  for (const key of keys) {
    if (key !== 'enabled' && key !== 'agentId' && key !== 'model') {
      return `"${path}.${key}" is not a valid setting`
    }
  }
  if (typeof value.enabled !== 'boolean') {
    return `"${path}.enabled" must be true or false`
  }
  if (value.agentId !== null && value.agentId !== undefined) {
    if (typeof value.agentId !== 'string' || !isAgentId(value.agentId)) {
      return `"${path}.agentId" must be a valid agent id or null`
    }
  }
  if (value.model !== null && value.model !== undefined) {
    if (
      typeof value.model !== 'string' ||
      value.model.trim() === '' ||
      value.model.length > MAX_MODEL_LENGTH
    ) {
      return `"${path}.model" must be a non-empty string of at most ${MAX_MODEL_LENGTH} characters, or null`
    }
  }
  return null
}
