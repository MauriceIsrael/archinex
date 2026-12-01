<script lang="ts">
	import { deliberationStore } from '$lib/stores/deliberationStore.svelte';
	import type { MaturitySubject } from '$lib/domain/maturityBoard';
	import { calculateMaturityPercent, formatMaturityLevel, getMaturityBadgeClass } from '$lib/domain/debate';
	import { isDecidedMaturityLevel } from '$lib/domain/phaseNavigation';
import { partitionSubjectsByParts, type SubjectPart } from '$lib/domain/subjectPartitioning';
import { matchClausesToSubject } from '$lib/domain/clauseMatching';
	import {
		MessagesSquare,
		Search,
		AlertCircle,
		ArrowLeft,
		Filter,
		CheckCircle2,
		Layers,
		UserCheck,
		Plus,
		PanelLeftClose,
		FolderKanban
	} from 'lucide-svelte';
	import CreateSubjectDialog from './CreateSubjectDialog.svelte';

	let {
		selectedSubjectId = '',
		sessionRole = 'lead_architect',
		isCollapsible = false,
		onToggleCollapse = () => {},
		onSelectSubject = (id: string) => {},
		onBackToBoard = () => {}
	}: {
		selectedSubjectId?: string;
		sessionRole?: string;
		isCollapsible?: boolean;
		onToggleCollapse?: () => void;
		onSelectSubject?: (id: string) => void;
		onBackToBoard?: () => void;
	} = $props();

	type FilterType = 'all' | 'blocking' | 'todo' | 'decided';
	let searchQuery = $state('');
	let activeFilter = $state<FilterType>('all');
	let isCreateDialogOpen = $state(false);

	const allSubjects = $derived(deliberationStore.sortedSubjects);
	const parts = $derived(partitionSubjectsByParts(allSubjects));
	const selectedPartId = $derived(deliberationStore.selectedPartId);

	const selectedPart = $derived.by(() => {
		if (selectedPartId === 'all') return null;
		return parts.find((p) => p.id === selectedPartId) || null;
	});

	const partSubjects = $derived.by(() => {
		if (selectedPartId === 'all') return allSubjects;
		return selectedPart ? selectedPart.subjects : allSubjects;
	});

	function getSubjectRequirementsInfo(sub: MaturitySubject): { total: number; bloquant: number; refs: string[] } {
		const allClauses = deliberationStore.clientDocuments.flatMap((d) => d.keyClauses || []);
		const draft = deliberationStore.drafts[sub.id];
		const rawRetenu = draft?.retenu || [];

		// 1. Extraire les refs explicites [REQ-...] ou [clauseRef] dans draft.retenu
		const matchedRefs = new Set<string>();
		for (const r of rawRetenu) {
			const m = r.match(/\[([A-Za-z0-9_.-]+)\]/);
			if (m && !m[1].toLowerCase().startsWith('adr-')) {
				matchedRefs.add(m[1]);
			}
		}

		// 2. Extraire de coveredClauseRefs s'il existe sur le seed
		const seedCovered = (sub as any)?.seed?.coveredClauseRefs || (sub as any)?.coveredClauseRefs;
		if (Array.isArray(seedCovered)) {
			seedCovered.forEach((ref: string) => matchedRefs.add(ref));
		}

		// 3. Fallback : correspondance partagée via matchClausesToSubject (section exacte ou termes discriminants bornés)
		if (matchedRefs.size === 0 && allClauses.length > 0) {
			for (const c of matchClausesToSubject(sub, allClauses, 10)) {
				matchedRefs.add(c.clauseRef);
			}
		}

		const refs = Array.from(matchedRefs);
		let bloquantCount = 0;
		for (const ref of refs) {
			const found = allClauses.find((c) => c.clauseRef === ref);
			if (found && found.criticality === 'bloquant') {
				bloquantCount++;
			}
		}

		return {
			total: refs.length,
			bloquant: bloquantCount,
			refs: refs.slice(0, 3)
		};
	}

	const filteredSubjects = $derived.by(() => {
		let list = allSubjects;
		if (searchQuery.trim()) {
			const q = searchQuery.toLowerCase().trim();
			list = list.filter(
				(s) => s.name.toLowerCase().includes(q) || s.section_ref.toLowerCase().includes(q)
			);
		}
		switch (activeFilter) {
			case 'blocking':
				return list.filter((s) => s.blocking_count > 0);
			case 'todo':
				return list.filter((s) => !isDecidedMaturityLevel(s.level));
			case 'decided':
				return list.filter((s) => isDecidedMaturityLevel(s.level));
			default:
				return list;
		}
	});

