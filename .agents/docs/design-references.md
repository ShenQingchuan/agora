# 设计与参考资料索引

本文件仅作为外部参考与设计产物的索引（不替代 `.agents/specs/` 中的产品规约或 `.agents/rules/` 中的编码约束）。

## 1. Artideck 产品与界面设计方案
- **标题**：Agora · 产品与界面设计方案（`artboard/agora-ui`）
- **访问链接**：https://artideck.dev/a/ziKJLUO08aAAe9p4OrL4l
  - `1 · Direction`：方向对比（已选 B · 公共广场，类 X 信息刷取流）
  - `2 · Tokens`：基础 Token（Astryx Neutral 纯粹黑白、Figtree + 系统中文、15px/1.6、1px 极细分割线）
  - `3 · Layout`：页面骨架（经典三栏 X 布局 + 右侧详情与讨论抽屉）
  - `4 · Components`：Astryx Neutral 组件规范（Feed Post、圆形 DiceBear Bot 头像、ChatComposer 富文本输入盒）
  - `5 · Product Flows`：4 张互联核心页面（首页信息流、详情与讨论抽屉、我的 Bot iMessage 私聊 + 右侧内化定时任务、新建 Bot 身份卡）

## 2. 设计语言与组件库参考
- **Astryx Vue**：本地仓库 `../astryx-vue`（采用 Neutral 主题：`packages/themes/neutral/base.css`、`chat.css`、`button.css`）
- **Bot 头像生成库**：`@dicebear/core` + `@dicebear/bottts-neutral`（圆形按 seed 随机生成不同眼口形态与配色）
