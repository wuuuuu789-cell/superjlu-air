import type { SessionState } from '../api.ts';
import type { Credential } from '../auth/credentials.ts';
import type { Response, Route, SchoolClient } from '../internal.ts';
import { NetworkError, ParseError, SessionExpiredError } from '../internal.ts';
import type { SessionRecord, Sessions } from '../auth/sessions.ts';
import { matchesSite } from '../auth/sites.ts';
import { isVpnHost, routeUrl, VPN_SERVICE } from '../vpn/route.ts';
import type { Cookie, CookieJar } from './cookies.ts';
import { CAS_SERVICE, IEDU_ORIGIN, PORTAL, casLoginUrl, emapIndex, looksLikeLogin, siteFor } from './sites.ts';
import { CasRedirect, mayReplay, Transport } from './transport.ts';
import type { TransportOptions } from './transport.ts';
import { requireEmapPermission, roomMetaGet } from './emap-policy.ts';
import { parseUrl } from './url.ts';

const SILENT_FAIL_COOLDOWN_MS = 5 * 60 * 1000;
const isCasCookie = (cookie: Cookie) => cookie.domain === 'cas.jlu.edu.cn';
const isVpnCookie = (cookie: Cookie) => isVpnHost(cookie.domain);

export class NetworkClient implements SchoolClient {
  #transport: Transport;
  #sessions: Sessions;
  #credential?: () => Credential | undefined;
  #refreshing = new WeakMap<CookieJar, Promise<boolean>>();
  #expired = new WeakSet<CookieJar>();
  #vpnRefreshing = new WeakMap<CookieJar, Promise<boolean>>();
  #vpnExpired = new WeakSet<CookieJar>();
  #silentBlocked = new WeakSet<CookieJar>();
  #lastSilentFailAt = 0;
  #localRefreshSeq = 0;
  #entries = new WeakMap<CookieJar, Map<string, { pending: Promise<void>; cookie?: string }>>();

  constructor(transport: Transport, sessions: Sessions, credential?: () => Credential | undefined) {
    this.#transport = transport;
    this.#sessions = sessions;
    this.#credential = credential;
  }

