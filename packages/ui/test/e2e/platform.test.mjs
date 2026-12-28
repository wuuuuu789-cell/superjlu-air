// 系统级部件跟随平台：iOS 宿主的系统标签栏 / 菜单 / 提醒框（v1.5 能力）、没有这些能力时的页面版本、Android 的 Material 3 部件与涟漪、macOS 的侧栏材质与拖动窗口。
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, startServer, open, VIEW } from './helpers.mjs';

let browser, srv;
before(async () => { browser = await launch(); srv = await startServer(); });
after(async () => { await browser?.close(); await srv?.close(); });
const calls = (page, op) => page.evaluate(o => window.__mockHost.calls.filter(c => c.op === o).map(c => c.args[0]), op);
const emit = (page, e) => page.evaluate(x => window.__mockHost.emit(x), e);
const clean = async (diag, ctx) => { assert.deepEqual(diag.errors, []); assert.deepEqual(await diag.cspNow(), []); await ctx.close(); };
const NATIVE = 'caps=widgets,file-save,native-tabbar,native-menu';

test('iOS 系统标签栏：页面不画底栏，状态同步给宿主；宿主的命令能切页、打开搜索；sheet 打开时收起，菜单打开时不收', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'ios', extra: NATIVE }, VIEW.iphone);
  assert.equal(await page.locator('.dock').count(), 0);
  const last = async () => (await calls(page, 'ui.setTabBar')).at(-1);
  assert.deepEqual((await last()).items.map(i => i.label), ['课表', '成绩', '教室', '通知', '更多']);
  assert.equal((await last()).active, 'schedule');
  assert.equal((await last()).hidden, false);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.page')).paddingBottom), 83 + 32 + 'px', '内容按宿主给的高度让位');
  const until = (k, v) => page.waitForFunction(([k, v]) => window.__mockHost.calls.filter(c => c.op === 'ui.setTabBar').at(-1).args[0][k] === v, [k, v]);
  await emit(page, { type: 'command', name: 'open-tab:grades' });
  await page.locator('.gr-stat.big').waitFor();
  await until('active', 'grades');
  await emit(page, { type: 'command', name: 'open-tab:exams' });
  await page.locator('.page.exams').waitFor();
  await until('active', 'more'); // 考试挂在“更多”下
  await emit(page, { type: 'command', name: 'search' });
  await page.locator('.ask-input').waitFor();
  await until('hidden', true);
  await page.locator('.ask-close').tap();
  await page.locator('.ask-input').waitFor({ state: 'detached' });
  await until('hidden', false);
  await clean(diag, ctx);
});

test('系统菜单与提醒框：按下标取回选项；没选就什么也不做；取消不执行；宿主失败时退回页面自己的版本', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'ios', extra: NATIVE }, VIEW.iphone);
  const more = page.getByRole('button', { name: '更多课表操作' });
  await more.tap();
  const m = (await calls(page, 'ui.menu')).at(-1), box = await more.boundingBox();
  assert.ok(Math.abs(m.anchor.x - box.x) < 1 && Math.abs(m.anchor.y - box.y) < 1, '锚点是按钮的位置');
  assert.equal(m.items[0].label, '添加课程');
  assert.ok(m.items.every(i => !('value' in i)), '只传显示用的字段');
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.layer').count(), 0, '没选：不弹任何东西');
  await page.evaluate(() => { window.__mockHost.native.menu = 0; });
  await more.tap();
  await page.locator('.course-form').waitFor();
  await page.getByRole('button', { name: '关闭', exact: true }).tap();
  await page.locator('.course-form').waitFor({ state: 'detached' });

  await page.evaluate(() => { window.__mockHost.native.confirm = false; });
  await page.locator('.course.is-now').tap();
  await page.getByRole('button', { name: '隐藏这门课' }).tap();
  const c = (await calls(page, 'ui.confirm')).at(-1);
  assert.equal(c.confirm, '隐藏'); assert.equal(c.danger, true);
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.course-detail').count(), 1, '取消后留在原处');
  await page.getByRole('button', { name: '关闭', exact: true }).tap();
  await page.locator('.course-detail').waitFor({ state: 'detached' });

  await page.evaluate(() => { window.__mockHost.ui.menu = () => Promise.reject(new Error('unavailable')); });
  await more.tap();
  await page.getByRole('menuitem', { name: '添加课程' }).waitFor();
  await clean(diag, ctx);
});

