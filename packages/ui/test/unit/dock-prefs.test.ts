import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MIDDLE_TABS, DOCK_PRESETS, isDynamicChild, normalizeMiddleTabs, unpinnedDockTabs } from '../../src/app/dockPrefs.ts';

test('自定义底栏：清洗非法输入、去重、支持全选 5 项（共 7 个 tab）', () => {
  assert.deepEqual(normalizeMiddleTabs(null), [...DEFAULT_MIDDLE_TABS]);
  assert.deepEqual(normalizeMiddleTabs([]), [...DEFAULT_MIDDLE_TABS]);
  assert.deepEqual(normalizeMiddleTabs(['schedule', 'more', 'evil']), [...DEFAULT_MIDDLE_TABS]);
  assert.deepEqual(normalizeMiddleTabs(['exams', 'grades', 'exams', 'schedule']), ['exams', 'grades']);
  const all = DOCK_PRESETS.find(p => p.id === 'all')!.tabs;
  assert.deepEqual(normalizeMiddleTabs(all), ['grades', 'exams', 'academic', 'rooms', 'notices']);
  assert.deepEqual(unpinnedDockTabs(all), []);
});

test('自定义底栏：未固定项自动归入「更多」子栈与顶栏磁贴', () => {
  const custom = ['grades', 'exams', 'notices'] as const;
  assert.equal(isDynamicChild('exams', custom), false);
  assert.equal(isDynamicChild('rooms', custom), true);
  assert.equal(isDynamicChild('academic', custom), true);
  assert.equal(isDynamicChild('schedule', custom), false);
  assert.equal(isDynamicChild('more', custom), false);
  assert.deepEqual(unpinnedDockTabs(custom), ['academic', 'rooms']);
});
