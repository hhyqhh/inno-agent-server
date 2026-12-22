import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Beaker, FlaskConical, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { experimentStore } from "../stores/experiment-store.js";
import type {
	ExperimentCreateInput,
	ExperimentRecord,
	ExperimentReference,
	ExperimentStatus,
} from "../types/experiments.js";
import { useStoreSnapshot } from "./hooks.js";
import {
	Button,
	Dialog,
	ExperimentBodySkeleton,
	IconButton,
	Input,
	Select,
	SelectContent,
	SelectOption,
	SelectTrigger,
	SelectValue,
	Textarea,
	WORKBENCH_PAGE_ACTIONS_CLASS,
	WORKBENCH_PAGE_CONTAINER_CLASS,
	WORKBENCH_PAGE_SCROLL_CLASS,
	WORKBENCH_PAGE_TOPBAR_CLASS,
} from "./ui/index.js";

const STATUSES: ExperimentStatus[] = ["planned", "running", "completed", "failed", "archived"];

interface ExperimentFormState {
	title: string;
	objective: string;
	status: ExperimentStatus;
	hypothesis: string;
	protocol: string;
	conditions: string;
	observations: string;
	results: string;
	conclusion: string;
	tags: string;
	references: string;
}

function emptyForm(): ExperimentFormState {
	return { title: "", objective: "", status: "planned", hypothesis: "", protocol: "", conditions: "", observations: "", results: "", conclusion: "", tags: "", references: "" };
}

function formatReferences(references: ExperimentReference[]): string {
	return references.map((reference) => `${reference.kind} | ${reference.value}${reference.label ? ` | ${reference.label}` : ""}`).join("\n");
}

function formFor(record: ExperimentRecord): ExperimentFormState {
	return {
		title: record.title,
		objective: record.objective,
		status: record.status,
		hypothesis: record.hypothesis,
		protocol: record.protocol,
		conditions: record.conditions.map((condition) => `${condition.name} | ${condition.value} | ${condition.unit ?? ""}`).join("\n"),
		observations: record.observations,
		results: record.results,
		conclusion: record.conclusion,
		tags: record.tags.join(", "),
		references: formatReferences(record.references),
	};
}

function parseConditions(value: string): ExperimentCreateInput["conditions"] {
	return value.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
		const [name, conditionValue, unit] = line.split("|").map((part) => part.trim());
		if (!name || !conditionValue) throw new Error("invalidConditions");
		return { name, value: conditionValue, ...(unit ? { unit } : {}) };
	});
}

function parseReferences(value: string): ExperimentReference[] {
	return value.split("\n").map((line) => line.trim()).filter(Boolean).map((line) => {
		const [kind, referenceValue, label] = line.split("|").map((part) => part.trim());
		if (!kind || !["doi", "pubchem", "url", "file", "session"].includes(kind) || !referenceValue) throw new Error("invalidReferences");
		return { kind: kind as ExperimentReference["kind"], value: referenceValue, ...(label ? { label } : {}) };
	});
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
	return <label className="block text-sm"><span className="mb-1.5 block text-xs font-medium text-[var(--inno-text-muted)]">{label}</span>{children}</label>;
}

