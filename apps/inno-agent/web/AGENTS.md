# 前端开发规范（apps/inno-agent/web）

本文件补充根目录 `AGENTS.md`，适用于 `apps/inno-agent/web/` 下的全部前端代码。

## 1. 技术栈与组件选型白名单

> **红线：禁止重复造轮子。** 通用 UI 与交互能力优先复用仓库已有库，其次按需引入成熟流行、可信任的开源组件（优先采用下表「按需增量」选型）；仅在无任何可信任的流行开源组件时才允许手写。同时禁止为已有同类能力重复引入竞品库。

| 类别 | 选型（以现有方案为准） | 说明 |
|---|---|---|
| 构建 | Vite 6 + `@vitejs/plugin-react` | `tsc && vite build` |
| 框架 | React 19 + TypeScript 5.x | `strict: true`，仅写 React 组件（`web/src/react/`），**禁止新增 Lit** |
| 样式与主题 | Tailwind CSS v4（`@tailwindcss/vite`）+ `web/src/themes.css` | 沿用 `light` / `warm` / `ocean` / `innospark` 四套主题 CSS 变量 |
| 基础 UI 组件 | `lucide-react`、`motion`；**按需增量**：`shadcn/ui` + Radix 原语 + `sonner` + `cmdk` + `class-variance-authority` + `tailwind-merge` | 存量 `web/src/react/ui/*` 已冻结，新控件直接用开源组件并对接 `themes.css` 变量（详见 `docs/guidelines/migration-roadmap.md`） |
| 状态管理 | 自研 `EventEmitter` Store（`web/src/stores/`）+ `web/src/api/` | 保持单一状态体系，不引入 Zustand / Redux / TanStack Query |
| 路由 | **按需增量**：`react-router` v7（`createBrowserRouter`） | 后续拆分多页时采用，支持路由级懒加载 |
| 认证 | Better Auth（`/api/auth/*` + `/api/session`） | 与后端 Session/Cookie 机制对齐，不引入 OIDC 客户端 |
| SSE | 原生 `fetch` 流式读取（封装于 `web/src/api/`） | 统一经 `api/` 层处理 |
| 表单 | **按需增量**：`react-hook-form` + `zod` | 复杂表单场景按需引入 |
| 表格 / 树 | 目录树用 `react-arborist`；**按需增量**：`@tanstack/react-table` | 已有目录树不重复造轮子 |
| Markdown 渲染 | `streamdown`（`@streamdown/cjk` / `code` / `math` / `mermaid`）+ `highlight.js` | 不再新引入 `react-markdown` 体系 |
| 代码与 Wiki 编辑 | `@uiw/react-codemirror`（代码）、`@uiw/react-md-editor`（Markdown） | 复用现有编辑器 |
| 图谱与图表 | `cytoscape`（+ `cola` / `cose-bilkent`）、`echarts`、`@viz-js/viz` | 不再新引入 `@xyflow/react` |
| 文档预览 | `docx-preview`、`xlsx`、现有 `pi-web-ui` 预览及后端 pptx→svg 链路 | 保持现有预览链路 |
| 国际化（i18n） | `i18next` + `react-i18next`（`web/src/i18n/`） | `zh-CN`（默认）+ `en`，持久化键 `inno.locale` |
| 日期时间 | **按需增量**：`date-fns` v4 | 需要复杂时间格式化/计算时按需引入 |
| 测试 | `vitest` + `@testing-library/react` + `jsdom`；**按需增量**：`MSW` v2 | 与仓库根目录 Vitest 体系一致 |

## 2. 状态管理与 API 分层

- **单向分层**：`React 组件 -> web/src/stores/ -> web/src/api/ -> web/src/api/client.ts`。
- **Store 规范**：领域状态放在 `web/src/stores/`（继承 `EventEmitter`），组件通过订阅事件获取快照并重渲染。
- **禁止绕过 API 层**：Store 与 React 组件**严禁直接调用 `fetch`**，所有 REST / SSE 请求必须封装在 `web/src/api/` 中并通过 `client.ts` 发出。

## 3. 主题与国际化（i18n）

- **四套主题**：项目支持 `light`、`warm`、`ocean`、`innospark` 四套主题，定义在 `web/src/themes.css`。新增样式必须使用 CSS 变量或语义化 Tailwind 类，禁止硬编码在暗色/其他主题下不可读的固定色值。
- **双语支持**：UI 支持中文（`zh-CN`，默认）和英文（`en`），通过 `web/src/i18n/` + `react-i18next` 管理。所有用户可见文案必须走 i18n key，新增文案时**同步补齐中英文词条**，禁止在 JSX 中硬编码中文或英文提示。

## 4. Vite 代理与构建注意事项

- 开发代理目标必须使用 IPv4 字面量 `http://127.0.0.1:3000`（避免 Windows 下 `localhost` 解析到 `::1` 导致 502）。
- 不要随意删除 `web/vite.config.ts` 中的 `stubLmStudioPlugin`、`link-katex-fonts` 和 `manualChunks` 配置。
