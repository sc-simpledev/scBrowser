import { describe, expect, it } from 'vitest'
import { binaryPatch, canRetryDownload, codeHandoffTask, isPlan, linksMarkdown, markdownLink, MAX_PLAN_STEPS, planSteps, newestPictures, siteGroups, unifiedPatch, visionGuess } from '../index'

describe('a Cowork plan', () => {
  it('takes steps as a model sends them, plain or ticked, and drops what is unusable', () => {
    expect(planSteps(['Find the pages', { text: 'Read them', done: true }, { text: '   ' }, { done: true }, 7, null])).toEqual([
      { text: 'Find the pages', done: false },
      { text: 'Read them', done: true }
    ])
    expect(planSteps([{ text: 'Only "true" ticks a step', done: 'yes' }])).toEqual([{ text: 'Only "true" ticks a step', done: false }])
    expect(planSteps('one step')).toBeNull()
    expect(planSteps([])).toBeNull()
    expect(planSteps(Array.from({ length: 30 }, (_, i) => `Step ${i}`))).toHaveLength(MAX_PLAN_STEPS)
    expect(planSteps([`${'long '.repeat(80)}`])![0]!.text.length).toBe(200)
  })

  it('is saved with its chat only when it looks as written', () => {
    expect(isPlan([{ text: 'Done', done: true }])).toBe(true)
    expect(isPlan([])).toBe(false)
    expect(isPlan([{ text: 'x', done: 'no' }])).toBe(false)
    expect(isPlan([{ text: 'x'.repeat(201), done: false }])).toBe(false)
    expect(isPlan(Array.from({ length: MAX_PLAN_STEPS + 1 }, () => ({ text: 'x', done: false })))).toBe(false)
  })
})

describe('Continue in Terra Code', () => {
  it('hands over the goal, the latest ask, the plan and the last reply, without remember blocks', () => {
    const task = codeHandoffTask(
      [
        { role: 'user', content: 'PAGE: some page\nBuild me a scraper for prices' },
        { role: 'assistant', content: 'First I would…', plan: [{ text: 'Look at the page', done: true }] },
        { role: 'user', content: 'Now make it save a CSV' },
        { role: 'assistant', content: 'Here is the code.\n\n```scterra-remember\nLikes CSV.\n```', plan: [{ text: 'Look at the page', done: true }, { text: 'Write the CSV part', done: false }] }
      ],
      (content) => content.replace(/^PAGE: .*\n/, '')
    )
    expect(task).toBe(
      [
        'Carry on with this, which started in a chat.',
        'What I asked: Build me a scraper for prices',
        'Most recently: Now make it save a CSV',
        'The plan so far:\n- [x] Look at the page\n- [ ] Write the CSV part',
        "The assistant's last reply:\nHere is the code."
      ].join('\n\n')
    )
  })

  it('keeps a long chat short', () => {
    const task = codeHandoffTask([{ role: 'user', content: 'a'.repeat(5000) }, { role: 'assistant', content: 'b'.repeat(9000) }])
    expect(task.length).toBeLessThan(4700)
    expect(task).toContain('…')
    expect(task).not.toContain('Most recently')
  })
})

describe('a session’s changes as a patch', () => {
  it('writes hunks as git diff does, joining changes that are close', () => {
    const before = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19', '20'].join('\n') + '\n'
    const after = before.replace('2\n', 'two\n').replace('5\n', 'five\n').replace('18\n', '')
    expect(unifiedPatch('src/n.txt', before, after)).toBe(
      [
        'diff --git a/src/n.txt b/src/n.txt',
        '--- a/src/n.txt',
        '+++ b/src/n.txt',
        '@@ -1,8 +1,8 @@',
        ' 1',
        '-2',
        '+two',
        ' 3',
        ' 4',
        '-5',
        '+five',
        ' 6',
        ' 7',
        ' 8',
        '@@ -15,6 +15,5 @@',
        ' 15',
        ' 16',
        ' 17',
        '-18',
        ' 19',
        ' 20',
        ''
      ].join('\n')
    )
    expect(unifiedPatch('same.txt', 'a\n', 'a\n')).toBe('')
  })

  it('marks made and deleted files, and a missing last newline', () => {
    expect(unifiedPatch('new.txt', null, 'hello\n')).toBe('diff --git a/new.txt b/new.txt\nnew file mode 100644\n--- /dev/null\n+++ b/new.txt\n@@ -0,0 +1,1 @@\n+hello\n')
    expect(unifiedPatch('old.txt', 'bye', null)).toBe('diff --git a/old.txt b/old.txt\ndeleted file mode 100644\n--- a/old.txt\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-bye\n\\ No newline at end of file\n')
    expect(unifiedPatch('eol.txt', 'a', 'a\n')).toBe('diff --git a/eol.txt b/eol.txt\n--- a/eol.txt\n+++ b/eol.txt\n@@ -1,1 +1,1 @@\n-a\n\\ No newline at end of file\n+a\n')
    expect(unifiedPatch('empty.txt', null, '')).toBe('diff --git a/empty.txt b/empty.txt\nnew file mode 100644\n--- /dev/null\n+++ b/empty.txt\n')
    expect(binaryPatch('logo.png')).toBe('diff --git a/logo.png b/logo.png\nBinary files a/logo.png and b/logo.png differ\n')
  })
})

