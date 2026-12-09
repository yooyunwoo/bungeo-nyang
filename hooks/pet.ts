import type { ClientModule } from 'claude-code'

import type { PetProps } from '../types'

// 떠 있는 도트 펫. 누르면 폴짝 뛰고 hooks 모듈에 'poke'를 보낸다.
// 말풍선은 대사가 바뀐 뒤 5초 동안만 보인다.
type PetState = { lastLine: string; bubbleUntil: number; hopUntil: number }

const Pet: ClientModule<PetProps, PetState> = (props, surface) => {
  const { Box, Text } = surface.elements
  const now = Date.now()
  const state = surface.state

  if (state === undefined) {
    surface.onPointer(ev => {
      if (ev.type === 'down') {
        const s = surface.state
        surface.setState({
          lastLine: s?.lastLine ?? props.line,
          bubbleUntil: s?.bubbleUntil ?? 0,
          hopUntil: Date.now() + 300,
        })
        surface.post({ poke: true })
      }
    })
    surface.every(250, () => {
      const s = surface.state
      if (s === undefined) return
      const t = Date.now()
      const hopDone = s.hopUntil !== 0 && t >= s.hopUntil
      const bubbleDone = s.bubbleUntil !== 0 && t >= s.bubbleUntil
      if (hopDone || bubbleDone) {
        surface.setState({
          lastLine: s.lastLine,
          bubbleUntil: bubbleDone ? 0 : s.bubbleUntil,
          hopUntil: hopDone ? 0 : s.hopUntil,
        })
      }
    })
    surface.setState({ lastLine: props.line, bubbleUntil: now + 5000, hopUntil: 0 })
  } else if (state.lastLine !== props.line) {
    surface.setState({ lastLine: props.line, bubbleUntil: now + 5000, hopUntil: state.hopUntil })
  }

  const showBubble = (state?.bubbleUntil ?? now + 1) > now && props.line !== ''
  const isHopping = (state?.hopUntil ?? 0) > now

  const rows = props.pet.map(row =>
    Text({
      children: row.map(([ch, fg, bg, n]) =>
        Text({
          children: ch.repeat(n),
          ...(fg !== null ? { color: fg } : {}),
          ...(bg !== null ? { backgroundColor: bg } : {}),
        }),
      ),
    }),
  )

  return Box({
    flexDirection: 'column',
    alignItems: 'flex-end',
    paddingBottom: isHopping ? 1 : 0,
    children: [
      showBubble
        ? Box({
            borderStyle: 'round',
            borderColor: props.isAngry ? '#D9443F' : '#C98A3B',
            backgroundColor: '#FFF8EC',
            paddingX: 1,
            children: Text({
              bold: true,
              color: props.isAngry ? '#D9443F' : '#6B4423',
              children: props.line,
            }),
          })
        : null,
      ...rows,
    ],
  } as any)
}

export default Pet
