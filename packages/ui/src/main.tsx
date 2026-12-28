// 启动：识别宿主 → info → 平台属性 → 核心 init（只读本机存储，不联网）→ 首帧渲染 → ui.ready。
import { render } from 'preact';
import { effect } from '@preact/signals';
import '../../design/generated/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/shell.css';
import './pages/schedule/schedule.css';
import type { FakeSeed } from './fake/index.ts';
import type { AppInfo, HostBridge, HostEvent } from './types.ts';
import { detectHostKind, createHost } from './bridge/index.ts';
import { bindApp, info, sel, state, viewport, startClock, setNowSource, ctx, onScopeChange, navMode, loadVpnBannerDismissed, loadGlassMode, setGlassMode, type GlassMode } from './app/context.ts';
import { startTheme, systemScheme } from './app/theme.ts';
import { startKeys, runCommand } from './app/keys.ts';
import { SYNC_TOAST } from './app/syncResult.ts';
import { dismissKey, toast } from './app/toast.ts';
import { back, nav, openDeepLink, currentHash, goTab } from './app/nav.ts';
import { closeTop } from './app/overlay.ts';
import { Shell } from './app/Shell.tsx';
import { loadScheduleView } from './pages/schedule/index.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import type { BootPhase } from './app/bootError.ts';
import { noticeStorageReset } from './app/storageReset.ts';
import { loadTextSize, startTextScale } from './app/fontScale.ts';
import { dockOnboarded, loadDockPrefs, setDockMiddle, type OptionalDockTab } from './app/dockPrefs.ts';
import { rehome } from './app/nav.ts';

const root = document.documentElement;

function applySafe(s: AppInfo['safeArea']) {
  for (const k of ['top', 'right', 'bottom', 'left'] as const) root.style.setProperty('--host-safe-' + k, Math.max(0, +s[k] || 0) + 'px');
}
function applyPlatform(i: AppInfo) {
  root.dataset.platform = i.platform;
  root.dataset.form = i.platform === 'ios' || i.platform === 'android' || i.platform === 'wechat' ? 'mobile' : 'desktop';
  root.toggleAttribute('data-reduce-motion', i.reduceMotion);
  applySafe(i.safeArea);
}

const KEEPALIVE_MS = 10 * 60 * 1000, RESUME_MS = 3 * 60 * 1000, EXPIRED_MS = 15_000, ALERT_POLL_MS = 30 * 60 * 1000;
let lastKeepaliveAt = Date.now(), lastAlertPollAt = Date.now(), keepalivePending = false;
let lastNetOnline: boolean | null = null, lastNetKind: string | null = null, pendingNetChange = false;
let netTimer: ReturnType<typeof setTimeout> | null = null;

/** 前台保活、切网智能适配与提醒巡检（遵守 ui-P7 不在「更多」页发请求）。 */
function maybeKeepalive(fromResume = false, netChanged = false) {
  if (keepalivePending || document.visibilityState === 'hidden') return;
  const nowMs = Date.now(), st = state.peek();
  if (!st?.account || st.demo || !st.network.online || nav.value.tab === 'more' || st.login.step !== 'idle' || st.vpnLogin.step !== 'idle') return;
  const expired = st.session.jwxt === 'expired' || (st.prefs.route === 'webvpn' && st.session.vpn === 'expired');
  const net = netChanged || pendingNetChange, elapsed = nowMs - lastKeepaliveAt;
  const needKeep = net || elapsed >= KEEPALIVE_MS || (fromResume && (elapsed >= RESUME_MS || (expired && elapsed >= EXPIRED_MS)));
  const wantG = !!st.prefs.gradeNotify, wantN = !!st.prefs.noticeNotify;
  const needAlert = (wantG || wantN) && nowMs - lastAlertPollAt >= ALERT_POLL_MS;
  if (!needKeep && !needAlert) return;
  keepalivePending = true;
  if (net) pendingNetChange = false;
  if (needKeep) lastKeepaliveAt = nowMs;
  if (needAlert) lastAlertPollAt = nowMs;
  void (async () => {
    if (needKeep) await import('./app/smartRoute.ts').then(m => m.recoverSession({ netChanged: net })).catch(() => {});
    if (needAlert) {
      if (wantG) await ctx.app.sync.module('grades').catch(() => {});
      if (wantN) await ctx.app.notices.refresh().catch(() => {});
    }
  })().finally(() => { keepalivePending = false; });
}

