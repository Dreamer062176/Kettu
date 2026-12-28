// Wires BrowserSubagentManager to Host's SessionManager, settings, and session event stream.

import { DEFAULT_BROWSER_SUBAGENT, type BrowserSubagentSettings } from '@shared/browser'
import type { AgentId } from '@shared/thread'
import type { BrowserAccessDeps } from '../artifacts/browser-tools'
import type { BrowserSubagentToolDeps } from '../artifacts/browser-subagent-tool'
import { isExternalStarter } from '@shared/external-mcp'
import type { CliSessionEvent } from '../cli-agents'
import type { SessionDispatcher } from '../session-dispatcher'
import { BrowserSubagentManager } from '../sessions/browser-subagent'
import { stopSessionTree } from '../sessions/remote-cascade'
import type { SessionManager } from '../sessions'

export interface BrowserSubagentWiringDeps {
  sessions(): SessionManager
  dispatcher(): SessionDispatcher
  settings(): BrowserSubagentSettings | undefined
  listeners: Set<(event: CliSessionEvent) => void>
  log(level: 'info' | 'warn' | 'error', message: string): void
}

export function createBrowserSubagent(
  sessions: () => SessionManager,
  dispatcher: () => SessionDispatcher,
  settings: () => BrowserSubagentSettings | undefined,
  listeners: Set<(event: CliSessionEvent) => void>,
  log: (level: 'info' | 'warn' | 'error', message: string) => void,
): {
  manager: BrowserSubagentManager
  toolDeps: BrowserSubagentToolDeps
  dispose(): Promise<void>
} {
  const deps: BrowserSubagentWiringDeps = { sessions, dispatcher, settings, listeners, log }
  const manager = new BrowserSubagentManager({
    settings: () => deps.settings() ?? DEFAULT_BROWSER_SUBAGENT,
    parentInfo: (sessionId) => {
      const info = deps.sessions().sessionInfo(sessionId)
      if (!info) return null
      return { agentId: info.agentId, projectPath: info.projectPath, title: info.title }
    },
    startChild: (parentId, params) =>
      deps.sessions().startFromTool(parentId, {
        sessionId: params.sessionId,
        prompt: params.prompt,
        title: params.title,
        agentId: params.agentId as AgentId,
        options: params.model ? { model: params.model } : {},
        report: false,
      }),
    sendChild: async (childId, prompt, parentId) => {
      await deps.sessions().sendFromTool(
        childId,
        prompt,
        {
          sessionId: parentId,
          title: deps.sessions().title(parentId) ?? '',
        },
        false,
      )
    },
    lastReply: (childId) => deps.sessions().lastReply(childId),
    stopChild: async (childId) => {
      await stopSessionTree(deps.sessions(), deps.dispatcher(), childId, false)
    },
    archiveChild: async (childId) => {
      await deps.sessions().archiveStarted(childId, 'Browser subagent')
    },
    subscribeEvents: (listener) => {
      const wrapped = (event: CliSessionEvent) => {
        if (event.hostId !== null) return
        if (event.kind === 'removed') {
          listener({ sessionId: event.sessionId, status: 'closed' })
          return
        }
        const info = deps.sessions().sessionInfo(event.sessionId)
        if (!info) return
        listener({
          sessionId: event.sessionId,
          status: info.status,
          turnEnded: event.kind === 'turn_ended',
        })
      }
      deps.listeners.add(wrapped)
      return () => deps.listeners.delete(wrapped)
    },
    log: deps.log,
  })
  // Release pooled browser subagents immediately when their parent session is removed.
  const onParentRemoved = (event: CliSessionEvent) => {
    if (event.hostId !== null || event.kind !== 'removed') return
    void manager.releaseParent(event.sessionId)
  }
  deps.listeners.add(onParentRemoved)
  return {
    manager,
    toolDeps: {
      enabled: () => manager.isEnabled(),
      isSubagent: (id) => manager.isSubagent(id),
      run: (parentId, request, signal) => manager.run(parentId, request, signal),
    },
    dispose: async () => {
      deps.listeners.delete(onParentRemoved)
      await manager.disposeAll()
    },
  }
}

export function createBrowserAccess(
  sessions: () => SessionManager,
  isShared: (sessionId: string, tabId: string) => boolean,
  waitMs: number,
): BrowserAccessDeps {
  return {
    fullAccess: (sessionId) =>
      isExternalStarter(sessionId)
        ? false
        : sessions().surfaceAccessOf(sessionId).fullAccess ||
          sessions().relaxedSurfaceAccess(sessionId),
    uploadDirect: (sessionId) =>
      !isExternalStarter(sessionId) && sessions().gatePasses(sessionId, 'browser.upload'),
    ask: (sessionId, tab) =>
      sessions().surfaceAccessAsked(
        sessionId,
        { surface: 'browser', id: tab.id, name: tab.title },
        { readOnly: false },
        waitMs,
      ),
    askTarget: (sessionId, target) =>
      sessions().surfaceAccessAsked(
        sessionId,
        { surface: 'browser', id: target.id, name: target.name },
        { readOnly: false, browserTarget: true },
        waitMs,
      ),
    askUpload: (sessionId, upload) =>
      sessions().surfaceAccessAsked(
        sessionId,
        { surface: 'browser', id: upload.id, name: upload.site },
        {
          readOnly: false,
          browserUpload: {
            url: upload.url,
            files: upload.files.map((file) => ({
              path: file.path,
              name: file.name,
              size: file.size,
            })),
          },
        },
        waitMs,
      ),
    used: (sessionId, title) => sessions().surfaceUsed(sessionId, 'browser', title),
    shared: isShared,
  }
}
