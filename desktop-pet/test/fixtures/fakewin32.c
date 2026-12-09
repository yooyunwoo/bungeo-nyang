// 테스트 전용: Windows user32/shell32 와 같은 모양의 함수를 흉내 낸다 (전체 화면 감지 검증용)
#include <stdint.h>
#include <string.h>
typedef struct { long left, top, right, bottom; } RECT;
typedef struct { uint32_t cbSize; RECT rcMonitor; RECT rcWork; uint32_t dwFlags; } MONITORINFO;
static int mode = 0; // 0 일반 창, 1 전체 화면, 2 바탕화면(Progman), 3 게임(QUNS=3), 4 최대화+작업표시줄 자동숨김
static char hwnd_obj, mon_obj;
void set_mode(int m) { mode = m; }
void* GetForegroundWindow(void) { return &hwnd_obj; }
int GetWindowRect(void* h, RECT* r) {
  if (h != &hwnd_obj) return 0;
  if (mode == 0) { r->left = 100; r->top = 100; r->right = 900; r->bottom = 700; }
  else if (mode == 4) { r->left = -8; r->top = -8; r->right = 1928; r->bottom = 1088; }
  else { r->left = 0; r->top = 0; r->right = 1920; r->bottom = 1080; }
  return 1;
}
void* MonitorFromWindow(void* h, uint32_t f) { return &mon_obj; }
int GetMonitorInfoW(void* m, MONITORINFO* i) {
  if (m != &mon_obj || i->cbSize != sizeof(MONITORINFO)) return 0;
  i->rcMonitor.left = 0; i->rcMonitor.top = 0; i->rcMonitor.right = 1920; i->rcMonitor.bottom = 1080;
  i->rcWork = i->rcMonitor; i->rcWork.bottom = 1040;
  return 1;
}
int GetClassNameW(void* h, uint16_t* buf, int max) {
  const char* n = mode == 2 ? "Progman" : "Chrome_WidgetWin_1";
  int len = (int)strlen(n);
  for (int k = 0; k < len && k < max; k++) buf[k] = (uint16_t)n[k];
  return len;
}
int IsZoomed(void* h) { return mode == 4; }
long SHQueryUserNotificationState(int* st) { *st = mode == 3 ? 3 : 1; return 0; }
