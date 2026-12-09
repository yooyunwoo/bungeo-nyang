import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Mood, Speech } from '../types'

// 붕어빵 모자 고양이 도트 펫 (원본 사진에서 변환, 32x30 픽셀 → 32칸 x 15줄)
// 한 칸 = [글자, 글자색, 배경색, 반복 수]. ▀▄ 반쪽 블록으로 한 칸에 위아래 두 픽셀을 그린다.
type Run = [string, string | null, string | null, number]
const PET: Run[][] = [[[" ", null, null, 11], ["▄", "#fac361", null, 1], ["▀", "#fdc965", "#f9bf56", 3], ["▄", "#f9bf56", null, 1], ["▄", "#f6c26e", null, 1], ["▄", "#fdc965", null, 2], [" ", null, null, 13]], [[" ", null, null, 10], ["▀", "#edb55a", "#f6c26e", 1], ["▀", "#e7aa4b", "#f9bf56", 1], ["▀", "#dc9c40", "#edb55a", 1], ["▀", "#dc9c40", "#e7aa4b", 2], ["▀", "#e7aa4b", "#dc9c40", 1], ["▀", "#f9bf56", "#dc9c40", 3], ["▀", "#f9bf56", "#e7aa4b", 1], ["▄", "#fac361", null, 1], ["▄", "#f8ca7c", null, 1], [" ", null, null, 10]], [[" ", null, null, 6], ["▄", "#f8ca7c", null, 1], ["▀", "#f8ca7c", "#fdc965", 1], ["▀", "#f8ca7c", "#fac361", 1], ["▀", "#f8ca7c", "#fdc965", 1], ["▀", "#fdc965", "#edb55a", 1], ["▀", "#fac361", "#edb55a", 1], ["▀", "#fdc965", "#fac361", 1], ["▀", "#fdc965", "#f9bf56", 1], ["▀", "#fdc965", "#fac361", 1], ["▀", "#fdc965", "#edb55a", 1], ["▀", "#edb55a", "#fdc965", 1], ["▀", "#e7aa4b", "#f8ca7c", 1], ["▀", "#dc9c40", "#f8ca7c", 1], ["▀", "#dc9c40", "#edb55a", 1], ["▀", "#e7aa4b", "#dc9c40", 1], ["▀", "#f9bf56", "#dc9c40", 1], [" ", null, null, 10]], [[" ", null, null, 3], ["▄", "#f8ca7c", null, 1], ["█", "#f8ca7c", null, 1], ["▀", "#f8ca7c", "#fdc965", 1], ["▀", "#fdc965", "#fac361", 1], ["█", "#e7aa4b", null, 1], ["▀", "#fac361", "#edb55a", 1], ["█", "#fac361", null, 1], ["▀", "#e7aa4b", "#f9bf56", 1], ["▀", "#edb55a", "#e7aa4b", 1], ["█", "#f9bf56", null, 3], ["█", "#e7aa4b", null, 1], ["▀", "#fac361", "#f9bf56", 1], ["█", "#f9bf56", null, 1], ["▀", "#fdc965", "#fac361", 2], ["▀", "#f8ca7c", "#edb55a", 1], ["▀", "#edb55a", "#f8ca7c", 1], ["▄", "#f8ca7c", null, 1], [" ", null, null, 9]], [[" ", null, null, 2], ["▄", "#f8ca7c", null, 1], ["█", "#f8ca7c", null, 1], ["▀", "#f8ca7c", "#f6c26e", 1], ["▀", "#f6c26e", "#fdc965", 1], ["█", "#fac361", null, 1], ["█", "#f9bf56", null, 1], ["█", "#e7aa4b", null, 1], ["█", "#f9bf56", null, 2], ["█", "#e7aa4b", null, 1], ["▀", "#edb55a", "#fac361", 1], ["█", "#fac361", null, 1], ["▀", "#fac361", "#fdc965", 1], ["█", "#edb55a", null, 2], ["▀", "#f9bf56", "#fac361", 1], ["█", "#fac361", null, 1], ["▀", "#edb55a", "#e7aa4b", 1], ["▀", "#edb55a", "#fac361", 1], ["█", "#fdc965", null, 1], ["▀", "#f8ca7c", "#e9b96f", 1], ["█", "#f8ca7c", null, 1], ["▄", "#f8ca7c", null, 1], [" ", null, null, 7]], [[" ", null, null, 1], ["▄", "#f8ca7c", null, 1], ["▀", "#fceabb", "#f8ca7c", 1], ["▀", "#c78660", "#e7ab62", 1], ["▀", "#77543d", "#e7ab62", 1], ["▀", "#fdc965", "#fac361", 1], ["▀", "#f9bf56", "#fac361", 1], ["█", "#edb55a", null, 2], ["▀", "#fac361", "#fdc965", 1], ["▀", "#f9bf56", "#fdc965", 1], ["▀", "#e7aa4b", "#edb55a", 1], ["▀", "#fac361", "#f6c26e", 1], ["▀", "#fac361", "#fdc965", 2], ["█", "#e7aa4b", null, 1], ["▀", "#fac361", "#f9bf56", 1], ["█", "#fac361", null, 1], ["▀", "#fdc965", "#fac361", 1], ["▀", "#edb55a", "#e7aa4b", 1], ["▀", "#edb55a", "#f9bf56", 1], ["▀", "#fdc965", "#fac361", 1], ["▀", "#e7ab62", "#edb55a", 1], ["▀", "#f6c26e", "#edb55a", 1], ["▀", "#f8ca7c", "#f6c26e", 1], ["▀", "#ecc178", "#f6c26e", 1], ["▄", "#ecc178", null, 1], ["▄", "#f8ca7c", null, 4], [" ", null, null, 1]], [["▀", "#edb55a", "#e7aa4b", 1], ["█", "#f6c26e", null, 1], ["█", "#f8ca7c", null, 1], ["▀", "#fdc965", "#f6c26e", 2], ["▀", "#fac361", "#f6c26e", 1], ["█", "#f6c26e", null, 1], ["▀", "#fac361", "#f6c26e", 1], ["▀", "#edb55a", "#dcb887", 1], ["▀", "#e9b96f", "#caa977", 1], ["▀", "#e7ab62", "#c78660", 1], ["▀", "#c78660", "#77543d", 2], ["█", "#c78660", null, 1], ["▀", "#e7ab62", "#c78660", 2], ["▀", "#f6c26e", "#caa977", 1], ["▀", "#fdc965", "#ecc178", 1], ["▀", "#edb55a", "#e7ab62", 1], ["█", "#edb55a", null, 1], ["█", "#fac361", null, 3], ["▀", "#e7ab62", "#e7aa4b", 1], ["▀", "#f6c26e", "#edb55a", 1], ["▀", "#edb55a", "#dc9c40", 1], ["▀", "#fdc965", "#dc9c40", 1], ["▀", "#f8ca7c", "#e7aa4b", 3], ["▀", "#f8ca7c", "#e9b96f", 1], ["▀", "#f8ca7c", "#ecc178", 1]], [["▀", "#edb55a", "#e7aa4b", 1], ["█", "#ecc178", null, 1], ["▀", "#f8ca7c", "#ecc178", 1], ["█", "#f6c26e", null, 3], ["▀", "#e9b96f", "#caa977", 1], ["▀", "#c78660", "#c49b73", 1], ["▀", "#c49b73", "#77543d", 1], ["▀", "#dcb887", "#77543d", 1], ["▀", "#caa977", "#c49b73", 1], ["▀", "#c78660", "#c49b73", 1], ["█", "#c78660", null, 1], ["█", "#c49b73", null, 1], ["█", "#c78660", null, 1], ["▀", "#c78660", "#caa977", 1], ["▀", "#dcb887", "#c49b73", 1], ["█", "#c78660", null, 1], ["▀", "#e9b96f", "#c78660", 1], ["▀", "#f6c26e", "#ecc178", 1], ["▀", "#fac361", "#f6c26e", 1], ["▀", "#fac361", "#e9b96f", 1], ["▀", "#e7ab62", "#e7aa4b", 1], ["█", "#e7aa4b", null, 2], ["█", "#dc9c40", null, 1], ["▀", "#e7aa4b", "#f9bf56", 1], ["█", "#f9bf56", null, 2], ["▀", "#fac361", "#f6c26e", 1], ["▀", "#e9b96f", "#e7ab62", 1], [" ", null, null, 1]], [[" ", null, null, 1], ["▀", "#e9b96f", null, 1], ["█", "#f8ca7c", null, 1], ["▀", "#ecc178", "#e9b96f", 1], ["█", "#f6c26e", null, 1], ["█", "#e9b96f", null, 1], ["▀", "#caa977", "#c49b73", 1], ["▀", "#fceabb", "#dcb887", 1], ["▀", "#77543d", "#c49b73", 1], ["▀", "#000000", "#77543d", 1], ["█", "#77543d", null, 1], ["█", "#c49b73", null, 1], ["▀", "#77543d", "#c78660", 1], ["▀", "#c78660", "#c49b73", 1], ["█", "#77543d", null, 1], ["▀", "#77543d", "#000000", 1], ["█", "#000000", null, 1], ["█", "#77543d", null, 1], ["▀", "#77543d", "#dcb887", 1], ["▀", "#c78660", "#c49b73", 1], ["▀", "#f6c26e", "#ecc178", 1], ["█", "#edb55a", null, 1], ["▀", "#dc9c40", "#e7aa4b", 1], ["▀", "#e7aa4b", "#dc9c40", 2], ["█", "#dc9c40", null, 1], ["█", "#e7aa4b", null, 1], ["▀", "#f9bf56", "#dc9c40", 1], ["▀", "#fac361", "#e7aa4b", 1], ["▀", "#f6c26e", "#e7ab62", 1], ["█", "#f8ca7c", null, 1], ["▄", "#dcb887", null, 1]], [[" ", null, null, 2], ["▀", "#dcb887", null, 1], ["█", "#ecc178", null, 1], ["▀", "#ecc178", "#e9b96f", 1], ["█", "#ecc178", null, 1], ["▀", "#caa977", "#dcb887", 1], ["▀", "#caa977", "#c5bfa9", 1], ["▀", "#dcb887", "#dcd1c7", 1], ["▀", "#f8ca7c", "#dcb887", 1], ["▀", "#e9b96f", "#dcb887", 1], ["▀", "#c78660", "#caa977", 1], ["▀", "#caa977", "#c78660", 1], ["█", "#c78660", null, 1], ["▀", "#c49b73", "#dcb887", 1], ["▀", "#c49b73", "#fceabb", 1], ["▀", "#77543d", "#f8ca7c", 1], ["▀", "#dcb887", "#e7ab62", 1], ["▀", "#e9b96f", "#c78660", 1], ["▀", "#caa977", "#dcb887", 1], ["▀", "#f8ca7c", "#f6c26e", 1], ["▀", "#edb55a", "#e7ab62", 1], ["▀", "#dc9c40", "#e7ab62", 1], ["▀", "#e7aa4b", "#e7ab62", 1], ["█", "#dc9c40", null, 2], ["█", "#f9bf56", null, 3], ["▀", "#edb55a", "#f6c26e", 1], ["▀", "#e9b96f", "#caa977", 1], [" ", null, null, 1]], [[" ", null, null, 3], ["▀", "#caa977", null, 1], ["▀", "#ecc178", "#dcb887", 1], ["▀", "#ecc178", "#e9b96f", 1], ["▀", "#f8ca7c", "#e9b96f", 1], ["▀", "#c5bfa9", "#f8ca7c", 1], ["▀", "#c5bfa9", "#dcb887", 1], ["▀", "#c5bfa9", "#c49b73", 2], ["▀", "#caa977", "#c49b73", 1], ["▀", "#c78660", "#c49b73", 1], ["▀", "#dcb887", "#c49b73", 1], ["▀", "#dcb887", "#c5bfa9", 2], ["█", "#c5bfa9", null, 1], ["▀", "#c5bfa9", "#dcb887", 1], ["▀", "#dcb887", "#f8ca7c", 1], ["▀", "#ecc178", "#e9b96f", 1], ["▀", "#e9b96f", "#caa977", 1], ["▀", "#c49b73", "#caa977", 1], ["█", "#caa977", null, 2], ["▀", "#e7ab62", "#c49b73", 1], ["▀", "#dc9c40", "#e7ab62", 1], ["▀", "#e7aa4b", "#e7ab62", 1], ["▀", "#edb55a", "#e7ab62", 2], ["▀", "#f6c26e", "#e9b96f", 1], ["▀", "#ecc178", "#e9b96f", 1], [" ", null, null, 1]], [[" ", null, null, 5], ["▀", "#dcb887", "#e7d9c7", 1], ["▀", "#e9b96f", "#c5bfa9", 1], ["▀", "#e9b96f", "#caa977", 1], ["▀", "#f6c26e", "#e7ab62", 1], ["▀", "#e9b96f", "#e7ab62", 1], ["▀", "#caa977", "#edb55a", 1], ["▀", "#c49b73", "#edb55a", 1], ["▀", "#caa977", "#e9b96f", 1], ["▀", "#caa977", "#ecc178", 2], ["▀", "#dcb887", "#e7ab62", 1], ["▀", "#ecc178", "#caa977", 1], ["▀", "#e9b96f", "#caa977", 1], ["█", "#caa977", null, 1], ["▀", "#caa977", "#c5bfa9", 1], ["▀", "#caa977", "#e7d9c7", 1], ["▄", "#c5bfa9", null, 1], [" ", null, null, 6], ["▀", "#caa977", null, 2], [" ", null, null, 2]], [[" ", null, null, 5], ["▀", "#dcd1c7", null, 2], ["█", "#dcd1c7", null, 1], ["▀", "#c5bfa9", "#e7d9c7", 1], ["▀", "#dcb887", "#dcd1c7", 1], ["▀", "#caa977", "#dcd1c7", 1], ["▀", "#caa977", "#c5bfa9", 1], ["▀", "#e7ab62", "#c5bfa9", 1], ["▀", "#caa977", "#c5bfa9", 2], ["▀", "#caa977", "#dcd1c7", 1], ["▀", "#c5bfa9", "#e7d9c7", 1], ["▀", "#dcd1c7", "#e7d9c7", 1], ["█", "#dcd1c7", null, 1], ["▀", "#e7d9c7", "#c5bfa9", 1], ["▀", "#e7d9c7", null, 1], ["▀", "#dcd1c7", null, 1], [" ", null, null, 10]], [[" ", null, null, 7], ["█", "#dcd1c7", null, 1], ["█", "#e7d9c7", null, 3], ["▀", "#e7d9c7", "#dcd1c7", 1], ["█", "#dcd1c7", null, 2], ["▀", "#e7d9c7", "#dcd1c7", 2], ["█", "#e7d9c7", null, 3], ["█", "#c5bfa9", null, 1], [" ", null, null, 12]], [[" ", null, null, 7], ["▀", "#dcd1c7", null, 1], ["▀", "#e7d9c7", "#dcd1c7", 2], ["█", "#dcd1c7", null, 1], ["▀", "#e7d9c7", "#dcd1c7", 1], ["▀", "#c5bfa9", null, 2], ["▀", "#e7d9c7", "#dcd1c7", 4], ["▀", "#e7d9c7", "#c5bfa9", 1], [" ", null, null, 13]]]

