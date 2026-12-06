<script lang="ts">
	import { deliberationStore } from '$lib/stores/deliberationStore.svelte';
	import { buildDecisionDependencyGraph } from '$lib/domain/decisionDependencyGraph';
	import MermaidViewer from './MermaidViewer.svelte';
	import { GitBranch, AlertTriangle, CheckCircle2, XCircle, Layers } from 'lucide-svelte';

	let {
		initialFilterSubjectId = undefined,
		title = 'Graphe des Dépendances entre Décisions',
		compact = false
	}: {
		initialFilterSubjectId?: string;
		title?: string;
		compact?: boolean;
	} = $props();

	let scopeMode = $state<'all' | 'subject'>(initialFilterSubjectId ? 'subject' : 'all');

	const activeFilterSubjectId = $derived(
		scopeMode === 'subject'
			? initialFilterSubjectId || deliberationStore.activeSubjectId || undefined
			: undefined
	);

	const graph = $derived(
		buildDecisionDependencyGraph(deliberationStore.statements, deliberationStore.subjects, {
			filterSubjectId: activeFilterSubjectId
		})
	);

	function openStatementInspector(node: { id: string; subjectId: string; isSubjectNode?: boolean }) {
		if (node.isSubjectNode) {
			deliberationStore.selectSubject(node.subjectId);
			return;
		}
		const stmt = deliberationStore.statements.find((s) => s.id === node.id);
		if (stmt) {
			deliberationStore.openWhyInspector(stmt);
		}
	}

	const sortedNodes = $derived(
		[...graph.nodes].sort((a, b) => {
			const rank = (n: typeof a) => (n.isRetracted ? 0 : n.isInRetractedChain ? 1 : n.status !== 'active' ? 2 : 3);
			return rank(a) - rank(b);
		})
	);
</script>

<div
	class="rounded-xl border bg-card p-4 sm:p-5 shadow-xs space-y-4"
	data-testid="decision-dependency-graph-view"
>
	<!-- En-tête & contrôles -->
	<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
		<div class="space-y-1">
			<div class="flex items-center gap-2">
				<GitBranch class="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
				<h3 class="text-sm font-bold text-foreground">{title}</h3>
			</div>
			<p class="text-xs text-muted-foreground">
				Visualise les liens de causalité entre décisions tracées. Lorsqu'une décision est réfutée, toute sa chaîne de dépendance passe en rouge.
			</p>
		</div>

		<div class="flex items-center gap-2 flex-wrap shrink-0">
			{#if initialFilterSubjectId || deliberationStore.activeSubjectId}
				<div class="inline-flex rounded-lg border bg-muted/40 p-0.5 text-xs">
					<button
						type="button"
						onclick={() => (scopeMode = 'subject')}
						data-testid="dep-graph-scope-subject-btn"
						class="px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer {scopeMode === 'subject'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Sujet & dépendances
					</button>
					<button
						type="button"
						onclick={() => (scopeMode = 'all')}
						data-testid="dep-graph-scope-all-btn"
						class="px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer {scopeMode === 'all'
							? 'bg-background text-foreground shadow-xs'
							: 'text-muted-foreground hover:text-foreground'}"
					>
						Tout le projet
					</button>
				</div>
			{/if}
		</div>
	</div>

	<!-- Indicateurs de santé du graphe -->
	<div class="flex flex-wrap items-center gap-2 text-xs">
		<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-muted/40 text-foreground font-medium">
			<Layers class="h-3.5 w-3.5 text-muted-foreground" />
			{graph.nodes.length} décision(s) · {graph.edges.length} lien(s)
		</span>
		<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 font-medium">
			<CheckCircle2 class="h-3.5 w-3.5" />
			{graph.activeCount} saine(s)
		</span>
		{#if graph.retractedCount > 0}
			<span
				data-testid="dep-graph-retracted-badge"
				class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-rose-500/40 bg-rose-500/15 text-rose-800 dark:text-rose-200 font-semibold"
			>
				<XCircle class="h-3.5 w-3.5" />
				{graph.retractedCount} réfutée(s)
			</span>
		{/if}
		{#if graph.impactedChainCount > 0}
			<span
				data-testid="dep-graph-impacted-badge"
				class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-red-500/40 bg-red-500/15 text-red-800 dark:text-red-200 font-semibold"
			>
				<AlertTriangle class="h-3.5 w-3.5" />
				{graph.impactedChainCount} impactée(s) en cascade
			</span>
		{/if}
	</div>

	{#if graph.nodes.length === 0}
		<div class="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
			Aucune décision tracée avec dépendances n'est encore enregistrée sur ce périmètre.
		</div>
	{:else}
		<!-- Diagramme Mermaid coloré -->
		<MermaidViewer
			code={graph.mermaidCode}
			title="Chaîne de dépendances et propagation d'impact"
			{compact}
		/>

		<!-- Accès direct aux nœuds (inspecter / rétracter) -->
		<div class="space-y-1.5 pt-2 border-t">
			<div class="text-[11px] font-semibold text-muted-foreground">
				Cliquer sur une décision pour inspecter ses antécédents ou contester :
			</div>
			<div class="flex flex-wrap gap-1.5">
				{#each sortedNodes as node (node.id)}
					<button
						type="button"
						onclick={() => openStatementInspector(node)}
						data-testid="dep-graph-node-btn-{node.id}"
						class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors cursor-pointer {node.isRetracted
							? 'border-rose-500/50 bg-rose-500/15 text-rose-900 dark:text-rose-100 line-through font-semibold'
							: node.isInRetractedChain
								? 'border-red-500/50 bg-red-500/10 text-red-900 dark:text-red-100 font-semibold'
								: node.status === 'contested' || node.status === 'under_review'
									? 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-100'
									: 'border-border bg-background hover:bg-muted/50 text-foreground'}"
						title="{node.subjectLabel} — {node.predicate} {node.value}"
					>
						<span class="font-mono font-bold text-[11px]">{node.label}</span>
						<span class="text-[10px] opacity-75">({node.subjectLabel})</span>
					</button>
				{/each}
			</div>
		</div>
	{/if}
</div>
