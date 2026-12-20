// @vitest-environment jsdom
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SkillsPanel } from "./SkillsPanel.js";
import { renderWithTooltipProvider as render } from "./test-utils.js";
import { skillsStore } from "../stores/skills-store.js";
import { sessionsStore } from "../stores/sessions-store.js";
import { chatStore } from "../stores/chat-store.js";
import { appStore } from "../stores/app-store.js";
import * as skillsApi from "../api/skills.js";
import type { SkillInfo } from "../types/skills.js";
import type { WorkspaceFileDetail, WorkspaceTreeNode } from "../types/workspace.js";

vi.mock("./LazyCodeEditor.js", () => ({
	LazyCodeEditor: ({ value }: { value: string }) => <textarea aria-label="Code editor" value={value} readOnly />,
}));
vi.mock("./LazyMarkdownEditor.js", () => ({
	LazyMarkdownEditor: ({ value }: { value: string }) => <textarea aria-label="Markdown editor" value={value} readOnly />,
}));

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, fallback?: string | { count?: number; defaultValue?: string }) => {
			if (typeof fallback === "object" && fallback !== null) {
				if (key === "skills.viewAllInCategory" && typeof fallback.count === "number") return `查看全部 ${fallback.count} 项`;
				return fallback.defaultValue ?? key;
			}
			return ({
				"skills.add": "添加",
				"skills.createViaChat": "通过对话创建",
				"skills.createViaChatDesc": "创建个性化技能，将保存在本地",
				"skills.generating": "正在启动…",
				"skills.uploadSkill": "上传技能",
				"skills.uploadSkillDesc": "导入技能文件，仅本地化安装",
				"skills.useSkill": "使用",
				"skills.tabs.mine": "我的技能",
				"skills.tabs.label": "技能来源",
				"skills.searchPlaceholder": "搜索技能",
				"skills.uncategorized": "未分类",
				"skills.filterAll": "全部",
				"skills.mineEmpty": "暂无技能",
				"skills.mineEmptyDesc": "生成或上传技能",
				"skills.noResults": "无匹配技能",
				"skills.noDescription": "暂无描述",
				"skills.deleteConfirmTitle": "删除技能",
				"skills.toggleEnable": "启用或停用技能",
				"skills.chooseScenarioSubtitle": "请选择你想要执行的具体操作",
				"skills.scenarioFreeInput": "无需预设场景",
				"skills.scenarioFreeInputDesc": "我自己输入",
				"skills.fromSkillMd": "以下内容来自技能 SKILL.md 原文",
				"skills.openFiles": "文件与源码",
				"skills.sourceLocal": "本地已安装",
				"skills.filesTitle": "技能文件",
				"skills.backToWarehouse": "技能仓库",
				"common.delete": "删除",
				"common.cancel": "取消",
				"common.confirm": "确定",
				"common.close": "关闭",
				"common.clear": "清除",
				"common.enabled": "已启用",
				"common.disabled": "已禁用",
				"common.copy": "复制",
				"common.copied": "已复制",
				"common.edit": "编辑",
				"common.save": "保存",
				"common.loading": "加载中…",
				"common.collapseSidebar": "折叠侧边栏",
				"common.expandSidebar": "展开侧边栏",
				"preview.refresh": "刷新",
				"preview.enableScripts": "启用脚本",
				"preview.disableScripts": "停用脚本",
				"preview.htmlScriptsBlocked": "安全预览已默认禁用脚本",
				"preview.htmlScriptsEnabled": "已在隔离沙盒中启用脚本",
			} as Record<string, string>)[key] ?? fallback ?? key;
		},
		i18n: { language: "zh-CN" },
	}),
}));

function skill(name: string, overrides: Partial<SkillInfo> = {}): SkillInfo {
	return {
		name,
		description: `${name} server description`,
		enabled: true,
		loaded: true,
		filePath: `/skills/${name}/SKILL.md`,
		size: 1024,
		updatedAt: "2026-01-01T00:00:00.000Z",
		diagnostics: [],
		...overrides,
	};
}

function markdownFile(content = "# Skill\n\nDocumentation"): WorkspaceFileDetail {
	return {
		path: "SKILL.md",
		name: "SKILL.md",
		kind: "markdown",
		mimeType: "text/markdown",
		size: content.length,
		updatedAt: "2026-01-01T00:00:00.000Z",
		content,
	};
}

const originalPage = appStore.page;
const originalSession = sessionsStore.currentSessionId;

