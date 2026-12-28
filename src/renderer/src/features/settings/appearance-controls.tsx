// The controls of Appearance: color mode, motion, window and sidebar.

import { useTranslation } from 'react-i18next'
import {
  DEFAULT_SETTINGS,
  shownReduceMotion,
  START_FOX_EFFECTS,
  START_FOX_STYLES,
  type SettingsFile,
} from '@shared/settings'
import { ControlError, Segmented, SettingSelect, SettingSwitch } from './controls'
import { useApply } from './use-apply'
import { useSettings } from './use-settings'

export type ColorMode = SettingsFile['appearance']['theme']

const COLOR_MODES: readonly ColorMode[] = ['system', 'light', 'dark']

/** The color mode selector in Settings > Appearance. */
export function ColorMode() {
  const { t } = useTranslation('settings')
  const value = useSettings().appearance.theme
  const [apply, error] = useApply()
  return (
    <span className="k-end">
      <ControlError error={error} />
      <Segmented
        label={t('appearance.colorMode.name')}
        value={value}
        options={COLOR_MODES.map((mode) => ({
          value: mode,
          label: t(`appearance.colorMode.${mode}`),
        }))}
        onChange={(v) => apply({ appearance: { theme: v } })}
      />
    </span>
  )
}

export function PowerSaving({ label }: { label: string }) {
  const checked = useSettings().appearance.powerSaving
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { powerSaving: v } })}
      />
    </>
  )
}

export function ReduceMotion() {
  const { t } = useTranslation('settings')
  const { appearance } = useSettings()
  const value = shownReduceMotion(appearance)
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <Segmented
        label={t('appearance.reduceMotion.name')}
        value={value}
        options={[
          { value: 'system', label: t('appearance.reduceMotion.system') },
          { value: 'always', label: t('appearance.reduceMotion.always') },
        ]}
        // Power saving decides it then; the user's own choice is back once that is off.
        disabled={appearance.powerSaving}
        onChange={(v) => apply({ appearance: { reduceMotion: v } })}
      />
    </>
  )
}

export function BackgroundMotion({ label }: { label: string }) {
  const { appearance } = useSettings()
  // Nothing moves then, in front or not.
  const still = shownReduceMotion(appearance) === 'always'
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={appearance.backgroundMotion && !appearance.powerSaving}
        disabled={still}
        onChange={(v) => apply({ appearance: { backgroundMotion: v } })}
      />
    </>
  )
}

export function StartFoxStyleControl() {
  const { t } = useTranslation('settings')
  const value = useSettings().appearance.startFoxStyle ?? DEFAULT_SETTINGS.appearance.startFoxStyle
  const [apply, error] = useApply()
  return (
    <span className="k-end">
      <ControlError error={error} />
      <SettingSelect
        label={t('appearance.startFoxStyle.name')}
        value={value}
        options={START_FOX_STYLES.map((style) => ({
          value: style,
          label: t(`appearance.startFoxStyle.${style}`),
        }))}
        onChange={(v) => apply({ appearance: { startFoxStyle: v } })}
      />
    </span>
  )
}

export function StartFoxEffectControl() {
  const { t } = useTranslation('settings')
  const { appearance } = useSettings()
  const still = shownReduceMotion(appearance) === 'always'
  const value = appearance.startFoxEffect ?? DEFAULT_SETTINGS.appearance.startFoxEffect
  const [apply, error] = useApply()
  return (
    <span className="k-end">
      <ControlError error={error} />
      <SettingSelect
        label={t('appearance.startFoxEffect.name')}
        value={still ? 'static' : value}
        disabled={still}
        options={START_FOX_EFFECTS.map((effect) => ({
          value: effect,
          label: t(`appearance.startFoxEffect.${effect}`),
        }))}
        onChange={(v) => apply({ appearance: { startFoxEffect: v } })}
      />
    </span>
  )
}

export function NewSessionGlow({ label }: { label: string }) {
  const checked = useSettings().appearance.newSessionGlow
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { newSessionGlow: v } })}
      />
    </>
  )
}

export function TrustInKettuLook({ label }: { label: string }) {
  const checked = useSettings().appearance.trustInKettuLook
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { trustInKettuLook: v } })}
      />
    </>
  )
}

export function AlwaysOnTop({ label }: { label: string }) {
  const checked = useSettings().appearance.alwaysOnTop
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { alwaysOnTop: v } })}
      />
    </>
  )
}

export function SidebarHover({ label }: { label: string }) {
  const checked = useSettings().appearance.sidebarHover
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { sidebarHover: v } })}
      />
    </>
  )
}

export function SidebarAutoFollow({ label }: { label: string }) {
  const checked = useSettings().appearance.sidebarAutoFollow
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { sidebarAutoFollow: v } })}
      />
    </>
  )
}

export function SidebarActivityTime({ label }: { label: string }) {
  const checked = useSettings().appearance.sidebarActivityTime
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { sidebarActivityTime: v } })}
      />
    </>
  )
}

export function CloseSidePanelWithLastTab({ label }: { label: string }) {
  const checked = useSettings().appearance.closeSidePanelWithLastTab
  const [apply, error] = useApply()
  return (
    <>
      <ControlError error={error} />
      <SettingSwitch
        label={label}
        checked={checked}
        onChange={(v) => apply({ appearance: { closeSidePanelWithLastTab: v } })}
      />
    </>
  )
}
