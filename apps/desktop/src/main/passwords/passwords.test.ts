import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generatePassword, originOf, parsePasswordCsv, passwordCsv, passwordStrength } from '@scbrowser/shared'
import { PasswordVault } from './passwords'
import { migrate } from '../storage/database'
import { KeyValueRepo } from '../storage/kv'

const MASTER = 'correct horse battery'

function setup() {
  const db = new DatabaseSync(':memory:')
  migrate(db)
  const kv = new KeyValueRepo(db)
  const make = () => new PasswordVault({ kv, available: true, lockMinutes: () => 0, onChange: () => undefined })
  return { kv, make, vault: make() }
}

/** Stands in for the system keychain. */
const keychain = {
  encrypt: async (value: string) => `sealed:${Buffer.from(value).toString('base64')}`,
  decrypt: async (value: string) => Buffer.from(value.replace(/^sealed:/, ''), 'base64').toString()
}

it('keeps a login’s note when its password changes on the site or in an import, and only an edit empties it', async () => {
  const { vault } = setup()
  await vault.create(MASTER)
  const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'old', note: 'Recovery codes: 1234' })
  const note = () => vault.list().find((login) => login.id === id)!.note
  // As Update in the box a sign-in with a new password brings up.
  expect(vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'new', note: '' })).toBe(id)
  expect([vault.reveal(id), note()]).toEqual(['new', 'Recovery codes: 1234'])
  expect(vault.importCsv('url,username,password\nhttps://example.com,sam,newer\n')).toBe(1)
  expect([vault.reveal(id), note()]).toEqual(['newer', 'Recovery codes: 1234'])
  vault.saveEntry({ id, url: 'https://example.com', username: 'sam', password: 'newer', note: '' })
  expect(note()).toBe('')
}, 60_000)

it('takes the first address of a Bitwarden login that has several', () => {
  expect(parsePasswordCsv('login_uri,login_username,login_password\n"https://example.com,https://app.example.com/in",sam,secret\n').map((entry) => originOf(entry.url))).toEqual(['https://example.com'])
})

it('keeps what other password managers call by other names', () => {
  // LastPass: the notes are "extra". Proton Pass: an address signed in with is its own column. Dashlane: "otpSecret".
  expect(parsePasswordCsv('url,username,password,totp,extra,name,grouping,fav\nhttps://bank.example,sam,secret,,"PIN 1234\nSort code",Bank,,0\n')).toEqual([{ url: 'https://bank.example', username: 'sam', password: 'secret', note: 'PIN 1234\nSort code' }])
  expect(parsePasswordCsv('type,name,url,email,username,password,note,totp\nlogin,Shop,https://shop.example,sam@example.com,,secret,,\n')[0]?.username).toBe('sam@example.com')
  expect(parsePasswordCsv('username,title,password,note,url,category,otpSecret\nsam,X,secret,,https://x.example,,JBSWY3DPEHPK3PXP\n')[0]?.totp).toBe('JBSWY3DPEHPK3PXP')
  // KeePass keeps an address as it was typed.
  expect(parsePasswordCsv('Group,Title,Username,Password,URL,Notes\nRoot,Router,admin,secret,router.home:8080/login,\nRoot,Old,home,secret,not an address,\n').map((entry) => originOf(entry.url))).toEqual(['https://router.home:8080'])
})

it('brings in a note on a second import, once the file has one', async () => {
  const { vault } = setup()
  await vault.create(MASTER)
  expect(vault.importCsv('url,username,password\nhttps://bank.example,sam,secret\n')).toBe(1)
  expect(vault.importCsv('url,username,password,note\nhttps://bank.example,sam,secret,PIN 1234\n')).toBe(1)
  expect(vault.exportCsv()).toContain('PIN 1234')
  expect(vault.importCsv('url,username,password\nhttps://bank.example,sam,secret\n')).toBe(0)
}, 60_000)