test('没有系统菜单时：手机上的菜单也贴着按钮展开、不出屏幕；周次菜单从当前周开始', async () => {
  for (const [platform, view] of [['ios', VIEW.iphone], ['android', VIEW.pixel]]) {
    const { page, ctx, diag } = await open(browser, srv.url, { platform }, view);
    const btn = page.getByRole('button', { name: '更多课表操作' });
    await btn.tap();
    await page.getByRole('menuitem').first().waitFor();
    await page.waitForTimeout(500);
    const b = await btn.boundingBox(), p = await page.locator('.layer-menu .panel').boundingBox();
    assert.ok(p.y >= b.y + b.height && p.y < b.y + b.height + 16, platform + ' 在按钮正下方：' + JSON.stringify([b, p]));
    assert.ok(p.x >= 8 && p.x + p.width <= view.viewport.width - 7, platform + ' 不出屏幕');
    await page.keyboard.press('Escape');
    await page.locator('.layer-menu').waitFor({ state: 'detached' });
    await page.locator('.wk-title').tap();
    await page.getByRole('menuitemradio', { name: /^第 8 周/ }).waitFor();
    assert.match(await page.evaluate(() => document.activeElement.textContent), /^第 8 周/);
    await clean(diag, ctx);
  }
});

test('Android：居中液态玻璃底栏（无右下角误触圆钮）+ 顶部玻璃搜索钮 + 滚动渐透页头 + 连接胶囊', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'android', motion: true }, VIEW.pixel);
  const bar = await page.locator('.tabbar').boundingBox(), { width, height } = VIEW.pixel.viewport;
  assert.ok(bar.x > 0 && bar.width < width && bar.y + bar.height < height, '悬浮液态玻璃胶囊底栏不贴死边缘：' + JSON.stringify(bar));
  assert.equal(await page.locator('.dock .ask-btn').count(), 0, '右下角不再放易误触搜索圆钮');
  assert.equal(await page.locator('.tabbar .tab-lens').count(), 1, '液态玻璃水滴指示器就绪');
  // 顶部右侧玻璃搜索钮可见且可打开搜索
  const searchBtn = page.locator('.page.schedule .hdr-search-btn');
  assert.equal(await searchBtn.isVisible(), true, '顶部搜索按钮可见');
  await searchBtn.tap();
  await page.locator('.ask-input').waitFor();
  await page.getByRole('button', { name: '关闭搜索' }).tap();
  await page.locator('.ask-input').waitFor({ state: 'detached' });
  // 滚动课表时顶部「第几周」栏平滑渐透（--scroll-p 从 0 渐增）
  await page.evaluate(() => { document.querySelector('.tabview[data-tab="schedule"] .stack-page').scrollTop = 64; });
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.page.schedule .nav-bar')).getPropertyValue('--scroll-p')) > 0.8);
  // 顶栏连接状态胶囊一键弹出连接与登录抽屉
  await page.locator('.page.schedule .conn-pill').tap();
  await page.locator('.conn-sheet').waitFor();
  await page.locator('.conn-sheet').getByRole('button', { name: '重新登录' }).tap();
  await page.locator('form.login').waitFor();
  await page.locator('.layer[data-top] .sheet-close').tap();
  await page.locator('form.login').waitFor({ state: 'detached' });
  await page.locator('.tab', { hasText: '更多' }).tap();
  await page.locator('.page.more .row-chev').first().waitFor();
  assert.equal(await page.locator('.page.more .row-chev').first().isVisible(), true, 'Apple 风格设置列表保留右箭头');
  // 切换全局玻璃质感为「通透玻璃」并验证持久化
  await page.getByRole('radio', { name: '通透玻璃' }).tap();
  await page.waitForFunction(() => document.documentElement.dataset.glass === 'clear');
  await page.locator('.account-card .account-row').tap();
  assert.equal(await page.locator('.account-page').getByRole('button', { name: /重新登录/ }).count(), 1, '账号页直接提供常驻重新登录入口');
  await clean(diag, ctx);
});

