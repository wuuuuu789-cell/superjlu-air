// 平台自适应导航：窄屏是居中悬浮液态玻璃胶囊（支持点击折射弹性形变与按住横滑切换 Tab），宽屏是侧边栏。
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { IconName } from '../tokens.ts';
import { haptic } from '../app/context.ts';
import { reduced, rubber, solve, tracker } from '../app/motion.ts';
import { Icon, BrandMark } from './Icon.tsx';
import { Badge } from './Feedback.tsx';

export interface NavItem { id: string; label: string; icon: IconName; badge?: number | boolean; shortcut?: string; /** 红点的可访问文本（UI4-P3-10），默认「有新内容」 */ badgeLabel?: string }
/** 红点只是视觉提示：读屏用户靠紧跟在名称后面的隐藏文字知道有新内容（WCAG 1.1.1 / 4.1.2）。 */
const badgeText = (it: NavItem) => (it.badge ? <span class="vh">，{it.badgeLabel ?? '有新内容'}</span> : null);

const LENS_SPRING = { response: 0.34, damping: 0.72 };
const LENS_SETTLE = { response: 0.3, damping: 0.76 };

export function TabBar({ items, active, onSelect }: { items: NavItem[]; active: string; onSelect(id: string): void; onAsk?: () => void }) {
  const barRef = useRef<HTMLElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<Animation | null>(null);
  const posRef = useRef({ x: 0, idx: Math.max(0, items.findIndex(i => i.id === active)), slotW: 0, pad: 4, ready: false });
  const dragRef = useRef<{ id: number; startX: number; moved: boolean; hoverIdx: number; rect: DOMRect; slotW: number; pad: number; vt: ReturnType<typeof tracker>; x: number } | null>(null);
  const swallowClick = useRef(false);
  const [pressed, setPressed] = useState(false);
  const [scrubIdx, setScrubIdx] = useState<number | null>(null);
  const [pulseId, setPulseId] = useState<string | null>(null);
  const pulseTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const dense = items.length >= 6;
  const activeIdx = Math.max(0, items.findIndex(i => i.id === active));

  const measure = () => {
    const bar = barRef.current;
    if (!bar || !items.length) return { slotW: 0, pad: dense ? 3 : 4 };
    const pad = dense ? 3 : 4;
    const innerW = Math.max(0, bar.clientWidth - pad * 2);
    return { slotW: innerW / items.length, pad };
  };

  const stopAnim = () => {
    if (animRef.current) { animRef.current.cancel(); animRef.current = null; }
  };

  const paintLens = (x: number, sx = 1, sy = 1) => {
    const lens = lensRef.current;
    if (!lens) return;
    posRef.current.x = x;
    lens.style.transform = `translate3d(${x.toFixed(2)}px,0,0) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
  };

  const triggerPulse = (id: string) => {
    setPulseId(null);
    clearTimeout(pulseTimer.current);
    requestAnimationFrame(() => {
      setPulseId(id);
      pulseTimer.current = setTimeout(() => setPulseId(null), 360);
    });
  };

  /** 物理弹簧驱动液态水滴从当前位置滑到目标槽位：速度越快横向越舒展（体积微守恒），落位带柔和回弹。 */
  const springLensTo = (targetIdx: number, fromX: number, vx = 0, fromScale = 1) => {
    const lens = lensRef.current;
    if (!lens) return;
    const { slotW, pad } = measure();
    posRef.current.slotW = slotW;
    posRef.current.pad = pad;
    const toX = targetIdx * slotW;
    stopAnim();
    if (reduced() || slotW <= 0) {
      paintLens(toX, 1, 1);
      return;
    }
    const dist = Math.abs(toX - fromX);
    if (dist < 1 && Math.abs(vx) < 20 && Math.abs(fromScale - 1) < 0.01) {
      // 点击当前已选中的 tab：原位液态水滴轻弹与折射高光
      const frames: Keyframe[] = [
        { transform: `translate3d(${toX.toFixed(2)}px,0,0) scale(1,1)` },
        { transform: `translate3d(${toX.toFixed(2)}px,0,0) scale(0.93,0.92)`, offset: 0.22 },
        { transform: `translate3d(${toX.toFixed(2)}px,0,0) scale(1.06,1.04)`, offset: 0.58 },
        { transform: `translate3d(${toX.toFixed(2)}px,0,0) scale(0.99,0.995)`, offset: 0.82 },
        { transform: `translate3d(${toX.toFixed(2)}px,0,0) scale(1,1)` },
      ];
      const anim = lens.animate(frames, { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      animRef.current = anim;
      anim.onfinish = () => { if (animRef.current === anim) { animRef.current = null; paintLens(toX, 1, 1); } };
      return;
    }
    const sp = fromScale > 1.01 ? LENS_SETTLE : LENS_SPRING;
    const fx = solve(sp, fromX - toX, vx);
    const fs = solve({ response: 0.28, damping: 0.7 }, fromScale - 1, 0);
    const step = 1 / 60;
    const frames: Keyframe[] = [];
    let T = 0;
    for (; T < 1.1; T += step) {
      const [dx, dvx] = fx(T);
      const [ds, dvs] = fs(T);
      const x = toX + dx;
      const speedNorm = Math.min(1, Math.abs(dvx) / 1500);
      const stretch = speedNorm * 0.16;
      const sx = Math.max(0.88, (1 + ds) * (1 + stretch));
      const sy = Math.max(0.88, (1 + ds) * (1 - stretch * 0.34));
      frames.push({ transform: `translate3d(${x.toFixed(2)}px,0,0) scale(${sx.toFixed(4)},${sy.toFixed(4)})` });
      if (T > 0.08 && Math.abs(dx) < 0.35 && Math.abs(dvx) < 6 && Math.abs(ds) < 0.003 && Math.abs(dvs) < 0.04) break;
    }
    frames.push({ transform: `translate3d(${toX.toFixed(2)}px,0,0) scale(1,1)` });
    const anim = lens.animate(frames, { duration: Math.max(120, T * 1000), easing: 'linear', fill: 'forwards' });
    animRef.current = anim;
    anim.onfinish = () => {
      if (animRef.current === anim) {
        animRef.current = null;
        anim.cancel();
        paintLens(toX, 1, 1);
      }
    };
  };

  // active 或槽位数量变化时对齐液态水滴
  useLayoutEffect(() => {
    const { slotW, pad } = measure();
    const prev = posRef.current;
    if (!prev.ready || prev.slotW === 0) {
      prev.ready = true;
      prev.slotW = slotW;
      prev.pad = pad;
      prev.idx = activeIdx;
      paintLens(activeIdx * slotW, 1, 1);
      return;
    }
    if (dragRef.current?.moved) {
      prev.idx = activeIdx;
      return;
    }
    const fromX = prev.idx * prev.slotW;
    const sameCount = Math.abs(prev.slotW - slotW) < 1;
    prev.idx = activeIdx;
    prev.slotW = slotW;
    prev.pad = pad;
    if (sameCount) springLensTo(activeIdx, fromX, 0, 1);
    else { stopAnim(); paintLens(activeIdx * slotW, 1, 1); }
  }, [activeIdx, items.length, dense]);

  // 视口宽度变化时保持水滴严丝合缝
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => {
      if (dragRef.current?.moved) return;
      const { slotW, pad } = measure();
      posRef.current.slotW = slotW;
      posRef.current.pad = pad;
      stopAnim();
      paintLens(posRef.current.idx * slotW, 1, 1);
    });
    ro.observe(bar);
    return () => { ro.disconnect(); clearTimeout(pulseTimer.current); stopAnim(); };
  }, [items.length, dense]);

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !e.isPrimary || !barRef.current || !items.length) return;
    const rect = barRef.current.getBoundingClientRect();
    const pad = dense ? 3 : 4;
    const slotW = Math.max(1, (rect.width - pad * 2) / items.length);
    const startIdx = Math.max(0, Math.min(items.length - 1, Math.floor((e.clientX - rect.left - pad) / slotW)));
    const curX = activeIdx * slotW;
    dragRef.current = { id: e.pointerId, startX: e.clientX, moved: false, hoverIdx: startIdx, rect, slotW, pad, vt: tracker(), x: curX };
    setPressed(true);
    if (!reduced() && startIdx === activeIdx) {
      stopAnim();
      paintLens(curX, 1.05, 1.06);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.startX;
    if (!d.moved && Math.abs(dx) > 6) {
      d.moved = true;
      swallowClick.current = true;
      barRef.current?.setPointerCapture(e.pointerId);
      stopAnim();
    }
    if (!d.moved) return;
    const maxX = Math.max(0, (items.length - 1) * d.slotW);
    const raw = e.clientX - d.rect.left - d.pad - d.slotW / 2;
    const x = raw < 0 ? rubber(raw, d.slotW) * 0.45 : raw > maxX ? maxX + rubber(raw - maxX, d.slotW) * 0.45 : raw;
    d.x = x;
    d.vt.add(x, 0, e.timeStamp);
    paintLens(x, 1.065, 1.08);
    const nextHover = Math.max(0, Math.min(items.length - 1, Math.floor((e.clientX - d.rect.left - d.pad) / d.slotW)));
    if (nextHover !== d.hoverIdx) {
      d.hoverIdx = nextHover;
      setScrubIdx(nextHover);
      haptic('selection');
    } else if (scrubIdx === null) {
      setScrubIdx(nextHover);
    }
  };

  const finishPointer = (e: PointerEvent, cancelled: boolean) => {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id) return;
    dragRef.current = null;
    setPressed(false);
    setScrubIdx(null);
    if (d.moved) {
      const targetIdx = cancelled ? activeIdx : d.hoverIdx;
      const vx = cancelled ? 0 : d.vt.v()[0];
      posRef.current.idx = targetIdx;
      springLensTo(targetIdx, d.x, vx, 1.065);
      const targetItem = items[targetIdx];
      if (!cancelled && targetItem) {
        triggerPulse(targetItem.id);
        if (targetItem.id !== active) onSelect(targetItem.id);
      }
      setTimeout(() => { swallowClick.current = false; }, 60);
    } else {
      // 没拖动：由按钮的 onClick 接管；如果点击落在非按钮空白区则恢复原位
      if (cancelled) springLensTo(activeIdx, posRef.current.x, 0, 1.05);
    }
  };

  const handleTabClick = (it: NavItem, idx: number) => {
    if (swallowClick.current) return;
    haptic('selection');
    triggerPulse(it.id);
    if (it.id === active) {
      springLensTo(idx, idx * posRef.current.slotW, 0, 1);
    }
    onSelect(it.id);
  };

  return (
    <div class={'dock' + (dense ? ' dock-compact' : '')}>
      <nav
        ref={barRef}
        class="tabbar"
        aria-label="主导航"
        data-dense={dense ? 'compact' : undefined}
        data-press={pressed ? '1' : undefined}
        data-scrub={scrubIdx !== null ? '1' : undefined}
        style={{ '--n': items.length }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={e => finishPointer(e, false)}
        onPointerCancel={e => finishPointer(e, true)}
      >
        <div ref={lensRef} class="tab-lens" aria-hidden="true"><span class="tab-lens-sheen" /></div>
        {items.map((it, idx) => {
          const isActive = scrubIdx !== null ? idx === scrubIdx : it.id === active;
          return (
            <button
              type="button"
              key={it.id}
              class={'tab' + (isActive ? ' on' : '') + (pulseId === it.id ? ' pop' : '')}
              aria-current={it.id === active ? 'page' : undefined}
              onClick={() => handleTabClick(it, idx)}
              data-tab={it.id}
            >
              <span class="tab-icon"><Icon name={it.icon} />{it.badge ? <Badge tone="accent" dot /> : null}</span>
              <span class="tab-label">{it.label}</span>{badgeText(it)}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export function Sidebar({ items, footerItems, active, onSelect, onAsk, askKey, compact, footer, brand = 'SuperJLU' }: { items: NavItem[]; footerItems?: NavItem[]; active: string; onSelect(id: string): void; onAsk(): void; askKey: string; compact?: boolean; footer?: ComponentChildren; brand?: string }) {
  const row = (it: NavItem) => (
    <button type="button" class={'side-item' + (it.id === active ? ' on' : '')} aria-current={it.id === active ? 'page' : undefined} onClick={() => onSelect(it.id)} title={compact ? it.label + (it.shortcut ? ' ' + it.shortcut : '') : it.shortcut} data-tab={it.id}>
      <Icon name={it.icon} />
      <span class="side-label">{it.label}</span>{badgeText(it)}
      {it.badge ? <Badge tone="accent" dot /> : null}
      {it.shortcut && !compact ? <kbd class="side-kbd t-caption">{it.shortcut}</kbd> : null}
    </button>
  );
  return (
    <nav class={'sidebar' + (compact ? ' compact' : '')} aria-label="主导航">
      <div class="side-brand"><BrandMark size={22} /><span class="side-brand-name">{brand}</span></div>
      <button type="button" class="side-ask" aria-haspopup="dialog" onClick={onAsk} title={compact ? '搜索 ' + askKey : undefined}><Icon name="search" size="sm" /><span class="side-label">搜索</span><kbd class="t-caption">{askKey}</kbd></button>
      <div class="side-items">{items.map(row)}</div>
      <div class="side-foot">{footerItems?.map(row)}{footer}</div>
    </nav>
  );
}