beforeEach(() => {
	vi.spyOn(skillsStore, "load").mockResolvedValue();
	vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
		callback(0);
		return 1;
	});
	appStore.setPage("skills", "none");
	sessionsStore.currentSessionId = "session";
	chatStore.isSending = false;
	skillsStore.skills = [];
	skillsStore.selectedSkill = null;
	skillsStore.previewSkill = null;
	skillsStore.skillTree = null;
	skillsStore.currentFile = null;
	skillsStore.isLoading = false;
	skillsStore.hasLoaded = false;
	skillsStore.isLoadingTree = false;
	skillsStore.isLoadingFile = false;
	skillsStore.isEditing = false;
	skillsStore.isSaving = false;
	skillsStore.editBuffer = "";
	skillsStore.error = null;
});

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	skillsStore.skills = [];
	skillsStore.selectedSkill = null;
	skillsStore.previewSkill = null;
	skillsStore.skillTree = null;
	skillsStore.currentFile = null;
	skillsStore.isEditing = false;
	sessionsStore.currentSessionId = originalSession;
	appStore.setPage(originalPage, "none");
});

describe("installed skills list and search", () => {
	it("shows My Skills with count, local copy, and server-description fallback without remote tabs", () => {
		skillsStore.skills = [skill("docx"), skill("custom-skill", { description: "Custom server summary", enabled: false })];
		const { getByRole, getByText, queryByRole, queryByText } = render(<SkillsPanel />);

		expect(getByRole("tab", { name: /我的技能2/ })).toBeTruthy();
		expect(queryByRole("tab", { name: /技能库/ })).toBeNull();
		expect(getByText("Word 文档")).toBeTruthy();
		expect(getByText("创建、读取和编辑 Word 文档，轻松处理报告与正式文稿。")).toBeTruthy();
		expect(getByText("Custom server summary")).toBeTruthy();
		expect(getByText("已禁用")).toBeTruthy();
		expect(queryByText("docx server description")).toBeNull();
		expect(queryByText(/导入/)).toBeNull();
	});

	it("focuses search with slash, searches friendly names, and clears with Escape", () => {
		skillsStore.skills = [skill("docx"), skill("pdf")];
		const { getByRole, getByText, queryByText } = render(<SkillsPanel />);
		const input = getByRole("textbox", { name: "搜索技能" });

		fireEvent.keyDown(window, { key: "/" });
		expect(document.activeElement).toBe(input);
		fireEvent.change(input, { target: { value: "Word" } });
		expect(getByText("Word 文档")).toBeTruthy();
		expect(queryByText("PDF 文档")).toBeNull();
		fireEvent.keyDown(input, { key: "Escape" });
		expect(input).toHaveProperty("value", "");
		expect(getByText("PDF 文档")).toBeTruthy();
		fireEvent.keyDown(input, { key: "Escape" });
		expect(document.activeElement).not.toBe(input);
	});

	it("collapses large categories and reveals every row with view all", () => {
		skillsStore.skills = Array.from({ length: 7 }, (_, index) => skill(`custom-${index + 1}`, { category: "开发" }));
		const { getByRole, getByText, queryByText } = render(<SkillsPanel />);
		expect(queryByText("custom-7")).toBeNull();
		fireEvent.click(getByRole("button", { name: "查看全部 7 项" }));
		expect(getByText("custom-7")).toBeTruthy();
	});
});

describe("skill actions", () => {
	it("starts /skill-create from the Add menu in the current chat", async () => {
		const send = vi.spyOn(chatStore, "send").mockResolvedValue();
		const { getByRole, findByText } = render(<SkillsPanel />);
		fireEvent.pointerDown(getByRole("button", { name: /添加/ }));
		expect(await findByText("上传技能")).toBeTruthy();
		fireEvent.click(await findByText("通过对话创建"));
		await waitFor(() => expect(send).toHaveBeenCalledWith("/skill-create"));
		expect(appStore.page).toBe("chat");
	});

	it("opens scenarios and launches the free-input option as /skill", async () => {
		skillsStore.skills = [skill("docx")];
		const send = vi.spyOn(chatStore, "send").mockResolvedValue();
		const { getByRole, getAllByRole } = render(<SkillsPanel />);
		fireEvent.click(getByRole("button", { name: "使用" }));
		const dialog = getByRole("dialog");
		const options = getAllByRole("radio");
		fireEvent.click(options[options.length - 1]!);
		fireEvent.click(within(dialog).getByRole("button", { name: "确定" }));
		await waitFor(() => expect(send).toHaveBeenCalledWith("/docx"));
	});

	it("requires confirmation before deleting an installed skill", async () => {
		skillsStore.skills = [skill("docx")];
		const remove = vi.spyOn(skillsStore, "remove").mockResolvedValue();
		const { getByRole } = render(<SkillsPanel />);
		fireEvent.click(getByRole("button", { name: "删除" }));
		expect(remove).not.toHaveBeenCalled();
		const dialog = getByRole("dialog", { name: "删除技能" });
		fireEvent.click(within(dialog).getByRole("button", { name: "删除" }));
		await waitFor(() => expect(remove).toHaveBeenCalledWith("docx"));
	});
});