/** 宿主事件 → UI 行为。返回键顺序：浮层 → 子页出栈 → 回课表 → 交还原生（退到后台）。 */
function onHostEvent(host: HostBridge, e: HostEvent, tick: () => void) {
  switch (e.type) {
    case 'back': host.back?.handled(closeTop() || back()); break;
    case 'deepLink': openDeepLink(e.url); break;
    case 'command': void runCommand(e.name); break;
    case 'colorScheme': systemScheme.value = e.value; break;
    case 'network': {
      const kind = e.kind ?? null;
      const changed = (lastNetOnline === false && e.online) || (lastNetKind !== null && e.online && kind !== null && lastNetKind !== kind);
      lastNetOnline = e.online;
      if (kind !== null) lastNetKind = kind;
      if (changed) {
        if (document.visibilityState === 'hidden') pendingNetChange = true;
        else { if (netTimer) clearTimeout(netTimer); netTimer = setTimeout(() => { netTimer = null; maybeKeepalive(false, true); }, 800); }
      }
      break;
    }
    case 'resume': tick(); void refreshInfo(host); maybeKeepalive(true); break;
    default: break;
  }
}

/**
 * 回到前台时重读 host.info()（FE2 遗留）：Linux 外壳的托盘/通知守护进程可能晚于界面就绪才探测到，能力在 resume 之后才齐；
 * 系统字号、减少动态效果、安全区也可能在后台时被改。只在有变化时更新；读失败就沿用旧值（不影响使用）。
 */
async function refreshInfo(host: HostBridge) {
  let next: AppInfo;
  try { next = await host.info(); } catch { return; }
  if (!next || typeof next !== 'object' || !Array.isArray(next.capabilities)) return;
  const cur = info.value;
  const key = (i: AppInfo) => JSON.stringify([i.capabilities, i.reduceMotion, i.safeArea, (i as { textScale?: unknown }).textScale]);
  if (key(cur) === key(next)) return;
  info.value = { ...cur, ...next, platform: cur.platform };
  applyPlatform(info.value);
}

// 启动进度：失败时错误页据此说明原因，并决定能否通知宿主（ui.failed）与提供「重置本地数据」
let phase: BootPhase = 'host', bootHost: HostBridge | null = null, bootInfo: AppInfo | null = null;

