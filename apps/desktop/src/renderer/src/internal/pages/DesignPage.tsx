import { designGroups } from '../designGroups'
import { SettingsShell } from '../SettingsShell'
import { DESIGN_PAGES } from './DesignSections'

/** How scTerra looks, all of it in one place (sc:design, or sc:appearance). Built as Settings is, and Settings' search finds what's here. */
export const DesignPage = () => <SettingsShell groups={designGroups} pages={DESIGN_PAGES} search="Search Design" picker="Part of Design" />
