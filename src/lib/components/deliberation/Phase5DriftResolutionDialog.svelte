<script lang="ts">
	import { X } from 'lucide-svelte';
	import type { DriftFindingViewItem } from '$lib/server/edp/driftOverviewService';
	import type { DriftResolutionAction } from '$lib/domain/edp/driftLifecycle';

	interface Props {
		projectId: string;
		finding: DriftFindingViewItem;
		action: DriftResolutionAction;
		onClose: () => void;
		onSuccess: (payload: {
			action: DriftResolutionAction;
			overview?: any;
			amendedSubject?: { id: string; name: string; sectionRef: string; domain: string };
		}) => void;
	}

	let { projectId, finding, action, onClose, onSuccess }: Props = $props();

	let reason = $state('');
	let expiresAt = $state('');
	let subjectTitle = $state('');
	let submitting = $state(false);
	let errorMsg = $state<string | null>(null);

	const minExpiresAt = $derived.by(() => {
		const d = new Date(Date.now() + 60_000);
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	});

	const actionMeta = $derived.by(() => {
		switch (action) {
			case 'remediated':
				return {
					title: 'Remédier l’écart dans Nautobot / LLD',
					description:
						'Atteste qu’une correction humaine a été engagée ou appliquée dans le réel. La réconciliation suivante confirmera la conformité.',
					submitLabel: 'Confirmer la remédiation'
				};
			case 'amended':
				return {
					title: 'Amender la décision d’architecture',
					description:
						'Promeut cet écart en nouveau sujet de délibération afin de trancher une décision révisée humaine et réhydrater l’EDP.',
					submitLabel: 'Ouvrir le sujet d’amendement'
				};
			case 'waived':
				return {
					title: 'Déroger temporairement (avec expiration)',
					description:
						'Consigne une dérogation humaine justifiée avec date d’échéance. Passé cette date, l’écart se réouvrira automatiquement.',
					submitLabel: 'Enregistrer la dérogation'
				};
		}
	});

	async function handleSubmit(e: SubmitEvent) {
		e.preventDefault();
		if (submitting) return;
		errorMsg = null;

		const trimmedReason = reason.trim();
		if (trimmedReason.length < 5) {
			errorMsg = 'Veuillez saisir une justification humaine d’au moins 5 caractères.';
			return;
		}

		if (action === 'waived' && !expiresAt) {
			errorMsg = 'Une date et heure d’expiration future est obligatoire pour déroger.';
			return;
		}

		submitting = true;
		try {
			const payload: Record<string, unknown> = {
				resolution: action,
				reason: trimmedReason
			};
			if (action === 'waived') {
				payload.expiresAt = new Date(expiresAt).toISOString();
			} else if (action === 'amended' && subjectTitle.trim()) {
				payload.subjectTitle = subjectTitle.trim();
			}

			const res = await fetch(
				`/api/projects/${encodeURIComponent(projectId)}/drift/${encodeURIComponent(finding.id)}/resolve`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(payload)
				}
			);
			const data = await res.json();
			if (!res.ok || data.status === 'error') {
				errorMsg = data.error || 'Échec de l’enregistrement de la résolution.';
				return;
			}

			onSuccess({
				action,
				overview: data.overview,
				amendedSubject: data.amendedSubject
			});
		} catch (err: any) {
			errorMsg = err?.message || 'Erreur réseau lors de la résolution.';
		} finally {
			submitting = false;
		}
	}
</script>

<div
	role="dialog"
	aria-modal="true"
	aria-labelledby="drift-resolution-dialog-title"
	data-testid="drift-resolution-dialog"
	class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
>
	<div class="w-full max-w-lg rounded-xl border bg-card p-5 shadow-xl space-y-4">
		<div class="flex items-start justify-between gap-3">
			<div class="space-y-1">
				<h4 id="drift-resolution-dialog-title" class="text-sm font-bold text-foreground">
					{actionMeta.title}
				</h4>
				<p class="text-xs text-muted-foreground">{actionMeta.description}</p>
			</div>
			<button
				type="button"
				onclick={onClose}
				aria-label="Fermer la boîte de résolution"
				class="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
			>
				<X class="h-4 w-4" aria-hidden="true" />
			</button>
		</div>

		<div class="rounded-lg border bg-muted/30 p-3 text-xs space-y-1">
			<div class="font-semibold text-foreground">
				Objet : <span class="font-mono">{finding.objectRef.name || finding.objectRef.id}</span>
				<span class="text-muted-foreground">({finding.objectRef.type})</span>
			</div>
			<div class="text-muted-foreground">
				Écart : <span class="font-mono">{finding.kind}</span> · Sévérité :
				<strong class="text-foreground">{finding.severity}</strong>
			</div>
		</div>

		{#if errorMsg}
			<div
				role="alert"
				class="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
			>
				{errorMsg}
			</div>
		{/if}

		<form onsubmit={handleSubmit} class="space-y-3 text-xs">
			{#if action === 'amended'}
				<div class="space-y-1">
					<label for="drift-amend-title" class="block font-semibold text-foreground">
						Titre du sujet d’amendement (optionnel)
					</label>
					<input
						id="drift-amend-title"
						type="text"
						bind:value={subjectTitle}
						placeholder="Laisser vide pour générer un titre à partir de l’écart"
						class="w-full rounded-lg border bg-background px-3 py-2 text-xs text-foreground"
					/>
				</div>
			{/if}

			{#if action === 'waived'}
				<div class="space-y-1">
					<label for="drift-waive-expires-at" class="block font-semibold text-foreground">
						Date d’expiration de la dérogation <span class="text-rose-600">*</span>
					</label>
					<input
						id="drift-waive-expires-at"
						data-testid="drift-waive-expires-input"
						type="datetime-local"
						min={minExpiresAt}
						required
						bind:value={expiresAt}
						class="w-full rounded-lg border bg-background px-3 py-2 text-xs text-foreground"
					/>
				</div>
			{/if}

			<div class="space-y-1">
				<label for="drift-resolution-reason" class="block font-semibold text-foreground">
					Justification humaine tracée <span class="text-rose-600">*</span>
				</label>
				<textarea
					id="drift-resolution-reason"
					data-testid="drift-resolution-reason-input"
					rows={3}
					required
					bind:value={reason}
					placeholder="Motif précis de la décision humaine (minimum 5 caractères)…"
					class="w-full rounded-lg border bg-background px-3 py-2 text-xs text-foreground"
				></textarea>
			</div>

			<div class="flex items-center justify-end gap-2 pt-2">
				<button
					type="button"
					onclick={onClose}
					disabled={submitting}
					class="px-3 py-1.5 rounded-lg border bg-background hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
				>
					Annuler
				</button>
				<button
					type="submit"
					data-testid="drift-resolution-submit-btn"
					disabled={submitting}
					class="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-60 text-xs font-semibold cursor-pointer"
				>
					{submitting ? 'Enregistrement…' : actionMeta.submitLabel}
				</button>
			</div>
		</form>
	</div>
</div>
