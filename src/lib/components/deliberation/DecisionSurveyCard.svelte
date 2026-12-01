<script module lang="ts">
	// Cache client partagé entre instances et bascules de navigation pour la session en cours
	const clientFactsCache = new Map<string, ExtractedFact[]>();
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { canDecideAlone, type Option, type Decision } from '$lib/domain/options';
	import type { ExtractedFact } from '$lib/server/agents/factExtractor';
	import { explainActionRefusal, getRoleLabel } from '$lib/domain/spaceActor';
	import ComplianceCheckBanner, { type UiCompliancePayload } from './ComplianceCheckBanner.svelte';
	import {
		Gavel,
		CheckCircle2,
		AlertTriangle,
		ShieldAlert,
		ShieldCheck,
		Lock,
		Check,
		Clock,
		Sparkles,
		UserCheck,
		Info,
		Bot,
		ChevronRight,
		ExternalLink
	} from 'lucide-svelte';

	let {
		projectId = '',
		subjectId = '',
		decision = null as any,
		options = [] as Option[],
		sessionUser = { id: '', email: '', role: 'lead_architect' },
		isHubCutover = false,
		onAffirmed = () => {}
	}: {
		projectId?: string;
		subjectId?: string;
		decision?: any;
		options?: Option[];
		sessionUser?: { id: string; email: string; name?: string; role: string };
		isHubCutover?: boolean;
		onAffirmed?: (result: any) => void;
	} = $props();

	let facts = $state<ExtractedFact[]>([]);
	let isExtractingFacts = $state(false);
	let isSubmittingAssert = $state(false);
	let assertError = $state('');
	let assertSuccess = $state('');

	const retainedOption = $derived(
		options.find((o) => o.id === decision?.retainedOptionId) || null
	);

	const rejectedOptions = $derived<Array<{ optionId: string; reason: string }>>(
		Array.isArray(decision?.rejected)
			? decision.rejected
			: typeof decision?.rejected === 'string'
				? JSON.parse(decision.rejected || '[]')
				: []
	);

	const acceptedViolations = $derived<Array<{ typedId: string; justification: string }>>(
		Array.isArray(decision?.acceptedViolations)
			? decision.acceptedViolations
			: typeof decision?.acceptedViolations === 'string'
				? JSON.parse(decision.acceptedViolations || '[]')
				: []
	);

	// Auteur de la décision vs utilisateur de la session
	const isAuthor = $derived.by(() => {
		if (!decision) return false;
		const authorId = decision.arbiterId || decision.authorId;
		const userEmail = (sessionUser.email || '').toLowerCase();
		const userId = sessionUser.id;
		return (
			authorId === userId ||
			(authorId && authorId.toLowerCase() === userEmail) ||
			(authorId && authorId.includes(userEmail))
		);
	});

	// Rôle de décideur qualifié (K16)
	const isQualifiedDecider = $derived.by(() => {
		const r = (sessionUser.role || '').toLowerCase();
		return (
			r === 'decider' ||
			r === 'domain_expert' ||
			r === 'lead_architect' ||
			r === 'admin' ||
			r.includes('architect') ||
			r.includes('expert')
		);
	});

	let selectedQuickOptionId = $state<string>('');
	let quickRationale = $state<string>('');
	let isSubmittingQuickArbitrate = $state(false);

	// Le bouton "Affirmer" est STRICTEMENT visible pour un valideur distinct qualifié et s'il existe une décision avec un ID
	const canAffirm = $derived(
		Boolean(decision && decision.id) && !isAuthor && isQualifiedDecider && !decision?.validatedBy
	);

	// Une seule extraction par décision : mémoriser pour ne jamais boucler sur une liste vide
	let extractionDoneFor = $state<string | null>(null);

	$effect(() => {
		const decisionId = decision?.id;
		if (!decisionId || decisionId === extractionDoneFor) return;

		// 1. Si déjà en cache client pour cette décision, restaurer instantanément sans requête réseau
		if (clientFactsCache.has(decisionId)) {
			extractionDoneFor = decisionId;
			facts = clientFactsCache.get(decisionId)!;
			return;
		}

		// 2. Sinon déclencher l'extraction une seule fois
		extractionDoneFor = decisionId;
		untrack(() => {
			void loadOrExtractFacts();
		});
	});

	async function loadOrExtractFacts() {
		if (!decision || !decision.id || isExtractingFacts) return;
		const decisionId = decision.id;
		isExtractingFacts = true;
		try {
			const res = await fetch(
				`/api/projects/${projectId}/subjects/${subjectId}/decision/extract-facts`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						decisionRationale: decision.rationale || '',
						retainedOptionTitle: retainedOption?.title || decision.retainedOptionId || '',
						retainedOptionSummary: retainedOption?.summary || ''
					})
				}
			);

			if (res.ok) {
				const data = await res.json();
				facts = data.facts || [];
				clientFactsCache.set(decisionId, facts);
			}
		} catch (err) {
			console.warn('[DecisionSurveyCard] Erreur extraction faits :', err);
		} finally {
			isExtractingFacts = false;
		}
	}

	let quickCompliance = $state<UiCompliancePayload | null>(null);
	let quickComplianceLoading = $state(false);
	let quickViolationJustifications = $state<Record<string, string>>({});
	let quickDerogationAcknowledged = $state(false);
	let quickDerogationReason = $state('');

	$effect(() => {
		if (!projectId || !subjectId || options.length === 0 || decision) {
			quickCompliance = null;
			quickComplianceLoading = false;
			return;
		}
		const controller = new AbortController();
		quickComplianceLoading = true;
		fetch(`/api/projects/${projectId}/subjects/${subjectId}/compliance`, { signal: controller.signal })
			.then((r) => (r.ok ? r.json() : null))
			.then((data) => {
				if (controller.signal.aborted) return;
				quickCompliance =
					data?.status === 'ok'
						? data
						: { frameworks: [], offline: true, violations: [], unassessedCount: 0, checkStatus: 'not_checked' };
			})
			.catch(() => {
				if (!controller.signal.aborted) {
					quickCompliance = { frameworks: [], offline: true, violations: [], unassessedCount: 0, checkStatus: 'not_checked' };
				}
			})
			.finally(() => {
				if (!controller.signal.aborted) quickComplianceLoading = false;
			});
		return () => controller.abort();
	});

	async function handleQuickArbitrate() {
		if (!selectedQuickOptionId || !quickRationale.trim() || isSubmittingQuickArbitrate) return;
		const needsDerogation =
			!quickCompliance ||
			quickCompliance.offline ||
			quickCompliance.checkStatus === 'not_checked' ||
			quickCompliance.checkStatus === 'partial' ||
			(quickCompliance.unassessedRuleIds?.length ?? 0) > 0 ||
			quickCompliance.unassessedCount > 0;
		if (needsDerogation && (!quickDerogationAcknowledged || quickDerogationReason.trim().length < 5)) {
			assertError =
				'Vérification réglementaire KB incomplète : cochez la dérogation explicite et saisissez un motif (min. 5 caractères) pour trancher.';
			return;
		}
		isSubmittingQuickArbitrate = true;
		assertError = '';
		try {
			const otherOptions = options.filter((o) => o.id !== selectedQuickOptionId);
			const rejected = otherOptions.map((o) => ({
				optionId: o.id,
				reason: `Écartée au profit de l'option ${selectedQuickOptionId}`
			}));
			const acceptedViolations = (quickCompliance?.violations ?? [])
				.filter((v) => v.optionId === selectedQuickOptionId && v.validated && quickViolationJustifications[v.typedId]?.trim())
				.map((v) => ({ typedId: v.typedId, justification: quickViolationJustifications[v.typedId].trim() }));

			const res = await fetch(`/api/projects/${projectId}/subjects/${subjectId}/decision`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					retainedOptionId: selectedQuickOptionId,
					rationale: quickRationale.trim(),
					reversibility: 'reversible',
					rejected,
					acceptedViolations,
					...(quickDerogationAcknowledged
						? {
								complianceCheckDerogation: {
									acknowledged: true,
									reason: quickDerogationReason.trim()
								}
							}
						: {})
				})
			});

			if (!res.ok) {
				const err = await res.json().catch(() => ({}));
				const fieldErrors = err.details?.fieldErrors
					? Object.values(err.details.fieldErrors).flat().join(' ')
					: '';
				const formErrors = err.details?.formErrors?.join(' ') || '';
				const detailsMsg = [fieldErrors, formErrors].filter(Boolean).join(' ');
				throw new Error(detailsMsg || err.message || err.error || "Erreur lors de l'enregistrement de la décision");
			}

			const data = await res.json();
			decision = data.decision;
			assertSuccess = 'Décision enregistrée avec succès ! Extraction des faits en cours...';
			onAffirmed(data);
		} catch (err: any) {
			assertError = err.message || "Erreur lors de l'enregistrement de l'arbitrage";
		} finally {
			isSubmittingQuickArbitrate = false;
		}
	}

	async function handleAssertDecision() {
		if (!canAffirm || isSubmittingAssert || !decision || !decision.id) return;
		isSubmittingAssert = true;
		assertError = '';
		assertSuccess = '';

		try {
			const res = await fetch(
				`/api/projects/${projectId}/subjects/${subjectId}/decision/assert`,
				{
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						facts: facts.filter((f) => f.selected),
						idempotencyKey: `assert-${decision.id}-${sessionUser?.email || 'user'}`
					})
				}
			);

			const data = await res.json();
			if (!res.ok) {
				assertError = data.message || data.error || "Erreur lors de l'affirmation";
				return;
			}

			assertSuccess = data.milestone || 'Décision et faits affirmés avec succès (L3) !';
			onAffirmed(data);
		} catch (err: any) {
			assertError = err.message || 'Erreur réseau';
		} finally {
			isSubmittingAssert = false;
		}
	}