describe("SKILL.md modal and studio", () => {
	it("opens a deep-linked SKILL.md modal and enters files from it", async () => {
		skillsStore.skills = [skill("docx")];
		skillsStore.previewSkill = "docx";
		vi.spyOn(skillsApi, "getSkillContent").mockResolvedValue({ name: "docx", content: "---\nversion: 1.2\n---\n# Word guide\n\nBody" });
		const selectSkill = vi.spyOn(skillsStore, "selectSkill").mockResolvedValue();
		const { findByRole, findByText, getByRole } = render(<SkillsPanel />);

		expect(await findByText("Word guide")).toBeTruthy();
		fireEvent.click(await findByRole("button", { name: /文件与源码/ }));
		expect(selectSkill).toHaveBeenCalledWith("docx");
		expect(skillsStore.previewSkill).toBeNull();
		expect(getByRole("tab", { name: /我的技能/ })).toBeTruthy();
	});

	it("navigates relative Markdown links and copies the current file", async () => {
		const tree: WorkspaceTreeNode[] = [
			{ name: "references", path: "references", type: "directory", children: [
				{ name: "input.md", path: "references/input.md", type: "file", size: 20 },
			] },
			{ name: "SKILL.md", path: "SKILL.md", type: "file", size: 80 },
		];
		skillsStore.skills = [skill("docx")];
		skillsStore.selectedSkill = "docx";
		skillsStore.skillTree = tree;
		skillsStore.currentFile = markdownFile("# Guide\n\n[Input](references/input.md)");
		vi.spyOn(skillsStore, "selectSkill").mockResolvedValue();
		const selectFile = vi.spyOn(skillsStore, "selectFile").mockResolvedValue();
		const writeText = vi.fn().mockResolvedValue(undefined);
		vi.stubGlobal("navigator", Object.assign(Object.create(window.navigator), { clipboard: { writeText } }));
		const { getByRole, container, findByText } = render(<SkillsPanel />);

		expect(container.querySelector(".sd-canvas")).not.toBeNull();
		expect(container.querySelector(".sd-nav")).not.toBeNull();
		expect(getByRole("button", { name: /SKILL.md/ })).toBeTruthy();
		fireEvent.click(getByRole("link", { name: "Input" }));
		expect(selectFile).toHaveBeenCalledWith("references/input.md");
		fireEvent.click(getByRole("button", { name: "复制" }));
		await waitFor(() => expect(writeText).toHaveBeenCalledWith("# Guide\n\n[Input](references/input.md)"));
		expect(await findByText("已复制")).toBeTruthy();
	});

	it("saves edits with Cmd/Ctrl+S", async () => {
		skillsStore.skills = [skill("docx")];
		skillsStore.selectedSkill = "docx";
		skillsStore.skillTree = [{ name: "SKILL.md", path: "SKILL.md", type: "file" }];
		skillsStore.currentFile = markdownFile();
		skillsStore.isEditing = true;
		skillsStore.editBuffer = "updated";
		vi.spyOn(skillsStore, "selectSkill").mockResolvedValue();
		const saveFile = vi.spyOn(skillsStore, "saveFile").mockResolvedValue();
		render(<SkillsPanel />);
		fireEvent.keyDown(window, { key: "s", metaKey: true });
		await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1));
	});

	it("blocks HTML scripts by default and toggles them only on explicit request", () => {
		skillsStore.skills = [skill("docx")];
		skillsStore.selectedSkill = "docx";
		skillsStore.skillTree = [{ name: "demo.html", path: "demo.html", type: "file" }];
		skillsStore.currentFile = {
			path: "demo.html",
			name: "demo.html",
			kind: "html",
			mimeType: "text/html",
			size: 60,
			updatedAt: "2026-01-01T00:00:00.000Z",
			content: "<html><body><button onclick=\"run()\">Run</button><script>function run(){}</script></body></html>",
		};
		vi.spyOn(skillsStore, "selectSkill").mockResolvedValue();
		const { getByTitle, getByRole } = render(<SkillsPanel />);
		expect(getByTitle("demo.html").getAttribute("sandbox")).toBe("");
		fireEvent.click(getByRole("button", { name: "启用脚本" }));
		expect(getByTitle("demo.html").getAttribute("sandbox")).toBe("allow-scripts");
		fireEvent.click(getByRole("button", { name: "停用脚本" }));
		expect(getByTitle("demo.html").getAttribute("sandbox")).toBe("");
	});
});