test('Android：WebVPN 过期黄色横幅可划掉/关闭且刷新后不再提示，同时保留顶部黄色「需重登」胶囊', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'android', seed: 'vpn' }, VIEW.pixel);
  const banner = page.locator('.page.schedule .banner-warn', { hasText: 'WebVPN 会话已过期' });
  const pill = page.locator('.page.schedule .conn-pill.conn-warn');
  await banner.waitFor();
  assert.equal(await pill.isVisible(), true, '顶部黄色需重登按钮可见');
  assert.match(await pill.innerText(), /需重登/);
  await banner.locator('.banner-x').tap();
  await banner.waitFor({ state: 'detached' });
  assert.equal(await pill.isVisible(), true, '关闭横幅后仍保留顶部黄色需重登按钮');
  await page.locator('.tab', { hasText: '更多' }).tap();
  await page.locator('.page.more').waitFor();
  assert.equal(await page.locator('.page.more .banner-warn', { hasText: 'WebVPN 会话已过期' }).count(), 0, '其他页同样不再显示 WebVPN 黄色横幅');
  assert.equal(await page.locator('.page.more .conn-pill.conn-warn').isVisible(), true, '更多页顶部仍保留黄色需重登按钮');
  await page.reload();
  await page.waitForSelector('html[data-ready]');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.page.more .banner-warn', { hasText: 'WebVPN 会话已过期' }).count(), 0, '刷新后更多页不再弹出 WebVPN 黄色横幅');
  assert.equal(await page.locator('.page.more .conn-pill.conn-warn').isVisible(), true, '刷新后顶部黄色需重登按钮仍在');
  await page.locator('.tab', { hasText: '课表' }).tap();
  await page.locator('.page.schedule .course').first().waitFor();
  assert.equal(await page.locator('.page.schedule .banner-warn', { hasText: 'WebVPN 会话已过期' }).count(), 0, '切回课表页仍不弹出 WebVPN 黄色横幅');
  assert.equal(await page.locator('.page.schedule .conn-pill.conn-warn').isVisible(), true, '课表页顶部黄色需重登按钮仍在');
  await clean(diag, ctx);
});

test('Android：首次进入自定义底部导航引导 + 全选 7 项紧凑同屏显示 + 在「更多」中替换常用按钮', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'android', extra: 'onboarding=1' }, VIEW.pixel);
  await page.locator('.dock-cust').waitFor();
  assert.equal(await page.locator('.dock-preview-pill').isVisible(), true, '首次引导内嵌实时液态玻璃预览');
  // 一键全选 7 项并保存
  await page.getByRole('button', { name: /全部 7 项/ }).tap();
  await page.getByRole('button', { name: '完成并进入' }).tap();
  await page.locator('.dock-cust').waitFor({ state: 'detached' });
  assert.deepEqual(await page.locator('.tabbar .tab-label').allInnerTexts(), ['课表', '成绩', '考试', '学业', '教室', '通知', '更多']);
  assert.equal(await page.locator('.tabbar').getAttribute('data-dense'), 'compact', '6–7 项自动切紧凑模式');
  // 切到「更多」确认已无冗余快捷磁贴，并能打开「自定义底部导航」替换为「考试学业」预设
  await page.locator('.tab', { hasText: '更多' }).tap();
  await page.locator('.page.more').waitFor();
  assert.equal(await page.locator('.more-tiles').count(), 0, '全部在底栏时更多页不重复展示磁贴');
  await page.getByRole('button', { name: /自定义底部导航/ }).tap();
  await page.locator('.dock-cust').waitFor();
  await page.getByRole('button', { name: '考试学业' }).tap();
  await page.getByRole('button', { name: '保存底栏布局' }).tap();
  await page.locator('.dock-cust').waitFor({ state: 'detached' });
  assert.deepEqual(await page.locator('.tabbar .tab-label').allInnerTexts(), ['课表', '成绩', '考试', '学业', '更多']);
  // 未选中的教室与通知自动出现在「更多」磁贴中
  assert.deepEqual(await page.locator('.more-tile strong').allInnerTexts().then(a => a.map(s => s.replace(/\d+$/, '').trim())), ['教室', '通知']);
  // 刷新后不再重复弹出首次引导，且自定义布局保留
  await page.reload();
  await page.waitForSelector('html[data-ready]');
  await page.waitForTimeout(450);
  assert.equal(await page.locator('.dock-cust').count(), 0, '完成后刷新不重复弹出首次引导');
  assert.deepEqual(await page.locator('.tabbar .tab-label').allInnerTexts(), ['课表', '成绩', '考试', '学业', '更多']);
  await clean(diag, ctx);
});

