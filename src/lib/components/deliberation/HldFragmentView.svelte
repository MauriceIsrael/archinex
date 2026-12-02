<script lang="ts">
	import { deliberationStore } from '$lib/stores/deliberationStore.svelte';
	import type { HldFragment } from '$lib/domain/hldFragment';
	import { FileText, Download, Copy, Check, RefreshCw, AlertTriangle, Bot, Layers, Sparkles, ExternalLink } from 'lucide-svelte';
	import MermaidViewer from './MermaidViewer.svelte';
	import DocumentEngineStatusBadge from '$lib/components/DocumentEngineStatusBadge.svelte';
	import { toast } from '$lib/toast/index.svelte';

	const activeSubject = $derived(deliberationStore.activeSubject);
	const projectId = $derived(deliberationStore.activeEngagement?.id);

	let fragment = $state<HldFragment | null>(null);
	let markdown = $state('');
	let isLoading = $state(false);
	let loadError = $state('');
	let copied = $state(false);
	let isRepairing = $state(false);
	let isCompilingDocEngine = $state(false);
	let selectedDocEngineFormat = $state<'pdf' | 'docx' | 'markdown'>('pdf');
	let studioUrl = $state('http://localhost:5174');

	const isDocEngineConnected = $derived(deliberationStore.docEngineStatus === 'connected');
	const docEngineUrl = $derived(deliberationStore.docEngineUrl);

	function openPhase2Requirements() {
		deliberationStore.setPosture('deliberation');
		deliberationStore.setDeliberationViewMode('conversation');
	}

	async function load(pId: string, sId: string) {
		isLoading = true;
		loadError = '';
		try {
			const res = await fetch(`/api/projects/${encodeURIComponent(pId)}/subjects/${encodeURIComponent(sId)}/hld-fragment`);
			const data = await res.json();
			if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
			fragment = data.fragment;
			markdown = data.markdown;
		} catch (err) {
			fragment = null;
			markdown = '';
			loadError = err instanceof Error ? err.message : String(err);
		} finally {
			isLoading = false;
		}
	}

	$effect(() => {
		if (projectId && activeSubject?.id) void load(projectId, activeSubject.id);
	});

	async function repairRequirements() {
		if (!projectId || !activeSubject) return;
		isRepairing = true;
		try {
			const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/requirements/from-run`, { method: 'POST' });
			const data = await res.json();
			if (!res.ok) throw new Error(data.reason || data.error || `HTTP ${res.status}`);
			const total = (data.saved ?? []).reduce((acc: number, s: { clauses: number }) => acc + s.clauses, 0);
			deliberationStore.logNotification(`Dossier d'exigences enregistré : ${total} clauses, depuis l'analyse du RFP.`, 'success');
			await load(projectId, activeSubject.id);
		} catch (err) {
			deliberationStore.logNotification(`Dossier d'exigences non enregistré : ${err instanceof Error ? err.message : err}`, 'warning');
		} finally {
			isRepairing = false;
		}
	}

	function download() {
		if (!fragment) return;
		const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }));
		const a = document.createElement('a');
		a.href = url;
		a.download = `hld-${fragment.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase()}.md`;
		a.click();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	async function copy() {
		await navigator.clipboard.writeText(markdown);
		copied = true;
		setTimeout(() => (copied = false), 1500);
	}

	async function downloadFullDossier() {
		if (!projectId) return;
		try {
			const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hld-dossier`);
			if (!res.ok) throw new Error('Erreur lors du chargement du dossier');
			const data = await res.json();
			const url = URL.createObjectURL(new Blob([data.dossier.markdown], { type: 'text/markdown;charset=utf-8' }));
			const a = document.createElement('a');
			a.href = url;
			a.download = `dossier-hld-${projectId}.md`;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
			deliberationStore.logNotification('Dossier de conception HLD complet exporté.', 'success');
		} catch (err: any) {
			deliberationStore.logNotification(`Erreur export dossier HLD : ${err?.message || err}`, 'warning');
		}
	}

	async function compileWithDocumentEngine(format: 'docx' | 'markdown' | 'pdf' = selectedDocEngineFormat) {
		if (!projectId) return;
		if (!isDocEngineConnected) {
			toast(
				`Document Engine indisponible (${docEngineUrl}) : lancez 'npm run server' dans document-engine pour activer la génération HLD.`,
				{ variant: 'warning' }
			);
			deliberationStore.logNotification(
				`Document Engine indisponible (${docEngineUrl}) : lancez 'npm run server' dans document-engine.`,
				'warning'
			);
			return;
		}

		isCompilingDocEngine = true;
		try {
			const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/hld-document-engine?format=${format}`);
			if (!res.ok) {
				const errData = await res.json().catch(() => ({}));
				if (res.status === 503) {
					deliberationStore.docEngineStatus = 'offline';
					toast(
						`Document Engine indisponible (${docEngineUrl}) : lancez 'npm run server' dans document-engine.`,
						{ variant: 'warning' }
					);
					deliberationStore.logNotification(
						`Document Engine indisponible (${docEngineUrl}) : lancez 'npm run server' dans document-engine.`,
						'warning'
					);
					return;
				}
				throw new Error(errData.error || `Erreur HTTP ${res.status}`);
			}
			const blob = await res.blob();
			const url = URL.createObjectURL(blob);
			const a = document.createElement('a');
			a.href = url;
			const disposition = res.headers.get('content-disposition');
			let filename = `hld-${projectId}.${format === 'markdown' ? 'md' : format}`;
			if (disposition && disposition.includes('filename=')) {
				const match = disposition.match(/filename="?([^";]+)"?/);
				if (match && match[1]) filename = match[1];
			}
			a.download = filename;
			a.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
			toast(`Dossier HLD (${format.toUpperCase()}) généré avec succès par Document Engine.`, { variant: 'success' });
			deliberationStore.logNotification(`Dossier HLD (${format.toUpperCase()}) généré avec succès par Document Engine.`, 'success');
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : String(err);
			toast(`Erreur Document Engine : ${message}`, { variant: 'error' });
			deliberationStore.logNotification(`Erreur Document Engine : ${message}`, 'warning');
		} finally {
			isCompilingDocEngine = false;
		}
	}

	function openDocumentStudio() {
		window.open(studioUrl, '_blank', 'noopener,noreferrer');
	}

	$effect(() => {
		if (projectId) {
			deliberationStore.checkDocEngine({ silent: true, projectId }).then(() => {
				studioUrl = deliberationStore.docStudioUrl;
			}).catch(() => {});
		}
	});

	const scoreClass = (s: number) =>
		s > 0 ? 'text-emerald-700 dark:text-emerald-300' : s < 0 ? 'text-destructive' : 'text-muted-foreground';
	const statusClass = {
		decided: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
		awaiting_review: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/40',
		undecided: 'bg-muted text-muted-foreground border-border'
	};
