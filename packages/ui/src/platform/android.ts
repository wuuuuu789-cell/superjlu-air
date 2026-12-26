// Android：保留原生预测性返回手势与软键盘收起底栏，视觉统一采用 Apple 日历 / Things 3 极简磨砂玻璃质感（不再用壁纸取色和 Material 涟漪覆盖）。
import { adoptCss } from '../pages/login/css.ts';
import css from './android.css' with { type: 'text' };
import { effect } from '@preact/signals';
import type { HostBridge } from '../types.ts';
import { reduced } from '../app/motion.ts';
import { hasCap } from '../app/context.ts';
import { nav, navHint } from '../app/nav.ts';
import { navBack } from '../app/router.ts';
import { overlays } from '../app/overlay.ts';

export function start(host: HostBridge) {
  adoptCss('platform', css as string);
  const root = document.documentElement;
  if (hasCap('predictive-back')) startBack(host);
  // 键盘弹出时页面变矮（adjustResize）：收起底栏，把高度留给内容。只在正在输入时算键盘，分屏变矮不算
  const tall: Record<number, number> = {};
  const fit = () => {
    const h = tall[innerWidth] = Math.max(tall[innerWidth] ?? 0, innerHeight);
    root.toggleAttribute('data-kb', innerHeight < h - 120 && !!document.activeElement?.matches('input,textarea'));
  };
  addEventListener('resize', fit);
  fit();
}

/** 预测性返回：手势途中把要关掉的那层缩小、露出下面一层；取消就弹回，松手完成则从当前姿态接着播离场动画。 */
function startBack(host: HostBridge) {
  let top: HTMLElement | undefined, under: HTMLElement | null = null;
  const pose = (s: string, x = '', r = '') => {
    if (top) Object.assign(top.style, { scale: s, translate: x, borderRadius: r, boxShadow: s && 'var(--sh-lg)' });
  };
  const reset = () => {
    const el = top, u = under;
    if (!el) return;
    el.style.transition = 'scale .2s,translate .2s';
    pose('');
    top = undefined;
    setTimeout(() => { el.style.transition = ''; if (u && el.isConnected && !el.inert && !top) u.hidden = true; }, 200);
  };
  effect(() => { void host.ui.setBack?.(overlays.value.some(o => !o.closing) || !!navBack(nav.value)).catch(() => {}); });
  host.on(e => {
    if (e.type === 'back') {
      navHint.peeked = !!under;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        navHint.peeked = false;
        if (top?.isConnected && !top.inert && !top.closest('.closing')) reset();
        top = undefined;
      }));
    }
    if (e.type !== 'backProgress' || reduced()) return;
    if (e.progress === null) { reset(); return; }
    if (!top) {
      const open = overlays.value.filter(o => !o.closing).pop();
      under = null;
      if (open) { if (open.kind !== 'menu') top = document.querySelector<HTMLElement>('.layer[data-top] .panel') ?? undefined; }
      else {
        top = document.querySelector<HTMLElement>('.tabview:not([hidden])>.pushed:not([hidden],[inert])') ?? undefined;
        under = top?.parentElement?.querySelector<HTMLElement>(`[data-depth="${+top.dataset.depth! - 1}"]`) ?? null;
        if (under) under.hidden = false;
      }
      if (top) top.style.transition = '';
    }
    const p = 1 - (1 - Math.min(1, Math.max(0, e.progress))) ** 3, sheet = top?.classList.contains('panel-sheet');
    pose(String(1 - p * 0.1), sheet ? '' : `${(e.edge === 'right' ? -1 : 1) * p * 4}%`, sheet ? '' : p * 28 + 'px');
  });
}
