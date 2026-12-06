<script lang="ts">
	import { onMount } from 'svelte';
	import ProjectEngagementHeader from '$lib/components/deliberation/ProjectEngagementHeader.svelte';
	import DeliberationDashboardKpis from '$lib/components/deliberation/DeliberationDashboardKpis.svelte';
	import MaturityBoardTable from '$lib/components/deliberation/MaturityBoardTable.svelte';
	import { deliberationStore } from '$lib/stores/deliberationStore.svelte';
	import { page } from '$app/stores';

	let { data } = $props();
	let isQuickAskOpen = $state(false);
	let isLiveLockModalOpen = $state(false);

	// Lazy-loaded posture hubs & modals to split the /deliberation server & client bundle into on-demand chunks
	const loadRegulatoryFrameworksPanel = () =>
		import('$lib/components/deliberation/RegulatoryFrameworksPanel.svelte');
	const loadCorpusAppropriationHub = () =>
		import('$lib/components/deliberation/CorpusAppropriationHub.svelte');
	const loadImpactGraphExplorer = () =>
		import('$lib/components/deliberation/ImpactGraphExplorer.svelte');
	const loadCoverageMatrixView = () =>
		import('$lib/components/deliberation/CoverageMatrixView.svelte');
	const loadDeliberationWorkbench = () =>
		import('$lib/components/deliberation/DeliberationWorkbench.svelte');
	const loadPhase3SubjectSelector = () =>
		import('$lib/components/deliberation/Phase3SubjectSelector.svelte');
	const loadHldFragmentView = () =>
		import('$lib/components/deliberation/HldFragmentView.svelte');
	const loadArtifactRegenerationHub = () =>
		import('$lib/components/deliberation/ArtifactRegenerationHub.svelte');
	const loadPhase4RefinementHub = () =>
		import('$lib/components/deliberation/Phase4RefinementHub.svelte');
	const loadPhase5ConsolidationHub = () =>
		import('$lib/components/deliberation/Phase5ConsolidationHub.svelte');
	const loadPhase6ReconciliationHub = () =>
		import('$lib/components/deliberation/Phase6ReconciliationHub.svelte');
	const loadWhyInspector = () =>
		import('$lib/components/deliberation/WhyInspector.svelte');
	const loadFreezeSectionDialog = () =>
		import('$lib/components/deliberation/FreezeSectionDialog.svelte');
	const loadRequirementsQuickAskModal = () =>
		import('$lib/components/deliberation/RequirementsQuickAskModal.svelte');
	const loadLiveArchitectureLockView = () =>
		import('$lib/components/deliberation/LiveArchitectureLockView.svelte');

	function handleGlobalKeydown(e: KeyboardEvent) {
		const isCmdOrCtrlK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
		const isAltSlash = e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '/' || e.code === 'Slash');

		if (isCmdOrCtrlK || isAltSlash) {
			e.preventDefault();
			isQuickAskOpen = !isQuickAskOpen;
			return;
		}
		if (e.key === 'Escape' && isQuickAskOpen) {
			e.preventDefault();
			isQuickAskOpen = false;
		}
	}

	onMount(() => {
		// 1. Prise en compte prioritaire des paramètres d'URL explicites si renseignés
		const searchParams = $page.url.searchParams;
		const querySubject = searchParams.get('subject');
		const queryMode = searchParams.get('mode');
		const queryPosture = searchParams.get('posture');

		if (querySubject && deliberationStore.subjects.some((s) => s.id === querySubject)) {
			deliberationStore.selectSubject(querySubject);
		} else if (
			queryMode === 'board' ||
			queryMode === 'conversation' ||
			queryMode === 'graph' ||
			queryMode === 'coverage'
		) {
			deliberationStore.setDeliberationViewMode(queryMode);
		}

		if (
			queryPosture === 'appropriation' ||
			queryPosture === 'deliberation' ||
			queryPosture === 'rendu' ||
			queryPosture === 'refinement' ||
			queryPosture === 'consolidation' ||
			queryPosture === 'reconciliation'
		) {
			deliberationStore.setPosture(queryPosture);
		}

		// 2. Synchronisation silencieuse en arrière-plan (Stale-While-Revalidate)
		deliberationStore.syncWithLLMOps(undefined, undefined, { silent: true }).catch((err) => {
			console.warn('[Deliberation] Synchro LLMOps différée en tâche de fond :', err);
		});
	});
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<svelte:head>
	<title>Archinex · Workbench de Délibération ({deliberationStore.activeEngagement.shortName})</title>
