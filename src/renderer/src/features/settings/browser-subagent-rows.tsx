// Settings > Browser: dedicated Browser Subagent toggle, agent harness, and fast model controls.

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DEFAULT_BROWSER_SUBAGENT } from '@shared/browser'
import { DEFAULT_SETTINGS } from '@shared/settings'
import { Input } from '@renderer/components/ui/input'
import { useAgentsStore } from '@renderer/stores/agents'
import { useHostScope } from '@renderer/stores/host-scope'
import { ControlError, SettingSelect, SettingSwitch } from './controls'
import { useApply } from './use-apply'

const INHERIT_VALUE = '__inherit__'

const useSubagentSettings = () =>
  useHostScope().useSettingsStore(
    (s) =>
      s.settings.browser?.subagent ?? DEFAULT_SETTINGS.browser.subagent ?? DEFAULT_BROWSER_SUBAGENT,
  )

export function BrowserSubagentEnabled({ label }: { label: string }) {
  const current = useSubagentSettings()
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={current.enabled}
        onChange={(enabled) => apply({ browser: { subagent: { ...current, enabled } } })}
      />
    </>
  )
}

export function BrowserSubagentAgent({ label }: { label: string }) {
  const { t } = useTranslation('settings')
  const current = useSubagentSettings()
  const order = useAgentsStore((s) => s.order)
  const byId = useAgentsStore((s) => s.byId)
  const [apply, error] = useApply()
  const options = [
    { value: INHERIT_VALUE, label: t('browser.subagent.agent.inherit') },
    ...order.flatMap((id) => {
      const agent = byId[id]
      return agent ? [{ value: id, label: agent.name }] : []
    }),
  ]
  const value = current.agentId ?? INHERIT_VALUE
  return (
    <>
      <ControlError error={error} />
      <SettingSelect<string>
        label={label}
        value={value}
        disabled={!current.enabled}
        options={options}
        onChange={(next) =>
          apply({
            browser: {
              subagent: { ...current, agentId: next === INHERIT_VALUE ? null : next },
            },
          })
        }
      />
    </>
  )
}

export function BrowserSubagentModel({ label }: { label: string }) {
  const { t } = useTranslation('settings')
  const current = useSubagentSettings()
  const [draft, setDraft] = useState<string | null>(null)
  const [apply, error] = useApply()
  const shown = draft ?? current.model ?? ''

  const commit = () => {
    const trimmed = shown.trim()
    const nextModel = trimmed === '' ? null : trimmed
    setDraft(null)
    if (nextModel === current.model) return
    void apply({ browser: { subagent: { ...current, model: nextModel } } })
  }

  return (
    <>
      <ControlError error={error} />
      <Input
        aria-label={label}
        className="w-56"
        disabled={!current.enabled}
        value={shown}
        placeholder={t('browser.subagent.model.placeholder')}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur()
          }
        }}
      />
    </>
  )
}
