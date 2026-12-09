import { expect, test } from 'claude-code/testing'

for (const surface of ['terminal', 'desktop'] as const) {
  test(`floating pet draws on ${surface}`, async $ => {
    const ui = await $.ui.mount({
      plugin: 'bungeo-nyang',
      surface,
      component: 'BesidePrompt',
      props: { maxColumns: 20, floatRows: 30, floatColumns: 120, isWorking: false, view: { kind: 'main' } as any },
    } as any)
    expect(await ui.find({ type: 'Text' })).toBeDefined()
    await ui.unmount()
  })
}
