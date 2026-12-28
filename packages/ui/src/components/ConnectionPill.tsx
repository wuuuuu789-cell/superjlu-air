// 顶栏连接状态胶囊：一眼看清当前网络通道（校园网 / WebVPN / 需重登 / 离线），点按随时打开连接与重登抽屉。
import { state } from '../app/context.ts';
import { toast, errorText } from '../app/toast.ts';

function openConn() {
  import('../pages/login/connection.tsx').then(
    m => m.openConnectionSheet(),
    e => toast(errorText(e, '无法打开连接面板，请重试'), { kind: 'error' }),
  );
}

function openLoginDirect() {
  import('../pages/login/index.tsx').then(
    m => m.openLogin(),
    e => toast(errorText(e, '登录页加载失败，请重试'), { kind: 'error' }),
  );
}

export function ConnectionPill({ always = false, inline = false, hideNormal = false }: { always?: boolean; inline?: boolean; hideNormal?: boolean }) {
  const st = state.value;
  if (st.demo) return null;
  const route = st.prefs.route;
  const offline = !st.network.online;
  const expired = !!st.account && (st.session.jwxt === 'expired' || (route === 'webvpn' && st.session.vpn === 'expired'));
  const normal = !!st.account && !offline && !expired;

  if (inline) {
    if (!always || !normal) return null;
    const tone = route === 'webvpn' ? 'conn-vpn' : 'conn-ok';
    const text = route === 'webvpn' ? 'VPN' : '校内';
    const label = `当前${route === 'webvpn' ? '校外 WebVPN' : '校园网直连'}，点按切换或重新登录`;
    return (
      <>
        <span aria-hidden="true"> · </span>
        <button type="button" class={'conn-pill conn-inline ' + tone} aria-haspopup="dialog" aria-label={label} onClick={openConn}>
          <span class="conn-dot" aria-hidden="true" />
          <span>{text}</span>
        </button>
      </>
    );
  }

  if (hideNormal && normal) return null;
  if (!always && !expired) return null;

  if (!st.account) {
    return (
      <button type="button" class="conn-pill conn-login" onClick={openLoginDirect} aria-label="登录统一身份认证">
        <span class="conn-dot" aria-hidden="true" />
        <span>登录</span>
      </button>
    );
  }

  const tone = offline ? 'conn-offline' : expired ? 'conn-warn' : route === 'webvpn' ? 'conn-vpn' : 'conn-ok';
  const text = offline ? '离线' : expired ? '需重登' : route === 'webvpn' ? 'VPN' : '校内';
  const label = offline
    ? '设备离线，点按查看连接与登录'
    : expired
      ? '登录已过期，点按重新登录'
      : `当前${route === 'webvpn' ? '校外 WebVPN' : '校园网直连'}，点按切换或重新登录`;

  return (
    <button type="button" class={'conn-pill ' + tone} aria-haspopup="dialog" aria-label={label} onClick={openConn}>
      <span class="conn-dot" aria-hidden="true" />
      <span>{text}</span>
    </button>
  );
}
