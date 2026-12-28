// Validation helpers for the sidebar, toolbar, tray widget and plugin slot layout settings.

import { isPluginSlotChoices } from '@shared/plugin-slot-key'
import { isSidebarOrder, isSidebarPageList } from '@shared/sidebar-pages'
import {
  isToolbarHiddenList,
  isToolbarItemList,
  SIDEBAR_PAGES,
  TOOLBAR_HIDEABLE_ITEMS,
  TOOLBAR_ITEMS,
} from '@shared/settings'
import { isTrayWidgetList } from '@shared/tray-widgets'

type Check = (value: unknown, path: string) => string | null

const PAGES_LIST = SIDEBAR_PAGES.map((page) => JSON.stringify(page)).join(', ')

/** Pages of the sidebar, each at most once. */
export const isSidebarPages: Check = (value, path) =>
  isSidebarPageList(value)
    ? null
    : `"${path}" must list pages of ${PAGES_LIST} or of plugins, each at most once`

/** The sidebar's order: every page of Kettu's once, and plugins' anywhere between them. */
export const isOrder: Check = (value, path) =>
  isSidebarOrder(value) ? null : `"${path}" must list each of ${PAGES_LIST} once`

/** By entry of a plugin, whether the user has it shown. */
export const isPluginSlots: Check = (value, path) =>
  isPluginSlotChoices(value)
    ? null
    : `"${path}" must say true or false for entries of plugins, by name`

/** Menu bar panel widgets: valid { kind, size } items, each kind at most once. */
export const isTrayWidgets: Check = (value, path) =>
  isTrayWidgetList(value)
    ? null
    : `"${path}" must list valid tray widgets as { kind, size }, each kind at most once`

export const TOOLBAR_LIST = TOOLBAR_ITEMS.map((item) => JSON.stringify(item)).join(', ')
const TOOLBAR_HIDEABLE_LIST = TOOLBAR_HIDEABLE_ITEMS.map((item) => JSON.stringify(item)).join(', ')

export const isToolbarItems: Check = (value, path) =>
  isToolbarItemList(value)
    ? null
    : `"${path}" must list items of ${TOOLBAR_LIST} or of plugins, each at most once`

export const isToolbarHidden: Check = (value, path) =>
  isToolbarHiddenList(value)
    ? null
    : `"${path}" must list items of ${TOOLBAR_HIDEABLE_LIST} or of plugins, each at most once`

export const TOOLBAR_APPEARANCE_KEYS = new Set(['toolbarLeft', 'toolbarRight', 'toolbarHidden'])
