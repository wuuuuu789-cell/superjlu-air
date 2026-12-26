// 底部自定义导航偏好：固定首尾「课表 / 更多」，中间 5 项自由勾选与排序（支持全选共 7 项），持久化到宿主 prefs。
import { computed, signal } from '@preact/signals';
import type { HostBridge } from '../types.ts';
import type { TabId } from './router.ts';

export const DOCK_TABS_PREF = 'ui-dock-tabs';
export const DOCK_ONBOARDED_PREF = 'ui-dock-onboarded';

export const OPTIONAL_DOCK_TABS = ['grades', 'exams', 'academic', 'rooms', 'notices'] as const;
export type OptionalDockTab = (typeof OPTIONAL_DOCK_TABS)[number];

export const DEFAULT_MIDDLE_TABS: readonly OptionalDockTab[] = ['grades', 'rooms', 'notices'];

export const DOCK_PRESETS: readonly { id: string; label: string; desc: string; tabs: readonly OptionalDockTab[] }[] = [
  { id: 'classic', label: '经典 5 项', desc: '课表 · 成绩 · 教室 · 通知 · 更多', tabs: ['grades', 'rooms', 'notices'] },
  { id: 'exam', label: '考试学业', desc: '课表 · 成绩 · 考试 · 学业 · 更多', tabs: ['grades', 'exams', 'academic'] },
  { id: 'all', label: '全部 7 项', desc: '全部常用功能同屏直达', tabs: ['grades', 'exams', 'academic', 'rooms', 'notices'] },
];

export const isOptionalDockTab = (s: unknown): s is OptionalDockTab =>
  typeof s === 'string' && (OPTIONAL_DOCK_TABS as readonly string[]).includes(s);

/** 校验并清洗用户保存的中间项列表：去重、过滤非法项、至少保留 1 项，无效时回落默认。 */
export function normalizeMiddleTabs(raw: unknown): OptionalDockTab[] {
  if (!Array.isArray(raw)) return [...DEFAULT_MIDDLE_TABS];
  const seen = new Set<OptionalDockTab>();
  const out: OptionalDockTab[] = [];
  for (const item of raw) {
    if (isOptionalDockTab(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out.length ? out : [...DEFAULT_MIDDLE_TABS];
}

export const dockMiddle = signal<OptionalDockTab[]>([...DEFAULT_MIDDLE_TABS]);
export const dockTabs = computed<TabId[]>(() => ['schedule', ...dockMiddle.value, 'more']);
export const dockOnboarded = signal<boolean>(false);

/** 某个 tab 在移动端当前是否收纳在「更多」子栈中（即未固定到底部栏的可选模块）。 */
export function isDynamicChild(s: unknown, middle: readonly OptionalDockTab[] = dockMiddle.value): s is OptionalDockTab {
  return isOptionalDockTab(s) && !middle.includes(s);
}

/** 未加入底部栏的可选模块（按自然顺序显示在「更多」页顶部快捷磁贴中）。 */
export function unpinnedDockTabs(middle: readonly OptionalDockTab[] = dockMiddle.value): OptionalDockTab[] {
  return OPTIONAL_DOCK_TABS.filter(id => !middle.includes(id));
}

export async function loadDockPrefs(host: HostBridge): Promise<void> {
  try {
    const [savedTabs, savedOnboarded] = await Promise.all([
      host.prefs.get(DOCK_TABS_PREF),
      host.prefs.get(DOCK_ONBOARDED_PREF),
    ]);
    dockMiddle.value = normalizeMiddleTabs(savedTabs);
    dockOnboarded.value = savedOnboarded === '1' || savedOnboarded === true;
  } catch {
    dockMiddle.value = [...DEFAULT_MIDDLE_TABS];
    dockOnboarded.value = false;
  }
}

export function setDockMiddle(host: HostBridge, next: readonly OptionalDockTab[]): OptionalDockTab[] {
  const clean = normalizeMiddleTabs(next);
  dockMiddle.value = clean;
  void host.prefs.set(DOCK_TABS_PREF, clean).catch(() => { /* 记不住不影响使用 */ });
  return clean;
}

export function markDockOnboarded(host: HostBridge): void {
  dockOnboarded.value = true;
  void host.prefs.set(DOCK_ONBOARDED_PREF, '1').catch(() => {});
}
