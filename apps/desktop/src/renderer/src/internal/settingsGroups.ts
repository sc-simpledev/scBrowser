import { pageGroups } from './pageGroups'

/** The pages of Settings, in order. Kept apart so the sidebar doesn't load the whole page to list them. */
export const settingsGroups = pageGroups([
  { id: 'browsing', title: 'General' },
  { id: 'tabs', title: 'Tabs and bookmarks' },
  { id: 'search', title: 'Search' },
  { id: 'privacy', title: 'Privacy and security' },
  { id: 'sites', title: 'Site permissions' },
  { id: 'performance', title: 'Performance' },
  { id: 'ai', title: 'AI' },
  { id: 'extensions', title: 'Extensions and apps' },
  { id: 'data', title: 'Your data' },
  { id: 'keyboard', title: 'Keyboard shortcuts' },
  { id: 'about', title: 'About' }
])

export const SETTINGS_GROUPS = settingsGroups.list
export type SettingsGroupId = (typeof SETTINGS_GROUPS)[number]['id']

/** Settings' Appearance is sc://design since 1.3.0. Its old address still leads there. */
export const isOldAppearance = (hash: string) => /^#appearance(\/|$)/i.test(hash)
