import assert from 'node:assert/strict';
import test from 'node:test';
import type { Grade } from '../../src/api.ts';
import type { NotificationSpec } from '../../src/host.ts';
import { createSuperJLU } from '../../src/app.ts';
import { buildGradeNotification, detectNewGrades } from '../../src/jwxt/official.ts';
import { createNoticesModule } from '../../src/notices/index.ts';
import { makeHost } from '../app/fake.ts';
import { fakeClient, fakeHost, memory, now, response } from '../network/fake.ts';

const grade = (name: string, scoreText: string, credit = 3, reportedPoint: number | null = 4.0): Grade => ({
  key: JSON.stringify(['2026-2027-1', name, '必修', 0]),
  legacyKey: `2026-2027-1|${name}`,
  term: '2026-2027-1',
  name,
  nature: '必修',
  category: '专业课',
  credit,
  scoreText,
  score: Number.isFinite(Number(scoreText)) ? Number(scoreText) : null,
  reportedPoint,
  passFail: false,
  builtin: { postgraduate: true, scholarship: true, comprehensive: true },
});

test('新成绩差量检测：首次同步静默建基线不刷屏；后续新增才返回；重复同步不去重失效', () => {
  const g1 = grade('数据结构', '92', 4, 4.0);
  const g2 = grade('操作系统', '95', 4, 4.0);
  const g3 = grade('计算机网络', '89', 3, 3.7);
  const g4 = grade('编译原理', '91', 3, 4.0);
  const g5 = grade('机器学习', '94', 3, 4.0);

  // 首次同步（无基线）：静默记录，不发提醒
  const first = detectNewGrades(undefined, [], [g1], false);
  assert.deepEqual(first.fresh, []);
  assert.deepEqual(first.nextKeys, [g1.key]);

  // 后续同步新增 1 门：精准检出并生成单门通知
  const second = detectNewGrades(first.nextKeys, [g1], [g1, g2], true);
  assert.deepEqual(second.fresh.map(g => g.name), ['操作系统']);
  const one = buildGradeNotification(second.fresh)!;
  assert.equal(one.title, '新成绩公布：操作系统');
  assert.equal(one.body, '95 · 4 学分 · 绩点 4');
  assert.equal(one.threadId, 'grades');
  assert.equal(one.deepLink, 'superjlu://tab/grades');

  // 重复同步同一批：不再提醒
  const repeat = detectNewGrades(second.nextKeys, [g1, g2], [g1, g2], true);
  assert.deepEqual(repeat.fresh, []);
  assert.equal(buildGradeNotification(repeat.fresh), null);

  // 一次新出 4 门：合并摘要通知防轰炸
  const batch = detectNewGrades(second.nextKeys, [g1, g2], [g1, g2, g3, g4, g5, grade('概率论', '96', 4, 4.0)], true);
  const multi = buildGradeNotification(batch.fresh)!;
  assert.equal(multi.title, '公布 4 门新成绩');
  assert.match(multi.body, /计算机网络 89、编译原理 91、机器学习 94 等 4 门/);
  assert.equal(multi.threadId, 'grades');
  assert.equal(multi.deepLink, 'superjlu://tab/grades');
});

