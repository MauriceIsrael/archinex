<script lang="ts">
	import {
		Gavel,
		CheckCircle2,
		AlertTriangle,
		ShieldAlert,
		ShieldCheck,
		Scale,
		FileText,
		Sparkles,
		Lock,
		RefreshCw,
		Check,
		ChevronRight,
		Info
	} from 'lucide-svelte';
	import { canDecideAlone, type Option, type Criterion, type Decision } from '$lib/domain/options';
	import type { MaturityComputationResult, MaturityBlocker } from '$lib/domain/maturityRules';
	import type { Argument } from '$lib/domain/debate';
	import CapitalizationPanel from './CapitalizationPanel.svelte';
	import ComplianceCheckBanner, { type UiCompliancePayload } from './ComplianceCheckBanner.svelte';
	import DecisionCard from './DecisionCard.svelte';
	import { buildDecisionCardModel } from '$lib/domain/decisionCard';
	import { deliberationStore } from '$lib/stores/deliberationStore.svelte';

	let {
		projectId = '',
		subjectId = '',
		options = [] as Option[],
		criteria = [] as Criterion[],
		argumentsList = [] as Argument[],
		maturityResult = null as MaturityComputationResult | null,
		decision = null as Decision | null,
		onDecisionMade = () => {}
	} = $props<{
		projectId?: string;
		subjectId?: string;
		options?: Option[];
		criteria?: Criterion[];
		argumentsList?: Argument[];
		maturityResult?: MaturityComputationResult | null;
		decision?: Decision | null;
		onDecisionMade?: () => void;
	}>();

	let selectedOptionId = $state('');
	let rationale = $state('');
	let reversibility = $state<'reversible' | 'costly' | 'irreversible'>('costly');
	let complianceStatus = $state<'Compliant' | 'Partially compliant' | 'Non-compliant'>('Compliant');
	let complianceRationale = $state('');
	let portability = $state<'project_specific' | 'reusable_product_capability' | 'reusable_architecture_doctrine'>('project_specific');
	let rejectionReasons = $state<Record<string, string>>({});
	let isSubmitting = $state(false);
	let errorMessage = $state('');
	let successMessage = $state('');
	let compliance = $state<UiCompliancePayload | null>(null);
	let complianceLoading = $state(false);
	let violationJustifications = $state<Record<string, string>>({});
	let derogationAcknowledged = $state(false);
	let derogationReason = $state('');
	let fastTrackMode = $state(false);
	let fastTrackRationale = $state('');

	// Normalisation défensive des options (tableau direct ou enveloppé { options: [...] })
	const safeOptions = $derived<Option[]>(
		Array.isArray(options)
			? options
			: Array.isArray((options as any)?.options)
				? (options as any).options
				: []
	);

	// Pré-vérification réglementaire KB avant de trancher
	$effect(() => {
		if (!projectId || !subjectId || safeOptions.length === 0 || decision) {
			compliance = null;
			complianceLoading = false;
			return;
		}
		const controller = new AbortController();
		complianceLoading = true;
		fetch(`/api/projects/${projectId}/subjects/${subjectId}/compliance`, { signal: controller.signal })
			.then((r) => (r.ok ? r.json() : null))
			.then((data) => {
				if (controller.signal.aborted) return;
				compliance = data?.status === 'ok' ? data : { frameworks: [], offline: true, violations: [], unassessedCount: 0, checkStatus: 'not_checked' };
			})
			.catch(() => {
				if (!controller.signal.aborted) {
					compliance = { frameworks: [], offline: true, violations: [], unassessedCount: 0, checkStatus: 'not_checked' };
				}
			})
			.finally(() => {
				if (!controller.signal.aborted) complianceLoading = false;
			});
		return () => controller.abort();
	});

	const needsComplianceDerogation = $derived(
		!complianceLoading &&
			(!compliance ||
				compliance.offline ||
				compliance.checkStatus === 'not_checked' ||
				compliance.checkStatus === 'partial' ||
				(compliance.unassessedRuleIds?.length ?? 0) > 0 ||
				compliance.unassessedCount > 0)
	);

	// Initialisation de la sélection par défaut
	$effect(() => {
		if (decision) {
			selectedOptionId = decision.retainedOptionId;
			rationale = decision.rationale;
			reversibility = decision.reversibility;
			complianceStatus = (decision.complianceStatus as any) || 'Compliant';
			complianceRationale = decision.complianceRationale || '';
			portability = decision.portability || 'project_specific';
		} else if (safeOptions.length > 0 && !selectedOptionId) {
			selectedOptionId = safeOptions[0].id;
		}
	});

	const retainedOption = $derived(safeOptions.find((o: Option) => o.id === selectedOptionId));
	const otherOptions = $derived(safeOptions.filter((o: Option) => o.id !== selectedOptionId));

	const ceremonialFastTrackCodes = new Set(['MISSING_CRITERIA', 'UNEVALUATED_OPTION', 'INSUFFICIENT_OPTIONS']);
	const effectiveBlockers = $derived<MaturityBlocker[]>(
		(maturityResult?.blockers ?? []).filter((b: MaturityBlocker) => {
			if (!fastTrackMode || fastTrackRationale.trim().length < 10 || safeOptions.length < 1) return true;
			return !ceremonialFastTrackCodes.has(b.code);
		})
	);
	const canSubmitArbitration = $derived(
		!maturityResult ||
			maturityResult.readyForArbitration ||
			(fastTrackMode && fastTrackRationale.trim().length >= 10 && safeOptions.length >= 1 && effectiveBlockers.length === 0)
	);

	const decisionCardModel = $derived(
		buildDecisionCardModel({
			subjectId: subjectId || 'subject',
			subjectTitle: deliberationStore.activeSubject?.name || 'Sujet en arbitrage',
			sectionRef: deliberationStore.activeSubject?.section_ref || subjectId,
			requirements: (deliberationStore.activeSubject?.requirement_ids ?? []).map((ref: string) => ({
				id: ref,
				clauseRef: ref,
				title: ref,
				criticality: 'bloquant'
			})),
			kbCompliance: compliance
				? {
						offline: compliance.offline,
						checkStatus: compliance.checkStatus,
						frameworks: compliance.frameworks,
						violations: compliance.violations,
						unassessedRuleIds: compliance.unassessedRuleIds
					}
				: null,
			options: safeOptions,
			criteria,
			argumentsList,
			decision,
			draftSelection: {
				retainedOptionId: selectedOptionId,
				rationale,
				reversibility,
				rejectionReasons,
				violationJustifications,
				derogationReason
			}
		})
	);

	async function submitArbitration() {
		if (!selectedOptionId) {
			errorMessage = 'Veuillez sélectionner une option à retenir.';
			return;
		}
		if (rationale.trim().length < 10) {
			errorMessage = 'La motivation de l’arbitrage doit comporter au moins 10 caractères.';
			return;
		}
		if (fastTrackMode && fastTrackRationale.trim().length < 10) {
			errorMessage = 'La justification du mode Fast-Track G3 doit comporter au moins 10 caractères.';
			return;
		}
		if (
			(complianceStatus === 'Partially compliant' || complianceStatus === 'Non-compliant') &&
			complianceRationale.trim().length < 5
		) {
			errorMessage =
				'Une justification ou réserve explicite (au moins 5 caractères) est obligatoire lorsque vous retenez « Partially compliant » ou « Non-compliant ».';
			return;
		}
		if (needsComplianceDerogation && (!derogationAcknowledged || derogationReason.trim().length < 5)) {
			errorMessage =
				'La vérification réglementaire KB est incomplète : cochez la dérogation explicite et saisissez un motif (au moins 5 caractères) pour trancher.';
			return;
		}

		errorMessage = '';
		isSubmitting = true;

		const rejected = otherOptions.map((opt: Option) => ({
			optionId: opt.id,
			reason: rejectionReasons[opt.id]?.trim() || `Écartée au profit de l'option retenue ${retainedOption?.title}`
		}));

		const acceptedViolations = (compliance?.violations ?? [])
			.filter((v) => v.optionId === selectedOptionId && v.validated && violationJustifications[v.typedId]?.trim())
			.map((v) => ({ typedId: v.typedId, justification: violationJustifications[v.typedId].trim() }));

		try {
			const res = await fetch(`/api/projects/${projectId}/subjects/${subjectId}/decision`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					retainedOptionId: selectedOptionId,
					rejected,
					rationale,
					reversibility,
					complianceStatus,
					complianceRationale: complianceRationale.trim() || undefined,
					portability,
					acceptedViolations,
					...(fastTrackMode
						? {
								fastTrack: true,
								fastTrackRationale: fastTrackRationale.trim()
							}
						: {}),
					...(derogationAcknowledged
						? {
								complianceCheckDerogation: {
									acknowledged: true,
									reason: derogationReason.trim()
								}
							}
						: {})
				})
			});

			const data = await res.json();
			if (!res.ok) {
				if (data.blockers) {
					errorMessage = `Arbitrage refusé : ${data.blockers.map((b: MaturityBlocker) => b.message).join(' | ')}`;
				} else {
					const fieldErrors = data.details?.fieldErrors
						? Object.values(data.details.fieldErrors).flat().join(' ')
						: '';
					const formErrors = data.details?.formErrors?.join(' ') || '';
					const detailsMsg = [fieldErrors, formErrors].filter(Boolean).join(' ');
					errorMessage = detailsMsg || data.error || 'Erreur lors de l’arbitrage.';
				}
				return;
			}

			if (subjectId && (data?.subjectLevel || data?.maturityResult || data?.criteriaReport)) {
				deliberationStore.applyServerMaturity(subjectId, {
					subjectLevel: data.subjectLevel,
					awaitingReview: data.awaitingReview,
					maturityResult: data.maturityResult,
					criteriaReport: data.criteriaReport
				});
			}
			successMessage = data?.awaitingReview
				? 'Décision enregistrée en revue (L2 · En attente d’affirmation K16).'
				: 'Arbitrage opposable scellé avec succès (Niveau L3 · Décidé).';
			onDecisionMade();
		} catch (err: any) {
			errorMessage = err.message || 'Erreur réseau lors de l’arbitrage.';
		} finally {
			isSubmitting = false;
		}
	}
