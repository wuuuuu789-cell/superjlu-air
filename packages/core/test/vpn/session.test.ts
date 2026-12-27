import assert from 'node:assert/strict';
import test from 'node:test';
import { createNetwork } from '../../src/net/index.ts';
import { openVpn } from '../../src/vpn/session.ts';
import { NetworkError } from '../../src/internal.ts';
import { CookieJar, Transport } from '../../src/net/index.ts';
import { VPN_SERVICE } from '../../src/vpn/route.ts';
import { createFixtureServer } from '../net/flow-fixtures.ts';

test('core-B10 validates the VPN portal before switching and keeps CAS out of VPN storage', async () => {
  const fake = createFixtureServer();
  const net = createNetwork(fake.host, fake.persist);
  assert.equal((await net.vpn.start('student', 'good', false)).step, 'need-second-factor');
  assert.equal(net.client.route, 'direct');
  assert.equal(new URL(fake.requests[0].url).searchParams.get('service'), VPN_SERVICE);
  assert.equal((await net.vpn.sendCode()).step, 'code-sent');
  assert.deepEqual(await net.vpn.verify('123456'), { step: 'success', username: 'student' });
  assert.equal(net.client.route, 'webvpn');
  assert.ok(fake.confirmedVpn);
  assert.ok(fake.storage.get('session').vpn.cookies.every(cookie => cookie.domain === 'vpn.jlu.edu.cn'));
  assert.ok(fake.storage.get('session').cas.cookies.some(cookie => cookie.name === 'CASTGC'));
  assert.equal((await net.client.emap('wdkb', 'modules/fixture/read.do')).code, '0');
  const restored = createNetwork(fake.host, fake.persist);
  await restored.restore();
  assert.equal(restored.client.route, 'webvpn');
  assert.equal((await restored.client.emap('wdkb', 'modules/fixture/read.do')).code, '0');
  await restored.setRoute('direct');
  assert.equal(restored.client.route, 'direct');
});

test('an accepted OTP can continue via VPN after a failed direct ticket callback', async () => {
  const fake = createFixtureServer();
  fake.failTicketCallback = true;
  const net = createNetwork(fake.host, fake.persist);
  assert.equal((await net.auth.start('student', 'good', false)).step, 'need-second-factor');
  assert.equal((await net.auth.sendCode()).step, 'code-sent');
  const result = await net.auth.verify('123456');
  assert.equal(result.error?.code, 'need-vpn');
  assert.match(result.error.message, /无需重发验证码/);
  assert.equal(net.client.route, 'direct');
  await net.connectVpn();
  assert.equal(net.client.route, 'webvpn');
  assert.equal(fake.otpSubmissions, 1);
  assert.equal(fake.sends, 2);
});


test('core-B23：WebVPN 门户 HTTP 503 保留状态码并报告服务端故障', async () => {
  const fake = createFixtureServer();
  const request = fake.host.http.request;
  fake.host.http.request = async req => new URL(req.url).hostname === 'vpn.jlu.edu.cn'
    ? { status: 503, body: '', headers: [], url: req.url }
    : request(req);
  const net = createNetwork(fake.host, fake.persist);
  fake.requireSecondFactor = false;
  assert.equal((await net.auth.start('student', 'good', false)).step, 'success');
  const jar = new CookieJar();
  jar.import(fake.storage.get('session').cas);
  await assert.rejects(openVpn(new Transport(fake.host), jar), (error: unknown) =>
    error instanceof NetworkError && error.status === 503 && /HTTP 503/.test(error.message));
});

test('WebVPN 过期但 CAS 仍有效时自动静默续期并恢复业务请求（含教务同时过期双重恢复）', async () => {
  const fake = createFixtureServer();
  fake.requireSecondFactor = false;
  const net = createNetwork(fake.host, fake.persist);
  assert.deepEqual(await net.vpn.start('student', 'good', true), { step: 'success', username: 'student' });
  assert.equal(net.client.route, 'webvpn');
  assert.equal((await net.client.emap('wdkb', 'modules/fixture/read.do')).code, '0');

  // 仅 WebVPN 会话过期：自动通过 CAS 重建 WebVPN 隧道，业务请求无感成功
  fake.invalidateVpn();
  assert.equal((await net.client.emap('wdkb', 'modules/fixture/read.do')).code, '0');
  assert.equal(net.session().vpn, 'ok');

  // WebVPN 与教务会话同时过期但 CAS 有效：先静默续 WebVPN，再静默续教务
  fake.invalidateVpn();
  fake.invalidateJwxt();
  assert.equal((await net.client.emap('wdkb', 'modules/fixture/read.do')).code, '0');
  assert.equal(net.session().vpn, 'ok');
  assert.equal(net.session().jwxt, 'ok');

  // 重启实例后，静默续期产生的新 WebVPN 与教务 Cookie 均已正确落盘，不会回滚成旧会话
  const reopened = createNetwork(fake.host, fake.persist);
  await reopened.restore();
  assert.equal(reopened.client.route, 'webvpn');
  assert.equal((await reopened.client.emap('wdkb', 'modules/fixture/read.do')).code, '0');

  // WebVPN 与 CAS 均失效但已记住密码且学校免二次认证：后台静默密码重连成功
  fake.invalidateVpn();
  fake.allowCas = false;
  assert.equal((await reopened.client.emap('wdkb', 'modules/fixture/read.do')).code, '0');
  assert.equal(reopened.session().vpn, 'ok');

  // WebVPN 与 CAS 均失效且学校要求微信二次认证：绝不静默发码，正确标记 VPN 过期并报错 need-vpn
  fake.invalidateVpn();
  fake.allowCas = false;
  fake.requireSecondFactor = true;
  const sendsBefore = fake.sends;
  await assert.rejects(reopened.client.emap('wdkb', 'modules/fixture/read.do'), (error: unknown) =>
    error instanceof NetworkError && error.kind === 'need-vpn');
  assert.equal(reopened.session().vpn, 'expired');
  assert.equal(fake.sends, sendsBefore);
});