test('核心成绩同步提醒：关闭开关不推送；开启开关后仅对新公布成绩推送一次系统通知', async () => {
  const { host } = makeHost();
  const shown: Omit<NotificationSpec, 'at'>[] = [];
  host.notify.show = async n => { shown.push(n); };

  const rows: Record<string, string>[] = [
    { XNXQDM: '2026-2027-1', KCM: '数据结构', XF: '4', XSZCJMC: '92', ZCJ: '92', KCXZDM_DISPLAY: '必修', XFJD: '4.0' },
  ];
  const client = fakeClient({
    emap: async (_app, path) => {
      if (path.includes('xscjcx')) return { datas: { xscjcx: { rows: [...rows] } } };
      return { datas: {} };
    },
  });

  const app = createSuperJLU(host, { client, now });
  await app.init();
  assert.equal(app.state.get().prefs.gradeNotify, false);

  // 首次同步：开关关闭且为基线同步，不推送
  await app.sync.module('grades');
  assert.equal(shown.length, 0);

  // 开关关闭时新增一门成绩：依然不推送
  rows.push({ XNXQDM: '2026-2027-1', KCM: '离散数学', XF: '3', XSZCJMC: '88', ZCJ: '88', KCXZDM_DISPLAY: '必修', XFJD: '3.7' });
  await app.sync.module('grades');
  assert.equal(shown.length, 0);

  // 打开「新成绩公布提醒」开关（以当前已有成绩为基线，不为旧成绩刷屏）
  await app.settings.set('gradeNotify', true);
  assert.equal(shown.length, 0);

  // 教务新出「人工智能原理」成绩：立刻推送系统通知
  rows.push({ XNXQDM: '2026-2027-1', KCM: '人工智能原理', XF: '3', XSZCJMC: '96', ZCJ: '96', KCXZDM_DISPLAY: '必修', XFJD: '4.0' });
  await app.sync.module('grades');
  assert.equal(shown.length, 1);
  assert.equal(shown[0]!.title, '新成绩公布：人工智能原理');
  assert.equal(shown[0]!.threadId, 'grades');
  assert.equal(shown[0]!.deepLink, 'superjlu://tab/grades');

  // 再次同步相同成绩：绝不重复推送
  await app.sync.module('grades');
  assert.equal(shown.length, 1);
});

const oaRow = (id: number, title: string) =>
  `<tr><td><a class="font14" href="PortalInformation!getInformation.action?id=${id}&amp;channelId=179577">${title}</a>
    <a href="#">教务处</a><span>今天 09:30</span></td></tr>`;

test('关注校内通知提醒：refresh 时按开关决定是否推送，命中关键词只推一次、未命中不推', async () => {
  let notifyOn = false;
  let html = oaRow(100, '关于奖学金评审的旧通知') + '共 1 页';
  const shown: Omit<NotificationSpec, 'at'>[] = [];
  const host = fakeHost(async req => { throw new Error(req.url); });
  host.notify = { permission: async () => 'granted', schedule: async () => {}, show: async n => { shown.push(n); } };

  const mod = createNoticesModule({
    client: fakeClient({ request: async (_m, url) => response(html, url) }),
    persist: memory(),
    clock: { now },
    host,
    noticeChannels: () => ['oa'],
    noticeNotify: () => notifyOn,
  });

  await mod.subscribe('奖学金', 'all');

  // 首次刷新建立基线，且开关关闭 -> 不推送
  await mod.refresh();
  assert.equal(shown.length, 0);

  // 开启「关注校内通知提醒」
  notifyOn = true;

  // 新发布一条不匹配关键词的通知 -> 不推送
  html = oaRow(101, '关于图书馆闭馆维护的通知') + oaRow(100, '关于奖学金评审的旧通知') + '共 1 页';
  await mod.refresh();
  assert.equal(shown.length, 0);

  // 新发布一条命中「奖学金」的通知 -> 立即推送系统通知
  html = oaRow(102, '关于 2026 年国家奖学金评定的通知') + oaRow(101, '关于图书馆闭馆维护的通知') + oaRow(100, '关于奖学金评审的旧通知') + '共 1 页';
  await mod.refresh();
  assert.equal(shown.length, 1);
  assert.equal(shown[0]!.title, '关注通知：奖学金');
  assert.equal(shown[0]!.body, '关于 2026 年国家奖学金评定的通知');
  assert.equal(shown[0]!.threadId, 'notices');
  assert.equal(shown[0]!.deepLink, 'superjlu://tab/notices');

  // 再次刷新 -> 已被 claim 去重，不重复推送
  await mod.refresh();
  assert.equal(shown.length, 1);
});
