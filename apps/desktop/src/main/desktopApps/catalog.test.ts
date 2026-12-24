import { describe, expect, it } from 'vitest'
import { execArgv, execProgram, findApp, isStartAppId, openStartApp, parseDesktopEntry } from './catalog'
import { macKey, windowsKeys } from './drivers'
import { comboKeysyms } from './x11Desktop'

describe('installed apps', () => {
  it('reads the program a desktop entry really runs', () => {
    expect(execProgram('libreoffice --writer %U')).toBe('libreoffice')
    expect(execProgram('env GTK_THEME=Adwaita BAMF_DESKTOP_FILE_HINT=x /usr/bin/gedit %F')).toBe('/usr/bin/gedit')
    expect(execProgram('/usr/bin/flatpak run --branch=stable --arch=x86_64 --command=gnome-calculator org.gnome.Calculator')).toBe('org.gnome.Calculator')
    expect(execProgram('sh -c "konsole -e top"')).toBe('sh')
    expect(execProgram('"/opt/My App/app" --flag')).toBe('/opt/My App/app')
  })

  it('takes apps, and counts one that runs in a terminal as a terminal', () => {
    const entry = parseDesktopEntry('/x/htop.desktop', '[Desktop Entry]\nType=Application\nName=Htop\nName[de]=Htop\nExec=htop\nTerminal=true\n')
    expect(entry?.program).toBe('terminal')
    expect(parseDesktopEntry('/x/a.desktop', '[Desktop Entry]\nType=Application\nName=Hidden\nExec=a\nNoDisplay=true\n')).toBeNull()
    expect(parseDesktopEntry('/x/l.desktop', '[Desktop Entry]\nType=Link\nName=Link\nURL=https://x\n')).toBeNull()
    expect(parseDesktopEntry('/x/w.desktop', '[Desktop Entry]\nType=Application\nName=LibreOffice Writer\nExec=libreoffice --writer %U\nStartupWMClass=libreoffice-writer\n[Desktop Action new]\nName=New\nExec=bash\n')).toEqual({ id: '/x/w.desktop', name: 'LibreOffice Writer', program: 'libreoffice', wmClass: 'libreoffice-writer', exec: 'libreoffice --writer %U' })
    expect(parseDesktopEntry('/x/p.desktop', '[Desktop Entry]\nType=Application\nName=Ptyxis\nExec=ptyxis\nCategories=GNOME;GTK;System;TerminalEmulator;\n')!.categories).toEqual(['GNOME', 'GTK', 'System', 'TerminalEmulator'])
  })

  it('keeps the folder an app starts in, only when it is a full path', () => {
    expect(parseDesktopEntry('/x/g.desktop', '[Desktop Entry]\nType=Application\nName=Game\nExec=./run\nPath=/opt/game\n')!.workDir).toBe('/opt/game')
    expect(parseDesktopEntry('/x/g.desktop', '[Desktop Entry]\nType=Application\nName=Game\nExec=./run\nPath=game\n')!.workDir).toBeUndefined()
  })

  it('runs an Exec line as the spec says, with no files and nothing added', () => {
    const app = { name: 'Text Editor', id: '/usr/share/applications/org.gnome.TextEditor.desktop' }
    expect(execArgv('gnome-text-editor --new-window %U', app)).toEqual(['gnome-text-editor', '--new-window'])
    expect(execArgv('libreoffice --writer %U', app)).toEqual(['libreoffice', '--writer'])
    expect(execArgv('kcalc %i -qwindowtitle %c', app)).toEqual(['kcalc', '-qwindowtitle', 'Text Editor'])
    expect(execArgv('app --desktop-file=%k --open=%f --rate=100%%', app)).toEqual(['app', `--desktop-file=${app.id}`, '--open=', '--rate=100%'])
    expect(execArgv('"/opt/My App/app" --title "a \\"quoted\\" one"', app)).toEqual(['/opt/My App/app', '--title', 'a "quoted" one'])
    expect(execArgv('/opt/My\\sApp/app %F', app)).toEqual(['/opt/My', 'App/app'])
    expect(execArgv('/usr/bin/flatpak run --branch=stable --command=gnome-calculator org.gnome.Calculator %U', app)).toEqual(['/usr/bin/flatpak', 'run', '--branch=stable', '--command=gnome-calculator', 'org.gnome.Calculator'])
    // A line that wants a shell gets the shell as its program, which is never allowed, not a shell reading it.
    expect(execArgv('sh -c "konsole; rm -rf ~"', app)).toEqual(['sh', '-c', 'konsole; rm -rf ~'])
  })

  it('finds the app meant by a name', () => {
    const apps = [{ id: '/a/libreoffice-writer.desktop', name: 'LibreOffice Writer', program: 'libreoffice' }, { id: '/a/libreoffice-calc.desktop', name: 'LibreOffice Calc', program: 'libreoffice' }, { id: '/a/gnome-calculator.desktop', name: 'Calculator', program: 'gnome-calculator' }]
    expect(findApp(apps, 'LibreOffice Calc')?.name).toBe('LibreOffice Calc')
    expect(findApp(apps, 'calc')?.name).toBe('Calculator')
    expect(findApp(apps, 'writer')?.name).toBe('LibreOffice Writer')
    expect(findApp(apps, 'nothing like it')).toBeNull()
  })

  it('finds an app by its name in the computer’s own language', () => {
    const app = (name: string) => ({ id: `${name}.exe`, name, program: name })
    const apps = [app('Калькулятор'), app('電卓'), app('Éditeur de texte'), app('हिन्दी कीबोर्ड')]
    for (const [wanted, name] of [['калькулятор', 'Калькулятор'], ['電卓', '電卓'], ['éditeur', 'Éditeur de texte'], ['हिन्दी कीबोर्ड', 'हिन्दी कीबोर्ड']]) expect(findApp(apps, wanted!)?.name).toBe(name)
    expect(findApp(apps, '!?')).toBeNull()
  })

  it('opens Windows Start menu apps only by an id that is plainly one', () => {
    expect(isStartAppId('Microsoft.WindowsCalculator_8wekyb3d8bbwe!App')).toBe(true)
    expect(isStartAppId('{6D809377-6AF0-444B-8957-A3773F02200E}\\LibreOffice\\program\\swriter.exe')).toBe(true)
    expect(isStartAppId('x" & calc')).toBe(false)
  })
})