</svelte:head>

<div class="space-y-4">
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<!-- EN-TÊTE SUPÉRIEUR 2 NIVEAUX : PROJET (Cadrage & Tableau) vs SUJET (Focus) -->
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<ProjectEngagementHeader
		onOpenQuickAsk={() => (isQuickAskOpen = true)}
		onOpenLiveLock={() => (isLiveLockModalOpen = true)}
	/>

	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<!-- PHASE 1 : APPROPRIATION DOCUMENTAIRE                                       -->
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	{#if deliberationStore.activePosture === 'appropriation'}
		<div class="space-y-4 animate-in fade-in duration-150">
			{#await loadRegulatoryFrameworksPanel() then { default: RegulatoryFrameworksPanel }}
				<RegulatoryFrameworksPanel />
			{/await}
			{#await loadCorpusAppropriationHub() then { default: CorpusAppropriationHub }}
				<CorpusAppropriationHub />
			{/await}
		</div>

	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<!-- PHASE 2 : DÉLIBÉRATION ARCHITECTURALE                                      -->
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	{:else if deliberationStore.activePosture === 'deliberation'}
		<div class="space-y-3 animate-in fade-in duration-150">
			<!-- 1. Vue Tableau de maturité (Périmètre Projet) -->
			{#if deliberationStore.deliberationViewMode === 'board'}
				<DeliberationDashboardKpis />
				<div class="space-y-4">
					<MaturityBoardTable
						onOpenSubject={() => deliberationStore.setDeliberationViewMode('conversation')}
					/>
				</div>
			<!-- 2. Vue Graphe Causal & Analyse d'Impact (Périmètre Projet) -->
			{:else if deliberationStore.deliberationViewMode === 'graph'}
				<div class="space-y-4">
					{#await loadImpactGraphExplorer() then { default: ImpactGraphExplorer }}
						<ImpactGraphExplorer />
					{/await}
				</div>
			<!-- 2b. Vue Couverture visuelle des exigences (Issue #402) -->
			{:else if deliberationStore.deliberationViewMode === 'coverage'}
				<div class="space-y-4">
					{#await loadCoverageMatrixView() then { default: CoverageMatrixView }}
						<CoverageMatrixView
							projectId={deliberationStore.activeEngagement?.id || deliberationStore.activeEngagementId || ''}
							onNavigateSubject={(sid) => deliberationStore.selectSubject(sid)}
							onNavigateDecision={(sid) => deliberationStore.selectSubject(sid)}
							onNavigateNautobot={(url) => {
								if (typeof window !== 'undefined' && url) window.open(url, '_blank', 'noopener,noreferrer');
							}}
						/>
					{/await}
				</div>
			<!-- 3. Vue Délibération par sujet (Périmètre Sujet) -->
			{:else}
				<div class="space-y-4">
					{#await loadDeliberationWorkbench() then { default: DeliberationWorkbench }}
						<DeliberationWorkbench
							sessionRole={data?.sessionRole}
							sessionUser={data?.sessionUser}
							onBackToBoard={() => deliberationStore.setDeliberationViewMode('board')}
						/>
					{/await}
				</div>
			{/if}
		</div>

	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<!-- PHASE 3 : RENDU & HOMOLOGATION HLD                                         -->
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	{:else if deliberationStore.activePosture === 'rendu'}
		<div class="space-y-4 animate-in fade-in duration-150">
			{#await loadPhase3SubjectSelector() then { default: Phase3SubjectSelector }}
				<Phase3SubjectSelector />
			{/await}
			{#await loadHldFragmentView() then { default: HldFragmentView }}
				<HldFragmentView />
			{/await}
			{#await loadArtifactRegenerationHub() then { default: ArtifactRegenerationHub }}
				<ArtifactRegenerationHub />
			{/await}
		</div>

	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<!-- PHASE 4 : REFINEMENT & HYDRATATION EXÉCUTABLE (KAOS, NAUTOBOT, OPA)       -->
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	{:else if deliberationStore.activePosture === 'refinement'}
		<div class="space-y-4 animate-in fade-in duration-150">
			{#await loadPhase4RefinementHub() then { default: Phase4RefinementHub }}
				<Phase4RefinementHub
					sessionRole={data?.sessionRole}
					sessionUser={data?.sessionUser}
				/>
			{/await}
		</div>

	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<!-- PHASE 5 : CONSOLIDATION PROJET (CATALOGUE, VUES LOGIQUES & WHAT-IF DCs)   -->
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	{:else if deliberationStore.activePosture === 'consolidation'}
		<div class="space-y-4 animate-in fade-in duration-150">
			{#await loadPhase5ConsolidationHub() then { default: Phase5ConsolidationHub }}
				<Phase5ConsolidationHub />
			{/await}
		</div>

	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	<!-- PHASE 6 : BUILD, RUN & RÉCONCILIATION TERRAIN (POST-DESIGN)               -->
	<!-- ═════════════════════════════════════════════════════════════════════════ -->
	{:else if deliberationStore.activePosture === 'reconciliation'}
		<div class="space-y-4 animate-in fade-in duration-150">
			{#await loadPhase6ReconciliationHub() then { default: Phase6ReconciliationHub }}
				<Phase6ReconciliationHub />
			{/await}
		</div>
	{/if}

	<!-- Modales d'Inspection & Scellement (chargées uniquement à l'ouverture) -->
	{#if deliberationStore.isWhyInspectorOpen}
		{#await loadWhyInspector() then { default: WhyInspector }}
			<WhyInspector />
		{/await}
	{/if}

	{#if deliberationStore.isFreezeDialogOpen}
		{#await loadFreezeSectionDialog() then { default: FreezeSectionDialog }}
			<FreezeSectionDialog />
		{/await}
	{/if}

	{#if isQuickAskOpen}
		{#await loadRequirementsQuickAskModal() then { default: RequirementsQuickAskModal }}
			<RequirementsQuickAskModal open={isQuickAskOpen} onClose={() => (isQuickAskOpen = false)} />
		{/await}
	{/if}

	{#if isLiveLockModalOpen}
		<div
			class="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
			data-testid="live-lock-modal-overlay"
		>
			<div class="w-full max-w-6xl max-h-[90vh] overflow-y-auto rounded-2xl border bg-background p-4 shadow-2xl space-y-3">
				<div class="flex items-center justify-between border-b pb-2">
					<span class="font-bold text-sm text-foreground">
						🔒 Inspection en Direct de l'Architecture Verrouillée — {deliberationStore.activeEngagement?.title || 'Projet'}
					</span>
					<button
						type="button"
						onclick={() => (isLiveLockModalOpen = false)}
						class="px-2.5 py-1 rounded border bg-muted/40 hover:bg-muted text-xs font-semibold cursor-pointer"
						data-testid="live-lock-modal-close-btn"
					>
						✕ Fermer
					</button>
				</div>
				{#await loadLiveArchitectureLockView() then { default: LiveArchitectureLockView }}
					<LiveArchitectureLockView
						projectId={deliberationStore.activeEngagement?.id || deliberationStore.activeEngagementId || 'default'}
					/>
				{/await}
			</div>
		</div>
	{/if}
</div>
