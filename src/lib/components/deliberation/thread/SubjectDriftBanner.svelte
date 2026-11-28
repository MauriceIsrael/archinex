<script lang="ts">
	import { AlertTriangle, ArrowRight, History, ShieldAlert } from 'lucide-svelte';
	import type { SubjectDriftAlerts, SubjectDriftEventItem } from './types';

	interface Props {
		alerts: SubjectDriftAlerts | null;
		events: SubjectDriftEventItem[];
		onOpenDriftView: () => void;
	}

	let { alerts, events, onOpenDriftView }: Props = $props();

	const openFindings = $derived((alerts?.findings ?? []).filter((f) => f.state === 'open'));
	const staleEdps = $derived(alerts?.staleEdps ?? []);
	const hasAlert = $derived(openFindings.length > 0 || staleEdps.length > 0 || events.length > 0);

	function formatEventLabel(type: string): string {
		switch (type) {
			case 'EDP_MARKED_STALE':
				return 'EDP marqué caduc (stale)';
			case 'DRIFT_DETECTED':
				return 'Dérive détectée dans Nautobot';
			case 'DRIFT_WAIVER_EXPIRED':
				return 'Dérogation expirée — écart réouvert';
			case 'DRIFT_REMEDIATED':
				return 'Écart remédié par acteur humain';
			case 'DRIFT_WAIVED':
				return 'Dérogation temporaire enregistrée';
			case 'DRIFT_AMENDMENT_INITIATED':
				return 'Amendement de délibération ouvert';
			case 'DRIFT_AMENDED_CLOSED':
				return 'Écart clôturé après réhydratation EDP';
			case 'EDP_REHYDRATED_FROM_AMENDMENT':
				return 'EDP réhydraté depuis décision révisée';
			case 'DECISION_SUPERSEDED':
				return 'Décision précédente supplantée';
			default:
				return type;
		}
	}

	function formatTimeFr(iso: string): string {
		const d = new Date(iso);
		if (Number.isNaN(d.getTime())) return iso;
		return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
	}
</script>

{#if hasAlert}
	<div
		data-testid="subject-drift-stale-banner"
		class="rounded-xl border p-3.5 space-y-2.5 text-xs shadow-2xs {staleEdps.length > 0 || openFindings.length > 0
			? 'border-amber-500/50 bg-amber-500/10'
			: 'border-border bg-muted/20'}"
	>
		<div class="flex items-start justify-between gap-3 flex-wrap">
			<div class="flex items-start gap-2.5">
				{#if staleEdps.length > 0}
					<ShieldAlert class="h-5 w-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
				{:else}
					<AlertTriangle class="h-5 w-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
				{/if}
				<div class="space-y-1">
					<h4 class="font-bold text-foreground">
						{#if staleEdps.length > 0}
							Paquet EDP caduc (stale) — Dérive détectée dans Nautobot
						{:else if openFindings.length > 0}
							{openFindings.length} écart(s) de dérive ouvert(s) sur ce sujet
						{:else}
							Journal du cycle de vie de dérive
						{/if}
					</h4>

					{#each staleEdps as edp (edp.id)}
						<p class="text-foreground/90 leading-relaxed">
							<span class="font-mono font-semibold">{edp.id}</span> (rév. {edp.revision}) :
							{edp.staleReason || 'Marqué caduc suite à une dérive détectée.'}
						</p>
					{/each}

					{#if openFindings.length > 0}
						<ul class="space-y-1 text-[11px] text-foreground/90">
							{#each openFindings as f (f.id)}
								<li class="flex items-center gap-1.5 flex-wrap">
									<span class="px-1.5 py-0.2 rounded border font-mono font-semibold bg-background">
										{f.severity}
									</span>
									<span class="font-mono">{f.objectRef.name || f.objectRef.id}</span>
									<span>({f.kind})</span>
									{#if f.reopenedAt}
										<span class="px-1.5 py-0.2 rounded bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200 font-semibold">
											Réouvert après expiration
										</span>
									{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>

			<button
				type="button"
				data-testid="subject-drift-open-phase5-btn"
				onclick={onOpenDriftView}
				class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-background hover:bg-muted text-xs font-semibold text-foreground cursor-pointer shrink-0"
			>
				<span>Voir dans Phase 5 · Dérive</span>
				<ArrowRight class="h-3.5 w-3.5" aria-hidden="true" />
			</button>
		</div>

		{#if events.length > 0}
			<div class="pt-2 border-t border-border/50 space-y-1">
				<div class="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
					<History class="h-3.5 w-3.5" aria-hidden="true" />
					<span>Événements récents du cycle de vie</span>
				</div>
				<ul class="space-y-0.5 text-[11px] text-foreground/85">
					{#each events.slice(0, 5) as ev (ev.id)}
						<li class="flex items-center justify-between gap-2 flex-wrap">
							<span>
								<strong>{formatEventLabel(ev.type)}</strong>
								<span class="text-muted-foreground">par {ev.actorId}</span>
							</span>
							<span class="font-mono text-[10px] text-muted-foreground">
								{formatTimeFr(ev.createdAt)}
							</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
{/if}