  get route(): Route { return this.#sessions.route; }
  rewrite(url: string): string { return routeUrl(url, this.route).href; }
  stats() { return this.#transport.stats(); }

  request(method: 'GET' | 'POST', url: string, opts: TransportOptions = {}): Promise<Response> {
    return this.#request(method, url, opts);
  }

  async #request(method: 'GET' | 'POST', url: string, opts: TransportOptions, prepare?: () => Promise<void>): Promise<Response> {
    const route = this.route;
    const epoch = this.#sessions.epoch, vpnFence = this.#sessions.fence('vpn');
    let fence = this.#sessions.fence('jwxt');
    const jar = this.#sessions.jar(route);
    const parsed = parseUrl(url);
    if (!parsed) throw new NetworkError('http', '该地址不在网络白名单中。');
    const original = routeUrl(parsed, 'direct');
    const site = opts.site ?? siteFor(original);
    const recover = site === 'jwxt' && !opts.raw && opts.followRedirects !== false;
    const send = async (current: CookieJar, stopAtCas: boolean) => {
      const response = await this.#transport.request(current, route, method, url, { ...opts, stopAtCas });
      if (site && site !== 'college' && epoch !== this.#sessions.epoch) throw new SessionExpiredError(site);
      return response;
    };
    const seqBefore = this.#localRefreshSeq;
    let error: unknown;
    try {
      return await send(jar, recover);
    } catch (caught) {
      error = caught;
      if (caught instanceof NetworkError && caught.kind === 'need-vpn' && route === 'webvpn' && epoch === this.#sessions.epoch) {
        if (!opts.raw && opts.followRedirects !== false && mayReplay(method, original, opts) &&
            await this.#refreshVpn(jar, epoch, vpnFence) && epoch === this.#sessions.epoch) {
          if (this.#localRefreshSeq !== seqBefore) fence = this.#sessions.fence('jwxt');
          try {
            return await send(this.#sessions.jar(route), recover);
          } catch (retryError) {
            error = retryError;
          }
        } else {
          await this.#sessions.markVpnExpired(vpnFence);
          throw caught;
        }
      }
    }
    if (error instanceof NetworkError && error.kind === 'need-vpn' && epoch === this.#sessions.epoch) {
      await this.#sessions.markVpnExpired(this.#localRefreshSeq !== seqBefore ? this.#sessions.fence('vpn') : vpnFence);
    }
    if (!(error instanceof SessionExpiredError) || !recover || epoch !== this.#sessions.epoch) throw error;
    if (!mayReplay(method, original, opts)) throw error;
    const service = error instanceof CasRedirect ? parseUrl(error.login.searchParams.get('service') ?? '') : null;
    const target = service?.origin === IEDU_ORIGIN && !service.username && !service.password
      ? service.href : CAS_SERVICE;
    const activeJar = this.#sessions.jar(route);
    const activeVpnFence = this.#localRefreshSeq !== seqBefore ? this.#sessions.fence('vpn') : vpnFence;
    if (!await this.#refresh(route, activeJar, epoch, target, fence, activeVpnFence) || epoch !== this.#sessions.epoch) throw error;
    await prepare?.();
    if (epoch !== this.#sessions.epoch) throw error;
    return send(this.#sessions.jar(route), false);
  }

  async #trySilentCas(stale: CookieJar, epoch: number, route: Route): Promise<CookieJar | null> {
    if (this.#silentBlocked.has(stale) || !this.#sessions.record.cas?.cookies.length) return null;
    const cred = this.#credential?.();
    if (!cred?.username || !cred.password) return null;
    if (this.#lastSilentFailAt && Date.now() - this.#lastSilentFailAt < SILENT_FAIL_COOLDOWN_MS) return null;
    const { seedCasTrust, silentCasLogin } = await import('../auth/flow.ts');
    if (epoch !== this.#sessions.epoch || this.#sessions.jar(route) !== stale) return null;
    const authJar = seedCasTrust(this.#sessions, cred.username);
    const outcome = await silentCasLogin(this.#transport, authJar, route, cred);
    if (outcome === 'ok') {
      this.#lastSilentFailAt = 0;
      return authJar;
    }
    this.#silentBlocked.add(stale);
    this.#lastSilentFailAt = Date.now();
    return null;
  }

  async #obtainVpnJar(stale: CookieJar, epoch: number): Promise<CookieJar | null> {
    const jar = this.#sessions.withCas();
    if (this.#sessions.hasCas(jar)) {
      const { openVpn } = await import('../vpn/session.ts');
      try {
        await openVpn(this.#transport, jar);
        if (epoch !== this.#sessions.epoch || this.#sessions.jar('webvpn') !== stale) return null;
        return jar;
      } catch (caught) {
        if (!(caught instanceof SessionExpiredError)) throw caught;
      }
    }
    if (epoch !== this.#sessions.epoch || this.#sessions.jar('webvpn') !== stale) return null;
    return this.#trySilentCas(stale, epoch, 'webvpn');
  }

  #refreshVpn(stale: CookieJar, epoch: number, vpnFence?: string): Promise<boolean> {
    if (this.#sessions.jar('webvpn') !== stale) return Promise.resolve(true);
    if (this.#vpnExpired.has(stale)) return Promise.resolve(false);
    const active = this.#vpnRefreshing.get(stale);
    if (active) return active;
    const pending = this.#exchangeVpn(stale, epoch, vpnFence).finally(() => this.#vpnRefreshing.delete(stale));
    this.#vpnRefreshing.set(stale, pending);
    return pending;
  }

  #mergeVpn(latest: SessionRecord, jar: CookieJar) {
    const fresh = jar.serialize().cookies.filter(isVpnCookie);
    if (!fresh.length || !latest.owner) return undefined;
    const merged = this.#sessions.newJar();
    merged.import(latest.vpn);
    merged.import({ cookies: fresh });
    const cookies = merged.serialize().cookies.filter(isVpnCookie);
    return cookies.length ? { username: latest.owner, cookies, state: 'ok' as const } : undefined;
  }

  async #commitRefreshedVpn(jar: CookieJar, fence?: string): Promise<boolean> {
    const saved = await this.#sessions.update(latest => {
      const vpn = this.#mergeVpn(latest, jar);
      if (!vpn) return latest;
      const casCookies = jar.serialize().cookies.filter(isCasCookie);
      const siteChecks = { ...latest.siteChecks };
      delete siteChecks.vpn;
      if (casCookies.length) delete siteChecks.cas;
      return {
        ...latest,
        siteChecks,
        vpn,
        cas: casCookies.length ? { username: latest.owner!, cookies: casCookies, state: 'ok' } : latest.cas,
      };
    }, fence, 'vpn');
    if (saved) this.#localRefreshSeq++;
    return saved;
  }

  async #exchangeVpn(stale: CookieJar, epoch: number, vpnFence?: string): Promise<boolean> {
    const renewed = await this.#obtainVpnJar(stale, epoch);
    if (renewed) {
      if (epoch !== this.#sessions.epoch || this.#sessions.jar('webvpn') !== stale) return false;
      return this.#commitRefreshedVpn(renewed, vpnFence);
    }
    if (epoch !== this.#sessions.epoch || this.#sessions.jar('webvpn') !== stale) return false;
    this.#vpnExpired.add(stale);
    await this.#sessions.markVpnExpired(vpnFence);
    return false;
  }

  #refresh(route: Route, stale: CookieJar, epoch: number, service: string, fence?: string, vpnFence?: string): Promise<boolean> {
    if (this.#sessions.jar(route) !== stale) return Promise.resolve(true);
    if (this.#expired.has(stale)) return Promise.resolve(false);
    const active = this.#refreshing.get(stale);
    if (active) return active;
    const pending = this.#exchange(route, stale, epoch, service, fence, vpnFence).finally(() => this.#refreshing.delete(stale));
    this.#refreshing.set(stale, pending);
    return pending;
  }

  async #commitRefreshed(route: Route, jar: CookieJar, fence?: string, bumpSeq = true): Promise<boolean> {
    const saved = await this.#sessions.update(latest => {
      const renewed = this.#sessions.login(route, jar, latest.owner!, true, latest);
      const part = renewed[route]!;
      part.cookies = [...latest[route]?.cookies.filter(cookie => !matchesSite(cookie.domain, 'jwxt')) ?? [],
        ...part.cookies.filter(cookie => matchesSite(cookie.domain, 'jwxt'))];
      const vpn = route === 'webvpn' ? this.#mergeVpn(latest, jar) : undefined;
      if (!vpn || latest.vpn?.state === 'ok' && JSON.stringify(latest.vpn.cookies) === JSON.stringify(vpn.cookies)) {
        return { ...latest, cas: renewed.cas, [route]: part };
      }
      const siteChecks = { ...latest.siteChecks };
      delete siteChecks.vpn;
      return { ...latest, siteChecks, cas: renewed.cas, [route]: part, vpn };
    }, fence, 'jwxt');
    if (saved && bumpSeq) this.#localRefreshSeq++;
    return saved;
  }

  async #exchange(route: Route, stale: CookieJar, epoch: number, service: string, fence?: string, vpnFence?: string): Promise<boolean> {
    const jar = this.#sessions.newJar();
    jar.import(stale.serialize());
    this.#sessions.withCas(jar);
    if (this.#sessions.hasCas(jar)) {
      const reply = await this.#transport.request(jar, route, 'GET', casLoginUrl(service), {
        raw: true, headers: { Accept: 'text/html,*/*' },
      });
      if (epoch !== this.#sessions.epoch || this.#sessions.jar(route) !== stale) return false;
      const final = new URL(reply.url);
      if (reply.status === 429 || reply.status >= 500) {
        throw new NetworkError('http', `统一认证 HTTP ${reply.status}`, reply.status);
      }
      if (siteFor(final) === 'cas' && reply.status === 200) {
        const { readLoginPage, schoolFault } = await import('../auth/html.ts');
        const html = reply.text();
        const page = readLoginPage(html);
        if (schoolFault(page.message)) throw new NetworkError('http', page.message, reply.status);
        if (!page.loginForm && !page.fields.has('lt') && schoolFault(html)) {
          throw new NetworkError('http', '统一认证中心异常，请稍后再试', reply.status);
        }
      }
      if (route === 'webvpn' && (isVpnHost(final.hostname) || final.searchParams.get('service') === VPN_SERVICE)) {
        const renewed = await this.#obtainVpnJar(stale, epoch);
        if (renewed && epoch === this.#sessions.epoch && this.#sessions.jar('webvpn') === stale) {
          const fresh = this.#sessions.newJar();
          fresh.import(stale.serialize());
          fresh.import(renewed.serialize());
          const second = await this.#transport.request(fresh, route, 'GET', casLoginUrl(service), {
            raw: true, headers: { Accept: 'text/html,*/*' },
          });
          if (epoch !== this.#sessions.epoch || this.#sessions.jar(route) !== stale) return false;
          const secondFinal = new URL(second.url);
          if (secondFinal.origin === IEDU_ORIGIN && second.status === 200 && !await looksLikeLogin(secondFinal, second.text())) {
            return this.#commitRefreshed(route, fresh, fence);
          }
        }
        await this.#sessions.markVpnExpired(vpnFence);
        throw new NetworkError('need-vpn', '应用内 WebVPN 会话不可用，请重新连接。');
      }
      if (final.origin === IEDU_ORIGIN && reply.status === 200 && !await looksLikeLogin(final, reply.text())) {
        return this.#commitRefreshed(route, jar, fence);
      }
    }
    // CAS 票据本身已失效：若用户已记住密码，尝试后台静默重连（不自动触发微信二次认证）
    const authJar = await this.#trySilentCas(stale, epoch, route);
    if (authJar && epoch === this.#sessions.epoch && this.#sessions.jar(route) === stale) {
      if (route === 'direct') return this.#commitRefreshed(route, authJar, fence);
      const fresh = this.#sessions.newJar();
      fresh.import(stale.serialize());
      fresh.import(authJar.serialize());
      const second = await this.#transport.request(fresh, route, 'GET', casLoginUrl(service), {
        raw: true, headers: { Accept: 'text/html,*/*' },
      });
      if (epoch !== this.#sessions.epoch || this.#sessions.jar(route) !== stale) return false;
      const secondFinal = new URL(second.url);
      if (secondFinal.origin === IEDU_ORIGIN && second.status === 200 && !await looksLikeLogin(secondFinal, second.text())) {
        return this.#commitRefreshed(route, fresh, fence);
      }
    }
    this.#expired.add(stale);
    await this.#sessions.markExpired(route, fence);
    return false;
  }

  async #openApp(app: string, route: Route): Promise<void> {
    const entry = emapIndex(app);
    const emapScope = app === 'kxjas' ? 'rooms-entry' as const : undefined;
    const opts = { site: 'jwxt' as const, emapScope, headers: { Referer: PORTAL, 'Upgrade-Insecure-Requests': '1' } };
    const result = await this.#request('GET', entry, opts);
    if (result.status !== 200 || new URL(result.url).origin !== IEDU_ORIGIN) {
      throw new NetworkError('http', `打开教务应用入口 HTTP ${result.status}`, result.status);
    }
    const current = this.#sessions.jar(route);
    if (!current.get('_WEU', routeUrl(entry, route))) {
      await this.#request('GET', PORTAL, {
        site: 'jwxt', emapScope, headers: { Referer: entry, Accept: 'text/html,*/*' },
      });
    }
  }

  #enterApp(app: string): Promise<void> {
    const route = this.route;
    const jar = this.#sessions.jar(route);
    const entry = emapIndex(app);
    const url = routeUrl(entry, route);
    let apps = this.#entries.get(jar);
    if (!apps) this.#entries.set(jar, apps = new Map());
    const active = apps.get(app);
    if (active && (active.cookie === undefined || active.cookie === jar.get('_WEU', url))) return active.pending;
    const record: { pending: Promise<void>; cookie?: string } = {
      pending: this.#openApp(app, route).then(() => {
        record.cookie = jar.get('_WEU', url);
        if (!record.cookie) apps.delete(app);
      }, error => { apps.delete(app); throw error; }),
    };
    apps.set(app, record);
    return record.pending;
  }

