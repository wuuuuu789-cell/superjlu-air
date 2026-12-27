// 连接与登录快捷抽屉：按需加载（不进首屏），让用户在任意页面一键查看会话状态、切换直连/WebVPN、立即重新登录或验证会话。
import { useState } from 'preact/hooks';
import { ctx, state } from '../../app/context.ts';
import { goTab, push } from '../../app/nav.ts';
import { runCommand } from '../../app/keys.ts';
import { toast } from '../../app/toast.ts';
import { Banner, Button, Icon, ListGroup, ListRow, Segmented, Spinner, openSheet } from '../../components/index.ts';
import { adoptCss } from './css.ts';
import { classify } from './errors.ts';
import { openLogin } from './index.tsx';
import type { LoginRoute } from './logic.ts';
import sharedCss from './shared.css' with { type: 'text' };

adoptCss('pages-b', sharedCss as string);

const ROUTE_OPTS: { value: LoginRoute; label: string }[] = [
  { value: 'direct', label: '校园网直连' },
  { value: 'webvpn', label: '校外 WebVPN' },
];

let current: { close(): void; result: Promise<void> } | null = null;

export function openConnectionSheet(): Promise<void> {
  if (current) return current.result;
  const h = openSheet<void>({
    title: '连接与登录',
    label: '管理网络连接与重新登录',
    content: close => <ConnectionPanel close={close} />,
  });
  current = h;
  void h.result.finally(() => { current = null; });
  return h.result;
}

function stateBadge(s: string): { cls: string; text: string } {
  if (s === 'ok') return { cls: 'pill-ok', text: '正常' };
  if (s === 'expired') return { cls: 'pill-warn', text: '已过期' };
  if (s === 'checking') return { cls: 'pill-mute', text: '检查中' };
  return { cls: 'pill-mute', text: '未连接' };
}

function ConnectionPanel({ close }: { close(): void }) {
  const st = state.value;
  const [checking, setChecking] = useState(false);
  const [switching, setSwitching] = useState(false);
  const route = st.prefs.route;
  const jwxtExpired = !!st.account && !st.demo && st.session.jwxt === 'expired';
  const vpnExpired = !!st.account && !st.demo && route === 'webvpn' && st.session.vpn === 'expired';
  const needsRelogin = jwxtExpired || vpnExpired;
  const jwxtBadge = stateBadge(st.session.jwxt);
  const vpnBadge = stateBadge(st.session.vpn);

  async function switchRoute(next: LoginRoute) {
    if (next === route || switching) return;
    setSwitching(true);
    try {
      await ctx.app.network.setRoute(next);
      toast(next === 'webvpn' ? '已切换到校外 WebVPN' : '已切换到校园网直连', { kind: 'ok' });
    } catch (e) {
      toast(classify(e).text, { kind: 'error' });
    } finally {
      setSwitching(false);
    }
  }

  async function verify() {
    if (checking || !st.account) return;
    setChecking(true);
    try {
      const { recoverSession } = await import('../../app/smartRoute.ts');
      const ok = await recoverSession({ throwOnError: true });
      toast(ok ? '连接与会话已恢复正常' : '需要学校二次验证，请点上方「重新连接 / 登录」', { kind: ok ? 'ok' : 'error' });
    } catch (e) {
      toast(classify(e).text, { kind: 'error' });
    } finally {
      setChecking(false);
    }
  }

  function relogin(targetRoute: LoginRoute = route) {
    close();
    void openLogin({ route: targetRoute, reason: needsRelogin ? 'expired' : null });
  }

  function openDiag() {
    close();
    goTab('more');
    push({ name: 'network' }, 'more');
  }

  return (
    <div class="stack conn-sheet">
      {!st.network.online && (
        <Banner kind="offline" title="当前设备离线">已保留本地缓存数据，恢复网络后可随时同步或重新登录。</Banner>
      )}
      {needsRelogin && (
        <Banner kind="warn" title={vpnExpired && !jwxtExpired ? 'WebVPN 会话已过期' : '登录会话已失效'}>
          点击下方「重新登录」即可恢复同步；已记住密码的账号无需重复输入。
        </Banner>
      )}

      <div class="conn-route-box">
        <span class="field-label t-footnote">连接通道</span>
        <Segmented label="连接通道" value={route} options={ROUTE_OPTS} onChange={v => void switchRoute(v)} />
        <p class="note">切网时自动适配校内直连 / 校外 WebVPN，息屏恢复时自动静默续期；仅学校要求微信二次认证时需手动验证。</p>
      </div>

      <ListGroup header="当前状态">
        <ListRow icon="user" title="登录账号" value={st.account ? (st.account.name ?? st.account.username) : '未登录'} />
        <ListRow icon="schedule" title="教务系统会话" trailing={<span class={jwxtBadge.cls}>{jwxtBadge.text}</span>} />
        <ListRow icon="globe" title="应用内 WebVPN" trailing={<span class={vpnBadge.cls}>{vpnBadge.text}</span>} />
      </ListGroup>

      <div class="conn-actions">
        {!st.account || needsRelogin ? (
          <Button variant="primary" size="lg" block icon="user" onClick={() => relogin(vpnExpired ? 'webvpn' : route)}>
            {st.account ? (vpnExpired ? '重新连接 WebVPN' : '重新登录') : '立即登录'}
          </Button>
        ) : (
          <Button variant="primary" size="lg" block icon="sync" disabled={!st.network.online} onClick={() => { close(); void runCommand('sync'); }}>
            立即同步最新数据
          </Button>
        )}
        {st.account && (
          <div class="conn-sub-actions">
            {!needsRelogin ? (
              <Button variant="secondary" icon="user" onClick={() => relogin(route)}>
                重新登录
              </Button>
            ) : (
              <Button variant="secondary" icon="sync" disabled={!st.network.online} onClick={() => { close(); void runCommand('sync'); }}>
                立即同步
              </Button>
            )}
            <Button variant="secondary" icon="check" loading={checking} disabled={!st.network.online} onClick={() => void verify()}>
              静默续期
            </Button>
            <Button variant="secondary" icon="globe" onClick={openDiag}>
              连接诊断
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