describe('PasswordVault without a master password', () => {
  it('opens by itself, stays open, and can gain and lose a master password', async () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    const kv = new KeyValueRepo(db)
    const make = () => new PasswordVault({ kv, available: true, device: keychain, lockMinutes: () => 1, onChange: () => undefined })
    const vault = make()
    await vault.create('')
    expect(vault.state()).toMatchObject({ exists: true, unlocked: true, master: false })
    const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'hunter2-secret', note: '' })
    expect(String(kv.get('passwords:vault'))).not.toContain('hunter2')
    vault.lock()
    expect(vault.reveal(id)).toBe('hunter2-secret')

    const reopened = make()
    await reopened.ready
    expect(reopened.state()).toMatchObject({ unlocked: true, master: false })
    expect(reopened.reveal(id)).toBe('hunter2-secret')

    await reopened.setMaster(MASTER)
    expect(reopened.state().master).toBe(true)
    const locked = make()
    await locked.ready
    expect(locked.state().unlocked).toBe(false)
    expect(await locked.unlock(MASTER)).toBe(true)
    expect(await locked.removeMaster('not the password')).toBe(false)
    expect(await locked.removeMaster(MASTER)).toBe(true)
    const again = make()
    await again.ready
    expect(again.state()).toMatchObject({ unlocked: true, master: false })
    expect(again.reveal(id)).toBe('hunter2-secret')
  }, 60_000)

  it('keeps the master password working when the keychain refuses to take over', async () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    const kv = new KeyValueRepo(db)
    const broken = { ...keychain, encrypt: async () => Promise.reject(new Error("This system can't store this securely yet.")) }
    const make = () => new PasswordVault({ kv, available: true, device: broken, lockMinutes: () => 0, onChange: () => undefined })
    const vault = make()
    await vault.create(MASTER)
    await expect(vault.removeMaster(MASTER)).rejects.toThrow()
    // Still open, and what's saved now must still open with the master password.
    const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'hunter2-secret', note: '' })
    const reopened = make()
    expect(await reopened.unlock(MASTER)).toBe(true)
    expect(reopened.reveal(id)).toBe('hunter2-secret')
  }, 60_000)

  it('keeps a login saved, and a reset, while the keychain opens it again (debug pass)', async () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    const vault = new PasswordVault({ kv: new KeyValueRepo(db), available: true, device: keychain, lockMinutes: () => 0, onChange: () => undefined })
    await vault.create('')
    const again = vault.unlock('')
    const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'saved meanwhile', note: '' })
    expect(await again).toBe(true)
    expect(vault.reveal(id)).toBe('saved meanwhile')

    const opening = vault.unlock('')
    vault.reset()
    expect(await opening).toBe(false)
    expect(vault.state()).toMatchObject({ exists: false, unlocked: false })
  })

  it('marks weak and reused passwords', async () => {
    const db = new DatabaseSync(':memory:')
    migrate(db)
    const vault = new PasswordVault({ kv: new KeyValueRepo(db), available: true, device: keychain, lockMinutes: () => 0, onChange: () => undefined })
    await vault.create('')
    vault.saveEntry({ url: 'https://a.example', username: 'a', password: 'password', note: '' })
    vault.saveEntry({ url: 'https://b.example', username: 'b', password: 'password', note: '' })
    vault.saveEntry({ url: 'https://c.example', username: 'c', password: 'T7#kq9!vLm2@xPz4', note: '' })
    const list = vault.list()
    expect(list.map(({ weak, reused }) => [weak, reused])).toEqual([[true, true], [true, true], [false, false]])
  })

  it('counts a common password with digits or symbols around it as very weak', () => {
    for (const password of ['password1', 'Password123!', '123qwerty', 'letmein2024']) expect(passwordStrength(password), password).toBe(0)
    // A long passphrase that only contains a common word is still judged on its length.
    expect(passwordStrength('my password is long and plain')).toBeGreaterThan(1)
  })
})

