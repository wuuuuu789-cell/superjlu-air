#!/usr/bin/env node
// Mac 本地 Android 交互演示台：esbuild watch 实时编译 + Android 真机边框 + 实时调试控制台。
// 用法：npm run demo:android -w @superjlu/ui（默认 http://127.0.0.1:5174/，可用 PORT=5175 指定端口）
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { context, DIST, options, writeHtml } from './build.mjs';

const port = Number(process.env.PORT ?? 5174);
const core = process.argv.includes('--core=real') ? 'real' : 'fake';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.map': 'application/json; charset=utf-8',
};

const STUDIO_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SuperJLU Air · Android 实时交互演示台</title>
<style>
  :root {
    --bg: #0f131b;
    --panel: rgba(255, 255, 255, 0.055);
    --panel-border: rgba(255, 255, 255, 0.11);
    --text: #eef2f8;
    --muted: #98a4b8;
    --accent: #3b8bff;
    --accent-soft: rgba(59, 139, 255, 0.18);
    --chip: rgba(255, 255, 255, 0.07);
    --chip-hover: rgba(255, 255, 255, 0.13);
    --bezel: #181c24;
    --bezel-ring: rgba(255, 255, 255, 0.16);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { height: 100%; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", sans-serif; background: radial-gradient(circle at 22% 16%, #1b2436 0%, #0f131b 55%, #090c12 100%); color: var(--text); -webkit-font-smoothing: antialiased; }
  .layout { min-height: 100%; display: grid; grid-template-columns: minmax(430px, 1fr) 368px; gap: 32px; align-items: center; justify-content: center; max-width: 1180px; margin: 0 auto; padding: 16px 28px; }
  @media (max-width: 940px) { .layout { grid-template-columns: 1fr; padding: 16px 16px 32px; } }

  /* 左侧 Android 真机舞台：按视口高度自适应，确保 MacBook 屏幕内零裁切 */
  .stage { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .phone-shell {
    position: relative; padding: 10px; border-radius: 46px;
    background: linear-gradient(155deg, #2b3140 0%, #161a22 45%, #1f2430 100%);
    box-shadow: 0 28px 72px rgba(0, 0, 0, 0.56), 0 0 0 1px var(--bezel-ring), inset 0 1px 1px rgba(255, 255, 255, 0.24);
    transition: transform 260ms cubic-bezier(.22, 1, .36, 1);
  }
  .phone-screen {
    position: relative; width: 412px; height: min(812px, calc(100vh - 82px)); border-radius: 36px; overflow: hidden; background: #f2f4f7;
    box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
    transition: width 280ms cubic-bezier(.22, 1, .36, 1), height 280ms cubic-bezier(.22, 1, .36, 1);
  }
  .phone-screen.dark { background: #0c0e13; }
  .status-bar {
    position: absolute; top: 0; left: 0; right: 0; height: 34px; z-index: 20; pointer-events: none;
    display: flex; align-items: center; justify-content: space-between; padding: 0 24px;
    font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; color: #111827;
    transition: color 200ms;
  }
  .phone-screen.dark .status-bar { color: #f1f5f9; }
  .punch-hole { position: absolute; left: 50%; top: 10px; transform: translateX(-50%); width: 14px; height: 14px; border-radius: 50%; background: #07090d; box-shadow: inset 0 0 2px rgba(255, 255, 255, 0.25); z-index: 22; pointer-events: none; }
  .status-icons { display: flex; align-items: center; gap: 6px; font-size: 11px; letter-spacing: 0.02em; }
  .battery { display: inline-block; width: 20px; height: 10px; border-radius: 3px; border: 1.4px solid currentColor; padding: 1.5px; position: relative; }
  .battery::before { content: ""; display: block; width: 78%; height: 100%; border-radius: 1px; background: currentColor; }
  .battery::after { content: ""; position: absolute; right: -3px; top: 2px; width: 2px; height: 4px; border-radius: 0 1px 1px 0; background: currentColor; }
  .gesture-pill { position: absolute; left: 50%; bottom: 7px; transform: translateX(-50%); width: 112px; height: 4px; border-radius: 99px; background: rgba(15, 23, 42, 0.26); z-index: 20; pointer-events: none; transition: background 200ms; }
  .phone-screen.dark .gesture-pill { background: rgba(255, 255, 255, 0.3); }
  .notif-banner {
    position: absolute; top: 38px; left: 12px; right: 12px; z-index: 30;
    display: flex; align-items: flex-start; gap: 10px; padding: 11px 14px; border-radius: 20px;
    background: rgba(255, 255, 255, 0.86); color: #0f172a;
    backdrop-filter: blur(22px) saturate(2); -webkit-backdrop-filter: blur(22px) saturate(2);
    border: 1px solid rgba(255, 255, 255, 0.92);
    box-shadow: 0 14px 32px rgba(15, 23, 42, 0.18); cursor: pointer;
    transform: translateY(-130%); opacity: 0; pointer-events: none;
    transition: transform 320ms cubic-bezier(.22, 1.2, .36, 1), opacity 200ms;
  }
  .phone-screen.dark .notif-banner {
    background: rgba(28, 35, 48, 0.88); color: #f1f5f9;
    border-color: rgba(255, 255, 255, 0.16); box-shadow: 0 14px 36px rgba(0, 0, 0, 0.52);
  }
  .notif-banner.show { transform: translateY(0); opacity: 1; pointer-events: auto; }
  .notif-badge { width: 28px; height: 28px; border-radius: 9px; background: #0063cc; color: #fff; display: grid; place-items: center; font-size: 13px; font-weight: 700; flex: none; }
  .notif-copy { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 2px; }
  .notif-head { display: flex; align-items: center; justify-content: space-between; font-size: 11px; opacity: 0.68; }
  .notif-title { font-size: 13px; font-weight: 600; line-height: 1.3; }
  .notif-body { font-size: 12px; opacity: 0.82; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  iframe#phone { width: 100%; height: 100%; border: 0; display: block; background: transparent; }
  .stage-caption { font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 10px; }
  .dot-live { width: 7px; height: 7px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 4px rgba(34, 197, 94, 0.2); }

  /* 右侧调试控制台 */
  .deck {
    display: flex; flex-direction: column; gap: 12px; padding: 18px 20px; border-radius: 24px;
    max-height: calc(100vh - 32px); overflow-y: auto;
    background: var(--panel); border: 1px solid var(--panel-border);
    backdrop-filter: blur(28px) saturate(1.8); -webkit-backdrop-filter: blur(28px) saturate(1.8);
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.34);
  }
  .brand { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
  .brand h1 { font-size: 17px; font-weight: 700; letter-spacing: -0.02em; }
  .brand span { font-size: 11px; padding: 3px 9px; border-radius: 99px; background: var(--accent-soft); color: #7eb8ff; font-weight: 600; }
  .subtitle { font-size: 12px; color: var(--muted); line-height: 1.45; margin-top: -6px; }
  .group { display: flex; flex-direction: column; gap: 6px; }
  .group-label { font-size: 11px; font-weight: 600; color: var(--muted); letter-spacing: 0.03em; }
  .row { display: grid; gap: 6px; }
  .row.cols-2 { grid-template-columns: repeat(2, 1fr); }
  .row.cols-3 { grid-template-columns: repeat(3, 1fr); }
  .row.cols-4 { grid-template-columns: repeat(4, 1fr); }
  button.ctrl, a.ctrl {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px;
    min-height: 32px; padding: 0 10px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.08);
    background: var(--chip); color: var(--text); font: 500 12px/1.2 inherit; text-decoration: none; cursor: pointer;
    transition: background 150ms, border-color 150ms, transform 180ms cubic-bezier(.22, 1.25, .36, 1);
  }
  button.ctrl:hover, a.ctrl:hover { background: var(--chip-hover); }
  button.ctrl:active, a.ctrl:active { transform: scale(0.96); }
  button.ctrl.on { background: var(--accent-soft); border-color: rgba(96, 165, 250, 0.55); color: #93c5fd; font-weight: 600; }
  button.ctrl.primary { background: linear-gradient(135deg, #2563eb, #3b82f6); border-color: rgba(147, 197, 253, 0.45); color: #fff; font-weight: 600; min-height: 36px; }
  button.ctrl.primary:hover { filter: brightness(1.08); }
  .tips { padding: 10px 12px; border-radius: 14px; background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.07); font-size: 11.5px; line-height: 1.55; color: var(--muted); }
  .tips strong { color: var(--text); font-weight: 600; }
  .tips ul { list-style: none; display: flex; flex-direction: column; gap: 3px; margin-top: 3px; }
  @media (max-height: 820px) {
    .layout { padding: 10px 24px; gap: 24px; }
    .deck { gap: 8px; padding: 14px 16px; max-height: calc(100vh - 20px); }
    .subtitle { display: none; }
    .group { gap: 4px; }
    button.ctrl, a.ctrl { min-height: 29px; font-size: 11.5px; }
    button.ctrl.primary { min-height: 33px; }
    .tips { padding: 8px 10px; font-size: 11px; line-height: 1.42; }
  }
</style>
</head>
<body>
<div class="layout">
  <section class="stage">
    <div class="phone-shell">
      <div class="phone-screen" id="screen">
        <div class="punch-hole"></div>
        <div class="status-bar">
          <span>10:20</span>
          <span class="status-icons"><span>5G</span><span>Wi-Fi</span><i class="battery"></i></span>
        </div>
        <div class="notif-banner" id="notif-banner" role="button" tabindex="0">
          <span class="notif-badge">J</span>
          <div class="notif-copy">
            <div class="notif-head"><span>SuperJLU</span><span>刚刚</span></div>
            <div class="notif-title" id="notif-title"></div>
            <div class="notif-body" id="notif-body"></div>
          </div>
        </div>
        <iframe id="phone" title="SuperJLU Android 实时预览"></iframe>
        <div class="gesture-pill"></div>
      </div>
    </div>
    <div class="stage-caption">
      <span class="dot-live"></span>
      <span id="viewport-label">Android Pixel 8 · 412 × 840 · 实时热构建已就绪</span>
    </div>
  </section>

  <aside class="deck">
    <div class="brand">
      <h1>SuperJLU Air</h1>
      <span>Android 演示台</span>
    </div>
    <p class="subtitle">Mac 本地实时预览真实 Android 端界面与动效，修改源码后点刷新即刻验证。</p>

    <div class="group">
      <div class="group-label">外观主题</div>
      <div class="row cols-2">
        <button class="ctrl on" data-theme="light">浅色模式</button>
        <button class="ctrl" data-theme="dark">深色模式</button>
      </div>
    </div>

    <div class="group">
      <div class="group-label">全局玻璃质感（实时切换）</div>
      <div class="row cols-2">
        <button class="ctrl on" data-glass="standard">标准玻璃</button>
        <button class="ctrl" data-glass="clear">通透玻璃</button>
      </div>
    </div>

    <div class="group">
      <div class="group-label">安卓机型视口</div>
      <div class="row cols-3">
        <button class="ctrl on" data-size="412x812">Pixel 8</button>
        <button class="ctrl" data-size="390x790">标准屏</button>
        <button class="ctrl" data-size="360x760">紧凑 360</button>
      </div>
    </div>

    <div class="group">
      <div class="group-label">底部液态玻璃栏预设（实时热切换）</div>
      <div class="row cols-2">
        <button class="ctrl on" data-dock="grades,rooms,notices">经典 5 项</button>
        <button class="ctrl" data-dock="grades,exams,academic">考试学业 5 项</button>
        <button class="ctrl" data-dock="grades,exams,rooms,notices">6 项紧凑</button>
        <button class="ctrl" data-dock="grades,exams,academic,rooms,notices">全部 7 项</button>
      </div>
    </div>

    <div class="group">
      <div class="group-label">首次引导与手机推送测试</div>
      <div class="row cols-2">
        <button class="ctrl primary" id="btn-onboard" style="grid-column:1 / -1">✨ 模拟首次进入底栏自定义弹窗</button>
        <button class="ctrl" data-test-notify="grade">模拟新成绩推送</button>
        <button class="ctrl" data-test-notify="notice">模拟关注通知推送</button>
      </div>
    </div>

    <div class="group">
      <div class="group-label">页面快捷直达</div>
      <div class="row cols-4">
        <button class="ctrl" data-tab="schedule">课表</button>
        <button class="ctrl" data-tab="grades">成绩</button>
        <button class="ctrl" data-tab="exams">考试</button>
        <button class="ctrl" data-tab="academic">学业</button>
        <button class="ctrl" data-tab="rooms">教室</button>
        <button class="ctrl" data-tab="notices">通知</button>
        <button class="ctrl" data-tab="more">更多</button>
      </div>
    </div>

    <div class="group">
      <div class="group-label">数据场景</div>
      <div class="row cols-2">
        <button class="ctrl on" data-seed="student">丰富课表</button>
        <button class="ctrl" data-seed="vpn">WebVPN 过期（测试划掉）</button>
        <button class="ctrl" data-seed="demo">演示模式</button>
        <button class="ctrl" data-seed="empty">空课表</button>
      </div>
    </div>

    <div class="tips">
      <strong>Mac 鼠标直接体验真机手感：</strong>
      <ul>
        <li>• <strong>液态玻璃底栏</strong>：点击看水滴弹性拉伸，按住<strong>左右拖动</strong>滑选 Tab</li>
        <li>• <strong>顶栏渐透 + 搜索</strong>：下滑课表看「第 8 周」渐透，点右上角放大镜搜全站</li>
        <li>• <strong>轻滑切周</strong>：在课表网格上轻轻左右滑即可跟手翻周</li>
      </ul>
    </div>

    <div class="row cols-2">
      <button class="ctrl" id="btn-reload"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>刷新预览</button>
      <a class="ctrl" id="btn-raw" target="_blank" rel="noopener"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7"/><path d="M7 7h10v10"/></svg>纯 Android 全屏</a>
    </div>
  </aside>
</div>
<script>
  const phone = document.getElementById('phone');
  const screen = document.getElementById('screen');
  const vpLabel = document.getElementById('viewport-label');
  const rawLink = document.getElementById('btn-raw');
  const cfg = { scheme: 'light', seed: 'student', size: '412x840', onboarding: false };

  function buildUrl(extra = {}) {
    const p = new URLSearchParams({
      platform: 'android',
      scheme: cfg.scheme,
      seed: cfg.seed,
      now: '2026-10-27T10:20:00+08:00',
      latency: '140',
      safe: '34,0,26,0',
    });
    if (extra.onboarding) p.set('onboarding', '1');
    return '/index.html?' + p.toString();
  }

  function loadPhone(opts = {}) {
    const url = buildUrl(opts);
    phone.src = url;
    rawLink.href = buildUrl();
  }

  function post(msg) {
    try { phone.contentWindow?.postMessage(msg, location.origin); } catch {}
  }

  document.querySelectorAll('[data-theme]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-theme]').forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
      cfg.scheme = btn.dataset.theme;
      screen.classList.toggle('dark', cfg.scheme === 'dark');
      post({ type: 'sj-demo:theme', theme: cfg.scheme });
      rawLink.href = buildUrl();
    });
  });

  document.querySelectorAll('[data-glass]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-glass]').forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
      post({ type: 'sj-demo:glass', glass: btn.dataset.glass });
    });
  });

  document.querySelectorAll('[data-size]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-size]').forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
      const [w, h] = btn.dataset.size.split('x').map(Number);
      screen.style.width = w + 'px';
      screen.style.height = 'min(' + h + 'px, calc(100vh - 82px))';
      vpLabel.textContent = 'Android ' + btn.textContent + ' · ' + w + ' × ' + h + ' · 实时热构建已就绪';
    });
  });

  document.querySelectorAll('[data-dock]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-dock]').forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
      post({ type: 'sj-demo:dock', tabs: btn.dataset.dock.split(',') });
    });
  });

  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => post({ type: 'sj-demo:tab', tab: btn.dataset.tab }));
  });

  document.querySelectorAll('[data-seed]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-seed]').forEach(b => b.classList.remove('on'));
      btn.classList.add('on');
      cfg.seed = btn.dataset.seed;
      if (cfg.seed === 'vpn') {
        try {
          const raw = JSON.parse(sessionStorage.getItem('sj-mock-prefs') || '[]');
          const filtered = Array.isArray(raw) ? raw.filter(([k]) => k !== 'ui-vpn-banner-dismissed') : [];
          sessionStorage.setItem('sj-mock-prefs', JSON.stringify(filtered));
        } catch {}
      }
      loadPhone();
    });
  });

  document.getElementById('btn-onboard').addEventListener('click', () => {
    try {
      const raw = JSON.parse(sessionStorage.getItem('sj-mock-prefs') || '[]');
      const filtered = Array.isArray(raw) ? raw.filter(([k]) => k !== 'ui-dock-onboarded') : [];
      sessionStorage.setItem('sj-mock-prefs', JSON.stringify(filtered));
    } catch {}
    loadPhone({ onboarding: true });
  });

  const notifBanner = document.getElementById('notif-banner');
  const notifTitle = document.getElementById('notif-title');
  const notifBody = document.getElementById('notif-body');
  let notifTimer = null, notifLink = '';

  function showNotif(n) {
    notifTitle.textContent = n.title || 'SuperJLU 提醒';
    notifBody.textContent = n.body || '';
    notifLink = n.deepLink || '';
    notifBanner.classList.add('show');
    clearTimeout(notifTimer);
    notifTimer = setTimeout(() => notifBanner.classList.remove('show'), 4500);
  }
  notifBanner.addEventListener('click', () => {
    notifBanner.classList.remove('show');
    const m = /^superjlu:\\/\\/(?:tab\\/)?([a-z]+)/.exec(notifLink);
    if (m) post({ type: 'sj-demo:tab', tab: m[1] });
  });
  window.addEventListener('message', e => {
    if (e.origin === location.origin && e.data?.type === 'sj-demo:notify' && e.data.payload) showNotif(e.data.payload);
  });
  document.querySelectorAll('[data-test-notify]').forEach(btn => {
    btn.addEventListener('click', () => post({ type: 'sj-demo:test-notify', kind: btn.dataset.testNotify }));
  });

  document.getElementById('btn-reload').addEventListener('click', () => loadPhone());
  loadPhone();
</script>
</body>
</html>`;

const baseOpts = options({ dev: true, core, mock: true });
const htmlPlugin = {
  name: 'sj-demo-html',
  setup(b) {
    b.onEnd(res => {
      if (!res.errors.length) writeHtml(res.metafile);
    });
  },
};

const ctx = await context({ ...baseOpts, plugins: [...baseOpts.plugins, htmlPlugin], logLevel: 'info' });
await ctx.rebuild();
await ctx.watch();

const srv = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
  if (url.pathname === '/' || url.pathname === '/studio') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(STUDIO_HTML);
    return;
  }
  const clean = resolve(DIST, '.' + decodeURIComponent(url.pathname));
  if (!clean.startsWith(DIST) || !existsSync(clean) || statSync(clean).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const type = MIME[extname(clean)] ?? 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(readFileSync(clean));
});

srv.listen(port, '127.0.0.1', () => {
  console.log(`SuperJLU Air Android 演示台已启动：http://127.0.0.1:${port}/`);
  console.log(`纯 Android 视口直达：http://127.0.0.1:${port}/index.html?platform=android&seed=student&now=2026-10-27T10:20:00%2B08:00`);
});