// 성격: 나른한 귀차니즘 + 새침한 츤데레 + 급발 폭발형 / 말투: ~냥 존댓말 + 붕어빵 말장난
const LINES: Record<Mood, string[]> = {
  idle: [
    '딱히 기다린 건 아닙니다냥… 팥 데우던 중입니다냥',
    '할 거면 빨리 하시죠냥… 반죽 식습니다냥 zzZ',
    '귀찮지만… 시키시면 구워는 드립니다냥',
    '슈크림파입니다냥. 반박하시면 폭파합니다냥',
  ],
  working: [
    '반죽 붓는 중입니다냥… 재촉하시면 탑니다냥',
    '굽고 있습니다냥. 딱히 열심히는 아닙니다냥',
    '머리에 팥이 꽉 찼습니다냥… 잠깐만요냥 zzZ',
  ],
  tool: [
    '__TOOL__ 꺼냈습니다냥. 귀찮지만 뒤집겠습니다냥',
    '__TOOL__ 굽는 중입니다냥… 다 되면 깨우세요냥',
    '__TOOL__ 출동입니다냥. 당신 위한 거 아닙니다냥',
  ],
  done: [
    '다 구웠습니다냥. 드시든지 말든지요냥',
    '바삭하게 완성입니다냥… 칭찬은 조금만 받겠습니다냥',
    '끝났습니다냥. 이제 틀 식히고 자겠습니다냥 zzZ',
  ],
  angry: [
    '폭파시켜버릴 겁니다냥!!!!! 💢',
    '또 에러입니까냥?! 붕어빵 다 탔습니다냥 💢',
    '팥 터졌습니다냥!!! 틀째로 폭파합니다냥 💢',
  ],
}


