import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ConnectionPill } from './ConnectionPill.tsx';

/**
 * 页头：标题就在吸顶导航栏里（左对齐），右侧是本页操作；副标题一行小字。根页与子页同一结构，子页标题小一档（CSS）。
 * 内容滚到栏下面时栏底出现磨砂材质过渡（.scrolled）。children 放在栏下、随内容滚动。
 */
export function PageHeader({ title, subtitle, actions, children, id, showConnection = false }: {
  title: ComponentChildren; subtitle?: ComponentChildren; actions?: ComponentChildren; children?: ComponentChildren; id?: string; showConnection?: boolean;
}) {
  const mark = useRef<HTMLSpanElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const m = mark.current;
    if (!m || typeof IntersectionObserver !== 'function') return;
    // 一次回调可能带着同一目标的多条记录，只有最后一条是当前状态
    const io = new IntersectionObserver(es => { const e = es[es.length - 1]; if (e) setScrolled(!e.isIntersecting); }, { root: m.closest('.stack-page') });
    io.observe(m);
    return () => io.disconnect();
  }, []);
  const conn = <ConnectionPill always={showConnection} />;
  return (
    <>
      <span ref={mark} class="nav-mark" aria-hidden="true" />
      <div class={'nav-bar' + (scrolled ? ' scrolled' : '')}>
        <header class="page-head">
          <h1 class="page-title" id={id}>{title}</h1>
          {subtitle && <p class="page-sub t-footnote">{subtitle}</p>}
        </header>
        <div class="page-actions">{conn}{actions}</div>
      </div>
      {children}
    </>
  );
}
