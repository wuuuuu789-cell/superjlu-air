// 底部液态玻璃导航自定义与首次进入引导（按需加载，不进首屏）。
import { useState } from 'preact/hooks';
import { ctx, haptic } from '../app/context.ts';
import {
  DEFAULT_MIDDLE_TABS,
  DOCK_PRESETS,
  OPTIONAL_DOCK_TABS,
  dockMiddle,
  markDockOnboarded,
  setDockMiddle,
  type OptionalDockTab,
} from '../app/dockPrefs.ts';
import { rehome } from '../app/nav.ts';
import { tabDef } from '../app/tabs.tsx';
import { toast } from '../app/toast.ts';
import { Button, Icon, openSheet } from './index.ts';
import { adoptCss } from '../pages/login/css.ts';
import css from './dock-customize.css' with { type: 'text' };

adoptCss('dock-cust', css as string);

const TAB_DESCRIPTIONS: Record<OptionalDockTab, string> = {
  grades: '绩点统计、单科成绩与走势',
  exams: '考场座位、倒计时与考试日程',
  academic: '培养方案、已修学分与毕业进度',
  rooms: '按教学楼与节次查当前空教室',
  notices: '校内 OA 通知与关键词订阅',
};

function DockCustomizeBody({ onboarding, close }: { onboarding: boolean; close(): void }) {
  const [selected, setSelected] = useState<OptionalDockTab[]>(() => [...dockMiddle.value]);
  const previewIds = ['schedule' as const, ...selected, 'more' as const];
  const compact = previewIds.length >= 6;

  const toggle = (id: OptionalDockTab) => {
    haptic('selection');
    setSelected(cur => {
      if (cur.includes(id)) {
        if (cur.length <= 1) {
          toast('底部至少保留 1 个常用功能');
          return cur;
        }
        return cur.filter(x => x !== id);
      }
      return [...cur, id];
    });
  };

  const move = (id: OptionalDockTab, dir: -1 | 1) => {
    haptic('light');
    setSelected(cur => {
      const i = cur.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  };

  const applyPreset = (tabs: readonly OptionalDockTab[]) => {
    haptic('selection');
    setSelected([...tabs]);
  };

  const commit = () => {
    setDockMiddle(ctx.host, selected);
    if (onboarding) markDockOnboarded(ctx.host);
    rehome();
    haptic('success');
    toast(onboarding ? '底栏已按你的习惯配置完成' : `已更新底栏（共 ${previewIds.length} 项）`, { kind: 'ok' });
    close();
  };

  const keepDefault = () => {
    if (onboarding) {
      markDockOnboarded(ctx.host);
      close();
    } else {
      setSelected([...DEFAULT_MIDDLE_TABS]);
      haptic('selection');
    }
  };

  // 已选中的排前面（按用户顺序），未选中的排后面方便点选
  const orderedAll: OptionalDockTab[] = [...selected, ...OPTIONAL_DOCK_TABS.filter(id => !selected.includes(id))];

  return (
    <div class="dock-cust stack">
      <p class="t-callout ink2">
        {onboarding
          ? '选择你最常用的功能固定在底部液态玻璃栏（可全选）；未选中的会自动收纳到「更多」顶部磁贴，随时都能改。'
          : '勾选想要固定在底部的快捷入口并调整顺序；未勾选的会自动出现在「更多」顶部。'}
      </p>

      {/* 实时液态玻璃底栏预览：底层完整铺开柔和色块网格，直观展示液态玻璃通透折射 */}
      <div class="dock-preview-stage" aria-label="底栏实时预览">
        <div class="dock-preview-bg" aria-hidden="true">
          <span class="dp-chip c0" /><span class="dp-chip c1" /><span class="dp-chip c2" />
          <span class="dp-chip c3" /><span class="dp-chip c4" /><span class="dp-chip c5" />
        </div>
        <div class={'dock-preview-pill' + (compact ? ' compact' : '')} style={{ '--n': previewIds.length }}>
          {previewIds.map((id, idx) => {
            const t = tabDef(id);
            return (
              <span key={id} class={'dp-item' + (idx === 0 ? ' on' : '')}>
                <Icon name={t.icon} size="sm" />
                <span>{t.label}</span>
              </span>
            );
          })}
        </div>
        <span class="dock-preview-hint t-caption ink2">
          {compact ? `共 ${previewIds.length} 项 · 自动启用紧凑同屏排版` : `共 ${previewIds.length} 项 · 标准舒适排版`}
        </span>
      </div>

      {/* 快捷预设 */}
      <div class="dock-presets" role="group" aria-label="快捷方案">
        {DOCK_PRESETS.map(p => {
          const active = p.tabs.length === selected.length && p.tabs.every((t, i) => selected[i] === t);
          return (
            <button type="button" key={p.id} class={'dock-preset' + (active ? ' on' : '')} onClick={() => applyPreset(p.tabs)}>
              <strong>{p.label}</strong>
            </button>
          );
        })}
      </div>

      {/* 功能勾选与排序（锁定行保留左侧占位，全部图标与文字严格竖直对齐） */}
      <div class="list dock-opt-list">
        <div class="row dock-opt-row fixed">
          <span class="dock-check locked" aria-hidden="true"><Icon name="lock" size="sm" /></span>
          <span class="row-icon"><Icon name="schedule" /></span>
          <span class="row-text"><span class="row-title">课表</span><span class="row-sub t-footnote">默认首页，固定在最左侧</span></span>
          <span class="badge">固定</span>
        </div>

        {orderedAll.map(id => {
          const t = tabDef(id);
          const idx = selected.indexOf(id);
          const on = idx >= 0;
          return (
            <div key={id} class={'row dock-opt-row' + (on ? ' active' : '')}>
              <button type="button" class="dock-opt-main" aria-pressed={on ? 'true' : 'false'} onClick={() => toggle(id)}>
                <span class={'dock-check' + (on ? ' on' : '')} aria-hidden="true">{on && <Icon name="check" size="sm" />}</span>
                <span class="row-icon"><Icon name={t.icon} /></span>
                <span class="row-text">
                  <span class="row-title">{t.label}</span>
                  <span class="row-sub t-footnote">{TAB_DESCRIPTIONS[id]}</span>
                </span>
              </button>
              {on && (
                <span class="dock-order">
                  <button type="button" class="dock-mv" aria-label={`将${t.label}前移`} disabled={idx === 0} onClick={() => move(id, -1)}>↑</button>
                  <button type="button" class="dock-mv" aria-label={`将${t.label}后移`} disabled={idx === selected.length - 1} onClick={() => move(id, 1)}>↓</button>
                </span>
              )}
            </div>
          );
        })}

        <div class="row dock-opt-row fixed">
          <span class="dock-check locked" aria-hidden="true"><Icon name="lock" size="sm" /></span>
          <span class="row-icon"><Icon name="more" /></span>
          <span class="row-text"><span class="row-title">更多</span><span class="row-sub t-footnote">设置、重登与未固定模块入口</span></span>
          <span class="badge">固定</span>
        </div>
      </div>

      <div class="dock-cust-actions">
        <Button variant="secondary" onClick={keepDefault}>{onboarding ? '使用默认' : '恢复默认'}</Button>
        <Button variant="primary" onClick={commit}>{onboarding ? '完成并进入' : '保存底栏布局'}</Button>
      </div>
    </div>
  );
}

export function openDockCustomize(onboarding = false) {
  const r = openSheet({
    title: onboarding ? '定制你的底部导航' : '自定义底部导航',
    label: '自定义底部导航',
    dismissible: true,
    content: close => <DockCustomizeBody onboarding={onboarding} close={() => close()} />,
  });
  if (onboarding) void r.result.then(() => { markDockOnboarded(ctx.host); });
  return r;
}