test('Android：键盘弹出时收起底栏，收起键盘后恢复；分屏变矮不受影响', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'android' }, VIEW.pixel);
  const { width, height } = VIEW.pixel.viewport, dock = page.locator('.dock');
  await page.setViewportSize({ width, height: 520 });
  assert.ok(await dock.isVisible(), '分屏');
  await page.setViewportSize({ width, height });
  await page.locator('.tab', { hasText: '成绩' }).click();
  await page.locator('.page.grades input[type=search], .page.grades .search-input input').first().focus();
  await page.setViewportSize({ width, height: 520 });
  await dock.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width, height });
  await dock.waitFor();
  await clean(diag, ctx);
});

test('Android 预测性返回：手势途中露出下层页，取消弹回，完成后出栈；没有可返回的内容时交还系统', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'android', motion: true }, VIEW.pixel);
  const can = v => page.waitForFunction(v => window.__mockHost.calls.filter(c => c.op === 'ui.setBack').at(-1)?.args[0] === v, v);
  const scale = s => page.locator(s).evaluate(e => +(e.style.scale || 1));
  await can(false); // 课表首页：不登记返回，系统播放回桌面的预览
  await page.locator('.tab', { hasText: '更多' }).click();
  await can(true);
  await page.locator('.page.more').getByRole('button', { name: /关于 SuperJLU/ }).click();
  const top = page.locator('.tabview:not([hidden]) > .pushed'), root = page.locator('.tabview[data-tab=more] > [data-depth="0"]');
  await top.waitFor();
  await root.waitFor({ state: 'hidden' });
  await emit(page, { type: 'backProgress', progress: 0.5, edge: 'left' });
  assert.ok(await root.isVisible());
  assert.ok(await scale('.tabview:not([hidden]) > .pushed') < 0.95);
  await emit(page, { type: 'backProgress', progress: null });
  await root.waitFor({ state: 'hidden' });
  assert.equal(await scale('.tabview:not([hidden]) > .pushed'), 1);
  await emit(page, { type: 'backProgress', progress: 0.9, edge: 'right' });
  await emit(page, { type: 'back' });
  await top.waitFor({ state: 'detached' });
  assert.ok(await root.isVisible());
  // 底部弹层同样跟手；不可取消的对话框弹回原样
  await page.locator('.tab', { hasText: '课表' }).click();
  await page.locator('.course').first().click();
  await page.locator('.panel-sheet').waitFor();
  await emit(page, { type: 'backProgress', progress: 0.6 });
  assert.ok(await scale('.panel-sheet') < 0.95);
  await emit(page, { type: 'back' });
  await page.locator('.panel-sheet').waitFor({ state: 'detached' });
  await can(false);
  await clean(diag, ctx);
});

