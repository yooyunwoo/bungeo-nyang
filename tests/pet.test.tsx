import { expect, test } from 'claude-code/testing'

const FLOAT = {
  plugin: 'bungeo-nyang',
  component: 'BesidePrompt',
  props: { maxColumns: 20, floatRows: 30, floatColumns: 120, isWorking: false, view: { kind: 'main' } },
} as const

const BAND = {
  plugin: 'bungeo-nyang',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, view: { kind: 'main' } },
} as const

const POKE = /만지지|간지럽|깨우셨|한 번만 더|쓰다듬어도|바삭한 부분/

for (const surface of ['terminal', 'desktop'] as const) {
  test(`floating pet: clicking it changes the line (${surface})`, async $ => {
    const ui = await $.ui.mount({ ...FLOAT, surface } as any)
    const pet = await ui.find({ type: 'Text', in: 'pet', text: /▀|▄|█/ } as any)
    expect(pet).toBeDefined()
    await (ui as any).pointer({ type: 'down', x: 15, y: 10, button: 'left', in: 'pet' } as any)
    const again = await $.ui.mount({ ...FLOAT, surface } as any)
    expect(await again.find({ type: 'Text', in: 'pet', text: POKE } as any)).toBeDefined()
    await again.unmount()
    await ui.unmount()
  })

  test(`band: pressing the cat changes the line (${surface})`, async $ => {
    const ui = await $.ui.mount({ ...BAND, surface } as any)
    await ui.press({ key: 'poke' })
    const again = await $.ui.mount({ ...BAND, surface } as any)
    expect(await again.find({ type: 'Text', text: POKE })).toBeDefined()
    await again.unmount()
    await ui.unmount()
  })
}
