import { app, BrowserWindow, dialog, ipcMain, Notification, shell } from 'electron'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import type { Settings } from '@shared/types'
import { Brain } from './brain'
import { addToTeam, catalogBody, removeFromTeam, scanCatalog, setAgentSkillIds } from './catalog'
import { retireAgentSkills, scanSkills, suggestCommands, suggestSkills, withSize, writeAgentSkills } from './skills'
import { scanCommands } from './commands'
import { HQ } from './hq'
import { makePaths, Store } from './store'

if (!app.requestSingleInstanceLock()) app.quit()

let win: BrowserWindow | null = null

function resolveClaude(current: string): string {
  if (current !== 'claude') return current
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' })
    return out.split(/\r?\n/).find((l) => l.trim()) ?? current
  } catch {
    return current
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#0f1115',
    title: 'my-hq v2',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost') && !url.startsWith('file://')) e.preventDefault()
  })
  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.whenReady().then(() => {
  app.setAppUserModelId('my-hq-v2')
  const store = new Store(makePaths(app.getAppPath()))
  store.settings.claudePath = resolveClaude(store.settings.claudePath)
  const notify = (title: string, body: string): void => {
    if (Notification.isSupported() && !win?.isFocused()) new Notification({ title, body }).show()
  }
  const hq = new HQ(store, notify)

  store.on('changed', () => win?.webContents.send('state:changed', store.state))

  const handle = (channel: string, fn: (...args: any[]) => unknown): void => {
    ipcMain.handle(channel, async (_e, ...args) => {
      try {
        return { ok: true, data: await fn(...args) }
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) }
      }
    })
  }

  handle('state:get', () => store.state)
  handle('settings:get', () => store.settings)
  handle('settings:save', (next: Partial<Settings>) => {
    const s = store.saveSettings(next)
    if (next.brainPath) hq.brain = new Brain(s.brainPath)
    return s
  })
  handle('catalog:list', () => scanCatalog(store.paths.catalog))
  handle('team:list', () => hq.team)
  const pickSkills = (ids: string[]) => {
    const all = scanSkills(store.paths.skillCatalog)
    return ids.map((id) => all.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => Boolean(s))
  }
  handle('skills:list', () => scanSkills(store.paths.skillCatalog))
  handle('skills:suggest', (catalogId: string) => {
    const entry = scanCatalog(store.paths.catalog).find((a) => a.id === catalogId)
    if (!entry) throw new Error('Not in the catalog')
    return withSize(suggestSkills(entry, catalogBody(entry), scanSkills(store.paths.skillCatalog)))
  })
  const pickCommands = (ids: string[]) => {
    const all = scanCommands(store.paths.commandCatalog)
    return ids.map((id) => all.find((c) => c.id === id)).filter((c): c is NonNullable<typeof c> => Boolean(c))
  }
  handle('commands:list', () => scanCommands(store.paths.commandCatalog))
  handle('commands:suggest', (catalogId: string) => {
    const entry = scanCatalog(store.paths.catalog).find((a) => a.id === catalogId)
    if (!entry) throw new Error('Not in the catalog')
    return suggestCommands(entry, catalogBody(entry), scanCommands(store.paths.commandCatalog))
  })
  handle('team:add', (catalogId: string, skillIds: string[] = [], commandIds: string[] = []) => {
    const entry = scanCatalog(store.paths.catalog).find((a) => a.id === catalogId)
    if (!entry) throw new Error('Not in the catalog')
    const chosen = pickSkills(skillIds)
    const cmds = pickCommands(commandIds)
    const agent = addToTeam(store.paths.agents, entry, store.settings.agentModel, chosen.map((s) => s.id), cmds.map((c) => c.id))
    writeAgentSkills(store.paths.skills, agent.id, chosen, cmds)
    return agent
  })
  handle('team:skills', (agentId: string, skillIds: string[], commandIds: string[] = []) => {
    const chosen = pickSkills(skillIds)
    const cmds = pickCommands(commandIds)
    setAgentSkillIds(store.paths.agents, agentId, chosen.map((s) => s.id), cmds.map((c) => c.id))
    writeAgentSkills(store.paths.skills, agentId, chosen, cmds)
  })
  handle('team:remove', (id: string) => {
    removeFromTeam(store.paths.agents, id)
    retireAgentSkills(store.paths.skills, id)
  })
  handle('chief:send', (text: string) => {
    void hq.chiefSend(text)
  })
  handle('chief:stop', () => hq.stopChief())
  handle('chief:reset', () => hq.resetChief())
  handle('task:followup', (id: string, text: string) => hq.followUp(id, text))
  handle('task:retry', (id: string) => hq.retry(id))
  handle('task:cancel', (id: string) => hq.cancel(id))
  handle('task:mistake', (id: string, note: string) => hq.mistake(id, note))
  handle('task:clear', () => hq.clearFinished())
  handle('task:open', (id: string) => {
    const t = store.state.tasks.find((x) => x.id === id)
    if (t) void shell.openPath(t.cwd)
  })
  handle('approval:decide', (id: string, approve: boolean, note?: string) => hq.decide(id, approve, note))
  handle('brain:get', () => ({
    path: hq.brain.root,
    lessons: hq.brain.lessons(),
    proposals: hq.brain.proposals(),
    standing: hq.brain.readStanding(),
    chiefMemory: hq.brain.readChiefMemoryText()
  }))
  handle('brain:memory', (text: string) => hq.brain.saveChiefMemory(text))
  handle('brain:approve', (id: string, edit?: { rule?: string; trigger?: string }) => hq.brain.approve(id, edit))
  handle('brain:reject', (id: string) => hq.brain.reject(id))
  handle('brain:status', (id: string, status: 'active' | 'retired') => hq.brain.setStatus(id, status))
  handle('brain:standing', (text: string) => hq.brain.saveStanding(text))
  handle('brain:open', () => shell.openPath(hq.brain.root))
  handle('dialog:folder', async () => {
    const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'] })
    return r.canceled ? null : r.filePaths[0]
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
  app.on('before-quit', () => store.flush())
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