</script>

<div class="flex flex-col h-full bg-card rounded-xl border shadow-xs overflow-hidden">
	<!-- En-tête : retour au tableau & titre -->
	<div class="p-3 border-b bg-muted/20 space-y-2.5 shrink-0">
		<div class="flex items-center justify-between gap-2">
			<button
				type="button"
				onclick={onBackToBoard}
				class="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
				title="Revenir à la vue d'ensemble (Tableau de maturité)"
			>
				<ArrowLeft class="h-3.5 w-3.5" />
				<span>Tableau</span>
			</button>

			<div class="flex items-center gap-2">
				<div class="flex items-center gap-1.5 font-bold text-xs text-foreground">
					<MessagesSquare class="h-3.5 w-3.5 text-primary" />
					<span>Conversations</span>
					<span class="rounded bg-primary/10 text-primary px-1.5 py-0.2 text-[10px] font-mono font-bold">
						{allSubjects.length}
					</span>
				</div>
				<button
					type="button"
					onclick={() => (isCreateDialogOpen = true)}
					class="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-[11px] font-semibold cursor-pointer shadow-2xs transition-colors"
					title="Créer un nouveau sujet d'architecture"
				>
					<Plus class="h-3 w-3" />
					<span>Nouveau</span>
				</button>
				{#if isCollapsible}
					<button
						type="button"
						data-testid="collapse-subject-list-btn"
						onclick={onToggleCollapse}
						class="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
						title="Replier la liste des sujets pour élargir l'espace délibération"
						aria-label="Replier la liste des sujets"
					>
						<PanelLeftClose class="h-4 w-4" />
					</button>
				{/if}
			</div>
		</div>

		<!-- ─── Barre de Découpage par Lots / Parties ────────── -->
		{#if parts.length > 1}
			<div class="flex items-center gap-1 overflow-x-auto text-xs pb-1 pt-0.5 no-scrollbar shrink-0">
				<span class="text-[10px] font-bold text-muted-foreground uppercase tracking-wider shrink-0 mr-1 flex items-center gap-1">
					<FolderKanban class="h-3 w-3 text-primary" />
					Lots :
				</span>
				<button
					type="button"
					onclick={() => deliberationStore.setSelectedPartId('all')}
					class="px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all whitespace-nowrap cursor-pointer {selectedPartId === 'all'
						? 'bg-primary text-primary-foreground shadow-2xs'
						: 'bg-background hover:bg-muted text-muted-foreground hover:text-foreground border'}"
				>
					<span>Toutes ({allSubjects.length})</span>
				</button>
				{#each parts as part}
					{@const isSelected = selectedPartId === part.id}
					<button
						type="button"
						onclick={() => deliberationStore.setSelectedPartId(part.id)}
						class="px-2 py-0.5 rounded-md text-[10px] font-semibold transition-all whitespace-nowrap flex items-center gap-1 cursor-pointer {isSelected
							? 'bg-primary text-primary-foreground shadow-2xs ring-1 ring-primary'
							: 'bg-background hover:bg-muted text-foreground border'}"
						title="{part.name} ({part.sectionRange})"
					>
						<span class="font-mono text-[9px] opacity-80">{part.code}</span>
						<span class="truncate max-w-[80px]">{part.name}</span>
						<span class="text-[9px] px-1 py-0.1 rounded-full {isSelected ? 'bg-primary-foreground/20 text-primary-foreground' : 'bg-muted text-muted-foreground'}">
							{part.subjects.length}
						</span>
					</button>
				{/each}
			</div>
		{/if}

		<!-- Champ de recherche rapide -->
		<div class="relative">
			<Search class="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
			<input
				type="text"
				bind:value={searchQuery}
				placeholder="Filtrer un sujet..."
				class="w-full pl-8 pr-2.5 py-1 text-xs rounded-lg border bg-background text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1 focus:ring-primary"
			/>
		</div>

		<!-- Filtres rapides -->
		<div class="flex items-center gap-1 overflow-x-auto text-[10px] pb-0.5">
			<button
				type="button"
				onclick={() => (activeFilter = 'all')}
				class="px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap cursor-pointer {activeFilter === 'all'
					? 'bg-primary text-primary-foreground font-semibold'
					: 'bg-muted text-muted-foreground hover:text-foreground'}"
			>
				Tous ({partSubjects.length})
			</button>
			<button
				type="button"
				onclick={() => (activeFilter = 'blocking')}
				class="px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap cursor-pointer {activeFilter === 'blocking'
					? 'bg-destructive text-destructive-foreground font-semibold'
					: 'bg-muted text-muted-foreground hover:text-foreground'}"
			>
				Bloqués ({partSubjects.filter((s) => s.blocking_count > 0).length})
			</button>
			<button
				type="button"
				onclick={() => (activeFilter = 'todo')}
				class="px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap cursor-pointer {activeFilter === 'todo'
					? 'bg-amber-600 text-white font-semibold'
					: 'bg-muted text-muted-foreground hover:text-foreground'}"
			>
				À faire ({partSubjects.filter((s) => !isDecidedMaturityLevel(s.level)).length})
			</button>
			<button
				type="button"
				onclick={() => (activeFilter = 'decided')}
				class="px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap cursor-pointer {activeFilter === 'decided'
					? 'bg-emerald-600 text-white font-semibold'
					: 'bg-muted text-muted-foreground hover:text-foreground'}"
			>
				Actés ({allSubjects.filter((s) => isDecidedMaturityLevel(s.level)).length})
			</button>
		</div>
	</div>

	<!-- Liste déroulante des conversations de sujets -->
	<div class="divide-y divide-border/60 overflow-y-auto flex-1">
		{#if filteredSubjects.length === 0}
			<div class="p-4 text-center text-xs text-muted-foreground">
				Aucun sujet correspondant au filtre.
			</div>
		{:else}
			{#each filteredSubjects as sub (sub.id)}
				{@const isSelected = sub.id === selectedSubjectId}
				{@const pct = calculateMaturityPercent(sub.level)}
				{@const isMyTurn = sessionRole && sub.waiting_for_role === sessionRole}
				{@const isChild = sub.section_ref.includes('.') || !!sub.parent_subject_id}
				{@const reqInfo = getSubjectRequirementsInfo(sub)}

				<button
					type="button"
					onclick={() => onSelectSubject(sub.id)}
					class="w-full text-left p-3 transition-colors cursor-pointer space-y-1.5 block {isChild
						? 'pl-6 border-l-2 border-indigo-400/40 bg-indigo-50/20 dark:bg-indigo-950/10'
						: ''} {isSelected
						? 'bg-primary/10 border-l-3 border-primary'
						: 'hover:bg-muted/40'}"
				>
					<div class="flex items-center justify-between gap-1.5">
						<div class="flex items-center gap-1.5 flex-wrap">
							<!-- Anneau de maturité circulaire -->
							<div
								class="relative w-5 h-5 flex items-center justify-center shrink-0 rounded-full transition-all {sub.is_stalled
									? 'animate-pulse ring-2 ring-amber-500/80 bg-amber-500/10'
									: ''}"
								title={`Niveau : ${formatMaturityLevel(sub.level)} (${pct}%)${sub.is_stalled ? ' · Stagnation' : ''}`}
								data-testid={sub.is_stalled ? 'stalled-ring-pulse' : undefined}
							>
								<svg class="w-5 h-5 -rotate-90" viewBox="0 0 24 24">
									<circle
										cx="12"
										cy="12"
										r="9"
										stroke="currentColor"
										stroke-width="2.5"
										class="text-muted/30"
										fill="none"
									/>
									<circle
										cx="12"
										cy="12"
										r="9"
										stroke="currentColor"
										stroke-width="2.5"
										stroke-dasharray="56.5"
										stroke-dashoffset={56.5 - (56.5 * pct) / 100}
										class="{sub.is_stalled ? 'text-amber-500' : 'text-primary'} transition-all duration-300"
										fill="none"
										stroke-linecap="round"
									/>
								</svg>
								<span class="absolute text-[8px] font-mono font-bold {sub.is_stalled ? 'text-amber-600 dark:text-amber-400' : 'text-foreground'}">
									{sub.level.slice(1, 2)}
								</span>
							</div>

							<span class="font-mono text-[11px] font-bold text-muted-foreground">
								{sub.section_ref}
							</span>

							<!-- Badge de niveau de maturité canonique en français -->
							<span class="inline-flex items-center rounded-md px-1.5 py-0.2 font-mono text-[9px] font-bold border {getMaturityBadgeClass(sub.level)}">
								{formatMaturityLevel(sub.level)}
							</span>
							{#if sub.awaiting_review}
								<span
									class="inline-flex items-center rounded-md px-1.5 py-0.2 text-[9px] font-bold border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
									title="Décision tranchée, en attente d'affirmation par un décideur distinct de son auteur"
								>
									En revue
								</span>
							{/if}
						</div>

						<div class="flex items-center gap-1">
							<!-- Badge Fondement remis en cause -->
							{#if sub.foundation_contested}
								<span
									class="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30"
									title="Le fondement de ce sujet est contesté suite au changement de la décision parente"
									data-testid="badge-foundation-contested"
								>
									⚠️ Contesté
								</span>
							{/if}

							<!-- Pastille « À vous » basée sur le rôle de la session -->
							{#if isMyTurn}
								<span
									class="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[10px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30"
									title="Ce sujet attend une action de votre rôle"
									data-testid="badge-a-vous"
								>
									À vous
								</span>
							{/if}

							<!-- Badge d'objections bloquantes -->
							{#if sub.blocking_count > 0}
								<span
									class="inline-flex items-center justify-center font-mono font-bold text-[10px] text-destructive bg-destructive/15 rounded-full px-1.5 py-0.2"
									title={`${sub.blocking_count} objection(s) bloquante(s)`}
								>
									{sub.blocking_count} obj.
								</span>
							{/if}
						</div>
					</div>

					<h4 class="text-xs font-semibold text-foreground line-clamp-2 leading-snug">
						{#if isChild}
							<span class="text-indigo-500 font-mono text-[11px] font-normal mr-1 select-none">└─</span>
						{/if}
						{sub.name}
					</h4>

					<!-- Lien explicite avec les exigences client sous-jacentes (RFP / CCTP) -->
					{#if reqInfo.total > 0}
						<div class="flex items-center gap-1.5 flex-wrap text-[10px] pt-0.5">
							<span class="inline-flex items-center gap-1 px-1.5 py-0.2 rounded font-mono font-medium {reqInfo.bloquant > 0 ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/25' : 'bg-muted text-muted-foreground border border-border/50'}">
								<span>📋</span>
								<span>{reqInfo.total} exg.</span>
								{#if reqInfo.bloquant > 0}
									<span class="text-rose-600 dark:text-rose-400 font-bold">({reqInfo.bloquant} bloq.)</span>
								{/if}
							</span>
							{#if reqInfo.refs.length > 0}
								<span class="text-[9px] font-mono text-muted-foreground truncate max-w-[140px]" title={`Exigences : ${reqInfo.refs.join(', ')}`}>
									{reqInfo.refs.join(', ')}
								</span>
							{/if}
						</div>
					{/if}

					<div class="flex items-center justify-between text-[10px] text-muted-foreground pt-0.5">
						<span class="truncate">⏳ <strong class="text-foreground">{sub.waiting_for_role}</strong></span>
						<span class="font-mono shrink-0 ml-1">Effort {sub.relative_effort}</span>
					</div>
				</button>
			{/each}
		{/if}
	</div>
</div>

<CreateSubjectDialog
	isOpen={isCreateDialogOpen}
	onClose={() => (isCreateDialogOpen = false)}
	onSubjectCreated={(newSub) => onSelectSubject(newSub.id)}
/>