describe('keys for each system', () => {
  it('names them as each one does', () => {
    // X11 keysyms: Control_L, Shift_L, z; Return; Next (Page Down).
    expect(comboKeysyms('ctrl+shift+z')).toEqual([0xffe3, 0xffe1, 0x7a])
    expect(comboKeysyms('enter')).toEqual([0xff0d])
    expect(comboKeysyms('pagedown')).toEqual([0xff56])
    expect(comboKeysyms('ctrl+plus')).toEqual([0xffe3, 0x2b])
    expect(comboKeysyms('ctrl+nothing')).toBeNull()
    expect(windowsKeys('ctrl+s')).toEqual([0x11, 0x53])
    expect(macKey('ctrl+s')).toEqual({ code: 1, flags: 1 << 20 })
    expect(macKey('shift+tab')).toEqual({ code: 48, flags: 1 << 17 })
  })

  it('opens a Start menu app by its id alone, and never asks for its window to be hidden', () => {
    const started: unknown[][] = []
    const start = ((...args: unknown[]) => (started.push(args), { unref: () => undefined })) as unknown as Parameters<typeof openStartApp>[1]
    openStartApp('Microsoft.WindowsCalculator_8wekyb3d8bbwe!App', start)
    // windowsHide on a program with windows of its own starts them out of sight, not just a console.
    expect(started).toEqual([['explorer.exe', ['shell:AppsFolder\\Microsoft.WindowsCalculator_8wekyb3d8bbwe!App'], { detached: true, stdio: 'ignore' }]])
    expect(() => openStartApp('x" /select,"C:\\', start)).toThrow()
  })
})
