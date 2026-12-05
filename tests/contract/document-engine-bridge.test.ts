import { describe, it, expect } from 'vitest';
import {
	buildDocumentEnginePayload,
	DocumentEngineUnavailableError,
	getDocumentEngineUrl,
	getDocumentStudioUrl,
	parseMermaidToGraphElements,
	parseMermaidSequenceToElements
} from '$lib/server/projects/documentEngineBridge';
import type { ProjectHldDossier } from '$lib/server/projects/hldFragmentDb';
import type { HldFragment } from '$lib/domain/hldFragment';

describe('Passerelle Document Engine (Bridge)', () => {
	const mockFragment: HldFragment = {
		subjectId: 'sub-s6a',
		title: '§14.5 Médiation & Sécurisation Roaming S6a',
		status: 'decided',
		statusLabel: 'Tranché',
		control: [{ label: 'Décideur', value: 'lead_architect' }],
		synthesis: {
			headline: 'Interconnexion sécurisée par passerelle SecGW IPsec ESP et filtrage DEA',
			details: ['Chiffrement obligatoire', 'Aucun flux direct MME -> HSS autorisé']
		},
		context: {
			problem: 'Comment garantir l étanchéité du cœur 5G/4G face aux opérateurs partenaires en roaming ?',
			dependsOn: ['Choix du site']
		},
		requirements: {
			items: [
				{
					id: 'req-1',
					clauseRef: 'REQ-Lot1-35',
					title: 'Terminaison IPsec SecGW',
					criticality: 'bloquant'
				}
			],
			unresolvedRefs: [],
			dossierPresent: true
		},
		drivers: [{ name: 'Sécurité Régalienne', kind: 'security', weight: 5 }],
		options: [
			{
				id: 'opt-ipsec',
				title: 'SecGW + DEA Dédié',
				summary: 'Chiffrement AES-256-GCM et filtrage AVP Diameter',
				status: 'retained',
				proposedByModel: false,
				scores: [{ criterion: 'Sécurité', score: 2, justification: 'Conforme PSSI' }],
				weightedScore: 2
			}
		],
		decision: {
			retained: 'SecGW + DEA Dédié',
			rationale: 'Seule solution opposable face à l ANSSI',
			yStatement: 'Pour le roaming S6a, nous avons retenu « SecGW + DEA Dédié » afin de garantir l étanchéité.',
			reversibility: 'reversible'
		},
		consequences: {
			acceptedRisks: ['Surcoût licences SecGW'],
			acceptedViolations: [],
			coverageWarnings: []
		},
		openPoints: [],
		provenance: {
			modelProposedOptions: 0,
			humanOptions: 1,
			modelEvaluations: 0,
			humanEvaluations: 1
		},
		targetArchitectureMermaid: 'flowchart TD\n  MME --> SecGW --> DEA --> HSS',
		deploymentSequenceMermaid: [
			'sequenceDiagram',
			'    autonumber',
			'    actor MME as MME Tiers (Lot 3)',
			'    participant SecGW as SecGW-Lot1 (Security Gateway)',
			'    participant DEA as DEA-Lot1 (Diameter Edge Agent)',
			'    participant HSS as HSS-Lot1 (Home Subscriber Server)',
			'',
			'    Note over MME,SecGW: Phase 1 : Négociation IKEv2 et Établissement du Tunnel IPsec ESP',
			'    MME->>SecGW: IKE_SA_INIT / IKE_AUTH (Certificats X.509 mutuels)',
			'    SecGW-->>MME: SA IPsec établie (Chiffrement AES-GCM-256 actif)',
			'',
			'    Note over SecGW,DEA: Phase 2 : Médiation & Inspection Applicative Diameter',
			'    SecGW->>DEA: Requête S6a décapsulée',
			'    DEA->>HSS: Requête S6a vérifiée transmise au HSS-Lot1'
		].join('\n'),
		generatedAt: '2026-11-10T12:00:00.000Z'
	};

	const mockDossier: ProjectHldDossier = {
		projectId: 'proj-roaming-demo',
		projectTitle: 'Programme Souverain Télécom',
		markdown: '# HLD\nContenu',
		fragments: [mockFragment],
		generatedAt: '2026-11-10T12:00:00.000Z'
	};

	it('génère un payload valide et strictement conforme au schéma Document Engine', () => {
		const payload = buildDocumentEnginePayload(mockDossier);

		// 1. Contexte de génération
		expect(payload.generationContext).toMatchObject({
			author: 'Archinex Lead Architect',
			date: '2026-11-10',
			project: {
				name: 'Programme Souverain Télécom',
				version: '1.0.0'
			}
		});

		// 2. Blueprint
		expect(payload.blueprint.version).toBe('1.0');
		expect(payload.blueprint.documentType).toBe('hld');
		expect(payload.blueprint.sections.length).toBe(2);

		// Section 0 : Cadrage
		const sec0 = payload.blueprint.sections[0];
		expect(sec0.id).toBe('cadrage-dossier-hld');
		expect(sec0.blocks[1]).toMatchObject({
			type: 'authored-table',
			caption: 'Synthèse des métadonnées du dossier',
			headers: ['Propriété', 'Valeur']
		});

		// Section 1 : Sujet S6a
		const sec1 = payload.blueprint.sections[1];
		expect(sec1.title).toBe(mockFragment.title);
		expect(sec1.blocks.some((b) => b.type === 'callout' && b.variant === 'decision')).toBe(true);
		expect(sec1.blocks.some((b) => b.type === 'authored-table' && b.caption?.toString().includes('Exigences'))).toBe(true);
		// Vérification de la suppression des « grosses boîtes » elkjs (`type: 'figure'`) au profit des vues éditoriales `authored-figure`
		expect(sec1.blocks.some((b) => b.type === 'figure')).toBe(false);
		expect(sec1.blocks.some((b) => b.type === 'authored-figure')).toBe(true);
		expect(sec1.blocks.some((b) => b.type === 'authored-table' && b.caption?.toString().includes('Flux & Interactions'))).toBe(true);
		// Par défaut, pas de bloc de code Mermaid textuel superflu pour éviter la pollution du document Word
		expect(sec1.blocks.some((b) => b.type === 'code' && b.language === 'mermaid')).toBe(false);

		// Vérification des blocs de la Chaîne de Déploiement Sécurisée & Homologation
		const seqHeading = sec1.blocks.find((b) => b.type === 'heading' && b.text === 'Chaîne de Déploiement Sécurisée & Homologation');
		expect(seqHeading).toBeDefined();

		const seqTable = sec1.blocks.find(
			(b) => b.type === 'authored-table' && b.caption?.toString().includes('Jalons & Interactions de Déploiement / Homologation')
		);
		expect(seqTable).toBeDefined();
		expect((seqTable as any).headers).toEqual(['Étape', 'Phase / Contexte', 'Émetteur', 'Destinataire', 'Opération / Contrôle']);
		expect((seqTable as any).rows.length).toBe(4);

		// 3. ProjectedGraph (Extraction sémantique des composants, flux et scénarios)
		expect(payload.projectedGraph.items.length).toBe(4);
		expect(payload.projectedGraph.items.map((i) => i.id)).toEqual([
			'sub-s6a-mme',
			'sub-s6a-secgw',
			'sub-s6a-dea',
			'sub-s6a-hss'
		]);
		// 3 flux du flowchart + 4 interactions de la séquence
		expect(payload.projectedGraph.relations.length).toBe(7);
		expect(payload.projectedGraph.views).toEqual([
			{
				id: 'view-sub-s6a',
				name: mockFragment.title,
				itemIds: ['sub-s6a-mme', 'sub-s6a-secgw', 'sub-s6a-dea', 'sub-s6a-hss']
			}
		]);

		// Vérification des scénarios (ProjectedScenario)
		expect(payload.projectedGraph.scenarios).toBeDefined();
		expect(payload.projectedGraph.scenarios).toHaveLength(1);
		expect(payload.projectedGraph.scenarios![0]).toMatchObject({
			id: 'scenario-sub-s6a',
			name: 'Chaîne de Déploiement Sécurisée & Homologation'
		});
		expect(payload.projectedGraph.scenarios![0].steps).toHaveLength(4);
	});

	it('inclut les blocs de code Mermaid lorsque includeMermaidCode est explicitement activé', () => {
		const payload = buildDocumentEnginePayload(mockDossier, { includeMermaidCode: true });
		const sec1 = payload.blueprint.sections[1];
		const codeBlocks = sec1.blocks.filter((b) => b.type === 'code' && b.language === 'mermaid');
		expect(codeBlocks.length).toBe(2); // Topologie C4 + Chaîne de déploiement
	});

	it('extrait fidèlement les composants et flux depuis un diagramme Mermaid complexe', () => {
		const mmd = `flowchart TD
			subgraph SYSTEM["Système : Cœur Roaming"]
				MME["MME (Opérateur Visité)"]
				SecGW["SecGW IPsec ESP"]
				DEA["DEA (Diameter Edge Agent)"]
				HSS["HSS Base Profils"]
			end
			MME -->|Flux Roaming S6a| SecGW
			SecGW -->|Trafic Déchiffré| DEA
			DEA -->|Requête Filtrée| HSS`;

		const { items, relations } = parseMermaidToGraphElements(mmd, 'demo');
		expect(items).toHaveLength(4);
		expect(items[0]).toMatchObject({ id: 'demo-mme', kind: 'Person' });
		expect(items[1]).toMatchObject({ id: 'demo-secgw', kind: 'Service' });
		expect(items[2]).toMatchObject({ id: 'demo-dea', kind: 'Service' });
		expect(items[3]).toMatchObject({ id: 'demo-hss', kind: 'Database' });

		expect(relations).toHaveLength(3);
		expect(relations[0]).toMatchObject({
			sourceId: 'demo-mme',
			targetId: 'demo-secgw',
			kind: 'Flux Roaming S6a'
		});
		expect(relations[1]).toMatchObject({
			sourceId: 'demo-secgw',
			targetId: 'demo-dea',
			kind: 'Trafic Déchiffré'
		});
	});

	it('gère les schémas multi-zones avec sous-titres HTML, flèches épaisses et interdictions', () => {
		const userMmd = `flowchart TB
			classDef boundary fill:#f8f9fa
			subgraph LOT3["Réseau Tiers (Lot 3)"]
				MME_Lot3["📡 MME Tiers<br/><small>Initie les requêtes S6a</small>"]:::ext
			end
			subgraph DMZ_LOT1["DMZ Frontière (Lot 1)"]
				SecGW_Lot1["🛡️ SecGW-Lot1<br/><small>Terminaison IPsec ESP</small>"]:::core
				DEA_Lot1["🔍 DEA-Lot1<br/><small>Médiation S6a</small>"]:::agent
			end
			subgraph CORE_LOT1["Cœur Sécurisé (Lot 1)"]
				HSS_Lot1["🔐 HSS-Lot1<br/><small>Bases abonnés AKA</small>"]:::core
			end
			MME_Lot3 ==>|"1. Tunnel IPsec ESP chiffré"| SecGW_Lot1
			SecGW_Lot1 -->|"2. Flux Diameter décapsulé"| DEA_Lot1
			DEA_Lot1 -->|"3. Requête médiée"| HSS_Lot1
			MME_Lot3 -.-x|"⛔ INTERDIT : Flux direct"| HSS_Lot1`;

		const { items, relations } = parseMermaidToGraphElements(userMmd, 'sec-8');
		expect(items).toHaveLength(4);
		expect(items[0]).toMatchObject({
			id: 'sec-8-mme_lot3',
			attributes: {
				name: '📡 MME Tiers',
				description: 'Initie les requêtes S6a'
			}
		});
		expect(items[1]).toMatchObject({
			id: 'sec-8-secgw_lot1',
			attributes: {
				name: '🛡️ SecGW-Lot1',
				description: 'Terminaison IPsec ESP'
			}
		});
		// 4 flux dont 1 avec ==>, 2 avec --> et 1 avec -.-x
		expect(relations).toHaveLength(4);
		expect(relations[0].kind).toBe('1. Tunnel IPsec ESP chiffré');
		expect(relations[3].kind).toBe('⛔ INTERDIT : Flux direct');
		expect(relations[3]).toMatchObject({
			sourceId: 'sec-8-mme_lot3',
			targetId: 'sec-8-hss_lot1'
		});
	});

	it('extrait les participants, phases, flux et étapes ordonnées depuis un diagramme de séquence Mermaid', () => {
		const seqMmd = [
			'sequenceDiagram',
			'    autonumber',
			'    actor Dev as Titulaire (Système)',
			'    actor Valideur as Responsable RSSI',
			'    participant Srv as Serveur WAPT',
			'    participant Host as Hôte Cible',
			'',
			'    Note over Dev,Host: Phase 1 : Construction et Signature Cryptographique',
			'    Dev->>Dev: Construction du paquet applicatif',
			'    Dev->>Valideur: Dépôt du paquet signé',
			'',
			'    Note over Valideur,Srv: Phase 2 : Porte d Homologation',
			'    Valideur->>Srv: Approbation formelle et publication',
			'',
			'    Note over Srv,Host: Phase 3 : Déploiement Sécurisé',
			'    Srv->>Host: Distribution du paquet validé'
		].join('\n');

		const { items, relations, scenario, tableRows } = parseMermaidSequenceToElements(seqMmd, 'sec-test');

		expect(items).toHaveLength(4);
		expect(items[0]).toMatchObject({ id: 'sec-test-dev', kind: 'Person' });
		expect(items[1]).toMatchObject({ id: 'sec-test-valideur', kind: 'Person' });
		expect(items[2]).toMatchObject({ id: 'sec-test-srv' });
		expect(items[3]).toMatchObject({ id: 'sec-test-host' });

		expect(relations).toHaveLength(4);
		expect(scenario.steps).toHaveLength(4);
		expect(scenario.id).toBe('scenario-sec-test');

		expect(tableRows).toHaveLength(4);
		expect(tableRows[0]).toEqual([
			'1',
			'Phase 1 : Construction et Signature Cryptographique',
			'Titulaire (Système)',
			'Titulaire (Système)',
			'Construction du paquet applicatif'
		]);
		expect(tableRows[1]).toEqual([
			'2',
			'Phase 1 : Construction et Signature Cryptographique',
			'Titulaire (Système)',
			'Responsable RSSI',
			'Dépôt du paquet signé'
		]);
		expect(tableRows[2]).toEqual([
			'3',
			'Phase 2 : Porte d Homologation',
			'Responsable RSSI',
			'Serveur WAPT',
			'Approbation formelle et publication'
		]);
	});

	it('formate correctement les erreurs de disponibilité de Document Engine', () => {
		const err = new DocumentEngineUnavailableError('http://localhost:3001');
		expect(err.name).toBe('DocumentEngineUnavailableError');
		expect(err.message).toContain('http://localhost:3001');
		expect(err.message).toContain('npm run server');
	});

	it('résout les URLs par défaut de Document Engine et Document Studio', () => {
		expect(getDocumentEngineUrl()).toContain('3001');
		expect(getDocumentStudioUrl()).toContain('5174');
	});

	it('normalise les URLs en supprimant les slashs de fin accidentels', () => {
		const prevEngine = process.env.DOCUMENT_ENGINE_URL;
		const prevStudio = process.env.DOCUMENT_STUDIO_URL;
		try {
			process.env.DOCUMENT_ENGINE_URL = 'http://localhost:3001///';
			process.env.DOCUMENT_STUDIO_URL = 'http://localhost:5174/';
			expect(getDocumentEngineUrl()).toBe('http://localhost:3001');
			expect(getDocumentStudioUrl()).toBe('http://localhost:5174');
		} finally {
			if (prevEngine !== undefined) process.env.DOCUMENT_ENGINE_URL = prevEngine;
			else delete process.env.DOCUMENT_ENGINE_URL;
			if (prevStudio !== undefined) process.env.DOCUMENT_STUDIO_URL = prevStudio;
			else delete process.env.DOCUMENT_STUDIO_URL;
		}
	});

	it('compile un livrable réel (.docx et .md) face à Document Engine lorsque le service est démarré', async () => {
		const { compileDossierWithDocumentEngine, checkDocumentEngineHealth } = await import('$lib/server/projects/documentEngineBridge');
		const health = await checkDocumentEngineHealth(1000);
		if (!health.available) {
			console.log('[test skipped] Document Engine non actif sur le port 3001');
			return;
		}

		// 1. Markdown
		const mdResult = await compileDossierWithDocumentEngine(mockDossier, 'markdown');
		expect(mdResult.contentType).toMatch(/text\/(markdown|plain)/);
		const mdText = Buffer.from(mdResult.buffer).toString('utf-8');
		expect(mdText).toContain('# HLD');
		expect(mdText).toContain('Programme Souverain Télécom');

		// 2. DOCX
		const docxResult = await compileDossierWithDocumentEngine(mockDossier, 'docx');
		expect(docxResult.contentType).toContain('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
		expect(docxResult.buffer.byteLength).toBeGreaterThan(1000);
		expect(docxResult.filename).toContain('.docx');
	});

	it('tolère les en-têtes > 16 Ko via node:http sans UND_ERR_HEADERS_OVERFLOW', async () => {
		const http = await import('node:http');
		const { compileDossierWithDocumentEngine } = await import('$lib/server/projects/documentEngineBridge');

		const hugeWarnings = encodeURIComponent(
			JSON.stringify(
				Array.from({ length: 120 }, (_, i) => ({
					code: 'DIAGRAM_SPLIT_INTO_SUBVIEWS',
					sectionId: `sec-${i}`,
					message: `Figure ${i} découpée en sous-vues avec détails étendus pour test de débordement`
				}))
			)
		);
		expect(hugeWarnings.length).toBeGreaterThan(16 * 1024);

		const server = http.createServer((_req, res) => {
			res.writeHead(200, {
				'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
				'X-Render-Warnings': hugeWarnings
			});
			res.end(Buffer.from('PK-MOCK-DOCX'));
		});

		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const address = server.address();
		if (!address || typeof address === 'string') throw new Error('Port serveur introuvable');

		const prevEngine = process.env.DOCUMENT_ENGINE_URL;
		process.env.DOCUMENT_ENGINE_URL = `http://127.0.0.1:${address.port}`;

		try {
			const res = await compileDossierWithDocumentEngine(mockDossier, 'docx');
			expect(Buffer.from(res.buffer).toString('utf-8')).toBe('PK-MOCK-DOCX');
			expect(res.contentType).toContain('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
		} finally {
			if (prevEngine !== undefined) process.env.DOCUMENT_ENGINE_URL = prevEngine;
			else delete process.env.DOCUMENT_ENGINE_URL;
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	});

	it('signale un potentiel conflit de port en cas de réponse 404 et respecte DOCUMENT_ENGINE_TIMEOUT_MS', async () => {
		const http = await import('node:http');
		const {
			compileDossierWithDocumentEngine,
			getDocumentEngineCompileTimeoutMs
		} = await import('$lib/server/projects/documentEngineBridge');

		const prevTimeout = process.env.DOCUMENT_ENGINE_TIMEOUT_MS;
		try {
			delete process.env.DOCUMENT_ENGINE_TIMEOUT_MS;
			expect(getDocumentEngineCompileTimeoutMs()).toBe(15 * 60 * 1000);
			process.env.DOCUMENT_ENGINE_TIMEOUT_MS = '42000';
			expect(getDocumentEngineCompileTimeoutMs()).toBe(42000);
		} finally {
			if (prevTimeout !== undefined) process.env.DOCUMENT_ENGINE_TIMEOUT_MS = prevTimeout;
			else delete process.env.DOCUMENT_ENGINE_TIMEOUT_MS;
		}

		const server = http.createServer((_req, res) => {
			res.writeHead(404, { 'Content-Type': 'text/plain' });
			res.end('Not Found');
		});

		await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
		const address = server.address();
		if (!address || typeof address === 'string') throw new Error('Port serveur introuvable');

		const prevEngine = process.env.DOCUMENT_ENGINE_URL;
		process.env.DOCUMENT_ENGINE_URL = `http://127.0.0.1:${address.port}`;

		try {
			await expect(compileDossierWithDocumentEngine(mockDossier, 'docx')).rejects.toThrow(/DOCUMENT_ENGINE_URL/);
		} finally {
			if (prevEngine !== undefined) process.env.DOCUMENT_ENGINE_URL = prevEngine;
			else delete process.env.DOCUMENT_ENGINE_URL;
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	});

	it('sélectionne le format PDF par défaut tout en exposant le choix PDF / DOCX / Markdown', async () => {
		const { readFileSync } = await import('node:fs');
		const { resolve } = await import('node:path');

		const viewSource = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/HldFragmentView.svelte'),
			'utf-8'
		);
		expect(viewSource).toContain("selectedDocEngineFormat = $state<'pdf' | 'docx' | 'markdown'>('pdf')");
		expect(viewSource).toContain('data-testid="hld-export-format-select"');
		expect(viewSource).toContain('<option value="pdf">');
		expect(viewSource).toContain('<option value="docx">');
		expect(viewSource).toContain('<option value="markdown">');

		const routeSource = readFileSync(
			resolve(process.cwd(), 'src/routes/api/projects/[projectId]/hld-document-engine/+server.ts'),
			'utf-8'
		);
		expect(routeSource).toContain("event.url.searchParams.get('format') || 'pdf'");
	});

	it('intègre les SVG éditoriaux non vides en authoredFigures et omet les vues vides', () => {
		const multiCriteriaFrag: HldFragment = {
			...mockFragment,
			options: [
				{
					id: 'opt-ipsec',
					title: 'SecGW + DEA Dédié',
					summary: 'Chiffrement AES-256-GCM',
					status: 'retained',
					proposedByModel: false,
					scores: [
						{ criterion: 'Sécurité', score: 5, justification: 'Conforme PSSI' },
						{ criterion: 'Résilience', score: 4, justification: 'Actif/Actif' },
						{ criterion: 'Coût', score: 3, justification: 'Maîtrisé' }
					],
					weightedScore: 12
				}
			]
		};
		const payload = buildDocumentEnginePayload({
			...mockDossier,
			fragments: [multiCriteriaFrag]
		});

		expect(payload.authoredFigures).toBeDefined();
		const figIds = Object.keys(payload.authoredFigures ?? {});
		expect(figIds.some((id) => id.startsWith('fig-arch-'))).toBe(true);
		expect(figIds.some((id) => id.startsWith('fig-heatmap-'))).toBe(true);
		expect(figIds.some((id) => id.startsWith('fig-radar-'))).toBe(true);
		expect(figIds.some((id) => id.startsWith('fig-trace-'))).toBe(true);
		expect(figIds.some((id) => id.startsWith('fig-seq-'))).toBe(true);

		for (const figId of figIds) {
			expect(figId).toMatch(/^[a-z][a-z0-9-]{2,63}$/);
			const fig = payload.authoredFigures![figId];
			expect(fig.engine).toBe('mermaid');
			expect(fig.renderProfile.fontProfile).toBe('inter-fontsource-5.3.0');
			expect(fig.svgChecksum).toMatch(/^sha256:[a-f0-9]{64}$/);
			expect(fig.svg).toContain('<svg ');
			expect(fig.svg).toContain('font-family="Inter"');
		}

		const fragSection = payload.blueprint.sections.find((s) => s.title === mockFragment.title);
		expect((fragSection?.blocks ?? []).some((b) => b.type === 'figure')).toBe(false);
		const authoredBlocks = (fragSection?.blocks ?? []).filter((b) => b.type === 'authored-figure');
		expect(authoredBlocks.length).toBe(5);
		for (const b of authoredBlocks) {
			expect(Object.keys(b).sort()).toEqual(['figureId', 'type']);
		}

		// Cas vide : sans exigences, sans options, sans topologie, sans séquence -> aucune authoredFigure émise
		const emptyPayload = buildDocumentEnginePayload({
			...mockDossier,
			fragments: [
				{
					...mockFragment,
					options: [],
					requirements: { items: [], unresolvedRefs: [], dossierPresent: true },
					targetArchitectureMermaid: undefined,
					deploymentSequenceMermaid: undefined
				}
			]
		});
		expect(emptyPayload.authoredFigures).toBeUndefined();
	});
});