function ExperimentFormDialog({ record, onClose }: { record?: ExperimentRecord; onClose: () => void }) {
	const { t } = useTranslation();
	const [form, setForm] = useState<ExperimentFormState>(() => record ? formFor(record) : emptyForm());
	const [formElement, setFormElement] = useState<HTMLFormElement | null>(null);
	const [error, setError] = useState<string | null>(null);
	const saving = useStoreSnapshot(experimentStore, () => experimentStore.isSaving);
	const update = <K extends keyof ExperimentFormState>(key: K, value: ExperimentFormState[K]) => setForm((current) => ({ ...current, [key]: value }));

	async function submit(event: FormEvent) {
		event.preventDefault();
		setError(null);
		try {
			const input: ExperimentCreateInput = {
				title: form.title.trim(),
				objective: form.objective.trim(),
				status: form.status,
				hypothesis: form.hypothesis.trim(),
				protocol: form.protocol.trim(),
				conditions: parseConditions(form.conditions),
				observations: form.observations.trim(),
				results: form.results.trim(),
				conclusion: form.conclusion.trim(),
				tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
				references: parseReferences(form.references),
				...(record?.sessionId ? { sessionId: record.sessionId } : {}),
			};
			if (record) await experimentStore.update(record.id, { ...input, expectedVersion: record.version });
			else await experimentStore.create(input);
			onClose();
		} catch (caught) {
			setError(caught instanceof Error && caught.message === "invalidConditions"
				? t("experiments.form.invalidConditions")
				: caught instanceof Error && caught.message === "invalidReferences"
					? t("experiments.form.invalidReferences")
					: caught instanceof Error ? caught.message : String(caught));
		}
	}

	return <Dialog label={record ? t("experiments.form.editTitle") : t("experiments.form.newTitle")} className="inno-confirm-dialog w-full max-w-3xl" onClose={onClose}>
		<form ref={setFormElement} onSubmit={(event) => void submit(event)} className="flex max-h-[88vh] flex-col">
			<header className="flex shrink-0 items-center justify-between border-b border-[var(--inno-border)] px-5 py-4">
				<h2 className="text-base font-semibold text-[var(--inno-text)]">{record ? t("experiments.form.editTitle") : t("experiments.form.newTitle")}</h2>
			</header>
			<div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto px-5 py-4 md:grid-cols-2">
				<Field label={t("experiments.form.title")}><Input data-autofocus required maxLength={300} value={form.title} onChange={(event) => update("title", event.target.value)} /></Field>
				<Field label={t("experiments.form.status")}><Select value={form.status} onValueChange={(value) => update("status", value as ExperimentStatus)}><SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent container={formElement}>{STATUSES.map((status) => <SelectOption key={status} value={status} label={t(`experiments.status.${status}`)} />)}</SelectContent></Select></Field>
				<div className="md:col-span-2"><Field label={t("experiments.form.objective")}><Textarea required className="min-h-20" value={form.objective} onChange={(event) => update("objective", event.target.value)} /></Field></div>
				<div className="md:col-span-2"><Field label={t("experiments.form.hypothesis")}><Textarea className="min-h-20" value={form.hypothesis} onChange={(event) => update("hypothesis", event.target.value)} /></Field></div>
				<div className="md:col-span-2"><Field label={t("experiments.form.protocol")}><Textarea className="min-h-28" value={form.protocol} onChange={(event) => update("protocol", event.target.value)} /></Field></div>
				<Field label={t("experiments.form.conditions")}><Textarea className="min-h-28 font-mono text-xs" placeholder={t("experiments.form.conditionsPlaceholder")} value={form.conditions} onChange={(event) => update("conditions", event.target.value)} /></Field>
				<Field label={t("experiments.form.tags")}><Textarea className="min-h-28" placeholder={t("experiments.form.tagsPlaceholder")} value={form.tags} onChange={(event) => update("tags", event.target.value)} /></Field>
				<div className="md:col-span-2"><Field label={t("experiments.form.observations")}><Textarea className="min-h-24" value={form.observations} onChange={(event) => update("observations", event.target.value)} /></Field></div>
				<div className="md:col-span-2"><Field label={t("experiments.form.results")}><Textarea className="min-h-24" value={form.results} onChange={(event) => update("results", event.target.value)} /></Field></div>
				<div className="md:col-span-2"><Field label={t("experiments.form.conclusion")}><Textarea className="min-h-24" value={form.conclusion} onChange={(event) => update("conclusion", event.target.value)} /></Field></div>
				<div className="md:col-span-2"><Field label={t("experiments.form.references")}><Textarea className="min-h-20 font-mono text-xs" placeholder={t("experiments.form.referencesPlaceholder")} value={form.references} onChange={(event) => update("references", event.target.value)} /></Field></div>
			</div>
			<footer className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--inno-border)] px-5 py-3">
				{error ? <span role="alert" className="mr-auto text-xs text-[var(--inno-danger)]">{error}</span> : null}
				<Button type="button" variant="secondary" size="sm" onClick={onClose}>{t("common.cancel")}</Button>
				<Button type="submit" variant="primary" size="sm" disabled={saving}>{saving ? t("common.saving") : t("common.save")}</Button>
			</footer>
		</form>
	</Dialog>;
}

function DetailSection({ title, value }: { title: string; value: string }) {
	if (!value) return null;
	return <section><h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--inno-text-subtle)]">{title}</h3><p className="whitespace-pre-wrap text-sm leading-6 text-[var(--inno-text)]">{value}</p></section>;
}

function referenceHref(reference: ExperimentReference): string | null {
	if (reference.kind === "url") return reference.value;
	if (reference.kind === "doi") return `https://doi.org/${encodeURIComponent(reference.value)}`;
	if (reference.kind === "pubchem" && /^\d+$/.test(reference.value)) return `https://pubchem.ncbi.nlm.nih.gov/compound/${reference.value}`;
	return null;
}