</script>

{#if !decision}
	<div
		class="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-5 text-center space-y-3 shadow-xs"
		data-testid="decision-survey-empty"
	>
		<div class="inline-flex p-3 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
			<Gavel class="h-5 w-5" />
		</div>
		<div class="space-y-1">
			<h4 class="font-bold text-sm text-foreground">Aucune décision formalisée à affirmer</h4>
			<p class="text-xs text-muted-foreground max-w-md mx-auto">
				Pour affirmer une décision et ses faits d'architecture (jalon L3 · Décidé), un choix d'option doit d'abord être arrêté et motivé.
			</p>
		</div>

		{#if options.length > 0}
			<div class="max-w-md mx-auto p-3 rounded-lg border bg-background text-left space-y-2.5 shadow-2xs">
				<span class="text-xs font-bold text-foreground block">
					🏛️ Retenir une option d'architecture :
				</span>
				<div class="space-y-1.5 max-h-48 overflow-y-auto pr-1">
					{#each options as opt}
						<label class="flex items-start gap-2 p-2 rounded-md border text-xs cursor-pointer hover:bg-muted/40 transition-colors {selectedQuickOptionId === opt.id ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : ''}">
							<input
								type="radio"
								name="quickRetainedOption"
								value={opt.id}
								bind:group={selectedQuickOptionId}
								class="mt-0.5 text-primary"
							/>
							<div class="flex-1 min-w-0">
								<strong class="text-foreground block">{opt.title}</strong>
								{#if opt.summary}
									<span class="text-[10px] text-muted-foreground line-clamp-2">{opt.summary}</span>
								{/if}
							</div>
						</label>
					{/each}
				</div>

				<textarea
					bind:value={quickRationale}
					placeholder="Motivation de l'arbitrage (ex: conformité aux exigences et doctrine)..."
					rows="2"
					class="w-full text-xs px-2.5 py-1.5 rounded-md border bg-background text-foreground resize-none focus:ring-1 focus:ring-primary focus:outline-none"
				></textarea>

				<ComplianceCheckBanner
					compliance={quickCompliance}
					loading={quickComplianceLoading}
					selectedOptionId={selectedQuickOptionId}
					bind:violationJustifications={quickViolationJustifications}
					bind:derogationAcknowledged={quickDerogationAcknowledged}
					bind:derogationReason={quickDerogationReason}
				/>

				<button
					type="button"
					onclick={handleQuickArbitrate}
					disabled={!selectedQuickOptionId || !quickRationale.trim() || isSubmittingQuickArbitrate}
					class="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50 cursor-pointer shadow-2xs"
				>
					<Gavel class="h-3.5 w-3.5" />
					<span>{isSubmittingQuickArbitrate ? 'Enregistrement...' : 'Enregistrer cet arbitrage'}</span>
				</button>
			</div>
		{:else}
			<div class="p-3 rounded-lg bg-background/60 border text-xs text-muted-foreground max-w-md mx-auto">
				💡 Posez au moins une option (via le bouton <strong>Poser 2 options (@proposer)</strong> ou l'hypothèse de cadrage) avant de pouvoir enregistrer une décision.
			</div>
		{/if}

		{#if assertError}
			<div class="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs max-w-md mx-auto text-left">
				⚠️ {assertError}
			</div>
		{/if}
	</div>
{:else}
<div
	class="rounded-xl border border-border bg-card p-4 space-y-4 shadow-xs"
	data-testid="decision-survey-card"
>
	<!-- En-tête : Carte de décision sondage & Statut d'affirmation -->
	<div class="flex items-center justify-between gap-3 border-b pb-3">
		<div class="flex items-center gap-2">
			<div class="p-2 rounded-lg bg-primary/10 text-primary">
				<Gavel class="h-4 w-4" />
			</div>
			<div>
				<h3 class="text-sm font-bold text-foreground flex items-center gap-2">
					<span>
						Carte de Décision d'Architecture ({decision?.validatedBy || canDecideAlone(decision?.arbiterRole)
							? 'Jalon L3 · Décidé'
							: 'Proposition · En revue K16'})
					</span>
					{#if decision?.validatedBy || canDecideAlone(decision?.arbiterRole)}
						<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
							<ShieldCheck class="h-3 w-3" />
							{decision?.validatedBy ? 'Scellée & Affirmée' : 'Décision Lead Architect (L3)'}
						</span>
					{:else}
						<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
							<Clock class="h-3 w-3" />
							Proposition en attente d'affirmation
						</span>
					{/if}
				</h3>
				<p class="text-[11px] text-muted-foreground mt-0.5">
					Auteur initial : <strong class="text-foreground">{decision?.arbiterId || 'Architecte'}</strong>
					{#if decision?.decidedAt}
						· Rédigée le {new Date(decision.decidedAt).toLocaleDateString('fr-FR')}
					{/if}
				</p>
			</div>
		</div>

		{#if isHubCutover}
			<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/30 text-[10px] font-mono font-bold">
				Synchronisé Hub
			</span>
		{/if}
	</div>

	<!-- 1. Option retenue & réversibilité -->
	<div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
		<div class="p-3 rounded-lg bg-muted/20 border space-y-1">
			<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
				Option Retenue
			</span>
			<strong class="text-xs font-bold text-foreground block">
				{retainedOption?.title || decision?.retainedOptionId}
			</strong>
			{#if retainedOption?.summary}
				<p class="text-[11px] text-muted-foreground">{retainedOption.summary}</p>
			{/if}
		</div>

		<div class="p-3 rounded-lg bg-muted/20 border space-y-1">
			<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
				Réversibilité & Rationale
			</span>
			<div class="flex items-center gap-1.5">
				<span class="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold {decision?.reversibility === 'reversible' ? 'bg-emerald-500/15 text-emerald-700' : decision?.reversibility === 'costly' ? 'bg-amber-500/15 text-amber-700' : 'bg-rose-500/15 text-rose-700'}">
					{decision?.reversibility || 'costly'}
				</span>
			</div>
			<p class="text-[11px] text-foreground italic mt-1">
				"{decision?.rationale || 'Aucune motivation renseignée'}"
			</p>
		</div>
	</div>

	<!-- 2. Options écartées & Violations acceptées -->
	{#if rejectedOptions.length > 0}
		<div class="space-y-1.5 text-xs">
			<span class="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
				Options Écartées & Motifs
			</span>
			<div class="space-y-1">
				{#each rejectedOptions as rej}
					{@const opt = options.find((o) => o.id === rej.optionId)}
					<div class="p-2 rounded-lg bg-muted/15 border flex items-start gap-1.5 text-[11px]">
						<ChevronRight class="h-3 w-3 text-muted-foreground shrink-0 mt-0.5" />
						<div>
							<strong class="text-foreground">{opt?.title || rej.optionId} :</strong>
							<span class="text-muted-foreground ml-1">{rej.reason}</span>
						</div>
					</div>
				{/each}
			</div>
		</div>
	{/if}

	<!-- 3. FAITS MACHINE-LISIBLES (K18) : Cases pré-cochées et modifiables avec extrait source -->
	<div class="space-y-2 pt-1 border-t">
		<div class="flex items-center justify-between text-xs">
			<div class="flex items-center gap-1.5 font-bold text-foreground">
				<Bot class="h-4 w-4 text-indigo-500" />
				<span>Faits d'architecture extraits</span>
				<span class="px-1.5 py-0.2 rounded text-[10px] font-mono bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25">
					Extrait par IA
				</span>
			</div>
			{#if isExtractingFacts}
				<span class="text-[10px] text-muted-foreground animate-pulse">Extraction en cours...</span>
			{/if}
		</div>

		<p class="text-[11px] text-muted-foreground">
			L'agent Synthesizer a extrait ces faits machine-lisibles contraints au vocabulaire de la base.
			<strong>Affirmer la décision, c'est affirmer ces faits.</strong>
		</p>

		{#if facts.length === 0}
			<div class="p-3 rounded-lg border border-dashed text-center text-xs text-muted-foreground">
				Aucun fait technique spécifique extrait ou reconnu pour ce sujet.
			</div>
		{:else}
			<div class="space-y-2">
				{#each facts as fact, idx}
					<div
						class="p-2.5 rounded-lg border transition-colors flex items-start gap-2.5 {fact.selected
							? 'bg-card border-primary/30 ring-1 ring-primary/20'
							: 'bg-muted/10 border-border opacity-60'}"
					>
						<input
							type="checkbox"
							bind:checked={fact.selected}
							class="mt-1 h-3.5 w-3.5 text-primary rounded cursor-pointer"
							id={`fact-${idx}`}
						/>

						<div class="flex-1 space-y-1 text-xs">
							<div class="flex items-center justify-between gap-2 flex-wrap">
								<label for={`fact-${idx}`} class="font-mono font-bold text-foreground text-[11px] cursor-pointer">
									{fact.key}
								</label>
								<span class="text-[10px] text-muted-foreground italic">
									Source : « {fact.source_excerpt || fact.value} »
								</span>
								{#if fact.fallback}
									<span class="text-[10px] font-semibold text-amber-700 dark:text-amber-300" title="Le modèle n'a pas répondu : fait déduit par mots-clés, non coché par défaut.">
										Déduit sans le modèle, à vérifier
									</span>
								{/if}
							</div>

							<!-- Valeur modifiable -->
							<input
								type="text"
								bind:value={fact.value}
								disabled={!fact.selected || Boolean(decision?.validatedBy)}
								class="w-full text-xs px-2 py-1 rounded border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50"
							/>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	</div>

	<!-- 4. RÈGLE K16 & BOUTON D'AFFIRMATION -->
	<div class="pt-2 border-t space-y-2">
		{#if decision?.validatedBy}
			<div class="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center justify-between">
				<div class="flex items-center gap-2">
					<ShieldCheck class="h-4 w-4 text-emerald-600 shrink-0" />
					<span>Décision formellement affirmée par <strong>{decision.validatedBy}</strong></span>
				</div>
				<span class="inline-flex items-center rounded px-2 py-0.5 font-mono text-[10px] font-bold bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 border border-emerald-500/30">L3 · Décidé</span>
			</div>
		{:else if isAuthor}
			<!-- L'auteur voit le refus et qui peut débloquer -->
			<div class="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
				<ShieldAlert class="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
				<div>
					<strong>Double regard requis : auto-validation interdite.</strong>
					<p class="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
						{explainActionRefusal('affirm', sessionUser.role, { isAuthor: true })}
					</p>
				</div>
			</div>
		{:else if canAffirm}
			<!-- Le décideur distinct voit le bouton actif -->
			<div class="flex items-center justify-between gap-3 flex-wrap">
				<div class="flex items-center gap-1.5 text-[11px] text-muted-foreground">
					<UserCheck class="h-3.5 w-3.5 text-primary" />
					<span>
						En tant que <strong>{getRoleLabel(sessionUser.role)}</strong> distinct de l'auteur, vous êtes habilité à affirmer.
					</span>
				</div>

				<button
					type="button"
					onclick={handleAssertDecision}
					disabled={isSubmittingAssert}
					class="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer disabled:opacity-50"
					data-testid="assert-decision-btn"
				>
					<Gavel class="h-3.5 w-3.5" />
					<span>{isSubmittingAssert ? 'Affirmation...' : 'Affirmer la décision et ses faits'}</span>
				</button>
			</div>
		{:else}
			<div class="p-2.5 rounded-lg bg-muted text-xs text-muted-foreground flex items-center gap-2">
				<Info class="h-3.5 w-3.5 shrink-0" />
				<span>{explainActionRefusal('affirm', sessionUser.role)}</span>
			</div>
		{/if}

		{#if assertError}
			<div class="p-2.5 rounded-lg bg-destructive/10 border border-destructive/30 text-destructive text-xs">
				⚠️ {assertError}
			</div>
		{/if}

		{#if assertSuccess}
			<div class="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
				✅ {assertSuccess}
			</div>
		{/if}
	</div>
</div>
{/if}