describe('Group by site', () => {
  const tab = (id: number, url: string, more: { pinned?: boolean; group?: string } = {}) => ({ id, url, pinned: more.pinned ?? false, group: more.group ?? null })

  it('groups each site with three or more loose tabs, most tabs first, leaving the person’s own groups and pins alone', () => {
    const tabs = [
      tab(1, 'https://www.github.com/a'),
      tab(2, 'https://news.example/1'),
      tab(3, 'https://github.com/b'),
      tab(4, 'https://news.example/2'),
      tab(5, 'https://github.com/c'),
      tab(6, 'https://news.example/3'),
      tab(7, 'https://github.com/d'),
      tab(8, 'https://github.com/e', { pinned: true }),
      tab(9, 'https://news.example/4', { group: 'Reading' }),
      tab(10, 'https://docs.example/1'),
      tab(11, 'sc://settings'),
      tab(12, 'https://docs.example/2')
    ]
    expect(siteGroups(tabs)).toEqual([
      { name: 'github.com', ids: [1, 3, 5, 7] },
      { name: 'news.example', ids: [2, 4, 6] }
    ])
    expect(siteGroups(tabs, 2).map((group) => group.name)).toEqual(['github.com', 'news.example', 'docs.example'])
    expect(siteGroups([])).toEqual([])
  })
})

describe('a page as a Markdown link', () => {
  it('escapes what would break the link, and falls back to the address for a page with no title', () => {
    expect(markdownLink('Alpha page', 'https://example.com/a')).toBe('[Alpha page](https://example.com/a)')
    expect(markdownLink('  [Draft]  notes\n', 'https://example.com/a b(1)')).toBe('[\\[Draft\\] notes](https://example.com/a%20b%281%29)')
    expect(markdownLink('', 'https://example.com/')).toBe('[https://example.com/](https://example.com/)')
    // Several tabs are still a list of the same links.
    expect(linksMarkdown([{ title: 'A', url: 'https://a.example/' }, { title: 'B', url: 'https://b.example/' }])).toBe('- [A](https://a.example/)\n- [B](https://b.example/)')
  })
})

describe('Try again on a download', () => {
  it('is offered for stopped downloads from the web only', () => {
    expect(canRetryDownload({ state: 'interrupted', url: 'https://example.com/a.zip' })).toBe(true)
    expect(canRetryDownload({ state: 'cancelled', url: 'http://example.com/a.zip' })).toBe(true)
    expect(canRetryDownload({ state: 'completed', url: 'https://example.com/a.zip' })).toBe(false)
    expect(canRetryDownload({ state: 'progressing', url: 'https://example.com/a.zip' })).toBe(false)
    expect(canRetryDownload({ state: 'interrupted', url: 'blob:https://example.com/1' })).toBe(false)
    expect(canRetryDownload({ state: 'interrupted', url: 'data:text/plain,hi' })).toBe(false)
  })
})

describe('photos in the assistant', () => {
  it('guesses which models take pictures from their names', () => {
    for (const model of ['claude-opus-5-5', 'claude-3-5-sonnet-latest', 'gpt-4o-mini', 'gpt-5', 'openai/gpt-4.1', 'gemini-2.5-flash', 'llava:13b', 'qwen2.5-vl-7b', 'llama3.2-vision', 'gemma3:4b', 'o3']) expect(visionGuess(model), model).toBe(true)
    for (const model of ['gpt-3.5-turbo', 'o3-mini', 'deepseek-chat', 'deepseek-reasoner', 'claude-2.1', 'codestral-latest', 'llama3.1:8b', 'qwen2.5-coder:7b', 'mixtral-8x7b']) expect(visionGuess(model), model).toBe(false)
    for (const model of ['mock-model', 'my-own-model', 'qwen3:8b']) expect(visionGuess(model), model).toBeNull()
    expect(visionGuess(null)).toBeNull()
  })

  it('keeps only the newest photos that fit, newest message first', () => {
    const photo = (n: number) => `data:image/png;base64,${n}`
    const messages = [
      { role: 'user' as const, content: 'a', images: [photo(1), photo(2), photo(3)] },
      { role: 'assistant' as const, content: 'b' },
      { role: 'user' as const, content: 'c', images: [photo(4), photo(5)] },
      { role: 'user' as const, content: 'd', images: [photo(6), photo(7)] }
    ]
    const kept = newestPictures(messages, 5)
    expect(kept.map((message) => message.images ?? [])).toEqual([[photo(3)], [], [photo(4), photo(5)], [photo(6), photo(7)]])
    expect('images' in kept[1]!).toBe(false)
    expect('images' in newestPictures(messages, 4)[0]!).toBe(false)
    // The messages given aren't changed.
    expect(messages[0]!.images).toHaveLength(3)
  })
})

describe('What’s New for 1.1.2', () => {
  it('follows 1.1.3, with apps and their warning, thinking, photos and plain tabs', async () => {
    const { WHATS_NEW } = await import('../updates')
    const at = WHATS_NEW.findIndex((notes) => notes.version === '1.1.2')
    expect(WHATS_NEW[at - 1]!.version).toBe('1.1.3')
    const all = WHATS_NEW[at]!.items.join(' ')
    for (const said of ['open an app on your computer', 'Ctrl+Alt+Shift+S', 'try to get around limits', 'how hard the assistant thinks', 'Attach photos', 'ordinary tab again']) expect(all).toContain(said)
    expect(WHATS_NEW[at + 1]!.version).toBe('1.1.1')
  })
})
