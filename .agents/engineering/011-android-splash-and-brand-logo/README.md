# 011 Android 原生冷启动闪屏与「环幕广场 A」品牌升级

- 状态：done
- 关联规格：`.agents/specs/05-android-splash/README.md`
- 关联产品卡片：无

## 目标与范围

落地 Android 客户端亮/暗双模无缝冷启动闪屏（消除远端热更新 WebView 加载期间的全黑空屏），并全站统一升级品牌图形为定稿方案「环幕广场 A」与 `Instrument Serif Italic` 字标。

**范围内**：
- Web 品牌标识升级：`public/favicon.svg`、`src/web/components/AgoraLogo.vue`、`index.html`（内联首帧亮/暗背景色避免白闪）；
- Web ↔ 原生就绪握手：`src/web/composables/useNativeApp.ts` 在首屏绘制两帧后通知 `window.AgoraNativeSplash?.ready?.()`；
- Android 原生资源：`res/font/instrument_serif_italic.ttf`、`res/drawable/ic_splash_logo.xml`、`res/drawable-v24/ic_launcher_foreground.xml`、`res/mipmap-*/ic_launcher*.png`、`res/values/colors.xml`、`res/values-night/colors.xml`、`res/values/styles.xml`、`res/values-night/styles.xml`；
- Android 原生启动层：`MainActivity.java` 接入 `SplashScreen.installSplashScreen(this)`，配合 `AgoraSplashOverlay.java` 实现像素对齐承接层（裸标 `72dp` + `Instrument Serif Italic` `Agora` + `112dp × 2.5dp` 无刻度流光滑条 + `220ms` 淡出退场 + `4500ms` 超时兜底）；
- 升级 `versionCode`（7 → 8）、部署 Web、打包签名 Release APK。

## 验证结果

- Web：`pnpm exec vp check --fix`（0 warnings / 0 errors）、`pnpm typecheck`（通过）、`pnpm test`（10 files / 46 tests 通过）、`cf deploy` 上线 `https://agora.dokduk.cc`（Worker Version `f78c399c-0fea-4e10-9281-2ae517390ded`，`/api/health` 返回 `{"ok":true}`）。
- Android：`pnpm cap:sync` 同步 `dist-mobile`、`./gradlew assembleRelease` 构建通过（`versionCode 8`，`2.7M`），`apksigner verify` v2 签名校验通过，产出路径 `dist-apk/agora-0.1.0-release.apk`。
