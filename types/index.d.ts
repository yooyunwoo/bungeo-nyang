export type Mood = 'idle' | 'working' | 'tool' | 'done' | 'angry'

export type Speech = { mood: Mood; line: string }

declare module 'claude-code' {
  interface PluginState {
    'bungeo-nyang': { speech: Shaped<Speech>; isHidden: boolean; isBubbleOn: boolean }
  }
}