test('Android 锁定 Apple / Things 3 极简调色板：不被壁纸杂色污染，深浅色下文字对比度均 ≥ 4.5:1', async () => {
  const lum = c => { const v = c.map(x => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const scheme of ['light', 'dark']) {
    const { page, ctx, diag } = await open(browser, srv.url, { platform: 'android', scheme, extra: 'tones=fbeeec,ffdad4,362f2e,201a19,5d3f3b' }, VIEW.pixel);
    const c = await page.evaluate(() => {
      const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const px = v => { const d = document.createElement('i'); d.style.color = v; document.body.append(d); cv.fillStyle = getComputedStyle(d).color; cv.fillRect(0, 0, 1, 1); d.remove(); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      return Object.fromEntries(['bg', 'ink', 'ink2', 'ink3', 'bg-sunken', 'surface', 'accent-fill', 'on-accent'].map(k => [k, px(`var(--${k})`)]));
    });
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-tones')), false, '不启用壁纸动态染底');
    for (const s of ['bg', 'bg-sunken', 'surface']) for (const t of ['ink', 'ink2', 'ink3']) assert.ok(ratio(c[t], c[s]) >= 4.5, `${scheme} ${t}/${s} ${ratio(c[t], c[s]).toFixed(2)}`);
    assert.ok(ratio(c['on-accent'], c['accent-fill']) >= 4.5, `${scheme} on-accent/accent-fill`);
    await clean(diag, ctx);
  }
});

test('macOS 侧栏材质：深浅色下侧栏与页面底都透明；顶部空白处按下请求拖动，双击缩放，点按钮不触发', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'macos', extra: 'caps=file-save,native-sidebar' });
  const bg = s => page.locator(s).evaluate(e => getComputedStyle(e).backgroundColor);
  for (const theme of ['dark', 'light']) {
    await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
    for (const s of ['.sidebar', 'body', 'html']) assert.equal(await bg(s), 'rgba(0, 0, 0, 0)', theme + ' ' + s);
    assert.notEqual(await bg('.main'), 'rgba(0, 0, 0, 0)');
  }
  const nav = await page.locator('.page.schedule .nav-bar').boundingBox();
  await page.mouse.click(nav.x + nav.width / 2, nav.y + 20);
  assert.deepEqual(await calls(page, 'ui.dragWindow'), ['move']);
  await page.mouse.dblclick(nav.x + nav.width / 2, nav.y + 20);
  assert.equal((await calls(page, 'ui.dragWindow')).at(-1), 'zoom');
  const n = (await calls(page, 'ui.dragWindow')).length;
  await page.getByRole('button', { name: '下一周' }).click();
  assert.equal((await calls(page, 'ui.dragWindow')).length, n);
  await clean(diag, ctx);
});

test('手机横屏与 iPad：侧栏让出左侧与顶部安全区，内容区不重复让；横屏时主要入口一屏放下；工作表限宽居中', async () => {
  const { page, ctx, diag } = await open(browser, srv.url, { platform: 'ios' }, { viewport: { width: 874, height: 402 }, isMobile: true, hasTouch: true });
  await page.evaluate(() => { const s = document.documentElement.style; s.setProperty('--host-safe-left', '62px'); s.setProperty('--host-safe-top', '24px'); });
  const box = s => page.locator(s).first().boundingBox();
  const first = await box('.side-ask'), more = await box('.side-item[data-tab=more]'), title = await box('.page.schedule .page-title');
  assert.ok(first.x >= 62 && first.y >= 24, JSON.stringify(first));
  assert.ok(more.y + more.height <= 402, '“更多”不用滚动就能点到');
  assert.ok(title.x - (first.x + first.width) < 62, '内容区没有再让一次安全区');
  await page.locator('.course').first().tap();
  await page.waitForTimeout(500);
  const p = await box('.panel-sheet');
  assert.ok(p.width <= 640 && Math.abs(p.x * 2 + p.width - 874) < 2, JSON.stringify(p));
  await clean(diag, ctx);
});

test('Windows 与 Linux 各自载入本平台的部件样式，互不影响', async () => {
  for (const [platform, btn, sw] of [['windows', '4px', '40x20'], ['linux', '9px', '46x26']]) {
    const { page, ctx, diag } = await open(browser, srv.url, { platform }, VIEW.desktop);
    await page.locator('.side-item[data-tab=rooms]').click();
    await page.locator('.page.rooms .switch').first().waitFor();
    assert.equal(await page.locator('.page.rooms .chip').first().evaluate(e => getComputedStyle(e).borderRadius), btn, platform);
    assert.equal(await page.locator('.page.rooms .switch').first().evaluate(e => e.offsetWidth + 'x' + e.offsetHeight), sw, platform);
    await clean(diag, ctx);
  }
});