test('完整 Core（带 replacementFence 栅栏）下：WebVPN 单独过期、双重过期与 auth.check() 均不自相冲突，且新 Cookie 持久保存', async () => {
  const { createSuperJLU } = await import('../../src/index.ts');
  const { makeCasHost } = await import('../app/fake.ts');
  const fake = createFixtureServer();
  fake.requireSecondFactor = false;
  const disk = makeCasHost();
  const host = { ...disk.host, http: fake.host.http, image: fake.host.image };
  const app = createSuperJLU(host);
  await app.init();
  assert.deepEqual(await app.vpn.start('student', 'good', true), { step: 'success', username: 'student' });
  assert.equal(app.state.get().prefs.route, 'webvpn');
  assert.equal(app.state.get().session.vpn, 'ok');

  // 1) 仅 WebVPN 过期时，auth.check() 静默续期 VPN 后落盘不应被旧 replacementFence 拒绝
  fake.invalidateVpn();
  assert.equal(await app.auth.check(), 'ok');
  assert.equal(app.state.get().session.vpn, 'ok');
  assert.equal(app.state.get().session.jwxt, 'ok');

  // 2) WebVPN 与 JWXT 同时过期时，auth.check() 一次完成双重恢复且新会话持久化
  fake.invalidateVpn();
  fake.invalidateJwxt();
  assert.equal(await app.auth.check(), 'ok');
  assert.equal(app.state.get().session.vpn, 'ok');
  assert.equal(app.state.get().session.jwxt, 'ok');

  // 3) 冷启动重新打开 App，继续 check() 无需重新登录
  const app2 = createSuperJLU(host);
  await app2.init();
  assert.equal(app2.state.get().prefs.route, 'webvpn');
  assert.equal(await app2.auth.check(), 'ok');
  assert.equal(app2.state.get().session.vpn, 'ok');
});

test('校园网 DNS 分裂场景：vpn.jlu.edu.cn 返回 vpn.html 或 nginx 404 时正确识别不可用', async () => {
  const { createNetworkModule } = await import('../../src/network/index.ts');
  const { makeHost } = await import('../app/fake.ts');
  const { host } = makeHost();
  host.http.request = async req => {
    const u = new URL(req.url);
    if (u.hostname === 'vpn.jlu.edu.cn' && u.pathname === '/') {
      return { status: 302, url: req.url, headers: [['location', 'vpn.html']], body: '' };
    }
    if (u.hostname === 'vpn.jlu.edu.cn' && u.pathname === '/vpn.html') {
      return { status: 200, url: req.url, headers: [['content-type', 'text/html']],
        body: Buffer.from('<body onload="parent.location=\'https://nic.jlu.edu.cn/info/1016/2037.htm\'">').toString('base64') };
    }
    if (u.hostname === 'vpn.jlu.edu.cn') {
      return { status: 404, url: req.url, headers: [['content-type', 'text/html']],
        body: Buffer.from('<html><head><title>404 Not Found</title></head><body><center>nginx/1.19.10</center></body></html>').toString('base64') };
    }
    return { status: 200, url: req.url, headers: [], body: '' };
  };
  const net = createNetworkModule({ host, clock: { now: () => new Date() }, async setRoute() {} });
  const { items } = await net.check();
  assert.equal(items.find(i => i.name === '教务系统')?.ok, true);
  assert.equal(items.find(i => i.name === 'WebVPN 门户')?.ok, false);
  const transport = new Transport(host);
  await assert.rejects(transport.request(new CookieJar(), 'webvpn', 'GET', 'https://iedu.jlu.edu.cn/jwapp/sys/wdkb/*default/index.do'),
    (error: unknown) => error instanceof NetworkError && error.kind === 'need-vpn' && error.status === 404);
});
