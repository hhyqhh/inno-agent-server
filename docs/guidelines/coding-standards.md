# 通用编码规范

## 1. TypeScript 规范

- 遵守各工作区 `tsconfig.json` 的 `strict: true` 设置。
- 导出函数、跨模块接口及 Store 公共方法建议显式声明参数与返回类型。
- 禁止使用 `@ts-ignore`；如遇第三方库类型缺陷必须绕过，使用 `@ts-expect-error` 并附一行原因注释。
- 避免使用 `as any` 强转；测试中如需构造局部 mock 对象，限定在测试文件内并尽量缩小类型断言范围。

## 2. 命名与目录约定

- 文件名：统一使用 `kebab-case`（如 `durable-session-service.ts`）；React 组件文件沿用所在目录现有命名风格（`PascalCase.tsx`）。
- 常量：`UPPER_SNAKE_CASE`；类型与接口：`PascalCase`；函数与变量：`camelCase`。
- 保持单文件职责单一：当单个模块出现多个独立子领域时，优先按领域拆文件，而不是把逻辑堆进入口文件（如 `server.ts`）。

## 3. 错误处理

- 禁止空 `catch {}` 块；如确实需要忽略特定可预期错误（如文件已不存在 `ENOENT`），必须显式判断错误码并加注释。
- 后端向前端返回错误时，避免泄露内部堆栈、SQL 语句或敏感凭据；完整错误上下文记录到结构化日志中。
- 异步清理逻辑（释放锁、关闭连接、清理临时目录）必须放在 `try / finally` 中。

## 4. 安全与配置

- 严禁在代码中硬编码 API Key、Token、密码或内网地址。
- 所有新增配置项必须经过 `normalizeConfig` 提供安全默认值，并明确区分「平台运维配置（`config.json`）」与「租户个人配置（`tenant_configs`）」。
- 处理文件路径或压缩包解压时，必须校验路径穿越（canonical path / symlink check），参考 `durable-env.ts` 的做法。

## 5. 代码格式

- 当前仓库尚未引入自动化 Linter/Formatter；修改文件时请保持与当前文件一致的缩进（Tab/空格）和引号风格，不要对未改动的代码做大面积重排。
