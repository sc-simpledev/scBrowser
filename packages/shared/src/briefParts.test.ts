import { expect, it } from 'vitest'
import { briefParts } from './briefs'

it('parts a brief at its headings, and at nothing that only looks like one', () => {
  expect(briefParts('Lead.\n\n## One\n\nWords.\n\n### Smaller\n\nMore.\n\n# Two\n\nEnd.')).toEqual(['Lead.', '## One\n\nWords.\n\n### Smaller\n\nMore.', '# Two\n\nEnd.'])
  expect(briefParts('## One\n\n```sh\n# not a heading\n```\n\nAfter.\n\n## Two')).toEqual(['## One\n\n```sh\n# not a heading\n```\n\nAfter.', '## Two'])
  expect(briefParts('#hashtag and no headings')).toEqual(['#hashtag and no headings'])
  expect(briefParts('')).toEqual([''])
})