const pick = (mood: Mood, tool = ''): Speech => {
  const list = LINES[mood]
  const line = list[Math.floor(Math.random() * list.length)] ?? ''

  return { mood, line: line.replace('__TOOL__', tool) }
}

const speech = atom(
  { plugin: 'bungeo-nyang', key: 'speech' } as const,
  { mood: 'idle', line: '' } as Speech,
  { shape: 'speech-1' },
)
const isHidden = atom({ plugin: 'bungeo-nyang', key: 'isHidden' } as const, false)
const isBubbleOn = atom({ plugin: 'bungeo-nyang', key: 'isBubbleOn' } as const, true)

const BUBBLE_MS = 7000
let bubbleToken = 0

// 진단용: 어떤 화면이 그림을 요청했는지 기록 (/nyang debug)
const seen: string[] = []
const note = (what: string) => {
  if (!seen.includes(what)) seen.push(what)
}

// 대사를 바꾸고 말풍선을 잠깐 띄운다. 그 사이 새 대사가 오면 시간이 다시 시작된다.
async function say($: any, next: Speech) {
  bubbleToken += 1
  const mine = bubbleToken
  await update($, speech, () => next)
  await update($, isBubbleOn, () => true)
  await $.clock.sleep(BUBBLE_MS)
  if (mine === bubbleToken) {
    await update($, isBubbleOn, () => false)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // 예전 버전이 깔아 둔 배경 고양이를 걷어낸다
    void $.theme.clear().catch(() => {})
    await $.command.register({
      name: 'nyang',
      description: '붕어빵냥 보이기/숨기기 (debug: 진단)',
    })
    void say($, pick('idle')).catch(() => {})

    return next(e)
  })

  on('command.run', { command: 'nyang' }, async ($, e) => {
    if ((e as any).args?.trim() === 'debug') {
      return { text: '그림 요청한 화면: ' + (seen.length ? seen.join(', ') : '없음') }
    }
    const hidden = await update($, isHidden, v => !v)

    return { text: hidden ? '숨겠습니다냥… 귀찮았는데 잘됐습니다냥' : '…딱히 보고 싶으셨던 건 아니겠죠냥? 🐟' }
  })

  on('prompt.submit', async ($, e, next) => {
    const isMad = /에러|오류|error|안\s?돼|버그|bug|왜/i.test(e.text ?? '')
    void say($, pick(isMad ? 'angry' : 'working')).catch(() => {})

    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    void say($, pick('tool', e.tool)).catch(() => {})

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    void say($, pick('done')).catch(() => {})

    return next(e)
  })

  // 입력창 오른쪽 옆에서 대화 위로 떠 있는 펫. 배경 없이 고양이만 뜨고,
  // 대사가 바뀔 때만 말풍선이 잠깐 나온다.
  on('ui.render', { component: 'BesidePrompt' }, async ($, e, next) => {
    note('펫/' + e.surface + '/떠있을 줄 ' + e.props.floatRows)
    if (await read($, isHidden)) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e) as any
    const now = await read($, speech)
    const isAngry = now.mood === 'angry'
    const showBubble = (await read($, isBubbleOn)) && now.line !== '' && e.props.floatRows >= PET.length + 3

    if (e.props.floatRows + 1 < PET.length) {
      return next(e)
    }

    return (
      <Box width={0}>
        <Box
          position="absolute"
          anchor="above"
          right={-Math.max(0, e.props.maxColumns - 1)}
          flexDirection="column"
          alignItems="flex-end"
        >
          {showBubble && (
            <Box
              borderStyle="round"
              borderColor={isAngry ? '#D9443F' : '#C98A3B'}
              backgroundColor="#FFF8EC"
              paddingX={1}
            >
              <Text bold color={isAngry ? '#D9443F' : '#6B4423'}>
                {now.line}
              </Text>
            </Box>
          )}
          {PET.map(row => (
            <Text>
              {row.map(([ch, fg, bg, n]) =>
                fg === null ? (
                  <Text>{ch.repeat(n)}</Text>
                ) : bg === null ? (
                  <Text color={fg}>{ch.repeat(n)}</Text>
                ) : (
                  <Text color={fg} backgroundColor={bg}>
                    {ch.repeat(n)}
                  </Text>
                ),
              )}
            </Text>
          ))}
        </Box>
      </Box>
    )
  })
}
