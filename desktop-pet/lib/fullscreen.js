// 전체 화면 프로그램(게임, 동영상, 발표 등)이 앞에 있는지 알아낸다. (Windows 전용)
// PowerShell 같은 외부 프로세스를 띄우지 않고 koffi 로 user32/shell32 를 직접 불러서 가볍게 확인한다.
// 1.5초마다 함수 몇 개만 부르므로 CPU 사용은 거의 없다. 실패하면 조용히 기능을 끈다.

const IGNORE_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Windows.UI.Core.CoreWindow'])
// SHQueryUserNotificationState: 3 = D3D 전체 화면(게임), 4 = 프레젠테이션 모드
const QUNS_FULLSCREEN = new Set([3, 4])

function loadWin32(libs = { user32: 'user32.dll', shell32: 'shell32.dll' }) {
  const koffi = require('koffi')
  const user32 = koffi.load(libs.user32)
  const shell32 = koffi.load(libs.shell32)
  const RECT = koffi.struct('BN_RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' })
  koffi.struct('BN_MONITORINFO', { cbSize: 'uint32', rcMonitor: RECT, rcWork: RECT, dwFlags: 'uint32' })
  return {
    GetForegroundWindow: user32.func('void* __stdcall GetForegroundWindow()'),
    GetWindowRect: user32.func('bool __stdcall GetWindowRect(void* hWnd, _Out_ BN_RECT* rect)'),
    MonitorFromWindow: user32.func('void* __stdcall MonitorFromWindow(void* hWnd, uint32 flags)'),
    GetMonitorInfoW: user32.func('bool __stdcall GetMonitorInfoW(void* hMonitor, _Inout_ BN_MONITORINFO* info)'),
    GetClassNameW: user32.func('int __stdcall GetClassNameW(void* hWnd, _Out_ uint16_t* buf, int max)'),
    IsZoomed: user32.func('bool __stdcall IsZoomed(void* hWnd)'),
    SHQueryUserNotificationState: shell32.func('long __stdcall SHQueryUserNotificationState(_Out_ int* state)'),
    koffi,
  }
}

// 순수 판정 함수 (테스트용)
function coversMonitor(win, mon) {
  return win.left <= mon.left && win.top <= mon.top && win.right >= mon.right && win.bottom >= mon.bottom
}

function createFullscreenWatcher({ intervalMs = 1500, isOwnWindow = () => false, onChange, platform = process.platform, libs }) {
  if (platform !== 'win32') return { supported: false, reason: 'Windows 에서만 지원합니다', stop() {}, get fullscreen() { return false } }
  let api
  try { api = loadWin32(libs) } catch (err) {
    return { supported: false, reason: '시스템 기능을 불러오지 못했습니다: ' + err.message, stop() {}, get fullscreen() { return false } }
  }
  let current = false, timer = null
  const cls = new Uint16Array(64)

  function check() {
    try {
      const st = [0]
      if (api.SHQueryUserNotificationState(st) === 0 && QUNS_FULLSCREEN.has(st[0])) return true
      const hwnd = api.GetForegroundWindow()
      if (!hwnd) return false
      const addr = api.koffi.address(hwnd)
      if (isOwnWindow(addr)) return current // 고양이 자신을 눌렀을 때는 상태 유지
      const n = api.GetClassNameW(hwnd, cls, cls.length)
      const className = String.fromCharCode(...cls.subarray(0, Math.max(0, n)))
      if (IGNORE_CLASSES.has(className)) return false
      const rect = {}
      if (!api.GetWindowRect(hwnd, rect)) return false
      const mon = api.MonitorFromWindow(hwnd, 2 /* MONITOR_DEFAULTTONEAREST */)
      const info = { cbSize: api.koffi.sizeof('BN_MONITORINFO'), rcMonitor: {}, rcWork: {}, dwFlags: 0 }
      if (!api.GetMonitorInfoW(mon, info)) return false
      if (!coversMonitor(rect, info.rcMonitor)) return false
      // 작업 표시줄 자동 숨김 + 최대화 창은 테두리만큼 모니터 밖으로 삐져나온다 → 전체 화면 아님
      if (api.IsZoomed(hwnd) && rect.left < info.rcMonitor.left) return false
      return true
    } catch {
      return false
    }
  }

  timer = setInterval(() => {
    const fs = check()
    if (fs !== current) { current = fs; onChange(fs) }
  }, intervalMs)
  timer.unref?.()

  return { supported: true, reason: '', stop() { clearInterval(timer) }, get fullscreen() { return current } }
}

module.exports = { createFullscreenWatcher, coversMonitor }
