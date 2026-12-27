import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { ctx, state } from '../../src/app/context.ts';
import { recoverSession, smartSwitchRoute } from '../../src/app/smartRoute.ts';
import type { AppState, SuperJLU } from '../../src/types.ts';

function mockEnv(route: 'direct' | 'webvpn', items: { name: string; ok: boolean; ms: number | null; detail: string }[], checkResult: 'ok' | 'expired' = 'ok') {
  const routes: ('direct' | 'webvpn')[] = [];
  let checks = 0;
  state.value = {
    account: { username: 'student', name: '测试同学' },
    demo: false,
    network: { online: true, campus: false, lastCheck: null },
    prefs: { route } as AppState['prefs'],
    session: { jwxt: 'ok', vpn: route === 'webvpn' ? 'expired' : 'none', checkedAt: null },
    login: { step: 'idle' },
    vpnLogin: { step: 'idle' },
  } as AppState;
  ctx.app = {
    network: {
      async check() { return { items }; },
      async setRoute(next: 'direct' | 'webvpn') {
        routes.push(next);
        state.value = { ...state.value, prefs: { ...state.value.prefs, route: next } };
      },
    },
    auth: {
      async check() {
        checks++;
        return checkResult;
      },
    },
  } as unknown as SuperJLU;
  return { routes, getChecks: () => checks };
}

test('smartSwitchRoute: 校园网内（教务可达且 WebVPN 门户返回校内导航）自动切回直连', async () => {
  const env = mockEnv('webvpn', [
    { name: '统一认证', ok: true, ms: 10, detail: 'HTTP 200' },
    { name: '教务系统', ok: true, ms: 12, detail: 'HTTP 302' },
    { name: 'WebVPN 门户', ok: false, ms: 15, detail: '当前在校园网内，请用直连' },
  ]);
  assert.equal(await smartSwitchRoute({ silent: true }), 'direct');
  assert.deepEqual(env.routes, ['direct']);
});

test('smartSwitchRoute: 离校后（教务直连不可达且 WebVPN 门户可达）自动切校外 WebVPN', async () => {
  const env = mockEnv('direct', [
    { name: '统一认证', ok: true, ms: 20, detail: 'HTTP 200' },
    { name: '教务系统', ok: false, ms: 3000, detail: '连接超时' },
    { name: 'WebVPN 门户', ok: true, ms: 30, detail: 'HTTP 200' },
  ]);
  assert.equal(await smartSwitchRoute({ silent: true }), 'webvpn');
  assert.deepEqual(env.routes, ['webvpn']);
});

test('smartSwitchRoute: 双端均可达或均不可达时不误切换', async () => {
  const bothOk = mockEnv('webvpn', [
    { name: '教务系统', ok: true, ms: 10, detail: 'HTTP 200' },
    { name: 'WebVPN 门户', ok: true, ms: 10, detail: 'HTTP 200' },
  ]);
  assert.equal(await smartSwitchRoute({ silent: true }), null);
  assert.deepEqual(bothOk.routes, []);

  const bothFail = mockEnv('direct', [
    { name: '教务系统', ok: false, ms: 3000, detail: '连接超时' },
    { name: 'WebVPN 门户', ok: false, ms: 3000, detail: '连接超时' },
  ]);
  assert.equal(await smartSwitchRoute({ silent: true }), null);
  assert.deepEqual(bothFail.routes, []);
});

test('recoverSession: 过期时先智能切换通道并静默完成 auth.check()', async () => {
  const env = mockEnv('webvpn', [
    { name: '教务系统', ok: true, ms: 10, detail: 'HTTP 302' },
    { name: 'WebVPN 门户', ok: false, ms: 12, detail: '当前在校园网内，请用直连' },
  ], 'ok');
  assert.equal(await recoverSession({ silentToast: true }), true);
  assert.deepEqual(env.routes, ['direct']);
  assert.equal(env.getChecks(), 1);
});