</script>

<div class="space-y-6">
	<!-- En-tête statut & maturité calculée -->
	<div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 rounded-xl border border-border/60 bg-muted/20">
		<div class="flex items-center gap-3">
			<div class="p-2.5 rounded-lg bg-primary/10 text-primary">
				<Gavel class="w-6 h-6" />
			</div>
			<div>
				<h3 class="font-semibold text-foreground text-base flex items-center gap-2">
					Arbitrage d'architecture
					{#if decision}
						{#if !decision.validatedBy && !canDecideAlone(decision.arbiterRole)}
							<span class="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 font-semibold border border-amber-500/30">
								<AlertTriangle class="w-3 h-3" /> En revue (L2 · Décomposé · attente K16)
							</span>
						{:else}
							<span class="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 font-semibold border border-emerald-500/30">
								<Lock class="w-3 h-3" /> Décision scellée (L3 · Décidé)
							</span>
						{/if}
					{:else if maturityResult?.readyForArbitration}
						<span class="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 font-semibold border border-emerald-500/30">
							<CheckCircle2 class="w-3 h-3" /> Mûr pour Arbitrage
						</span>
					{:else}
						<span class="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-semibold border border-amber-500/30">
							<AlertTriangle class="w-3 h-3" /> En Cours de Maturation
						</span>
					{/if}
				</h3>
				<p class="text-xs text-muted-foreground mt-0.5">
					Niveau calculé : <span class="font-mono font-medium text-foreground">{(maturityResult?.level || 'L0_named').split('_')[0]}</span>
					{#if maturityResult?.blockers?.length}
						· <span class="text-amber-600 font-medium">{maturityResult.blockers.length} condition(s) bloquante(s)</span>
					{/if}
				</p>
			</div>
		</div>
	</div>

	<!-- Carte de décision synthétique : ce que l'arbitre signe, sur un seul écran (Issue #403) -->
	{#if safeOptions.length > 0 || decision}
		<DecisionCard card={decisionCardModel} />
	{/if}

	<!-- Blocages actifs si non mûr -->
	{#if !decision && maturityResult && !maturityResult.readyForArbitration}
		<div class="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-3">
			<div class="flex items-center gap-2 text-amber-600 font-semibold text-sm">
				<ShieldAlert class="w-4 h-4 shrink-0" />
				Conditions préalables avant arbitrage :
			</div>
			<ul class="space-y-2 text-xs">
				{#each maturityResult.blockers as blocker}
					<li class="flex items-start gap-2 text-muted-foreground bg-background/80 p-2.5 rounded-lg border border-border/50">
						<span class="px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 font-mono text-[10px] font-semibold shrink-0">
							{blocker.code}
						</span>
						<span>{blocker.message}</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<!-- Affichage Décision Existante -->
	{#if decision}
		<div class="p-5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 space-y-4">
			<div class="flex items-center justify-between">
				<div class="flex items-center gap-2 text-emerald-700 font-bold text-sm">
					<CheckCircle2 class="w-5 h-5 text-emerald-600" />
					Décision d'Architecture Validée
				</div>
				<span class="text-xs text-muted-foreground">
					Arbitré le {new Date(decision.decidedAt).toLocaleDateString('fr-FR')} par <strong class="text-foreground">{decision.arbiterId}</strong> ({decision.arbiterRole})
				</span>
			</div>

			<div class="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
				<div class="p-3 rounded-lg bg-background/80 border border-border/60 space-y-1">
					<span class="text-muted-foreground block text-[11px] font-medium uppercase tracking-wider">Option Retenue</span>
					<strong class="text-foreground text-sm font-semibold block">
						{safeOptions.find((o: Option) => o.id === decision?.retainedOptionId)?.title || decision.retainedOptionId}
					</strong>
					<p class="text-muted-foreground text-xs mt-1">
						{safeOptions.find((o: Option) => o.id === decision?.retainedOptionId)?.summary || ''}
					</p>
				</div>

				<div class="p-3 rounded-lg bg-background/80 border border-border/60 space-y-1">
					<span class="text-muted-foreground block text-[11px] font-medium uppercase tracking-wider">Position de Conformité & Réversibilité</span>
					<div class="flex items-center gap-2 flex-wrap">
						<span class="px-2 py-0.5 rounded-full font-mono text-[11px] font-semibold {decision.reversibility === 'reversible' ? 'bg-emerald-500/10 text-emerald-700' : decision.reversibility === 'costly' ? 'bg-amber-500/10 text-amber-700' : 'bg-rose-500/10 text-rose-700'}">
							{decision.reversibility}
						</span>
						<span class="px-2 py-0.5 rounded-full text-[11px] font-bold {decision.complianceStatus === 'Compliant' ? 'bg-emerald-500/15 text-emerald-700 border border-emerald-500/30' : decision.complianceStatus === 'Partially compliant' ? 'bg-amber-500/15 text-amber-700 border border-amber-500/30' : 'bg-rose-500/15 text-rose-700 border border-rose-500/30'}" data-testid="decision-compliance-badge">
							{decision.complianceStatus || 'Compliant'}
						</span>
						<span class="px-2 py-0.5 rounded-full text-[11px] font-bold {decision.portability === 'reusable_product_capability' ? 'bg-blue-500/15 text-blue-700 border border-blue-500/30' : decision.portability === 'reusable_architecture_doctrine' ? 'bg-purple-500/15 text-purple-700 border border-purple-500/30' : 'bg-muted text-muted-foreground border border-border'}" data-testid="decision-portability-badge">
							{decision.portability === 'reusable_product_capability' ? 'Capacité Produit' : decision.portability === 'reusable_architecture_doctrine' ? 'Doctrine Réutilisable' : 'Spécifique Contrat'}
						</span>
						{#if decision.decisionMode === 'fast_track'}
							<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30" data-testid="decision-fast-track-badge">
								Fast-Track G3
							</span>
						{/if}
					</div>
					<p class="text-foreground text-xs mt-1 italic">
						"{decision.rationale}"
					</p>
					{#if decision.complianceRationale}
						<p class="text-xs text-amber-800 dark:text-amber-200 bg-amber-500/10 p-2 rounded border border-amber-500/20 mt-1">
							<strong>Réserve de conformité :</strong> {decision.complianceRationale}
						</p>
					{/if}
					{#if decision.complianceCheck}
						<div class="mt-2 pt-2 border-t border-border/50 text-[11px]" data-testid="decision-compliance-check-trace">
							{#if decision.complianceCheck.status === 'checked'}
								<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-semibold">
									<ShieldCheck class="w-3 h-3" />
									Contrôle KB complet{#if decision.complianceCheck.hubRevision} · rev {decision.complianceCheck.hubRevision}{/if}
								</span>
							{:else}
								<div class="rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-amber-800 dark:text-amber-200 space-y-0.5">
									<p class="font-semibold">
										Vérification KB incomplète ({decision.complianceCheck.status === 'not_checked' ? 'Hub injoignable' : `${decision.complianceCheck.unassessedRuleIds.length} règle(s) non évaluée(s)`})
									</p>
									{#if decision.complianceCheck.derogation?.reason}
										<p><strong>Dérogation :</strong> {decision.complianceCheck.derogation.reason}</p>
									{/if}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			</div>

			{#if decision.rejected && decision.rejected.length > 0}
				<div class="space-y-1.5 text-xs">
					<span class="text-muted-foreground block text-[11px] font-medium uppercase tracking-wider">Options Écartées</span>
					<div class="space-y-1.5">
						{#each decision.rejected as rej}
							<div class="p-2.5 rounded-lg bg-background/60 border border-border/40 flex items-start gap-2">
								<ChevronRight class="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />
								<div>
									<strong class="text-foreground">{safeOptions.find((o: Option) => o.id === rej.optionId)?.title || rej.optionId} :</strong>
									<span class="text-muted-foreground ml-1">{rej.reason}</span>
								</div>
							</div>
						{/each}
					</div>
				</div>
			{/if}
		</div>

		<!-- Capitalisation vers LLMOps KB (Porte G4) -->
		<CapitalizationPanel {projectId} {subjectId} {decision} options={safeOptions} />

	<!-- Formulaire d'Arbitrage (actif si prêt ou pour préparation) -->
	{:else}
		<div class="p-5 rounded-xl border border-border bg-card space-y-6">
			<h4 class="font-semibold text-foreground text-sm flex items-center gap-2">
				<Scale class="w-4 h-4 text-primary" />
				Formulaire d'Arbitrage Opposable
			</h4>

			<!-- Mode Fast-Track G3 (Décision directe motivée sans option homme de paille ni matrice complète, #442) -->
			<div class="p-3.5 rounded-lg border border-indigo-500/30 bg-indigo-500/5 space-y-2.5" data-testid="arbitration-fast-track-box">
				<label class="flex items-start gap-2.5 cursor-pointer text-xs">
					<input
						type="checkbox"
						bind:checked={fastTrackMode}
						class="mt-0.5 rounded border-indigo-500 text-indigo-600 focus:ring-indigo-500"
						data-testid="arbitration-fast-track-toggle"
					/>
					<div class="space-y-0.5">
						<span class="font-semibold text-foreground flex items-center gap-1.5">
							<Sparkles class="w-3.5 h-3.5 text-indigo-600" />
							Mode Fast-Track G3 (Décision directe motivée)
						</span>
						<p class="text-[11px] text-muted-foreground">
							Permet d'arbitrer directement un sujet standard ou une hypothèse structurante sans option « homme de paille » ni matrice multicritères complète, tout en conservant les garde-fous doctrinaux et réglementaires KB.
						</p>
					</div>
				</label>
				{#if fastTrackMode}
					<div class="space-y-1 pt-1">
						<label for="fast-track-rationale" class="text-[11px] font-semibold text-indigo-800 dark:text-indigo-200 flex items-center justify-between">
							<span>Justification de l'arbitrage direct Fast-Track :</span>
							<span class="text-[10px] font-normal text-muted-foreground">Au moins 10 caractères requis</span>
						</label>
						<input
							id="fast-track-rationale"
							type="text"
							placeholder="Ex. : Contrainte d'interfaçage imposée par le CCTP ou standard d'entreprise sans alternative..."
							bind:value={fastTrackRationale}
							class="w-full text-xs px-3 py-1.5 rounded-lg border border-indigo-500/40 bg-background focus:outline-none focus:ring-1 focus:ring-indigo-500"
							data-testid="arbitration-fast-track-rationale-input"
						/>
					</div>
				{/if}
			</div>

			<!-- 1. Sélection de l'option retenue -->
			<div class="space-y-2">
				<div class="block text-xs font-semibold text-foreground uppercase tracking-wider">
					1. Option d'architecture retenue
				</div>
				<div class="grid grid-cols-1 gap-2.5">
					{#each safeOptions as opt}
						<label
							class="flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors {selectedOptionId === opt.id ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'border-border/60 bg-muted/10 hover:bg-muted/20'}"
						>
							<input
								type="radio"
								name="retained_option"
								value={opt.id}
								bind:group={selectedOptionId}
								class="mt-1 text-primary focus:ring-primary"
							/>
							<div class="flex-1">
								<div class="flex items-center justify-between">
									<strong class="text-xs text-foreground font-semibold">{opt.title}</strong>
									<span class="text-[10px] px-1.5 py-0.5 rounded bg-muted font-mono">{opt.origin}</span>
								</div>
								<p class="text-xs text-muted-foreground mt-0.5 line-clamp-2">{opt.summary}</p>
							</div>
						</label>
					{/each}
				</div>
			</div>

			<!-- 2. Motifs d'écartement pour les autres options -->
			{#if otherOptions.length > 0}
				<div class="space-y-3">
					<div class="block text-xs font-semibold text-foreground uppercase tracking-wider">
						2. Motifs d'écartement des options alternatives
					</div>
					{#each otherOptions as opt}
						<div class="p-3 rounded-lg bg-muted/15 border border-border/50 space-y-1.5">
							<span class="text-xs font-medium text-foreground">Option écartée : {opt.title}</span>
							<input
								type="text"
								placeholder="Raison principale du rejet (coût, dette technique, non-conformité...)"
								bind:value={rejectionReasons[opt.id]}
								class="w-full text-xs px-3 py-1.5 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary"
							/>
						</div>
					{/each}
				</div>
			{/if}

			<!-- 3. Justification & Réversibilité -->
			<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
				<div class="md:col-span-2 space-y-1.5">
					<div class="block text-xs font-semibold text-foreground uppercase tracking-wider">
						3. Motivation & Compromis Arbitrés (Rationale)
					</div>
					<textarea
						rows="4"
						placeholder="Exposez les fondements techniques, économiques et opérationnels du choix..."
						bind:value={rationale}
						class="w-full text-xs p-3 rounded-lg border border-border bg-background focus:outline-none focus:ring-1 focus:ring-primary resize-none"
					></textarea>
				</div>

				<div class="space-y-1.5">
					<div class="block text-xs font-semibold text-foreground uppercase tracking-wider">
						Réversibilité
					</div>
					<div class="space-y-2 text-xs">
						<label class="flex items-center gap-2 p-2 rounded-lg border border-border/50 bg-background cursor-pointer">
							<input type="radio" value="reversible" bind:group={reversibility} />
							<span>Réversible sans impact majeur</span>
						</label>
						<label class="flex items-center gap-2 p-2 rounded-lg border border-border/50 bg-background cursor-pointer">
							<input type="radio" value="costly" bind:group={reversibility} />
							<span>Coûteuse (délai / budget significatif)</span>
						</label>
						<label class="flex items-center gap-2 p-2 rounded-lg border border-border/50 bg-background cursor-pointer">
							<input type="radio" value="irreversible" bind:group={reversibility} />
							<span>Structurante / Irréversible</span>
						</label>
					</div>
				</div>
			</div>

			<!-- 4. Position de Conformité Standardisée (Matrice de Conformité) -->
			<div class="p-3.5 rounded-lg border bg-muted/15 space-y-3" data-testid="compliance-position-section">
				<div class="flex items-center justify-between">
					<div class="block text-xs font-semibold text-foreground uppercase tracking-wider">
						4. Position de Conformité Standardisée
					</div>
					<span class="text-[10px] text-muted-foreground font-mono">
						Alimente la matrice de conformité opposable
					</span>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
					<label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors {complianceStatus === 'Compliant' ? 'border-emerald-500 bg-emerald-500/10' : 'border-border/50 bg-background'}">
						<input type="radio" value="Compliant" bind:group={complianceStatus} />
						<div>
							<strong class="text-emerald-700 dark:text-emerald-300 block">Compliant</strong>
							<span class="text-[10px] text-muted-foreground">Conforme aux exigences</span>
						</div>
					</label>

					<label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors {complianceStatus === 'Partially compliant' ? 'border-amber-500 bg-amber-500/10' : 'border-border/50 bg-background'}">
						<input type="radio" value="Partially compliant" bind:group={complianceStatus} />
						<div>
							<strong class="text-amber-700 dark:text-amber-300 block">Partially compliant</strong>
							<span class="text-[10px] text-muted-foreground">Réserve ou écart accepté</span>
						</div>
					</label>

					<label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors {complianceStatus === 'Non-compliant' ? 'border-rose-500 bg-rose-500/10' : 'border-border/50 bg-background'}">
						<input type="radio" value="Non-compliant" bind:group={complianceStatus} />
						<div>
							<strong class="text-rose-700 dark:text-rose-300 block">Non-compliant</strong>
							<span class="text-[10px] text-muted-foreground">Non-respect assumé</span>
						</div>
					</label>
				</div>

				{#if complianceStatus === 'Partially compliant' || complianceStatus === 'Non-compliant'}
					<div class="space-y-1.5 pt-1">
						<label for="compliance-rationale" class="text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center justify-between">
							<span>Justification / Réserve architecturale obligatoire :</span>
							<span class="text-[10px] font-normal text-muted-foreground">Au moins 5 caractères requis</span>
						</label>
						<textarea
							id="compliance-rationale"
							rows="2"
							placeholder="Précisez la réserve, la condition suspensive ou le motif d'écart acceptable..."
							bind:value={complianceRationale}
							class="w-full text-xs p-2.5 rounded-lg border border-amber-500/40 bg-background focus:outline-none focus:ring-1 focus:ring-amber-500 resize-none"
							data-testid="compliance-rationale-input"
						></textarea>
					</div>
				{/if}
			</div>

			<!-- 5. Portabilité & Capitalisation (Harvesting) -->
			<div class="p-3.5 rounded-lg border bg-muted/15 space-y-3" data-testid="decision-portability-section">
				<div class="flex items-center justify-between">
					<div class="block text-xs font-semibold text-foreground uppercase tracking-wider">
						5. Portabilité &amp; Capitalisation (Harvesting)
					</div>
					<span class="text-[10px] text-muted-foreground font-mono">
						Filtrage à la source vers la doctrine générale LLMOps
					</span>
				</div>

				<div class="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
					<label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors {portability === 'project_specific' ? 'border-primary bg-primary/10' : 'border-border/50 bg-background'}">
						<input type="radio" value="project_specific" bind:group={portability} data-testid="portability-project-specific" />
						<div>
							<strong class="text-foreground block">Spécifique Contrat</strong>
							<span class="text-[10px] text-muted-foreground">Exclu du moissonnage global (cantonné au projet)</span>
						</div>
					</label>

					<label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors {portability === 'reusable_product_capability' ? 'border-primary bg-primary/10' : 'border-border/50 bg-background'}">
						<input type="radio" value="reusable_product_capability" bind:group={portability} data-testid="portability-product-capability" />
						<div>
							<strong class="text-foreground block">Capacité Produit</strong>
							<span class="text-[10px] text-muted-foreground">Limite ou capacité standard produit (moissonnable)</span>
						</div>
					</label>

					<label class="flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer transition-colors {portability === 'reusable_architecture_doctrine' ? 'border-primary bg-primary/10' : 'border-border/50 bg-background'}">
						<input type="radio" value="reusable_architecture_doctrine" bind:group={portability} data-testid="portability-architecture-doctrine" />
						<div>
							<strong class="text-foreground block">Doctrine Réutilisable</strong>
							<span class="text-[10px] text-muted-foreground">Pattern d'architecture souverain (moissonnable)</span>
						</div>
					</label>
				</div>
			</div>

			<!-- 6. État de la vérification réglementaire KB (affiché avant de trancher) -->
			<div class="space-y-2">
				<div class="block text-xs font-semibold text-foreground uppercase tracking-wider">
					6. Contrôle réglementaire KB (avant arbitrage)
				</div>
				<ComplianceCheckBanner
					{compliance}
					loading={complianceLoading}
					{selectedOptionId}
					bind:violationJustifications
					bind:derogationAcknowledged
					bind:derogationReason
				/>
			</div>

			{#if errorMessage}
				<div class="p-3 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs">
					{errorMessage}
				</div>
			{/if}

			{#if successMessage}
				<div class="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 text-xs font-medium">
					{successMessage}
				</div>
			{/if}

			<div class="flex items-center justify-between pt-2">
				<p class="text-[11px] text-muted-foreground flex items-center gap-1.5">
					<Info class="w-3.5 h-3.5" />
					L'arbitrage scelle le passage au niveau L3 · Décidé et valide les énoncés dérivés comme relus par l'humain.
				</p>

				<button
					onclick={submitArbitration}
					disabled={isSubmitting || !canSubmitArbitration}
					class="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground font-semibold text-xs shadow hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
					data-testid="arbitration-submit-btn"
				>
					{#if isSubmitting}
						<RefreshCw class="w-3.5 h-3.5 animate-spin" />
						Enregistrement...
					{:else}
						<Gavel class="w-3.5 h-3.5" />
						Prononcer l'arbitrage opposable
					{/if}
				</button>
			</div>
		</div>
	{/if}
</div>
