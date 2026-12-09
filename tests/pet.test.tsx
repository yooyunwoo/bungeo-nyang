import { expect, test } from 'claude-code/testing'

const FLOAT = {
  plugin: 'bungeo-nyang',
  component: 'BesidePrompt',
  props: { maxColumns: 20, floatRows: 30, floatColumns: 120, isWorking: false, view: { kind: 'main' } },
} as const

for (const surface of ['terminal', 'desktop'] as const) {
  test(`floating pet draws as plain text, no Client (${surface})`, async $ => {
    const ui = await $.ui.mount({ ...FLOAT, surface } as any)
    expect(await ui.find({ type: 'Text', text: /▀|▄|█/ })).toBeDefined()
    expect(await ui.find({ type: 'Client' } as any)).toBeUndefined()
    await ui.unmount()
  })
}