export function ExperimentRecordsPanel() {
	const { t, i18n } = useTranslation();
	const state = useStoreSnapshot(experimentStore, () => ({
		experiments: experimentStore.experiments,
		selected: experimentStore.selected,
		isLoading: experimentStore.isLoading,
		hasLoaded: experimentStore.hasLoaded,
		isSaving: experimentStore.isSaving,
		error: experimentStore.error,
	}));
	const [query, setQuery] = useState("");
	const [status, setStatus] = useState<ExperimentStatus | "all">("all");
	const [dialog, setDialog] = useState<"new" | "edit" | null>(null);
	useEffect(() => {
		if (!experimentStore.hasLoaded && !experimentStore.isLoading) void experimentStore.load().catch(() => undefined);
	}, []);
	const dateFormat = useMemo(() => new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }), [i18n.language]);
	const counts = useMemo(() => ({
		all: state.experiments.length,
		running: state.experiments.filter((item) => item.status === "running").length,
		completed: state.experiments.filter((item) => item.status === "completed").length,
		failed: state.experiments.filter((item) => item.status === "failed").length,
	}), [state.experiments]);
	const selected = state.selected;

	return <div className={WORKBENCH_PAGE_SCROLL_CLASS}><div className={WORKBENCH_PAGE_CONTAINER_CLASS}>
		<header className={WORKBENCH_PAGE_TOPBAR_CLASS}>
			<div><h1 className="py-1.5 text-base font-semibold text-[var(--inno-text)]">{t("experiments.title")}</h1><p className="text-xs text-[var(--inno-text-subtle)]">{t("experiments.subtitle")}</p></div>
			<div className={WORKBENCH_PAGE_ACTIONS_CLASS}>
				<IconButton size="sm" aria-label={t("experiments.refresh")} title={t("experiments.refresh")} onClick={() => void experimentStore.search(query, status === "all" ? undefined : status).catch(() => undefined)}><RefreshCw size={15} /></IconButton>
				<Button variant="primary" size="sm" shape="pill" onClick={() => setDialog("new")}><Plus size={14} />{t("experiments.new")}</Button>
			</div>
		</header>

		<div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">{([
			["all", counts.all], ["running", counts.running], ["completed", counts.completed], ["failed", counts.failed],
		] as const).map(([key, value]) => <div key={key} className="rounded-xl border border-[var(--inno-border)] bg-[var(--inno-surface)] p-4"><div className="text-xs text-[var(--inno-text-subtle)]">{t(`experiments.kpi.${key}`)}</div><div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--inno-text)]">{value}</div></div>)}</div>

		<form className="mb-4 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); void experimentStore.search(query, status === "all" ? undefined : status).catch(() => undefined); }}>
			<div className="relative flex-1"><Search size={14} className="inno-ui-input-leading-adornment" /><Input hasLeadingAdornment aria-label={t("experiments.search")} placeholder={t("experiments.searchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} /></div>
			<Select value={status} onValueChange={(value) => setStatus(value as ExperimentStatus | "all")}><SelectTrigger aria-label={t("experiments.filterStatus")} className="sm:w-40"><SelectValue /></SelectTrigger><SelectContent><SelectOption value="all" label={t("experiments.allStatuses")} />{STATUSES.map((item) => <SelectOption key={item} value={item} label={t(`experiments.status.${item}`)} />)}</SelectContent></Select>
			<Button type="submit" variant="secondary" size="sm">{t("experiments.search")}</Button>
		</form>

		{state.error ? <div role="alert" className="mb-4 rounded-lg bg-[var(--inno-danger-bg)] px-3.5 py-2.5 text-sm text-[var(--inno-danger)]">{state.error}</div> : null}
		{state.isLoading && !state.hasLoaded ? <ExperimentBodySkeleton /> : <div className="grid min-h-0 grid-cols-1 items-start gap-5 lg:grid-cols-12">
			<div className="space-y-2 lg:col-span-5">
				{state.experiments.map((record) => <button type="button" key={record.id} onClick={() => void experimentStore.select(record.id)} className={`w-full rounded-xl border p-4 text-left transition-colors ${selected?.id === record.id ? "border-[var(--inno-accent)] bg-[var(--inno-surface-muted)]" : "border-[var(--inno-border)] bg-[var(--inno-surface)] hover:bg-[var(--inno-surface-muted)]"}`}>
					<div className="flex items-start justify-between gap-3"><strong className="text-sm text-[var(--inno-text)]">{record.title}</strong><span className="shrink-0 rounded-full bg-[var(--inno-surface-muted)] px-2 py-0.5 text-[11px] text-[var(--inno-text-muted)]">{t(`experiments.status.${record.status}`)}</span></div>
					<p className="mt-2 line-clamp-2 text-xs leading-5 text-[var(--inno-text-muted)]">{record.objective}</p>
					<div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-[var(--inno-text-subtle)]"><span>{t("experiments.version", { version: record.version })}</span><time dateTime={record.updatedAt}>{dateFormat.format(new Date(record.updatedAt))}</time></div>
				</button>)}
				{state.experiments.length === 0 ? <div className="rounded-xl border border-dashed border-[var(--inno-border)] px-5 py-12 text-center"><FlaskConical className="mx-auto mb-3 text-[var(--inno-text-subtle)]" size={28} /><h2 className="text-sm font-medium text-[var(--inno-text)]">{t("experiments.emptyTitle")}</h2><p className="mt-1 text-xs text-[var(--inno-text-muted)]">{t("experiments.emptyDescription")}</p><Button className="mt-4" variant="secondary" size="sm" onClick={() => setDialog("new")}><Plus size={14} />{t("experiments.new")}</Button></div> : null}
			</div>
			<div className="rounded-xl border border-[var(--inno-border)] bg-[var(--inno-surface)] p-5 lg:col-span-7">
				{selected ? <div className="space-y-5">
					<div className="flex flex-wrap items-start justify-between gap-3"><div><div className="mb-2 flex items-center gap-2 text-xs text-[var(--inno-text-subtle)]"><Beaker size={15} /><span>{t(`experiments.status.${selected.status}`)}</span><span>·</span><span>{t("experiments.version", { version: selected.version })}</span></div><h2 className="text-lg font-semibold text-[var(--inno-text)]">{selected.title}</h2><time className="mt-1 block text-xs text-[var(--inno-text-subtle)]" dateTime={selected.updatedAt}>{t("experiments.updated", { date: dateFormat.format(new Date(selected.updatedAt)) })}</time></div><div className="flex gap-2"><Button variant="secondary" size="sm" disabled={state.isSaving} onClick={() => setDialog("edit")}><Pencil size={14} />{t("common.edit")}</Button><Button variant="ghost" size="sm" className="text-[var(--inno-danger)]" disabled={state.isSaving} onClick={() => { if (window.confirm(t("experiments.deleteConfirm", { title: selected.title }))) void experimentStore.remove(selected.id).catch(() => undefined); }}><Trash2 size={14} />{t("common.delete")}</Button></div></div>
					<DetailSection title={t("experiments.form.objective")} value={selected.objective} /><DetailSection title={t("experiments.form.hypothesis")} value={selected.hypothesis} /><DetailSection title={t("experiments.form.protocol")} value={selected.protocol} />
					{selected.conditions.length ? <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--inno-text-subtle)]">{t("experiments.form.conditions")}</h3><div className="overflow-hidden rounded-lg border border-[var(--inno-border)]">{selected.conditions.map((condition, index) => <div key={`${condition.name}-${index}`} className="grid grid-cols-2 gap-3 border-b border-[var(--inno-border)] px-3 py-2 text-sm last:border-b-0"><span className="text-[var(--inno-text-muted)]">{condition.name}</span><span className="text-[var(--inno-text)]">{condition.value}{condition.unit ? ` ${condition.unit}` : ""}</span></div>)}</div></section> : null}
					<DetailSection title={t("experiments.form.observations")} value={selected.observations} /><DetailSection title={t("experiments.form.results")} value={selected.results} /><DetailSection title={t("experiments.form.conclusion")} value={selected.conclusion} />
					{selected.tags.length ? <div className="flex flex-wrap gap-1.5">{selected.tags.map((tag) => <span key={tag} className="rounded-full bg-[var(--inno-surface-muted)] px-2.5 py-1 text-xs text-[var(--inno-text-muted)]">{tag}</span>)}</div> : null}
					{selected.references.length ? <section><h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--inno-text-subtle)]">{t("experiments.form.references")}</h3><ul className="space-y-1.5 text-sm">{selected.references.map((reference, index) => { const href = referenceHref(reference); return <li key={`${reference.kind}-${reference.value}-${index}`} className="break-all"><span className="mr-2 text-xs uppercase text-[var(--inno-text-subtle)]">{t(`experiments.referenceKinds.${reference.kind}`)}</span>{href ? <a className="text-[var(--inno-accent)] hover:underline" href={href} target="_blank" rel="noreferrer">{reference.label || reference.value}</a> : <span className="text-[var(--inno-text)]">{reference.label || reference.value}</span>}</li>; })}</ul></section> : null}
				</div> : <div className="flex min-h-72 flex-col items-center justify-center text-center"><Beaker size={30} className="mb-3 text-[var(--inno-text-subtle)]" /><p className="text-sm text-[var(--inno-text-muted)]">{t("experiments.selectPrompt")}</p></div>}
			</div>
		</div>}
	</div>
	{dialog === "new" ? <ExperimentFormDialog onClose={() => setDialog(null)} /> : null}
	{dialog === "edit" && selected ? <ExperimentFormDialog record={selected} onClose={() => setDialog(null)} /> : null}
	</div>;
}