  async emap<T = unknown>(app: string, path: string, form: Record<string, string | number> = {}): Promise<T> {
    if (!/^[\w-]+$/.test(app)) throw new ParseError('emap', '教务应用名无效');
    const target = new URL(path, IEDU_ORIGIN + '/jwapp/sys/' + app + '/');
    if (target.origin !== IEDU_ORIGIN || !target.pathname.startsWith('/jwapp/sys/')) {
      throw new ParseError('emap', '教务模块路径无效');
    }
    const isRoomMetaGet = app === 'kxjas' && target.pathname + target.search === roomMetaGet;
    const method = isRoomMetaGet ? 'GET' : 'POST';
    const scope = isRoomMetaGet ? 'rooms-meta' : app === 'kxjas' ? 'rooms' : undefined;
    requireEmapPermission(method, target, scope);
    const epoch = this.#sessions.epoch;
    await this.#enterApp(app);
    if (epoch !== this.#sessions.epoch) throw new SessionExpiredError('jwxt');
    const reply = await this.#request(method, target.href, {
      form: isRoomMetaGet ? undefined : form,
      emapScope: scope,
      site: 'jwxt',
      idempotent: true, // Read-only module calls may resume after an expired session was replaced.
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: emapIndex(app),
        Origin: IEDU_ORIGIN,
      },
    }, () => this.#enterApp(app));
    if (reply.status !== 200) throw new NetworkError('http', `教务模块 HTTP ${reply.status}`, reply.status);
    try {
      return reply.json<T>();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new ParseError(target.pathname, '教务模块返回非 JSON 数据');
    }
  }

  async check(): Promise<SessionState> {
    const route = this.route;
    const jar = this.#sessions.jar(route);
    if (this.#sessions.state === 'none' && !this.#sessions.hasCas(jar)) return 'none';
    this.#vpnExpired.delete(jar);
    this.#expired.delete(jar);
    if (!this.#lastSilentFailAt || Date.now() - this.#lastSilentFailAt >= SILENT_FAIL_COOLDOWN_MS) {
      this.#silentBlocked.delete(jar);
    }
    const epoch = this.#sessions.epoch, fence = this.#sessions.fence('jwxt'), seqBefore = this.#localRefreshSeq;
    try {
      const reply = await this.request('GET', emapIndex('wdkb'), { site: 'jwxt' });
      if (reply.status !== 200 || new URL(reply.url).origin !== IEDU_ORIGIN) {
        throw new NetworkError('http', `教务会话检查 HTTP ${reply.status}`, reply.status);
      }
    } catch (error) {
      if (epoch !== this.#sessions.epoch || !(error instanceof SessionExpiredError)) throw error;
      await this.#sessions.markExpired(route, this.#localRefreshSeq !== seqBefore ? this.#sessions.fence('jwxt') : fence);
      return this.#sessions.state;
    }
    const writeFence = this.#localRefreshSeq !== seqBefore ? this.#sessions.fence('jwxt') : fence;
    if (epoch !== this.#sessions.epoch || !await this.#commitRefreshed(route, this.#sessions.jar(route), writeFence, false)) {
      throw new SessionExpiredError('jwxt', '会话已切换，请重新检查');
    }
    return this.#sessions.state;
  }
}
