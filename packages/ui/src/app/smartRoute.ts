// 校内外智能双通道适配与静默续期（按需加载，不进首屏）。
import { ctx, state } from './context.ts';
import { toast } from './toast.ts';
import type { Prefs } from '../types.ts';

type Route = Prefs['route'];
let inflight: Promise<Route | null> | null = null;

function canAuto() {
  const st = state.peek();
  return !!st && !!st.account && !st.demo && st.network.online && st.login.step === 'idle' && st.vpnLogin.step === 'idle';
}

export function smartSwitchRoute(opts: { silent?: boolean } = {}): Promise<Route | null> {
  if (inflight) return inflight;
  if (!canAuto()) return Promise.resolve(null);
  const before = state.peek().prefs.route;
  return inflight = (async (): Promise<Route | null> => {
    const res = await ctx.app.network.check().catch(() => null);
    if (!res?.items?.length || !canAuto() || state.peek().prefs.route !== before) return null;
    const directOk = res.items.some(i => i.name === '教务系统' && i.ok);
    const vpnOk = res.items.some(i => i.name === 'WebVPN 门户' && i.ok);
    const next: Route | null = before === 'webvpn' && directOk && !vpnOk ? 'direct' : before === 'direct' && !directOk && vpnOk ? 'webvpn' : null;
    if (!next) return null;
    await ctx.app.network.setRoute(next);
    if (!opts.silent) toast(next === 'direct' ? '检测到校园网，已切回校内直连' : '已离校，自动切换校外 WebVPN', { kind: 'ok' });
    return next;
  })().catch(() => null).finally(() => { inflight = null; });
}

export async function recoverSession(opts: { netChanged?: boolean; silentToast?: boolean; throwOnError?: boolean } = {}): Promise<boolean> {
  if (!canAuto()) return false;
  const st = state.peek();
  if (opts.netChanged || st.session.jwxt === 'expired' || (st.prefs.route === 'webvpn' && st.session.vpn === 'expired')) {
    await smartSwitchRoute({ silent: opts.silentToast });
  }
  let err: unknown;
  try {
    if (await ctx.app.auth.check() === 'ok') return true;
  } catch (e) { err = e; }
  if (await smartSwitchRoute({ silent: opts.silentToast })) {
    try { return (await ctx.app.auth.check()) === 'ok'; } catch (e) { err = e; }
  }
  if (err && opts.throwOnError) throw err;
  return false;
}
