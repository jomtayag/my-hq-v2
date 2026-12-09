// Show or hide the automation Chrome windows from outside the running job (the website's
// "Show browser" button). Talks raw CDP to the browser endpoint, so it never opens a window,
// never attaches Playwright and never disturbs a job that is using the same Chrome.
import { portFor } from './chrome.mjs';

async function browserSocket() {
  const v = await fetch(`http://127.0.0.1:${portFor()}/json/version`).then((r) => r.json()).catch(() => null);
  if (!v?.webSocketDebuggerUrl) return null;
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = () => bad(new Error('Chrome debug socket did not open')); });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    const w = waiting.get(msg.id);
    if (w) { waiting.delete(msg.id); msg.error ? w.bad(new Error(msg.error.message)) : w.ok(msg.result); }
  };
  const send = (method, params = {}) => new Promise((ok, bad) => { const n = ++id; waiting.set(n, { ok, bad }); ws.send(JSON.stringify({ id: n, method, params })); });
  return { send, close: () => ws.close() };
}

// Windows of the automation Chrome (one per page target; tabs of one window share a windowId).
async function windows(s) {
  const { targetInfos } = await s.send('Target.getTargets');
  const ids = new Map();
  for (const t of targetInfos.filter((t) => t.type === 'page')) {
    const { windowId, bounds } = await s.send('Browser.getWindowForTarget', { targetId: t.targetId }).catch(() => ({}));
    if (windowId && !ids.has(windowId)) ids.set(windowId, { windowId, bounds, url: t.url, title: t.title });
  }
  return [...ids.values()];
}

export async function browserStatus() {
  const s = await browserSocket().catch(() => null);
  if (!s) return { open: false, windows: 0, visible: false };
  try {
    const ws = await windows(s);
    const visible = ws.some((w) => w.bounds && w.bounds.windowState !== 'minimized' && (w.bounds.left ?? 0) > -2000);
    return { open: true, windows: ws.length, visible, title: ws[0]?.title || '', url: ws[0]?.url || '' };
  } finally { s.close(); }
}

// show=true: bring every automation window on-screen and maximized. show=false: move them back off-screen.
export async function setBrowserVisible(show) {
  const s = await browserSocket();
  if (!s) throw new Error('The automation Chrome is not open right now (it opens when a clip is generated).');
  try {
    const ws = await windows(s);
    for (const w of ws) {
      await s.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: 'normal' } });
      if (show) {
        await s.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { left: 40, top: 20, width: 1500, height: 950 } });
        await s.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { windowState: 'maximized' } });
      } else {
        await s.send('Browser.setWindowBounds', { windowId: w.windowId, bounds: { left: -3000, top: 0, width: 1600, height: 1000 } });
      }
    }
    if (show) {
      // Raise the window above others.
      const { targetInfos } = await s.send('Target.getTargets');
      const page = targetInfos.find((t) => t.type === 'page');
      if (page) await s.send('Target.activateTarget', { targetId: page.targetId }).catch(() => {});
    }
    return ws.length;
  } finally { s.close(); }
}
