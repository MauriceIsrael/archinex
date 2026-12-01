import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createPrismaClient, type PrismaClient } from '../src/lib/server/prismaFactory';
import type { EngagementProfile } from '../src/lib/domain/engagements';
import type { CorpusDocument } from '../src/lib/domain/corpus';

const globalPrisma = createPrismaClient();

function readJsonFile<T>(path: string): T | null {
	if (!existsSync(path)) return null;
	try {
		return JSON.parse(readFileSync(path, 'utf-8')) as T;
	} catch (e) {
		console.warn(`[seed] Impossible de lire ${path}:`, e);
		return null;
	}
}

export async function seedProject(targetArg: string, client?: PrismaClient) {
	const prisma = client || globalPrisma;
	const projectDir = resolve(process.cwd(), targetArg);
	if (!existsSync(projectDir)) {
		throw new Error(`[seed] Dossier introuvable : ${projectDir}`);
	}

	const projectMeta = readJsonFile<Partial<EngagementProfile>>(resolve(projectDir, 'project.json'));
	if (!projectMeta || !projectMeta.id) {
		throw new Error(`[seed] Fichier project.json invalide ou manquant dans ${projectDir}`);
	}

	const subjects = readJsonFile<any[]>(resolve(projectDir, 'subjects.json')) || [];
	const drafts = readJsonFile<Record<string, any>>(resolve(projectDir, 'drafts.json')) || {};
	const statements = readJsonFile<any[]>(resolve(projectDir, 'statements.json')) || [];
	const dialogueMessages = readJsonFile<any[]>(resolve(projectDir, 'dialogue.json')) || [];

	// Documents de corpus : soit corpus.json soit dossier corpus/*.json
	let corpusDocuments: CorpusDocument[] = readJsonFile<CorpusDocument[]>(resolve(projectDir, 'corpus.json')) || [];
	const corpusSubdir = resolve(projectDir, 'corpus');
	if (existsSync(corpusSubdir)) {
		const files = readdirSync(corpusSubdir).filter((f) => f.endsWith('.json'));
		for (const file of files) {
			const doc = readJsonFile<CorpusDocument>(resolve(corpusSubdir, file));
			if (doc && !corpusDocuments.some((d) => d.id === doc.id)) {
				corpusDocuments.push(doc);
			}
		}
	}

	// 1. Sauvegarder les documents du corpus dans la base
	for (const doc of corpusDocuments) {
		await prisma.corpusDocument.upsert({
			where: { id: doc.id },
			create: {
				id: doc.id,
				title: doc.title,
				origin: doc.origin,
				category: doc.category,
				categoryLabel: doc.categoryLabel,
				sourceOrAuthor: doc.sourceOrAuthor,
				contributorRole: doc.contributorRole || null,
				version: doc.version,
				pageCount: doc.pageCount || 0,
				extractedClausesCount: doc.extractedClausesCount || doc.keyClauses?.length || 0,
				summary: doc.summary,
				isGlobalStandard: Boolean(doc.isGlobalStandard),
				engagementIds: JSON.stringify(doc.engagementIds || [projectMeta.id]),
				relatedSubjectIds: JSON.stringify(doc.relatedSubjectIds || []),
				keyIdeas: JSON.stringify(doc.keyIdeas || []),
				inducedRules: JSON.stringify(doc.inducedRules || []),
				keyClauses: JSON.stringify(doc.keyClauses || [])
			},
			update: {
				title: doc.title,
				origin: doc.origin,
				category: doc.category,
				categoryLabel: doc.categoryLabel,
				sourceOrAuthor: doc.sourceOrAuthor,
				contributorRole: doc.contributorRole || null,
				version: doc.version,
				pageCount: doc.pageCount || 0,
				extractedClausesCount: doc.extractedClausesCount || doc.keyClauses?.length || 0,
				summary: doc.summary,
				isGlobalStandard: Boolean(doc.isGlobalStandard),
				engagementIds: JSON.stringify(doc.engagementIds || [projectMeta.id]),
				relatedSubjectIds: JSON.stringify(doc.relatedSubjectIds || []),
				keyIdeas: JSON.stringify(doc.keyIdeas || []),
				inducedRules: JSON.stringify(doc.inducedRules || []),
				keyClauses: JSON.stringify(doc.keyClauses || [])
			}
		});
	}

	// 2. Sauvegarder le projet & entités relationnelles dans Prisma (SSOT #386, zéro double écriture Engagement)
	const projectId = projectMeta.id;
	const defaultSubjectId = projectMeta.defaultSubjectId || subjects[0]?.id || null;
	const defaultDocId = projectMeta.defaultDocId || corpusDocuments[0]?.id || null;

	await prisma.project.upsert({
		where: { id: projectId },
		create: {
			id: projectId,
			title: projectMeta.title || 'Projet sans titre',
			shortName: projectMeta.shortName || projectMeta.title || 'Projet',
			type: projectMeta.type || 'project_rfp',
			badge: projectMeta.badge || 'PROJET',
			description: projectMeta.description || '',
			defaultSubjectId,
			defaultDocId,
			status: projectMeta.status || 'active',
			strategy: JSON.stringify(projectMeta.strategy || {}),
			version: 1
		},
		update: {
			title: projectMeta.title || 'Projet sans titre',
			shortName: projectMeta.shortName || projectMeta.title || 'Projet',
			type: projectMeta.type || 'project_rfp',
			badge: projectMeta.badge || 'PROJET',
			description: projectMeta.description || '',
			defaultSubjectId,
			defaultDocId,
			status: projectMeta.status || 'active',
			strategy: JSON.stringify(projectMeta.strategy || {})
		}
	});

	for (const p of (projectMeta.participants || []) as Array<Record<string, any>>) {
		const email = typeof p.email === 'string' && p.email.trim() ? p.email.trim().toLowerCase() : null;
		const userId =
			typeof p.userId === 'string' && p.userId.trim()
				? p.userId.trim()
				: typeof p.id === 'string' && p.id.trim()
					? p.id.trim()
					: email
						? `pending:${email}`
						: null;
		if (!userId) continue;

		await prisma.projectMember.upsert({
			where: { projectId_userId: { projectId, userId } },
			create: {
				projectId,
				userId,
				name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : null,
				email,
				role: typeof p.role === 'string' && p.role ? p.role : 'contributor',
				domains: JSON.stringify(Array.isArray(p.domains) ? p.domains : [])
			},
			update: {
				name: typeof p.name === 'string' && p.name.trim() ? p.name.trim() : null,
				email,
				role: typeof p.role === 'string' && p.role ? p.role : 'contributor',
				domains: JSON.stringify(Array.isArray(p.domains) ? p.domains : [])
			}
		});
	}

	const validSubjectIds = new Set<string>();
	for (const s of subjects) {
		if (!s?.id) continue;
		validSubjectIds.add(s.id);
		const maturityLevel = s.level || s.maturityLevel || 'L0_named';
		const deliberationStatus =
			s.deliberationStatus ||
			(maturityLevel === 'L4_specified'
				? 'specified'
				: maturityLevel === 'L3_decided' || maturityLevel === 'L5_archived'
					? 'arbitrated'
					: 'open');

		await prisma.subject.upsert({
			where: { id: s.id },
			create: {
				id: s.id,
				projectId,
				sectionRef: s.section_ref || s.sectionRef || '§0.0',
				name: s.name || 'Sujet sans titre',
				domain: s.domain || 'general',
				problemStatement: s.problemStatement || s.problem_statement || '',
				maturityLevel,
				deliberationStatus,
				waitingForRole: s.waiting_for_role || s.waitingForRole || 'lead_architect',
				requirementRefs: JSON.stringify(
					Array.isArray(s.requirement_refs || s.requirementRefs)
						? s.requirement_refs || s.requirementRefs
						: []
				),
				nature: typeof s.nature === 'string' ? s.nature : null,
				dependsOn: JSON.stringify(
					Array.isArray(s.depends_on || s.dependsOn) ? s.depends_on || s.dependsOn : []
				),
				singleOptionRationale:
					typeof (s.singleOptionRationale || s.single_option_rationale) === 'string'
						? s.singleOptionRationale || s.single_option_rationale
						: null,
				relativeEffort: s.relative_effort || s.relativeEffort || 'M',
				blockingCount: s.blocking_count ?? s.blockingCount ?? 0,
				unlocksCount: s.unlocks_count ?? s.unlocksCount ?? 0,
				version: 1
			},
			update: {
				sectionRef: s.section_ref || s.sectionRef || '§0.0',
				name: s.name || 'Sujet sans titre',
				domain: s.domain || 'general',
				problemStatement: s.problemStatement || s.problem_statement || '',
				maturityLevel,
				deliberationStatus,
				waitingForRole: s.waiting_for_role || s.waitingForRole || 'lead_architect',
				relativeEffort: s.relative_effort || s.relativeEffort || 'M',
				blockingCount: s.blocking_count ?? s.blockingCount ?? 0,
				unlocksCount: s.unlocks_count ?? s.unlocksCount ?? 0
			}
		});
	}

	for (const [subjectId, draft] of Object.entries(drafts || {})) {
		if (!draft || typeof draft !== 'object' || !validSubjectIds.has(subjectId)) continue;
		const detailedSpec =
			typeof draft.detailedSpec === 'string'
				? draft.detailedSpec
				: typeof draft.detailed_spec === 'string'
					? draft.detailed_spec
					: null;
		const varianteBVal = draft.varianteB ?? draft.variante_b ?? null;
		const isProvisional = Boolean(draft.isProvisional ?? draft.is_provisional ?? true);
		await prisma.subjectDraft.upsert({
			where: { subjectId },
			create: {
				subjectId,
				isProvisional,
				retenu: JSON.stringify(Array.isArray(draft.retenu) ? draft.retenu : []),
				suppose: JSON.stringify(Array.isArray(draft.suppose) ? draft.suppose : []),
				conflit: JSON.stringify(Array.isArray(draft.conflit) ? draft.conflit : []),
				manque: JSON.stringify(Array.isArray(draft.manque) ? draft.manque : []),
				varianteB: varianteBVal ? JSON.stringify(varianteBVal) : null,
				expertQuestions: JSON.stringify(
					Array.isArray(draft.expertQuestions) ? draft.expertQuestions : []
				),
				expertAnswers: JSON.stringify(
					draft.expertAnswers && typeof draft.expertAnswers === 'object' ? draft.expertAnswers : {}
				),
				detailedSpec,
				updatedBy: typeof draft.updatedBy === 'string' ? draft.updatedBy : null,
				version: 1
			},
			update: {
				isProvisional,
				retenu: JSON.stringify(Array.isArray(draft.retenu) ? draft.retenu : []),
				suppose: JSON.stringify(Array.isArray(draft.suppose) ? draft.suppose : []),
				conflit: JSON.stringify(Array.isArray(draft.conflit) ? draft.conflit : []),
				manque: JSON.stringify(Array.isArray(draft.manque) ? draft.manque : []),
				varianteB: varianteBVal ? JSON.stringify(varianteBVal) : null,
				expertQuestions: JSON.stringify(
					Array.isArray(draft.expertQuestions) ? draft.expertQuestions : []
				),
				expertAnswers: JSON.stringify(
					draft.expertAnswers && typeof draft.expertAnswers === 'object' ? draft.expertAnswers : {}
				),
				detailedSpec,
				updatedBy: typeof draft.updatedBy === 'string' ? draft.updatedBy : null
			}
		});
	}

	for (let idx = 0; idx < dialogueMessages.length; idx++) {
		const msg = dialogueMessages[idx];
		if (!msg || typeof msg !== 'object') continue;
		const msgId = typeof msg.id === 'string' && msg.id.trim() ? msg.id.trim() : `${projectId}-msg-${idx}`;
		const msgSubjectId =
			typeof msg.subjectId === 'string' && validSubjectIds.has(msg.subjectId) ? msg.subjectId : null;
		await prisma.dialogueMessage.upsert({
			where: { id: msgId },
			create: {
				id: msgId,
				projectId,
				subjectId: msgSubjectId,
				channel: typeof msg.channel === 'string' && msg.channel ? msg.channel : 'internal',
				author: String(msg.author || msg.senderName || msg.sender || 'Participant'),
				role: String(msg.role || msg.senderRole || 'contributor'),
				content: String(msg.content || msg.text || ''),
				timestamp: String(msg.timestamp || msg.createdAt || new Date().toISOString()),
				isAi: Boolean(msg.isAi ?? false)
			},
			update: {
				subjectId: msgSubjectId,
				channel: typeof msg.channel === 'string' && msg.channel ? msg.channel : 'internal',
				author: String(msg.author || msg.senderName || msg.sender || 'Participant'),
				role: String(msg.role || msg.senderRole || 'contributor'),
				content: String(msg.content || msg.text || ''),
				timestamp: String(msg.timestamp || msg.createdAt || new Date().toISOString()),
				isAi: Boolean(msg.isAi ?? false)
			}
		});
	}

	for (const stmt of statements) {
		if (!stmt?.id) continue;
		const subjectId =
			typeof stmt.subjectId === 'string' && validSubjectIds.has(stmt.subjectId) ? stmt.subjectId : null;
		await prisma.statement.upsert({
			where: { id: stmt.id },
			create: {
				id: stmt.id,
				projectId,
				subjectId,
				section: stmt.section || '§0.0',
				subjectRef: stmt.triplet?.subject || stmt.subjectRef || 'system',
				predicate: stmt.triplet?.predicate || stmt.predicate || 'requires',
				value: String(stmt.triplet?.value ?? stmt.value ?? ''),
				unit: stmt.triplet?.unit || stmt.unit || null,
				basedOn: JSON.stringify(stmt.justification?.basedOn || stmt.basedOn || []),
				appliedRule: stmt.justification?.appliedRule || stmt.appliedRule || null,
				author: stmt.authority?.author || stmt.author || 'system',
				role: stmt.authority?.role || stmt.role || 'lead_architect',
				productionMode: stmt.authority?.productionMode || stmt.productionMode || 'human-authored',
				confidence: stmt.maturity?.confidence || stmt.confidence || 'assumed',
				subjectLevel: stmt.maturity?.subjectLevel || stmt.subjectLevel || 'L1_framed',
				consequences: stmt.revisability?.consequencesIfInvalidated || stmt.consequences || null,
				status: stmt.status || 'active',
				version: 1
			},
			update: {
				subjectId,
				section: stmt.section || '§0.0',
				subjectRef: stmt.triplet?.subject || stmt.subjectRef || 'system',
				predicate: stmt.triplet?.predicate || stmt.predicate || 'requires',
				value: String(stmt.triplet?.value ?? stmt.value ?? ''),
				unit: stmt.triplet?.unit || stmt.unit || null,
				basedOn: JSON.stringify(stmt.justification?.basedOn || stmt.basedOn || []),
				appliedRule: stmt.justification?.appliedRule || stmt.appliedRule || null,
				author: stmt.authority?.author || stmt.author || 'system',
				role: stmt.authority?.role || stmt.role || 'lead_architect',
				productionMode: stmt.authority?.productionMode || stmt.productionMode || 'human-authored',
				confidence: stmt.maturity?.confidence || stmt.confidence || 'assumed',
				subjectLevel: stmt.maturity?.subjectLevel || stmt.subjectLevel || 'L1_framed',
				consequences: stmt.revisability?.consequencesIfInvalidated || stmt.consequences || null,
				status: stmt.status || 'active'
			}
		});
	}

	for (const stmt of statements) {
		if (!stmt?.id) continue;
		const antecedentList: string[] = stmt.revisability?.antecedents || stmt.antecedentIds || [];
		for (const antId of antecedentList) {
			const exists = await prisma.statement.findUnique({ where: { id: antId }, select: { id: true } });
			if (exists) {
				await prisma.statementAntecedent.upsert({
					where: { statementId_antecedentId: { statementId: stmt.id, antecedentId: antId } },
					create: { statementId: stmt.id, antecedentId: antId },
					update: {}
				});
			}
		}
	}

	console.log(`✅ [seed] Projet "${projectMeta.title}" (${projectMeta.id}) chargé avec succès (SSOT relationnel) :`);
	console.log(`   - ${subjects.length} sections / sujets de maturité`);
	console.log(`   - ${Object.keys(drafts).length} brouillons télégraphiques`);
	console.log(`   - ${statements.length} énoncés formalisés`);
	console.log(`   - ${corpusDocuments.length} documents versés au corpus`);
	console.log(`   - ${dialogueMessages.length} messages dialectiques`);
}

async function main() {
	const targetArg = process.argv[2];
	if (!targetArg) {
		console.error('Usage: npm run seed -- examples/<projet>');
		console.error('Exemples disponibles :');
		console.error('  npm run seed -- examples/suse-telco-cloud');
		console.error('  npm run seed -- examples/cctp-rfp');
		process.exit(1);
	}

	await seedProject(targetArg);
}

// Run directly if invoked via CLI
if (process.argv[1] && (process.argv[1].endsWith('scripts/seed.ts') || process.argv[1].endsWith('scripts\\seed.ts'))) {
	main()
		.catch((e) => {
			console.error('[seed] Erreur critique :', e);
			process.exit(1);
		})
		.finally(async () => {
			await globalPrisma.$disconnect();
		});
}