describe('PasswordVault', () => {
  it('keeps nothing readable on disk, and only opens with the right password', async () => {
    const { kv, vault, make } = setup()
    await vault.create(MASTER)
    const id = vault.saveEntry({ url: 'https://example.com/login', username: 'sam', password: 'hunter2-secret', note: '' })
    const stored = String(kv.get('passwords:vault'))
    expect(stored).not.toContain('hunter2')
    expect(stored).not.toContain('example.com')
    expect(stored).not.toContain('sam')

    const reopened = make()
    expect(reopened.state()).toMatchObject({ exists: true, unlocked: false })
    expect(() => reopened.list()).toThrow()
    expect(await reopened.unlock('wrong password here')).toBe(false)
    expect(await reopened.unlock(MASTER)).toBe(true)
    expect(reopened.reveal(id)).toBe('hunter2-secret')
    expect(JSON.stringify(reopened.list())).not.toContain('hunter2')
    reopened.lock()
    expect(() => reopened.reveal(id)).toThrow()
  }, 30_000)

  it('matches the exact site only', async () => {
    const { vault } = setup()
    await vault.create(MASTER)
    vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'p', note: '' })
    expect(vault.matches('https://example.com')).toHaveLength(1)
    for (const other of ['http://example.com', 'https://a.example.com', 'https://example.com.evil.test', 'https://example.com:8443']) {
      expect(vault.matches(other)).toHaveLength(0)
    }
  }, 30_000)

  it('offers saving only when something is new or changed, and respects never', async () => {
    const { vault } = setup()
    await vault.create(MASTER)
    const site = 'https://example.com'
    expect(vault.offerFor(site, 'sam', 'one')).toBe('new')
    vault.saveEntry({ url: site, username: 'sam', password: 'one', note: '' })
    expect(vault.offerFor(site, 'sam', 'one')).toBeNull()
    expect(vault.offerFor(site, 'sam', 'two')).toBe('update')
    vault.neverFor(site)
    expect(vault.offerFor(site, 'other', 'x')).toBeNull()
  }, 30_000)

  it('changes the master password, and can be reset when it is forgotten', async () => {
    const { vault, make } = setup()
    await vault.create(MASTER)
    const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'keep', note: '' })
    expect(await vault.changeMaster('not the password', 'another long password')).toBe(false)
    expect(await vault.changeMaster(MASTER, 'another long password')).toBe(true)
    const reopened = make()
    expect(await reopened.unlock('another long password')).toBe(true)
    expect(reopened.reveal(id)).toBe('keep')
    reopened.reset()
    expect(reopened.state()).toMatchObject({ exists: false, unlocked: false })
  }, 60_000)

  it('keeps a login saved while the master password is being changed', async () => {
    const { vault, make } = setup()
    await vault.create(MASTER)
    // Working out both keys takes a second or two, and a page's save offer can be taken meanwhile.
    const changing = vault.changeMaster(MASTER, 'another long password')
    const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'saved meanwhile', note: '' })
    expect(await changing).toBe(true)
    expect(vault.reveal(id)).toBe('saved meanwhile')
    const reopened = make()
    expect(await reopened.unlock('another long password')).toBe(true)
    expect(reopened.reveal(id)).toBe('saved meanwhile')
  }, 60_000)

  it('keeps a login saved while a second unlock works out its key (debug pass)', async () => {
    const { vault } = setup()
    await vault.create(MASTER)
    // Another window's unlock reads the vault first; a page's save offer is taken before its key is ready.
    const again = vault.unlock(MASTER)
    const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'saved meanwhile', note: '' })
    expect(await again).toBe(true)
    expect(vault.reveal(id)).toBe('saved meanwhile')
  }, 60_000)

  it('doesn’t bring back a vault that was reset, or made again, while it was unlocking (debug pass)', async () => {
    const { vault, make } = setup()
    await vault.create(MASTER)
    vault.lock()
    const unlocking = vault.unlock(MASTER)
    vault.reset()
    expect(await unlocking).toBe(false)
    expect(vault.state()).toMatchObject({ exists: false, unlocked: false })

    await vault.create(MASTER)
    vault.lock()
    const old = vault.unlock(MASTER)
    vault.reset()
    await vault.create('another long password')
    const id = vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'new vault', note: '' })
    expect(await old).toBe(false)
    vault.saveEntry({ url: 'https://other.example', username: 'sam', password: 'later', note: '' })
    const reopened = make()
    expect(await reopened.unlock('another long password')).toBe(true)
    expect(reopened.reveal(id)).toBe('new vault')
  }, 60_000)

  it('refuses a short master password', async () => {
    await expect(setup().vault.create('short')).rejects.toThrow('at least')
  })
})

