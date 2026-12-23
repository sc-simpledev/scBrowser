import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { urlsFromArgv } from './codeArgs'

let folder = ''
beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), 'scb-args-'))
  mkdirSync(join(folder, 'site'))
  writeFileSync(join(folder, 'site', 'page one.html'), '')
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

it('finds a page named from the folder the command was given in, which isn’t the running scTerra’s', () => {
  const page = pathToFileURL(join(folder, 'site', 'page one.html')).toString()
  expect(urlsFromArgv(['scterra', 'page one.html'], join(folder, 'site'), 1)).toEqual([page])
  expect(urlsFromArgv(['scterra', join('site', 'page one.html')], folder, 1)).toEqual([page])
  expect(urlsFromArgv(['scterra', join(folder, 'site', 'page one.html')], tmpdir(), 1)).toEqual([page])
  expect(urlsFromArgv(['scterra', 'page one.html'], folder, 1)).toEqual([])
  expect(urlsFromArgv(['electron', '.', '--flag', 'https://a.example/', 'notes.txt'], folder, 2)).toEqual(['https://a.example/'])
})
