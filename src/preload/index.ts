import { contextBridge, ipcRenderer } from 'electron'

/** Only these channels can be called from the window. */
const CHANNELS = [
  'state:get', 'settings:get', 'settings:save', 'catalog:list', 'team:list', 'team:add', 'team:remove', 'team:skills', 'skills:list', 'skills:suggest', 'commands:list', 'commands:suggest',
  'chief:send', 'chief:stop', 'chief:reset', 'task:followup', 'task:retry', 'task:cancel', 'task:mistake',
  'task:clear', 'task:open', 'approval:decide', 'brain:get', 'brain:approve', 'brain:reject', 'brain:status',
  'brain:standing', 'brain:memory','brain:open', 'dialog:folder'
]

contextBridge.exposeInMainWorld('hq', {
  call: async (channel: string, ...args: unknown[]) => {
    if (!CHANNELS.includes(channel)) throw new Error(`Blocked channel ${channel}`)
    const r = await ipcRenderer.invoke(channel, ...args)
    if (!r.ok) throw new Error(r.error)
    return r.data
  },
  onState: (fn: (state: unknown) => void) => {
    const listener = (_e: unknown, s: unknown): void => fn(s)
    ipcRenderer.on('state:changed', listener)
    return () => ipcRenderer.removeListener('state:changed', listener)
  }
})
