# 前端开发规范（apps/inno-agent/web）

本文件补充根目录 `AGENTS.md`，适用于 `apps/inno-agent/web/` 下的全部前端代码。

## 1. 技术栈与组件边界

- **只写 React 组件**：新组件统一放在 `web/src/react/`，使用 React 19 + Tailwind CSS 4。
- **禁止新增 Lit 组件**：`components/` 下的 Lit 代码与 `pi-web-ui` 仅作历史兼容保留，不得新增 Lit 组件或把新业务逻辑写进 Lit 层。
- **TS 配置**：TypeScript 仅用于构建期类型检查（`tsc && vite build`），不产出 JS。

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
