// Personalized welcome heading for the New session screen: greets the signed-in Kettu account
// or falls back to this computer's display name (e.g. "Dreamer"), with a time-aware subtitle.

import { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Themed } from '@renderer/features/theme-components/themed'
import { useThemeComponent } from '@renderer/features/theme-components/hooks'
import { useCloudOff } from '@renderer/lib/cloud'
import { useClock } from '@renderer/lib/use-now'
import { useAccountStore } from '@renderer/stores/account'
import { useArchivedStatsStore } from '@renderer/stores/archived-sessions'
import { useHostsStore } from '@renderer/stores/hosts'
import { useRemoteStore } from '@renderer/stores/remote'
import { useSessionsStore } from '@renderer/stores/sessions'
import { useSettingsStore } from '@renderer/stores/settings'
import {
  greetingMoment,
  greetingPeriod,
  lastStartedAt,
  lineShown,
  pickLine,
  type GreetingMoment,
  type GreetingPeriod,
} from './greeting'

function emailHandle(email: string | null | undefined): string | null {
  if (!email) return null
  const handle = email.split('@')[0]?.trim()
  return handle ? handle : null
}

/** Resolves the name to greet: signed-in account name/handle first, then local display name. */
function useGreetingName(): string | null {
  const cloudOff = useCloudOff()
  const accountName = useAccountStore((s) =>
    s.status?.state === 'signed-in'
      ? s.status.account.name?.trim() || emailHandle(s.status.account.email)
      : null,
  )
  const customLocal = useSettingsStore((s) => s.settings.remote.name?.trim() || null)
  const remoteHostName = useRemoteStore((s) => s.status?.hostName?.trim() || null)
  const selfHostName = useHostsStore((s) => s.status?.self.name?.trim() || null)
  return (!cloudOff && accountName) || customLocal || remoteHostName || selfHostName || null
}

export function WelcomeHeading() {
  const { t } = useTranslation('session')
  const themed = useThemeComponent('thread.empty')
  const name = useGreetingName()

  // Compute lastStartedAt once sessions load (including archived host stats) without scanning on every tick.
  const loaded = useSessionsStore((s) => s.loaded)
  const archivedStatsByHost = useArchivedStatsStore((s) => s.byHost)
  const lastStarted = useMemo(
    () =>
      loaded ? lastStartedAt(useSessionsStore.getState().byId, archivedStatsByHost) : undefined,
    [loaded, archivedStatsByHost],
  )

  const key = useClock(
    (now) => `${greetingPeriod(new Date(now))}:${greetingMoment(now, lastStarted)}`,
  )
  const [period, moment] = key.split(':') as [GreetingPeriod, GreetingMoment]
  const hello = t(`newSession.greeting.hello.${moment === 'back' ? 'back' : period}`)
  const greeting = name ? t('newSession.greeting.named', { hello, name }) : hello

  const subtitleKey = moment === 'first' || moment === 'back' ? period : moment
  const subtitleLines = t(`newSession.greeting.lines.${subtitleKey}`, {
    returnObjects: true,
  }) as readonly string[]
  const subtitles =
    moment === 'first'
      ? [t('newSession.greeting.firstSubtitle')]
      : subtitleLines.length > 0
        ? subtitleLines
        : [t('newSession.greeting.firstSubtitle')]
  const index = useMemo(() => pickLine(key, subtitles.length), [key, subtitles.length])
  useEffect(() => lineShown(key, index), [key, index])
  const subtitle = subtitles[index] ?? subtitles[0] ?? ''

  const drawn = (
    <header className="kettu-start__hero">
      <h1 className="ui-as-start__title">{greeting}</h1>
      {subtitle && <p className="kettu-start__subtitle">{subtitle}</p>}
    </header>
  )
  if (!themed) return drawn
  return (
    <Themed
      of={themed}
      data={{ line: greeting, period, moment, ...(name ? { name } : {}) }}
      root={{ render: <h1 /> }}
      fallback={drawn}
    />
  )
}
