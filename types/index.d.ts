export type Mood = 'idle' | 'working' | 'tool' | 'done' | 'angry' | 'poke'

export type Speech = { mood: Mood; line: string }

/** 떠 있는 펫(Client)에게 넘기는 값 */
export type PetProps = {
  pet: [string, string | null, string | null, number][][]
  line: string
  isAngry: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'bungeo-nyang': { speech: Shaped<Speech>; isHidden: boolean }
  }
}