describe('password helpers', () => {
  it('finds the origin, and refuses anything that is not a website', () => {
    expect(originOf('https://example.com/a?b=1')).toBe('https://example.com')
    expect(originOf('example.com')).toBe('https://example.com')
    expect(originOf('http://localhost:3000/x')).toBe('http://localhost:3000')
    // A login typed for a router or a site being built, which the page's own address then matches.
    expect(originOf('localhost:3000')).toBe('http://localhost:3000')
    expect(originOf('192.168.1.1')).toBe('http://192.168.1.1')
    expect(originOf('nas.home:5001')).toBe('https://nas.home:5001')
    expect(originOf('javascript:alert(1)')).toBeNull()
    expect(originOf('file:///etc/passwd')).toBeNull()
  })

  it('reads browser exports, with awkward cells, and writes them back', () => {
    const chrome = 'name,url,username,password,note\r\nEx,https://example.com/,"a,b","p""q",hi\r\nBad,not a url at all,x,y,\r\nNone,https://n.example,x,,\r\n'
    expect(parsePasswordCsv(chrome)).toEqual([{ url: 'https://example.com/', username: 'a,b', password: 'p"q', note: 'hi' }])
    const firefox = '"url","username","password","httpRealm"\n"https://f.example","u","p",""\n'
    expect(parsePasswordCsv(firefox)).toEqual([{ url: 'https://f.example', username: 'u', password: 'p', note: '' }])
    expect(parsePasswordCsv(passwordCsv([{ url: 'https://example.com', username: 'a,b', password: 'p"q\nr', note: '' }]))[0]?.password).toBe('p"q\nr')
    expect(parsePasswordCsv('nothing,useful\n1,2\n')).toEqual([])
  })

  it('generates the requested length, differently each time', () => {
    const random = (values: Uint32Array) => void crypto.getRandomValues(values)
    expect(generatePassword(random)).toHaveLength(20)
    for (let i = 0; i < 300; i++) for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/]) expect(generatePassword(random, 12)).toMatch(kind)
    expect(generatePassword(random, 40, { digits: false, symbols: false })).toMatch(/^[a-zA-Z]{40}$/)
    expect(generatePassword(random)).not.toBe(generatePassword(random))
  })
})

describe('addresses and details', () => {
  const home = { label: 'Home', fullName: 'Sam Lee', email: 'sam@example.com', phone: '', organization: '', address1: '1 Secret Street', address2: '', city: '', region: '', postalCode: '', country: '' }

  it('stay sealed, come back after unlocking, and can be removed', async () => {
    const { kv, vault, make } = setup()
    await vault.create(MASTER)
    const id = vault.saveIdentity(home)
    expect(String(kv.get('passwords:vault'))).not.toContain('Secret Street')
    vault.lock()
    expect(() => vault.identities()).toThrow()
    const again = make()
    await again.unlock(MASTER)
    expect(again.identity(id).address1).toBe('1 Secret Street')
    again.removeIdentity(id)
    expect(again.identities()).toEqual([])
  })

  it('replaces one when saved again, and refuses an empty one', async () => {
    const { vault } = setup()
    await vault.create(MASTER)
    const id = vault.saveIdentity(home)
    vault.saveIdentity({ ...home, id, city: 'Perth' })
    expect(vault.identities()).toHaveLength(1)
    expect(vault.identity(id).city).toBe('Perth')
    expect(() => vault.saveIdentity({ ...home, label: ' ', fullName: '', email: '', address1: '' })).toThrow()
  })

  it('opens a vault made before details existed', async () => {
    const { vault } = setup()
    await vault.create(MASTER)
    expect(vault.identities()).toEqual([])
  })
})

describe('PasswordVault locking itself', () => {
  afterEach(() => vi.useRealTimers())

  it('locks after the minutes set even while pages keep asking which logins they have', async () => {
    vi.useFakeTimers()
    const db = new DatabaseSync(':memory:')
    migrate(db)
    const vault = new PasswordVault({ kv: new KeyValueRepo(db), available: true, lockMinutes: () => 1, onChange: () => undefined })
    await vault.create(MASTER)
    vault.saveEntry({ url: 'https://example.com', username: 'sam', password: 'hunter2-secret', note: '' })
    vi.advanceTimersByTime(50_000)
    // Pages loading and focusing fields look for logins, which isn't the person using the vault.
    expect(vault.matches('https://example.com')).toHaveLength(1)
    vi.advanceTimersByTime(15_000)
    expect(vault.unlocked).toBe(false)
  }, 30_000)
})
