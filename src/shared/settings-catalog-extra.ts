// Extra settings catalog entries for voice input and New session fox mark appearance, kept in
// their own module so settings-catalog.ts stays under its file-size ceiling.

import { START_FOX_EFFECTS, START_FOX_STYLES } from './settings'
import { CUSTOMIZABLE_SHORTCUT_MAP } from './shortcuts'
import type { CatalogEntry } from './settings-catalog'

export const EXTRA_SETTINGS_CATALOG = {
  'general.voice-provider': {
    section: 'conversation',
    row: 'voice-provider',
    group: 'conversation.groups.composer',
    name: 'general.voiceProvider.name',
    description: 'general.voiceProvider.description',
    keywords: 'general.voiceProvider.keywords',
    part: 'desktop',
    access: 'change',
    kind: 'text',
    chars: 128,
    check: (value) => value === '' || value.trim().length > 0,
    get: (file) => file.general.voiceProviderId,
    patch: (value) => ({
      general: { voiceProviderId: typeof value === 'string' && value.trim() ? value.trim() : null },
    }),
  },
  'general.voice-model': {
    section: 'conversation',
    row: 'voice-model',
    group: 'conversation.groups.composer',
    name: 'general.voiceModel.name',
    description: 'general.voiceModel.description',
    keywords: 'general.voiceModel.keywords',
    part: 'desktop',
    access: 'change',
    kind: 'text',
    chars: 128,
    check: (value) => value.length <= 128,
    get: (file) => file.general.voiceModel,
    patch: (value) => ({
      general: {
        voiceModel: typeof value === 'string' && value.trim() ? value.trim() : 'whisper-1',
      },
    }),
  },
  'appearance.start-fox-style': {
    section: 'appearance',
    row: 'start-fox-style',
    group: 'appearance.groups.motion',
    name: 'appearance.startFoxStyle.name',
    description: 'appearance.startFoxStyle.description',
    keywords: 'appearance.startFoxStyle.keywords',
    part: 'desktop',
    access: 'change',
    kind: 'choice',
    options: START_FOX_STYLES.map((style) => ({
      value: style,
      label: { key: `appearance.startFoxStyle.${style}` },
    })),
    get: (file) => file.appearance.startFoxStyle,
    patch: (value) => ({
      appearance: { startFoxStyle: value as (typeof START_FOX_STYLES)[number] },
    }),
  },
  'appearance.start-fox-effect': {
    section: 'appearance',
    row: 'start-fox-effect',
    group: 'appearance.groups.motion',
    name: 'appearance.startFoxEffect.name',
    description: 'appearance.startFoxEffect.description',
    keywords: 'appearance.startFoxEffect.keywords',
    part: 'desktop',
    access: 'change',
    kind: 'choice',
    options: START_FOX_EFFECTS.map((effect) => ({
      value: effect,
      label: { key: `appearance.startFoxEffect.${effect}` },
    })),
    get: (file) => file.appearance.startFoxEffect,
    patch: (value) => ({
      appearance: { startFoxEffect: value as (typeof START_FOX_EFFECTS)[number] },
    }),
  },
  'shortcuts.voiceInput': {
    section: 'shortcuts',
    row: 'voiceInput',
    group: 'shortcuts.groups.composer',
    name: 'shortcuts.items.voiceInput.name',
    description: 'shortcuts.items.voiceInput.description',
    part: 'desktop',
    access: 'read',
    kind: 'text',
    get: (file) =>
      file.shortcuts.overrides.voiceInput ?? CUSTOMIZABLE_SHORTCUT_MAP.voiceInput.defaultKeys,
  },
} as const satisfies Record<string, CatalogEntry>
