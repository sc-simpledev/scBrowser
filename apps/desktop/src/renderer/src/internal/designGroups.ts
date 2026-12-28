import { pageGroups } from './pageGroups'

/** The parts of sc://design, in order: all of scTerra, then the window, then its own pages, then websites. */
export const designGroups = pageGroups([
  { id: 'looks', title: 'Looks' },
  { id: 'colour', title: 'Colour' },
  { id: 'text', title: 'Font' },
  { id: 'buttons', title: 'Shapes' },
  { id: 'icons', title: 'Icons' },
  { id: 'layout', title: 'Layout' },
  { id: 'pages', title: 'Panels and pages' },
  { id: 'newtab', title: 'New tab' },
  { id: 'assistant', title: 'Assistant' },
  { id: 'briefs', title: 'Briefs' },
  { id: 'websites', title: 'Websites' }
])

export type DesignGroupId = (typeof designGroups.list)[number]['id']

/** Before a part's id where Design's settings come up in a search of Settings, which has parts of the same name. */
export const DESIGN_PREFIX = 'design/'
