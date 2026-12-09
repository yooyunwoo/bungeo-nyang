# 🐟 붕어빵냥봇 (bungeo-nyang)

붕어빵 모자를 쓴 고양이가 Claude Code 입력창 위에 앉아서 말풍선으로 수다를 떠는 마스코트 모드예요.

성격은 **나른한 귀차니즘 + 새침한 츤데레 + 급발 폭발형**, 말투는 **~냥 존댓말 + 붕어빵 말장난**이에요.

- 평소: "할 거면 빨리 하시죠냥… 반죽 식습니다냥 zzZ"
- 질문을 보내면: "반죽 붓는 중입니다냥… 재촉하시면 탑니다냥"
- 도구를 쓸 때: "Bash 출동입니다냥. 당신 위한 거 아닙니다냥"
- 답이 끝나면: "바삭하게 완성입니다냥… 칭찬은 조금만 받겠습니다냥"
- 메시지에 "에러", "버그" 같은 말이 있으면: "폭파시켜버릴 겁니다냥!!!!! 💢" (빨간 말풍선)

`/nyang` 을 입력하면 고양이를 숨기거나 다시 보이게 할 수 있어요.
고양이가 안 보이면 `/nyang debug` 로 앱이 그림을 요청했는지 확인할 수 있어요. (클라우드 세션을 원격으로 볼 때는 앱이 모드 그림을 그리지 않아요. 내 컴퓨터의 Claude Code 세션에서 써 주세요.)
고양이는 두 군데에 나와요:
- **입력창 바로 위 칸**: 매끈한 이미지 고양이와 말풍선
- **입력창 오른쪽 옆**: 대화 위로 떠 있는 도트 펫 (데스크탑 앱의 Code 탭, 터미널)

**고양이를 누르면** 말풍선 대사가 바뀌어요. 연달아 5번 누르면 폭발합니다냥 💢

## 설치

Claude Code 입력창에서 두 줄을 차례로 입력하세요:

```
/plugin marketplace add yooyunwoo/bungeo-nyang
/plugin install bungeo-nyang@bungeo-nyang
```

셸에서:

```
claude plugin marketplace add yooyunwoo/bungeo-nyang
claude plugin install bungeo-nyang@bungeo-nyang
```

설치 후 세션을 새로 시작하세요.

## 대사 바꾸기

`hooks/register.tsx` 의 `LINES` 에 상황별 대사가 있어요.
