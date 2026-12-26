// Personalized welcome heading for the New session screen: greets the signed-in Kettu account
// or falls back to this computer's display name (e.g. "Dreamer"), with a time-aware subtitle.

import { useEffect, useId, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Themed } from '@renderer/features/theme-components/themed'
import { useThemeComponent } from '@renderer/features/theme-components/hooks'
import { useCloudOff } from '@renderer/lib/cloud'
import { useClock } from '@renderer/lib/use-now'
import {
  DEFAULT_SETTINGS,
  type AppIcon,
  type StartFoxEffect,
  type StartFoxStyle,
} from '@shared/settings'
import { appIconUrl } from '@renderer/lib/app-icons'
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

/** Centered Kettu fox mark supporting monochrome relief, selected app icon, or auto per theme. */
function SculptedFoxMark({
  style,
  effect,
  appIcon,
}: {
  style: StartFoxStyle
  effect: StartFoxEffect
  appIcon: AppIcon
}) {
  const id = useId()
  const earGrad = `${id}-ear`
  const faceGrad = `${id}-face`
  const cheekGrad = `${id}-cheek`
  const sheenGrad = `${id}-sheen`
  const foxClip = `${id}-clip`
  const iconSrc = appIconUrl(appIcon)
  return (
    <span className="kettu-start__logo" data-style={style} data-effect={effect} aria-hidden="true">
      <span className="kettu-start__logo-aura" />
      <span className="kettu-start__logo-badge">
        <img src={iconSrc} alt="" className="kettu-start__logo-img" draggable={false} />
      </span>
      <svg viewBox="292 316 656 622" className="kettu-start__logo-svg" fill="none">
        <defs>
          <linearGradient
            id={earGrad}
            x1="620"
            y1="324"
            x2="620"
            y2="638"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.48" />
            <stop offset="65%" stopColor="currentColor" stopOpacity="0.23" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.10" />
          </linearGradient>
          <linearGradient
            id={faceGrad}
            x1="620"
            y1="488"
            x2="620"
            y2="928"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.24" />
            <stop offset="60%" stopColor="currentColor" stopOpacity="0.13" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient
            id={cheekGrad}
            x1="620"
            y1="616"
            x2="620"
            y2="930"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.36" />
            <stop offset="70%" stopColor="currentColor" stopOpacity="0.19" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.09" />
          </linearGradient>
          <linearGradient id={sheenGrad} x1="0%" y1="0%" x2="100%" y2="35%">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0" />
            <stop offset="46%" stopColor="currentColor" stopOpacity="0" />
            <stop offset="50%" stopColor="currentColor" stopOpacity="0.36" />
            <stop offset="54%" stopColor="currentColor" stopOpacity="0" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
          <clipPath id={foxClip}>
            <path d="M 328 324.5 C 353 323.5 493.8 388.3 559.5 494.5 C 526 560.5 425 635.5 350.5 638.5 C 311.5 583.8 292.6 489.2 300 408 C 307.2 358.1 316.5 325.1 328 324.5 Z" />
            <path d="M 912 324.5 C 887 323.5 746.2 388.3 680.5 494.5 C 714 560.5 815 635.5 889.5 638.5 C 928.5 583.8 947.4 489.2 940 408 C 932.8 358.1 923.5 325.1 912 324.5 Z" />
            <path d="M 362 633 C 417.3 543.8 521.9 488 620 488 C 718.1 488 822.7 543.8 878 633 C 882 651 861.6 709.9 847.6 719.9 C 786.5 754.8 730.1 804.6 687.6 847.9 C 657.2 879.4 630 928 620 928 C 610 928 582.8 879.4 552.4 847.9 C 509.9 804.6 453.5 754.8 392.4 719.9 C 378.4 709.9 358 651 362 633 Z" />
            <path d="M 360.5 624.5 C 413.1 605.5 475.4 636.9 512.5 675.5 C 589.4 755.3 595 844.1 620 922 L 624 925 L 626.9 928.8 C 622.9 929.5 623 929.5 620 929.5 C 590.6 929.5 568.5 890.1 539.5 860.5 C 497.5 817.6 443.1 769.4 383.5 735.5 C 359.9 722.1 339.5 712.3 323.5 700.5 C 306.7 688.1 309.8 670 319.5 657.5 C 330.1 643.8 345.8 629.8 360.5 624.5 Z" />
            <path d="M 879.5 624.5 C 826.9 605.5 764.6 636.9 727.5 675.5 C 650.6 755.3 645 844.1 620 922 L 616 925 L 613.1 928.8 C 617.1 929.5 617 929.5 620 929.5 C 649.4 929.5 671.5 890.1 700.5 860.5 C 742.5 817.6 796.9 769.4 856.5 735.5 C 880.1 722.1 900.5 712.3 916.5 700.5 C 933.3 688.1 930.2 670 920.5 657.5 C 909.9 643.8 894.2 629.8 879.5 624.5 Z" />
          </clipPath>
        </defs>
        <path
          d="M 328 324.5 C 353 323.5 493.8 388.3 559.5 494.5 C 526 560.5 425 635.5 350.5 638.5 C 311.5 583.8 292.6 489.2 300 408 C 307.2 358.1 316.5 325.1 328 324.5 Z"
          fill={`url(#${earGrad})`}
        />
        <path
          d="M 912 324.5 C 887 323.5 746.2 388.3 680.5 494.5 C 714 560.5 815 635.5 889.5 638.5 C 928.5 583.8 947.4 489.2 940 408 C 932.8 358.1 923.5 325.1 912 324.5 Z"
          fill={`url(#${earGrad})`}
        />
        <path
          d="M 362 633 C 417.3 543.8 521.9 488 620 488 C 718.1 488 822.7 543.8 878 633 C 882 651 861.6 709.9 847.6 719.9 C 786.5 754.8 730.1 804.6 687.6 847.9 C 657.2 879.4 630 928 620 928 C 610 928 582.8 879.4 552.4 847.9 C 509.9 804.6 453.5 754.8 392.4 719.9 C 378.4 709.9 358 651 362 633 Z"
          fill={`url(#${faceGrad})`}
        />
        <path
          d="M 360.5 624.5 C 413.1 605.5 475.4 636.9 512.5 675.5 C 589.4 755.3 595 844.1 620 922 L 624 925 L 626.9 928.8 C 622.9 929.5 623 929.5 620 929.5 C 590.6 929.5 568.5 890.1 539.5 860.5 C 497.5 817.6 443.1 769.4 383.5 735.5 C 359.9 722.1 339.5 712.3 323.5 700.5 C 306.7 688.1 309.8 670 319.5 657.5 C 330.1 643.8 345.8 629.8 360.5 624.5 Z"
          fill={`url(#${cheekGrad})`}
        />
        <path
          d="M 879.5 624.5 C 826.9 605.5 764.6 636.9 727.5 675.5 C 650.6 755.3 645 844.1 620 922 L 616 925 L 613.1 928.8 C 617.1 929.5 617 929.5 620 929.5 C 649.4 929.5 671.5 890.1 700.5 860.5 C 742.5 817.6 796.9 769.4 856.5 735.5 C 880.1 722.1 900.5 712.3 916.5 700.5 C 933.3 688.1 930.2 670 920.5 657.5 C 909.9 643.8 894.2 629.8 879.5 624.5 Z"
          fill={`url(#${cheekGrad})`}
        />
        <g clipPath={`url(#${foxClip})`}>
          <rect
            className="kettu-start__logo-sheen"
            x="-420"
            y="260"
            width="1500"
            height="720"
            fill={`url(#${sheenGrad})`}
          />
        </g>
      </svg>
    </span>
  )
}

export function WelcomeHeading() {
  const { t } = useTranslation('session')
  const themed = useThemeComponent('thread.empty')
  const foxStyle = useSettingsStore(
    (s) => s.settings.appearance.startFoxStyle ?? DEFAULT_SETTINGS.appearance.startFoxStyle,
  )
  const foxEffect = useSettingsStore(
    (s) => s.settings.appearance.startFoxEffect ?? DEFAULT_SETTINGS.appearance.startFoxEffect,
  )
  const appIcon = useSettingsStore(
    (s) => s.settings.appearance.appIcon ?? DEFAULT_SETTINGS.appearance.appIcon,
  )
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
      <SculptedFoxMark style={foxStyle} effect={foxEffect} appIcon={appIcon} />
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
