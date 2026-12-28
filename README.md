# SuperJLU Air

吉林大学本科生教务与校园服务客户端（Android 个人重构改版），支持课表、成绩与绩点、考试倒计时、空教室查询、学业进度与校内通知。

> [!NOTE]
> **开源声明与非官方提示**
> - 本仓库在 **MIT License** 下基于 [SuperJLU-atlas](https://github.com/sweetcornna/SuperJLU-atlas)（v2.1.1）进行 Android 界面重构与体验优化；上游原项目为 [@Runa-Asahi](https://github.com/Runa-Asahi) 创建的 [SuperJLU](https://github.com/Runa-Asahi/SuperJLU)。完整版权与许可见 [LICENSE](LICENSE)。
> - 本项目为**学生个人自用改版**，与吉林大学官方及原作者无隶属关系；按 MIT 许可原样提供，不承诺适配所有机型或长期维护。

## 相比上游的主要改动（Android）

- **界面与动效重构**：液态玻璃（Liquid Glass）悬浮底栏与物理弹簧水滴指示器、右上角全局搜索、滑动羽化渐透页头、低阈值跟手翻周，以及首次启动可自定义底栏常用入口。
- **提醒增强**：新增「新成绩公布提醒」与「关注校内通知提醒」，接入 Android 原生通知渠道并可在「更多」中按需开关。
- **会话与网络稳定性**：修复 WebVPN 代理 Cookie 合并落盘与并发刷新冲突，支持记住密码下的 CAS 静默续期（遵循学校强制微信二次认证限制，不会绕过认证），并支持校内直连 / 校外 WebVPN 智能切换。
- **应用内覆盖更新**：接入独立固定签名与 GitHub Releases 自动发版，支持在「更多 → 检查更新」中直接下载 APK 并唤起系统安装器覆盖升级（保留本机数据与登录态）。

## 下载与更新

- **首次安装**：前往 [Releases 页面](https://github.com/wuuuuu789-cell/superjlu-air/releases/latest) 下载 `SuperJLU-Air-Android.apk`。
- **共存包名**：默认使用独立包名后缀 `.air`（`io.github.sweetcornna.superjlu.air`），可与原版 SuperJLU 并存安装。
- **后续升级**：在应用内打开「更多 → 检查更新」，点击「立即更新」即可下载并覆盖安装（首次需要授予一次「允许安装未知应用」权限；若网络较慢也可点击下方「发布页」改用浏览器下载）。

## 隐私与安全

- **无自建服务器、无统计、无广告、无第三方 SDK**：所有教务、WebVPN、通知数据均由本机直接访问吉林大学官方站点并加密保存在 Android Keystore 保护的本地存储中。
- 仅在检查更新与下载新版安装包时，匿名访问本仓库公开的 GitHub Releases 接口与发行资产。

## 致谢与许可

- 原作者：[@Runa-Asahi](https://github.com/Runa-Asahi)（[SuperJLU](https://github.com/Runa-Asahi/SuperJLU)）
- 上游架构重写：[SuperJLU-atlas](https://github.com/sweetcornna/SuperJLU-atlas)
- 开源协议：[MIT License](LICENSE)
