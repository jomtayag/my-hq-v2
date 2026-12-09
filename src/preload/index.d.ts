export {}

declare global {
  interface Window {
    hq: {
      call: <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>
      onState: (fn: (state: unknown) => void) => () => void
    }
  }
}
