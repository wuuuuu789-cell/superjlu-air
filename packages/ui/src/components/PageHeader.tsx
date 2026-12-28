import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { hasCap, navMode } from '../app/context.ts';
import { openAsk } from '../app/keys.ts';
import { ConnectionPill } from './ConnectionPill.tsx';
import { Icon } from './Icon.tsx';

/**
 * 页头：标题在吸顶导航栏里（左对齐），右侧是连接胶囊、顶部玻璃搜索钮与本页操作。
 * 随页面滚动连续计算 --scroll-p（0 → 1），顶部栏平滑渐变成轻盈微透的液态磨砂玻璃，避免生硬贴死。
 */
export function PageHeader({ title, subtitle, actions, children, id, showConnection = false, inlineConnection = false, showSearch }: {
  title: ComponentChildren; subtitle?: ComponentChildren; actions?: ComponentChildren; children?: ComponentChildren; id?: string; showConnection?: boolean; inlineConnection?: boolean; showSearch?: boolean;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  const [isPushed, setIsPushed] = useState(false);

  useLayoutEffect(() => {
    const bar = barRef.current;
    if (bar) setIsPushed(!!bar.closest('.pushed'));
  }, []);

  useEffect(() => {
    const bar = barRef.current;
    const scroller = bar?.closest('.stack-page') as HTMLElement | null;
    if (!bar || !scroller) return;
    let raf = 0;
    let lastScrolled = false;
    const sync = () => {
      raf = 0;
      const y = scroller.scrollTop;
      const p = Math.min(1, Math.max(0, y / 48));
      bar.style.setProperty('--scroll-p', p.toFixed(3));
      const next = y > 4;
      if (next !== lastScrolled) { lastScrolled = next; setScrolled(next); }
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(sync); };
    sync();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => { scroller.removeEventListener('scroll', onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

  const conn = <ConnectionPill always={showConnection} hideNormal={inlineConnection} />;
  const wantSearch = showSearch ?? (navMode.value === 'tabs' && !isPushed && !hasCap('native-tabbar'));

  return (
    <>
      <div ref={barRef} class={'nav-bar' + (scrolled ? ' scrolled' : '')}>
        <header class="page-head">
          <h1 class="page-title" id={id}>{title}</h1>
          {(subtitle || inlineConnection) && <p class="page-sub t-footnote">{subtitle}{inlineConnection && <ConnectionPill always={showConnection} inline />}</p>}
        </header>
        <div class="page-actions">
          {conn}
          {wantSearch && (
            <button type="button" class="ibtn hdr-search-btn" aria-label="搜索" aria-haspopup="dialog" onClick={openAsk}>
              <Icon name="search" size="sm" />
            </button>
          )}
          {actions}
        </div>
      </div>
      {children}
    </>
  );
}
