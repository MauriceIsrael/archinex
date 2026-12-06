<script lang="ts">
	import { deliberationStore } from '$lib/stores/deliberationStore.svelte';
	import Phase5DriftView from './Phase5DriftView.svelte';
	import Phase5RealizationPanel, { type RealizationDriftItem } from './Phase5RealizationPanel.svelte';
	import type { ProjectDriftOverview } from '$lib/server/edp/driftOverviewService';
	import { Activity, Layers, Hammer } from 'lucide-svelte';

	const projectId = $derived(
		deliberationStore.activeEngagement?.id || deliberationStore.activeEngagementId || 'default'
	);
	const engagementTitle = $derived(deliberationStore.activeEngagement?.title || 'Projet');

	let driftOverview = $state<ProjectDriftOverview | null>(null);
	const realizationPanelItems = $derived.by((): RealizationDriftItem[] => {
		const ov = driftOverview;
		if (!ov) return [];
		const staleSubjects = new Set(ov.staleDecisions.map((d) => d.subjectId));
		return ov.realization.items.map((item) => ({
			id: `${item.objectType}:${item.objectId}`,
			label: item.objectName || item.objectId,
			state: item.state,
			staleDecision: Boolean(item.subjectId && staleSubjects.has(item.subjectId)),
			detail: item.reason
		}));
	});
</script>

<div class="space-y-4" data-testid="phase6-reconciliation-hub">
	<!-- En-tête Phase 6 : Build, Run & Réconciliation Terrain -->
	<div class="rounded-xl border bg-card p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
		<div class="space-y-1">
			<div class="flex items-center gap-2 flex-wrap">
				<span class="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-sky-500/15 text-sky-700 dark:text-sky-300">
					Phase 6 · Build, Run & Réconciliation Terrain
				</span>
				<span class="px-2 py-0.5 rounded text-[10px] font-mono bg-muted text-muted-foreground">
					Post-Design · Contrôle continu Nautobot ↔ architecture.lock
				</span>
			</div>
			<h2 class="text-base font-bold text-foreground flex items-center gap-2">
				<Hammer class="h-4 w-4 text-sky-600 dark:text-sky-400" />
				<span>Suivi du déploiement réel & détection de dérive — {engagementTitle}</span>
			</h2>
			<p class="text-xs text-muted-foreground">
				Cette phase s'active en cours de Build/Run, une fois les premières couches d'infrastructure déployées et promues (<code class="font-mono">Planned → Active</code>) dans Nautobot. Les Phases 1 à 5 couvrent le Design et le scellement d'intention.
			</p>
		</div>
		<button
			type="button"
			onclick={() => deliberationStore.setPosture('consolidation')}
			data-testid="phase6-back-to-phase5-btn"
			class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border bg-background hover:bg-muted text-xs font-semibold text-foreground transition-colors shrink-0 cursor-pointer"
		>
			<Layers class="h-3.5 w-3.5" />
			<span>Retour au Récap Design (Phase 5)</span>
		</button>
	</div>

	<!-- Lecture seule de la réalisation Nautobot & actions de dérive -->
	<Phase5RealizationPanel
		nautobotUrl={driftOverview?.reconciliation.nautobotBaseUrl ?? deliberationStore.nautobotUrl}
		lastReconciliationAt={driftOverview?.reconciliation.lastSuccessAt ?? null}
		items={realizationPanelItems}
	/>

	<!-- Vue « Dérive » & Réconciliation continue -->
	<Phase5DriftView {projectId} onOverviewLoaded={(ov) => (driftOverview = ov)} />
</div>
