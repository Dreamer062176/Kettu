// MCP tool definition and validation for `browser_run_task` (Browser Subagent delegation).

import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { BROWSER_SUBAGENT_TOOL_NAME } from '@shared/browser'
import type { Caller } from './tools'

const MAX_TASK_CHARS = 8_000
const MAX_URL_CHARS = 8_192
const MAX_CRITERIA_CHARS = 2_000

export interface BrowserSubagentTaskRequest {
  task: string
  url?: string
  doneCriteria?: string
  keepSession: boolean
}

export interface BrowserSubagentTaskResult {
  status: 'completed' | 'failed' | 'aborted'
  summary: string
  durationMs: number
  childSessionId: string
  agentId: string
  model: string | null
  reusedSession: boolean
  error?: string
}

export interface BrowserSubagentToolDeps {
  enabled(): boolean
  isSubagent(sessionId: string): boolean
  run(
    parentSessionId: string,
    request: BrowserSubagentTaskRequest,
    signal?: AbortSignal,
  ): Promise<BrowserSubagentTaskResult>
}

export const BROWSER_RUN_TASK_TOOL: Tool = {
  name: BROWSER_SUBAGENT_TOOL_NAME,
  title: 'Run browser task',
  description:
    'Delegates a browser interaction or verification task to Kettu’s dedicated Browser Subagent, ' +
    'which runs in an isolated context using a fast model and drives this session’s live browser ' +
    'panel directly. Pass a clear goal, optional starting URL, and completion criteria. Returns a ' +
    'concise summary of what happened without flooding your context with raw accessibility trees.',
  inputSchema: {
    type: 'object',
    properties: {
      task: {
        type: 'string',
        minLength: 1,
        maxLength: MAX_TASK_CHARS,
        description:
          'Clear description of what to do and inspect in the browser, including exact values or labels.',
      },
      url: {
        type: 'string',
        maxLength: MAX_URL_CHARS,
        description: 'Optional starting http(s) URL to open first.',
      },
      done_criteria: {
        type: 'string',
        maxLength: MAX_CRITERIA_CHARS,
        description: 'Optional explicit condition for when the browser task is complete.',
      },
      keep_session: {
        type: 'boolean',
        default: true,
        description:
          'Reuse the warm browser subagent session for faster follow-ups on the same flow; set false to start fresh.',
      },
    },
    required: ['task'],
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    properties: {
      status: { type: 'string', enum: ['completed', 'failed', 'aborted'] },
      summary: { type: 'string' },
      durationMs: { type: 'integer' },
      childSessionId: { type: 'string' },
      agentId: { type: 'string' },
      model: { type: ['string', 'null'] },
      reusedSession: { type: 'boolean' },
      error: { type: 'string' },
    },
    required: [
      'status',
      'summary',
      'durationMs',
      'childSessionId',
      'agentId',
      'model',
      'reusedSession',
    ],
    additionalProperties: false,
  },
  annotations: { openWorldHint: true },
  _meta: { 'anthropic/alwaysLoad': true, 'antigravity/alwaysLoad': true },
}

export const BROWSER_SUBAGENT_TOOLS: readonly Tool[] = [BROWSER_RUN_TASK_TOOL]

export function isBrowserSubagentToolName(name: string): boolean {
  return name === BROWSER_SUBAGENT_TOOL_NAME
}

function errorResult(message: string): CallToolResult {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  }
}

export class BrowserSubagentTools {
  constructor(private readonly deps: BrowserSubagentToolDeps) {}

  async call(
    caller: Caller,
    name: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<CallToolResult> {
    if (!isBrowserSubagentToolName(name)) throw new Error(`Unknown tool ${name}`)
    if (!this.deps.enabled()) {
      return errorResult(
        'Browser Subagent mode is disabled in Settings > Browser. Use the browser_* tools directly.',
      )
    }
    if (this.deps.isSubagent(caller.sessionId)) {
      return errorResult(
        'Browser Subagent sessions cannot recursively call browser_run_task; use the browser_* tools directly.',
      )
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      return errorResult('The arguments must be an object.')
    }
    const raw = input as Record<string, unknown>
    for (const key of Object.keys(raw)) {
      if (key !== 'task' && key !== 'url' && key !== 'done_criteria' && key !== 'keep_session') {
        return errorResult(`Unknown argument ${key}.`)
      }
    }
    if (
      typeof raw.task !== 'string' ||
      raw.task.trim() === '' ||
      raw.task.length > MAX_TASK_CHARS
    ) {
      return errorResult(`task must be a non-empty string of at most ${MAX_TASK_CHARS} characters.`)
    }
    let url: string | undefined
    if (raw.url !== undefined && raw.url !== null) {
      if (typeof raw.url !== 'string' || raw.url.trim() === '' || raw.url.length > MAX_URL_CHARS) {
        return errorResult(`url must be a non-empty string of at most ${MAX_URL_CHARS} characters.`)
      }
      url = raw.url.trim()
    }
    let doneCriteria: string | undefined
    if (raw.done_criteria !== undefined && raw.done_criteria !== null) {
      if (typeof raw.done_criteria !== 'string' || raw.done_criteria.length > MAX_CRITERIA_CHARS) {
        return errorResult(
          `done_criteria must be a string of at most ${MAX_CRITERIA_CHARS} characters.`,
        )
      }
      if (raw.done_criteria.trim() !== '') doneCriteria = raw.done_criteria.trim()
    }
    let keepSession = true
    if (raw.keep_session !== undefined && raw.keep_session !== null) {
      if (typeof raw.keep_session !== 'boolean') {
        return errorResult('keep_session must be true or false.')
      }
      keepSession = raw.keep_session
    }

    const result = await this.deps.run(
      caller.sessionId,
      {
        task: raw.task.trim(),
        ...(url !== undefined ? { url } : {}),
        ...(doneCriteria !== undefined ? { doneCriteria } : {}),
        keepSession,
      },
      signal,
    )
    const header =
      result.status === 'completed'
        ? `Browser subagent completed in ${(result.durationMs / 1000).toFixed(1)}s (${result.agentId}${result.model ? ` / ${result.model}` : ''}${result.reusedSession ? ', warm session' : ''}).`
        : `Browser subagent ${result.status} after ${(result.durationMs / 1000).toFixed(1)}s${result.error ? `: ${result.error}` : '.'}`
    const body = result.summary ? `${header}\n\n${result.summary}` : header
    return {
      content: [{ type: 'text', text: body }],
      structuredContent: result as unknown as Record<string, unknown>,
      ...(result.status !== 'completed' ? { isError: true } : {}),
    }
  }
}
