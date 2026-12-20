import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderPlus, SlidersHorizontal, X } from "lucide-react";
import type { WorkspaceMeta } from "../../api/workspaces.js";
import { workspacesStore } from "../../stores/workspaces-store.js";
import { Button, Checkbox, Dialog, IconButton, Input, Spinner } from "../ui/index.js";
import "./home.css";

/**
 * Server-compatible workspace creation and rename dialog. Workspace purpose,
 * skill links and AI-generated drafts require a separate durable API design;
 * this dialog deliberately sends only fields supported by the server routes.
 */
export function WorkspaceConfigurationDialog({ workspace, onClose, onSaved }: {
	workspace?: WorkspaceMeta;
	workspaces: WorkspaceMeta[];
	onClose: () => void;
	onSaved: (workspace: WorkspaceMeta, pin: boolean) => void;
}) {
	const { t } = useTranslation();
	const [name, setName] = useState(workspace?.name ?? "");
	const [pin, setPin] = useState(!workspace);
	const [saving, setSaving] = useState(false);
	const [error, setError] = useState("");
	const title = workspace ? t("home.editWorkspace") : t("workspace.newWorkspace");

	async function save() {
		const trimmed = name.trim();
		if (!trimmed || saving) return;
		setSaving(true);
		setError("");
		try {
			const saved = workspace
				? await workspacesStore.rename(workspace.id, trimmed).then(() => workspacesStore.getById(workspace.id) ?? { ...workspace, name: trimmed })
				: await workspacesStore.create({ name: trimmed, isTemp: false });
			onSaved(saved, pin);
		} catch {
			setError(t("home.saveError"));
		} finally {
			setSaving(false);
		}
	}

	return (
		<Dialog label={title} className="inno-confirm-dialog inno-home-dialog inno-ws-dialog" onClose={onClose}>
			<header className="inno-home-dialog-header inno-ws-dialog-header">
				<div className="inno-ws-dialog-title-group">
					<span className="inno-ws-dialog-icon" aria-hidden="true">
						{workspace ? <SlidersHorizontal size={16} /> : <FolderPlus size={16} />}
					</span>
					<div className="inno-ws-dialog-titles">
						<h2 className="text-base font-semibold leading-tight">{title}</h2>
					</div>
				</div>
				<IconButton className="inno-ws-dialog-close" shape="pill" aria-label={t("common.close")} title={t("common.close")} onClick={onClose}><X size={16} /></IconButton>
			</header>
			<form
				className="inno-home-dialog-form"
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				<div className="inno-ws-dialog-body">
					<div className="inno-ws-dialog-stage">
						<section className="inno-ws-section">
							<label className="inno-ws-field">
								<span className="text-sm font-medium">
									{t("home.name")}<span className="inno-ws-required" aria-hidden="true">*</span>
								</span>
								<Input
									className="h-10 rounded-xl px-3.5"
									autoFocus
									value={name}
									maxLength={120}
									aria-label={t("home.name")}
									placeholder={t("home.namePlaceholder")}
									onChange={(event) => setName(event.target.value)}
									required
								/>
							</label>
						</section>
					</div>
					{error ? <p role="alert" className="text-sm text-[var(--inno-danger)]">{error}</p> : null}
				</div>
				<footer className="inno-home-dialog-footer inno-ws-dialog-footer">
					<div className="inno-ws-dialog-footer-left">
						{!workspace ? (
							<label className="inno-ws-pin-label text-sm">
								<Checkbox checked={pin} onChange={(event) => setPin(event.target.checked)} />
								<span>{t("home.pin")}</span>
							</label>
						) : null}
					</div>
					<div className="inno-ws-dialog-footer-right">
						<Button type="button" variant="secondary" size="sm" shape="pill" onClick={onClose}>{t("common.cancel")}</Button>
						<Button type="submit" variant="primary" size="sm" shape="pill" disabled={!name.trim() || saving}>
							{saving ? <Spinner size={14} /> : null}
							{t("common.save")}
						</Button>
					</div>
				</footer>
			</form>
		</Dialog>
	);
}