</script>

<section class="rounded-2xl border bg-card p-4 sm:p-5 shadow-sm space-y-4 text-xs" data-testid="hld-fragment">
	<div class="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
		<div class="flex items-start gap-2.5">
			<div class="p-2 rounded-lg bg-primary/10 text-primary"><FileText class="h-5 w-5" /></div>
			<div>
				<h2 class="text-sm font-bold text-foreground">Fragment du dossier de conception (HLD)</h2>
				<p class="text-muted-foreground">
					Construit à partir de la délibération enregistrée, sans rédaction par le modèle. Structure : modèle ADR d'ArcKit.
				</p>
			</div>
		</div>
		<div class="flex items-center gap-1.5 shrink-0 flex-wrap">
			<button type="button" onclick={() => projectId && activeSubject && load(projectId, activeSubject.id)} class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold hover:bg-muted cursor-pointer" title="Recharger depuis la délibération">
				<RefreshCw class="h-3.5 w-3.5 {isLoading ? 'animate-spin' : ''}" />
			</button>
			<button type="button" onclick={copy} disabled={!fragment} class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold hover:bg-muted disabled:opacity-50 cursor-pointer">
				{#if copied}<Check class="h-3.5 w-3.5" />{:else}<Copy class="h-3.5 w-3.5" />{/if}
				<span>Copier</span>
			</button>
			<button type="button" onclick={download} disabled={!fragment} class="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold hover:bg-muted disabled:opacity-50 cursor-pointer" title="Télécharger le fragment HLD (.md)">
				<Download class="h-3.5 w-3.5" />
				<span>Fragment .md</span>
			</button>
			<button type="button" onclick={downloadFullDossier} class="inline-flex items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 text-primary hover:bg-primary/10 px-2.5 py-1.5 font-semibold cursor-pointer" title="Télécharger le dossier complet HLD rassemblant tous les fragments du projet en Markdown">
				<Download class="h-3.5 w-3.5" />
				<span>Dossier .md</span>
			</button>
			<DocumentEngineStatusBadge {projectId} />
			<div class="inline-flex items-center">
				<select
					bind:value={selectedDocEngineFormat}
					disabled={isCompilingDocEngine || !isDocEngineConnected}
					aria-label="Format d'export Document Engine"
					data-testid="hld-export-format-select"
					class="rounded-l-lg border border-r-0 border-border/70 bg-background px-2 py-1.5 text-xs font-semibold text-foreground focus:outline-none disabled:opacity-50"
				>
					<option value="pdf">PDF (.pdf)</option>
					<option value="docx">Word (.docx)</option>
					<option value="markdown">Markdown (.md)</option>
				</select>
				<button
					type="button"
					onclick={() => compileWithDocumentEngine(selectedDocEngineFormat)}
					disabled={isCompilingDocEngine || !isDocEngineConnected}
					class="inline-flex items-center gap-1.5 rounded-r-lg px-3 py-1.5 font-semibold shadow-sm transition cursor-pointer {isDocEngineConnected
						? 'bg-emerald-600 hover:bg-emerald-700 text-white hover:shadow'
						: 'bg-muted text-muted-foreground border border-border/60 cursor-not-allowed opacity-50'}"
					title={isDocEngineConnected
						? `Compiler le dossier HLD complet en ${selectedDocEngineFormat.toUpperCase()} avec Document Engine`
						: `Document Engine indisponible (${docEngineUrl}) : lancez 'npm run server' dans document-engine pour activer la génération HLD.`}
					data-testid="hld-export-docengine-btn"
				>
					{#if isCompilingDocEngine}
						<RefreshCw class="h-3.5 w-3.5 animate-spin" />
						<span>Génération en cours...</span>
					{:else}
						<Sparkles class="h-3.5 w-3.5 {isDocEngineConnected ? 'text-emerald-200' : 'text-muted-foreground'}" />
						<span>Générer HLD (.{selectedDocEngineFormat === 'markdown' ? 'md' : selectedDocEngineFormat})</span>
					{/if}
				</button>
			</div>
			<button
				type="button"
				onclick={openDocumentStudio}
				class="inline-flex items-center gap-1 rounded-lg border border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300 hover:bg-purple-500/20 px-2.5 py-1.5 font-semibold cursor-pointer"
				title="Ouvrir Document Studio ({studioUrl}) pour inspecter les blocs et le canevas de rédaction"
				data-testid="hld-open-studio-btn"
			>
				<ExternalLink class="h-3.5 w-3.5" />
				<span>Document Studio</span>
			</button>
		</div>
	</div>

	{#if !activeSubject}
		<p class="text-muted-foreground">Sélectionnez un sujet.</p>
	{:else if loadError}
		<p class="text-destructive">Fragment indisponible : {loadError}</p>
	{:else if fragment}
		<div class="flex flex-wrap items-center gap-2">
			<h3 class="text-sm font-bold text-foreground">{fragment.title}</h3>
			<span class="rounded-md border px-1.5 py-0.5 text-[10px] font-bold {statusClass[fragment.status]}">{fragment.statusLabel}</span>
		</div>
		<div class="rounded-lg border border-primary/30 bg-primary/5 p-2 space-y-0.5" data-testid="hld-synthesis">
			<p class="font-bold text-foreground">{fragment.synthesis.headline}</p>
			{#each fragment.synthesis.details as detail}<p class="text-muted-foreground">{detail}</p>{/each}
		</div>
		{#if fragment.status === 'awaiting_review'}
			<p class="rounded-lg bg-amber-500/10 p-2 text-amber-800 dark:text-amber-200">Décision en revue : elle doit être affirmée par un décideur distinct de son auteur avant d'entrer dans le dossier.</p>
		{/if}

		<dl class="grid grid-cols-2 sm:grid-cols-4 gap-2">
			{#each fragment.control as c (c.label)}
				<div class="rounded-lg border p-2"><dt class="text-[10px] uppercase text-muted-foreground font-semibold">{c.label}</dt><dd class="font-semibold text-foreground break-words">{c.value}</dd></div>
			{/each}
		</dl>

		<div class="space-y-1">
			<h4 class="font-bold text-foreground">Contexte et problème</h4>
			<p class="leading-relaxed">{fragment.context.problem}</p>
			{#if fragment.context.nature}<p class="text-muted-foreground">Nature : {fragment.context.nature}</p>{/if}
			{#if fragment.context.dependsOn.length}<p class="text-muted-foreground">À trancher avant : {fragment.context.dependsOn.join(' ; ')}</p>{/if}
		</div>

		<div class="space-y-1.5">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<h4 class="font-bold text-foreground">Traçabilité · Exigences couvertes ({fragment.requirements.items.length})</h4>
				<button
					type="button"
					onclick={openPhase2Requirements}
					data-testid="hld-requirements-phase2-link"
					class="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
				>
					Consulter en Phase 2 (Délibération) →
				</button>
			</div>
			{#if !fragment.requirements.dossierPresent && fragment.requirements.unresolvedRefs.length}
				<div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2">
					<span class="flex items-center gap-1.5"><AlertTriangle class="h-3.5 w-3.5 text-amber-600 shrink-0" />Le dossier d'exigences du RFP n'est pas enregistré pour ce projet : {fragment.requirements.unresolvedRefs.length} référence(s) sans texte.</span>
					<button type="button" onclick={repairRequirements} disabled={isRepairing} class="shrink-0 rounded-lg bg-amber-600 text-white px-2.5 py-1 font-semibold hover:bg-amber-700 disabled:opacity-60 cursor-pointer">
						{isRepairing ? 'Enregistrement…' : "Enregistrer depuis l'analyse du RFP"}
					</button>
				</div>
			{/if}
			{#if fragment.requirements.items.length}
				<details class="rounded-lg border bg-muted/20 p-2" data-testid="hld-requirements-traceability">
					<summary class="cursor-pointer flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-foreground">
						<span>Voir le détail des {fragment.requirements.items.length} exigence(s) :</span>
						{#each fragment.requirements.items as r (r.id)}
							<span class="font-mono text-[10px] px-1.5 py-0.2 rounded bg-background border text-muted-foreground">{r.clauseRef}</span>
						{/each}
					</summary>
					<ul class="mt-2 space-y-1.5">
						{#each fragment.requirements.items as r (r.id)}
							<li class="rounded border bg-background/80 p-2 space-y-1">
								<div class="flex flex-wrap items-center gap-1.5">
									<span class="font-mono font-bold">{r.clauseRef}</span>
									<span>· {r.title}</span>
									<span class="text-[10px] text-muted-foreground">({r.criticality})</span>
								</div>
								{#if r.text}
									<p class="text-[11px] text-muted-foreground whitespace-pre-line leading-relaxed">{r.text}</p>
								{/if}
							</li>
						{/each}
					</ul>
				</details>
			{:else if fragment.requirements.dossierPresent}
				<p class="text-muted-foreground">Aucune exigence rattachée.</p>
			{/if}
		</div>

		<div class="space-y-1.5">
			<h4 class="font-bold text-foreground">Critères de décision</h4>
			{#if fragment.drivers.length}
				<div class="flex flex-wrap gap-1.5">
					{#each fragment.drivers as d}
						<span class="rounded-md border px-2 py-0.5" title={d.description}>{d.name} <span class="text-muted-foreground">· {d.kind} · poids {d.weight}</span></span>
					{/each}
				</div>
			{:else}<p class="text-muted-foreground">Aucun critère posé.</p>{/if}
		</div>

		<div class="space-y-2">
			<h4 class="font-bold text-foreground">Options étudiées</h4>
			{#each fragment.options as o (o.id)}
				<div class="rounded-lg border p-2.5 space-y-1.5 {o.status === 'retained' ? 'border-emerald-500/50 bg-emerald-500/5' : ''}">
					<div class="flex flex-wrap items-center gap-2">
						<span class="font-bold text-foreground">{o.title}</span>
						{#if o.status === 'retained'}<span class="rounded bg-emerald-600 text-white px-1.5 py-0.5 text-[10px] font-bold">Retenue</span>{/if}
						{#if o.status === 'rejected'}<span class="rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold">Écartée</span>{/if}
						{#if o.proposedByModel}<span class="inline-flex items-center gap-1 text-[10px] text-muted-foreground"><Bot class="h-3 w-3" />proposée par le modèle</span>{/if}
						{#if o.weightedScore !== null}<span class="ml-auto font-mono text-[10px] {scoreClass(o.weightedScore)}">score pondéré {o.weightedScore}</span>{/if}
					</div>
					<p class="text-muted-foreground">{o.summary}</p>
					{#if o.scores.length}
						<table class="w-full text-[11px]">
							<tbody>
								{#each o.scores as s}
									<tr class="border-t"><td class="py-1 pr-2 font-semibold">{s.criterion}</td><td class="py-1 pr-2 font-mono {scoreClass(s.score)}">{s.score > 0 ? `+${s.score}` : s.score}</td><td class="py-1 text-muted-foreground">{s.justification}</td></tr>
								{/each}
							</tbody>
						</table>
					{/if}
					{#if o.rejectionReason}<p><span class="font-semibold">Écartée :</span> {o.rejectionReason}</p>{/if}
				</div>
			{/each}
			{#if fragment.singleOptionRationale}<p><span class="font-semibold">Option unique :</span> {fragment.singleOptionRationale}</p>{/if}
		</div>

		<div class="space-y-2">
			<h4 class="font-bold text-foreground">Décision</h4>
			{#if fragment.decision}
				<p class="rounded-lg bg-primary/5 border border-primary/20 p-2 leading-relaxed">{fragment.decision.yStatement}</p>
				<p class="text-muted-foreground">Réversibilité : {fragment.decision.reversibility}</p>
				{#if fragment.targetArchitectureMermaid}
					<div class="space-y-1.5 pt-2 border-t border-border/40">
						<div class="flex items-center justify-between text-xs">
							<span class="font-bold text-foreground flex items-center gap-1.5">
								<Layers class="h-3.5 w-3.5 text-primary" />
								Schéma d'architecture spécifiée (Option retenue)
							</span>
							<span class="text-[10px] text-muted-foreground font-mono">Conforme ArcKit</span>
						</div>
						<MermaidViewer
							code={fragment.targetArchitectureMermaid}
							title="Architecture Spécifiée · ${fragment.title}"
							defaultView="visual"
						/>
					</div>
				{/if}
				{#if fragment.deploymentSequenceMermaid}
					<div class="space-y-1.5 pt-2 border-t border-border/40">
						<div class="flex items-center justify-between text-xs">
							<span class="font-bold text-foreground flex items-center gap-1.5">
								<Layers class="h-3.5 w-3.5 text-emerald-500" />
								Chaîne de Déploiement Sécurisée & Homologation
							</span>
							<span class="text-[10px] text-muted-foreground font-mono">Séquence & Jalons</span>
						</div>
						<MermaidViewer
							code={fragment.deploymentSequenceMermaid}
							title="Chaîne de Déploiement · ${fragment.title}"
							defaultView="visual"
						/>
					</div>
				{/if}
			{:else}<p class="text-muted-foreground">Sujet non tranché.</p>{/if}
		</div>

		{#if fragment.consequences.acceptedViolations.length || fragment.consequences.acceptedRisks.length}
			<div class="space-y-1">
				<h4 class="font-bold text-foreground">Conséquences et risques acceptés</h4>
				<ul class="list-disc pl-5">
					{#each fragment.consequences.acceptedViolations as v}<li>Écart accepté : {v}</li>{/each}
					{#each fragment.consequences.acceptedRisks as r}<li>Risque accepté : {r}</li>{/each}
				</ul>
			</div>
		{/if}

		{#if fragment.consequences.coverageWarnings?.length}
			<div class="space-y-1">
				<h4 class="font-bold text-foreground">Vérification réglementaire</h4>
				{#each fragment.consequences.coverageWarnings as warning}
					<p class="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2">{warning}</p>
				{/each}
			</div>
		{/if}

		{#if fragment.openPoints.length}
			<div class="space-y-1">
				<h4 class="font-bold text-foreground">Points ouverts</h4>
				<ul class="list-disc pl-5">{#each fragment.openPoints as p}<li>{p}</li>{/each}</ul>
			</div>
		{/if}

		<p class="text-[10px] text-muted-foreground border-t pt-2">
			Provenance : {fragment.provenance.modelProposedOptions} option(s) et {fragment.provenance.modelEvaluations} évaluation(s) proposées par le modèle ;
			{fragment.provenance.humanOptions} option(s) et {fragment.provenance.humanEvaluations} évaluation(s) d'origine humaine.
		</p>
	{:else if isLoading}
		<p class="text-muted-foreground">Chargement…</p>
	{/if}
</section>
