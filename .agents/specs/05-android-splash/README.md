---
title: Android 客户端冷启动闪屏与新品牌 Logo 设计
status: shipped
tags: [android, capacitor, splash, branding, mobile]
created: 2027-01-02
updated: 2027-01-02
summary: 为 Capacitor Android APK 落地亮/暗双模无缝冷启动闪屏，并全站升级为「环幕广场 A」几何标识与 Instrument Serif Italic 字标。
tracking: []
---

# Android 客户端冷启动闪屏与新品牌 Logo 设计

> 关联总体规约：`.agents/specs/01-product-overview/README.md`  
> 交互式终态设计稿：`.agents/specs/05-android-splash/artifacts/splash-design/`（Boss Artifacts）

## 1. 事从何来（背景与目标）

### 背景与痛点
1. 当前 Android APK 冷启动时仅展示纯色 `#1B1B1B`（`AppTheme.NoActionBarLaunch`），在 Capacitor 远端加载 `https://agora.dokduk.cc` 的 0.5s～1.5s 真空期内呈全黑空屏。
2. 旧版三角形 Logo 放大至闪屏与桌面图标时棱角生硬，缺乏与 Agora（古希腊公共广场 / 议事剧场）语义呼应的辨识度。

### 核心目标
- **亮/暗双模零闪烁**：第 0 帧即匹配系统浅色（`#FFFFFF`）或深色（`#1B1B1B`），状态栏与导航栏同色。
- **双阶段无缝衔接**：Android 12+ 原生 `SplashScreen` 与远端 WebView 加载承接层像素级同坐标衔接，无双闪屏跳动；Vue 首屏就绪后 `220ms` 平滑淡出。
- **品牌标识统一升级**：新图形「环幕广场 A」同步应用于 Android 闪屏、Android 桌面图标、Web Favicon 与侧边栏品牌标志。

---

## 2. 定稿视觉规范

- **图形标识**：**环幕广场 A**（外环剧场穹框 + 几何 `A` + 双层圆弧声浪），闪屏中采用**无外框裸标**（`72dp`），暗色纯白、亮色 `#1B1B1B`。
- **字标**：首字母大写 **`Agora`**，字体 **`Instrument Serif Italic`**（内置离线字体 `res/font/instrument_serif_italic.ttf`，第 0 帧即显）。
- **加载反馈**：**无刻度流光滑条**（`112dp × 2.5dp` 圆角轨道，中性微光循环滑过，不展示百分比）。
- **退场动效**：收到 Web 首屏就绪信号后执行 `220ms` `opacity 1→0` + `scale 1→1.03` 退场；4.5s 超时兜底自动释放防卡死。

---

## 3. 技术落地与验收要点

- 工程实施：`.agents/engineering/011-android-splash-and-brand-logo/`

1. **Android 原生层**：
   - `MainActivity.onCreate()` 启用 `SplashScreen.installSplashScreen(this)`，配置亮/暗 `Theme.Agora.Starting`（`Theme.SplashScreen`）。
   - 生成原生矢量 `@drawable/ic_splash_logo`（环幕广场 A）与 `@drawable/ic_splash_wordmark`（Instrument Serif Italic `Agora`），并同步更新自适应桌面图标 `ic_launcher_foreground.xml` / `mipmap-*`。
   - 挂载原生像素对齐承接覆盖层（含无刻度流光滑条动画），通过 WebView JS Interface（`window.AgoraNativeSplash.ready()`）或首屏挂载回调触发 220ms 淡出退场。
2. **Web 层同步**：
   - 替换 `public/favicon.svg` 及侧边栏品牌图标为「环幕广场 A」。
   - 在 `src/web/composables/useNativeApp.ts` 首屏挂载完成后通知原生层退场。
3. **验证与交付**：
   - 升级 `versionCode`、构建签名 Release APK，在本地 Android 模拟器亮/暗双模验证冷启动过渡并交付新版 APK。