async function boot() {
  const kind = detectHostKind();
  const corePromise = import('#core'); // 与宿主握手并行下载核心块
  corePromise.catch(() => {}); // 宿主握手先失败时不要再多一个未处理的 rejection；真正的错误在下面 await 时处理
  const host = await createHost(kind, applySafe);
  bootHost = host;
  const i = await host.info();
  bootInfo = i;
  info.value = i;
  applyPlatform(i);
  // 手机的系统级部件各按自己的设计规范（iOS = HIG，Android = Material 3，Windows = Fluent，Linux = GNOME）：只载入本平台那一份，与核心初始化并行，首帧前生效；载入失败就用共用样式
  const skin = (i.platform === 'ios' ? import('./platform/ios.ts') : i.platform === 'android' ? import('./platform/android.ts') : i.platform === 'windows' ? import('./platform/windows.ts') : i.platform === 'linux' ? import('./platform/linux.ts') : i.capabilities.includes('native-sidebar') ? import('./platform/macos.ts') : Promise.resolve(null)).then(m => m?.start(host)).catch(() => {});
  // 字号档位、视图偏好、自定义底栏与玻璃质感偏好与核心并行读取，首帧前生效
  const textSizeLoaded = loadTextSize(host), viewLoaded = loadScheduleView(host), dockLoaded = loadDockPrefs(host), vpnBannerLoaded = loadVpnBannerDismissed(host), glassLoaded = loadGlassMode(host);
  startTextScale();
  // 只有 mock 宿主（浏览器开发/测试）才传这些；seed/latency 是 FakeApp 专有，真实核心只认 now（多余字段被忽略）。
  // __SJ_MOCK__：packages/ui 自己的构建（npm run build/test/perf/smoke）为 true；平台发布构建（options() 默认）为 false，整段被剔除。
  let opts: { now?: () => Date; seed?: FakeSeed; latency?: number } = {};
  if ((__SJ_MOCK__ || __SJ_DEV__) && kind === 'mock') {
    const q = new URLSearchParams(location.search);
    // 开发/截图/测试：?seed=student|demo|empty|loading|error|noterm&now=2026-10-27T10:20:00%2B08:00&latency=0
    const nowQ = q.get('now'), off = nowQ ? Date.parse(nowQ) - Date.now() : 0;
    const now = () => new Date(Date.now() + off);
    if (nowQ && Number.isFinite(off)) setNowSource(now);
    opts = { now, seed: (q.get('seed') as FakeSeed | null) ?? 'student', latency: q.has('latency') ? +q.get('latency')! : 450 };
  }
  phase = 'core-load';
  const { createSuperJLU } = await corePromise;
  phase = 'init';
  const app = createSuperJLU(host, opts);
  await Promise.all([app.init(), textSizeLoaded, viewLoaded, dockLoaded, vpnBannerLoaded, glassLoaded, skin]);
  phase = 'render';
  bindApp(host, app);
  // UI9-1 / UI9-3：换档案（退出登录、换账号、进出演示）或换学期 → 收起属于旧档案/学期的撤销提示；换档案还收起旧同步任务的提示
  onScopeChange(profile => { dismissKey('overlay-undo'); if (profile) dismissKey(SYNC_TOAST); });
  // 契约 v1.3：宿主重置了无法解密的本机数据 → 核心置 AppState.storageReset（持久，等确认）→ 一次性提示，看过后 dismissStorageReset
  const reset = sel(s => s.storageReset);
  effect(() => {
    if (!reset.value) return;
    const dismiss = () => ctx.app.notices.dismissStorageReset?.();
    // 已经重新登录过（上次提示没看完就退出、之后登录了）：不再说"请重新登录"，直接确认。核心重置时先清空档案再置字段，所以刚重置时一定未登录。
    if (state.peek().account) { try { void Promise.resolve(dismiss()).catch(() => {}); } catch { /* 下次启动再确认 */ } }
    else noticeStorageReset(dismiss);
  });
  const tick = startClock();
  startTheme();
  startKeys(i.platform === 'macos' || i.platform === 'ios' || (i.platform === 'web-dev' && /Mac/.test(navigator.platform)));
  host.on(e => onHostEvent(host, e, tick));
  document.addEventListener('visibilitychange', () => maybeKeepalive(true));
  setInterval(() => maybeKeepalive(), KEEPALIVE_MS);
  addEventListener('resize', () => { viewport.value = { w: innerWidth, h: innerHeight }; });
  viewport.value = { w: innerWidth, h: innerHeight };

  // 浏览器开发态：地址栏 #/tab 与导航同步，便于刷新与分享链接
  if ((__SJ_MOCK__ || __SJ_DEV__) && kind === 'mock') {
    if (location.hash.length > 2) openDeepLink(location.hash);
    addEventListener('hashchange', () => { if (location.hash !== currentHash()) openDeepLink(location.hash); });
    nav.subscribe(() => { const h = currentHash(); if (location.hash !== h) history.replaceState(null, '', h); });
    // 浏览器里模拟 Android 返回键：Alt+Backspace
    addEventListener('keydown', e => { if (e.altKey && e.key === 'Backspace') { e.preventDefault(); if (!(closeTop() || back())) goTab('schedule'); } });
    // Mac 本地 Android 演示台实时控制消息（仅同源父窗体）
    addEventListener('message', e => {
      if (e.origin !== location.origin || !e.data || typeof e.data !== 'object') return;
      const msg = e.data as { type?: string; tabs?: OptionalDockTab[]; theme?: 'light' | 'dark' | 'system'; glass?: GlassMode; tab?: string; kind?: 'grade' | 'notice' };
      if (msg.type === 'sj-demo:dock' && Array.isArray(msg.tabs)) { setDockMiddle(host, msg.tabs); rehome(); }
      else if (msg.type === 'sj-demo:theme' && msg.theme) { void app.settings.set('theme', msg.theme); }
      else if (msg.type === 'sj-demo:glass' && (msg.glass === 'standard' || msg.glass === 'clear')) { setGlassMode(msg.glass); }
      else if (msg.type === 'sj-demo:tab' && msg.tab) { openDeepLink('#/' + msg.tab); }
      else if (msg.type === 'sj-demo:onboarding') { void import('./components/DockCustomize.tsx').then(m => m.openDockCustomize(true)); }
      else if (msg.type === 'sj-demo:test-notify') {
        const st = state.peek();
        if (msg.kind === 'grade') {
          if (!st.prefs.gradeNotify) { toast('请先开启「新成绩公布提醒」'); return; }
          void host.notify.show({ id: 'demo-grade-' + Date.now(), title: '新成绩公布：人工智能原理', body: '96 · 3 学分 · 绩点 4.0', threadId: 'grades', deepLink: 'superjlu://tab/grades' });
        } else if (msg.kind === 'notice') {
          if (!st.prefs.noticeNotify) { toast('请先开启「关注校内通知提醒」'); return; }
          void host.notify.show({ id: 'demo-notice-' + Date.now(), title: '关注通知：推免 / 奖学金', body: '关于开展 2026–2027 学年本科生国家奖学金评审工作的通知', threadId: 'notices', deepLink: 'superjlu://tab/notices' });
        }
      }
    });
  }

  const el = document.getElementById('app')!;
  // 根部兜底（UI4-P2-3）：各页/子页/浮层各有自己的错误边界；这里只接外壳本身的渲染异常，给一个能重新载入的卡片而不是白屏
  render(<ErrorBoundary where="SuperJLU 界面" exit={{ label: '重新载入', run: () => location.reload() }}><Shell /></ErrorBoundary>, el);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    root.dataset.ready = '1'; // bench 约定：首屏就绪 data-ready="1"（document.documentElement.dataset.ready === '1'）
    host.ui.ready().catch(() => {});
    // 真实移动端首次进入，或演示台显式 ?onboarding=1 时，弹出自定义底部导航欢迎面板
    const wantOnboard = navMode.value === 'tabs' && !dockOnboarded.value && (kind !== 'mock' || new URLSearchParams(location.search).get('onboarding') === '1');
    if (wantOnboard) {
      setTimeout(() => { void import('./components/DockCustomize.tsx').then(m => m.openDockCustomize(true)); }, 320);
    }
    if (kind !== 'mock' && i.platform !== 'ios' && i.platform !== 'wechat') {
      setTimeout(() => { const s = state.peek(); if (s && !s.demo && s.network.online && s.prefs.updateChannel !== 'off') void app.update.check().catch(() => {}); }, 4000);
    }
  }));
  if (__SJ_DEV__) Object.assign(window, { __sj: { host, app, nav, ctx } });
}

boot().catch(err => {
  console.error(err);
  // 错误页带重新启动 / 导出诊断 / 重置本地数据（二次确认），画完后通知宿主 ui.failed 撤下启动遮罩。
  // 只有失败时才需要，按需加载（不进首屏）；连它也加载不了（资源整体损坏）时，退回一行纯文本并照样通知宿主。
  import('./app/bootError.ts').then(m => m.showBootError({ phase, err, host: bootHost, info: bootInfo }), () => {
    const app = document.getElementById('app');
    if (app && !root.dataset.failed) { root.dataset.failed = phase; app.textContent = 'SuperJLU 没能启动：应用组件没有加载成功。请完全退出后重新打开；如果一直失败，请更新或重新安装 SuperJLU。'; }
    bootHost?.ui.failed?.(phase).catch(() => {});
  });
});
