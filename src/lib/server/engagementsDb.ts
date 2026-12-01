import { prisma } from './prisma';
import { seedSubjectProposal } from './projects/proposalSeeder';
import {
	recomputeAndSyncSubjectMaturity,
	resolveProjectSubjectsMaturity,
	type ServerSubjectMaturitySnapshot,
	type SubjectWithMaturityRelations
} from './projects/maturitySelector';
import type { EngagementProfile, EngagementType, ProjectParticipant, ProjectStrategy } from '$lib/domain/engagements';
import {
	normalizeMaturitySubject,
	normalizeMaturitySubjects,
	type MaturitySubject
} from '$lib/domain/maturityBoard';
import type {
	TelegraphicConflict,
	TelegraphicDraft,
	TelegraphicGap,
	TelegraphicHypothesis,
	TelegraphicVariant
} from '$lib/domain/telegraphic';
import type { Statement } from '$lib/types/epistemic';
import type { DialogueMessage } from '$lib/domain/dialectic';
import type { CorpusDocument, DocumentCategory, DocumentOrigin, ExtractedClause, InducedRule } from '$lib/domain/corpus';

function parseJsonSafe<T>(val: string | null | undefined, fallback: T): T {
	if (!val) return fallback;
	try {
		return JSON.parse(val) as T;
	} catch {
		return fallback;
	}
}

/**
 * @deprecated Pure legacy adapter kept only for historical unit tests; runtime code reads strictly relational tables (#386).
 */
export function mapPrismaToEngagementProfile(
	row: any,
	options: { stripSubjectProposals?: boolean } = {}
): EngagementProfile {
	const parsed = parseJsonSafe<unknown>(row.subjects, []);
	const rawSubjects = normalizeMaturitySubjects(parsed);
	const subjects = options.stripSubjectProposals
		? rawSubjects.map((s) => {
				if (s.proposal) {
					const { proposal: _, ...rest } = s;
					return rest as MaturitySubject;
				}
				return s;
		  })
		: rawSubjects;

	return {
		id: row.id,
		title: row.title,
		shortName: row.shortName,
		type: row.type as EngagementType,
		badge: row.badge,
		description: row.description,
		defaultSubjectId: row.defaultSubjectId || '',
		defaultDocId: row.defaultDocId || '',
		strategy: parseJsonSafe<ProjectStrategy>(row.strategy, {
			objectives: [],
			principles: [],
			constraints: []
		}),
		participants: parseJsonSafe<ProjectParticipant[]>(row.participants, []),
		subjects,
		drafts: parseJsonSafe<Record<string, TelegraphicDraft>>(row.drafts, {}),
		statements: parseJsonSafe<Statement[]>(row.statements, []),
		corpusDocuments: [],
		dialogueMessages: parseJsonSafe<DialogueMessage[]>(row.dialogueMessages, []),
		createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString()
	};
}

/**
 * Convertit un enregistrement Prisma CorpusDocument vers le type métier CorpusDocument
 */
export function mapPrismaToCorpusDocument(
	row: any,
	options: { includeKeyClauses?: boolean } = {}
): CorpusDocument {
	const includeKeyClauses = options.includeKeyClauses ?? true;
	return {
		id: row.id,
		title: row.title,
		origin: row.origin as DocumentOrigin,
		category: row.category as DocumentCategory,
		categoryLabel: row.categoryLabel,
		sourceOrAuthor: row.sourceOrAuthor,
		contributorRole: row.contributorRole || undefined,
		version: row.version,
		pageCount: row.pageCount || 0,
		extractedClausesCount: row.extractedClausesCount || 0,
		relatedSubjectIds: parseJsonSafe<string[]>(row.relatedSubjectIds, []),
		summary: row.summary,
		keyIdeas: parseJsonSafe<string[]>(row.keyIdeas, []),
		inducedRules: parseJsonSafe<InducedRule[]>(row.inducedRules, []),
		keyClauses: includeKeyClauses ? parseJsonSafe<ExtractedClause[]>(row.keyClauses, []) : [],
		isGlobalStandard: Boolean(row.isGlobalStandard),
		engagementIds: parseJsonSafe<string[]>(row.engagementIds, []),
		addedDate: row.addedDate ? new Date(row.addedDate).toISOString() : new Date().toISOString(),
		lastUpdated: row.lastUpdated ? new Date(row.lastUpdated).toISOString() : new Date().toISOString()
	};
}

type RelationalSubjectRow = SubjectWithMaturityRelations & {
	domain: string | null;
	waitingForRole: string | null;
	requirementRefs: string;
	nature: string | null;
	dependsOn: string;
	relativeEffort: string | null;
	blockingCount: number;
	unlocksCount: number;
	draft: {
		isProvisional: boolean;
		retenu: string;
		suppose: string;
		conflit: string;
		manque: string;
		varianteB: string | null;
		expertQuestions: string;
		expertAnswers: string;
		detailedSpec: string | null;
		updatedBy: string | null;
		updatedAt: Date;
	} | null;
};

type RelationalProjectRow = {
	id: string;
	title: string;
	shortName: string;
	type: string;
	badge: string;
	description: string;
	defaultSubjectId: string | null;
	defaultDocId: string | null;
	status: string;
	strategy: string;
	createdAt: Date;
	updatedAt: Date;
	members: Array<{
		userId: string;
		name: string | null;
		email: string | null;
		role: string;
	}>;
	subjects: RelationalSubjectRow[];
	statements: Array<{
		id: string;
		section: string;
		subjectRef: string;
		predicate: string;
		value: string;
		unit: string | null;
		basedOn: string;
		appliedRule: string | null;
		author: string;
		role: string;
		productionMode: string;
		confidence: string;
		subjectLevel: string;
		consequences: string | null;
		status: string;
		createdAt: Date;
		updatedAt: Date;
	}>;
	dialogueMessages: Array<{
		id: string;
		subjectId: string | null;
		channel: string;
		author: string;
		role: string;
		content: string;
		timestamp: string;
		isAi: boolean;
	}>;
};

function mapRelationalProjectToEngagementProfile(
	row: RelationalProjectRow,
	allDocs: CorpusDocument[],
	maturityBySubjectId: Map<string, ServerSubjectMaturitySnapshot>
): EngagementProfile {
	const participants: ProjectParticipant[] = row.members.map((m) => ({
		id: m.userId,
		name: m.name || m.email || m.userId,
		role: m.role as ProjectParticipant['role'],
		...(m.email ? { email: m.email } : {}),
		...(m.role === 'lead_architect' ? { isLead: true } : {})
	}));

	const baseSubjectRefs = row.subjects.map((s) => ({ id: s.id, name: s.name }));
	const drafts: Record<string, TelegraphicDraft> = {};
	const subjects: MaturitySubject[] = row.subjects.map((s) => {
		const snap = maturityBySubjectId.get(s.id);
		const effectiveLevel = snap?.level ?? (s.maturityLevel as MaturitySubject['level']);
		const awaitingReview = snap ? snap.awaitingReview : s.deliberationStatus === 'awaiting_review';

		const parent = baseSubjectRefs
			.filter(
				(p) =>
					p.id !== s.id &&
					(s.id.startsWith(`sub-child-${p.id}-`) || s.id.startsWith(`sub-child-agent-${p.id}-`))
			)
			.sort((a, b) => b.id.length - a.id.length)[0];

		const normalized = normalizeMaturitySubject({
			id: s.id,
			sectionRef: s.sectionRef,
			name: s.name,
			maturityLevel: effectiveLevel,
			blockingCount: s.blockingCount,
			unlocksCount: s.unlocksCount,
			waitingForRole: s.waitingForRole,
			relativeEffort: s.relativeEffort,
			updatedAt: s.updatedAt,
			deliberationStatus: awaitingReview ? 'awaiting_review' : s.deliberationStatus,
			problemStatement: s.problemStatement,
			requirementRefs: s.requirementRefs,
			dependsOn: s.dependsOn,
			nature: s.nature,
			awaiting_review: awaitingReview,
			...(parent ? { parent_subject_id: parent.id, parent_subject_name: parent.name } : {})
		});

		const isDecidedOrBeyond =
			normalized.level === 'L3_decided' ||
			normalized.level === 'L4_specified' ||
			normalized.level === 'L5_archived';

		if (s.draft) {
			const parsedVar = parseJsonSafe<TelegraphicVariant | null>(s.draft.varianteB, null);
			const parsedExpertQuestions = parseJsonSafe<string[]>(s.draft.expertQuestions, []);
			const parsedExpertAnswers = parseJsonSafe<TelegraphicDraft['expertAnswers']>(
				s.draft.expertAnswers,
				undefined
			);
			drafts[s.id] = {
				section_id: s.sectionRef || '§0.0',
				subject: s.name,
				maturity: normalized.level,
				is_provisional: isDecidedOrBeyond ? false : Boolean(s.draft.isProvisional),
				retenu: parseJsonSafe<string[]>(s.draft.retenu, []),
				suppose: parseJsonSafe<TelegraphicHypothesis[]>(s.draft.suppose, []),
				conflit: parseJsonSafe<TelegraphicConflict[]>(s.draft.conflit, []),
				manque: parseJsonSafe<TelegraphicGap[]>(s.draft.manque, []),
				...(parsedVar ? { variante_b: parsedVar } : {}),
				...(parsedExpertQuestions.length > 0 ? { expertQuestions: parsedExpertQuestions } : {}),
				...(parsedExpertAnswers && Object.keys(parsedExpertAnswers).length > 0
					? { expertAnswers: parsedExpertAnswers }
					: {}),
				...(s.draft.detailedSpec ? { detailedSpec: s.draft.detailedSpec } : {}),
				...(s.draft.updatedBy ? { updatedBy: s.draft.updatedBy } : {})
			};
		} else {
			drafts[s.id] = {
				section_id: s.sectionRef || '§0.0',
				subject: s.name,
				maturity: normalized.level,
				is_provisional: !isDecidedOrBeyond,
				retenu: [],
				suppose: [],
				conflit: [],
				manque: []
			};
		}

		return normalized;
	});

	const statements: Statement[] = row.statements.map((stRow) => ({
		id: stRow.id,
		section: stRow.section || '§0.0',
		triplet: {
			subject: stRow.subjectRef,
			predicate: stRow.predicate,
			value: stRow.value,
			...(stRow.unit ? { unit: stRow.unit } : {})
		},
		justification: {
			basedOn: parseJsonSafe<string[]>(stRow.basedOn, []),
			...(stRow.appliedRule ? { appliedRule: stRow.appliedRule } : {})
		},
		authority: {
			author: stRow.author,
			role: stRow.role,
			productionMode: (stRow.productionMode || 'human-authored') as Statement['authority']['productionMode']
		},
		maturity: {
			subjectLevel: (stRow.subjectLevel || 'L1_framed') as Statement['maturity']['subjectLevel'],
			confidence: (stRow.confidence || 'designed') as Statement['maturity']['confidence']
		},
		revisability: {
			antecedents: parseJsonSafe<string[]>(stRow.basedOn, []),
			...(stRow.consequences ? { consequencesIfInvalidated: stRow.consequences } : {})
		},
		status: (stRow.status === 'contested'
			? 'contested'
			: stRow.status === 'retracted'
				? 'superseded'
				: 'active') as Statement['status'],
		createdAt: stRow.createdAt.toISOString(),
		updatedAt: stRow.updatedAt.toISOString()
	}));

	const dialogueMessages: DialogueMessage[] = row.dialogueMessages.map((m) => ({
		id: m.id,
		channel: (m.channel === 'discord' ? 'discord' : 'internal') as DialogueMessage['channel'],
		author: m.author,
		role: m.role as DialogueMessage['role'],
		content: m.content,
		timestamp: m.timestamp,
		isAi: Boolean(m.isAi),
		...(m.subjectId ? { subjectId: m.subjectId } : {})
	}));

	const corpusDocuments = allDocs.filter(
		(d) => d.isGlobalStandard || (d.engagementIds && d.engagementIds.includes(row.id))
	);

	return {
		id: row.id,
		title: row.title,
		shortName: row.shortName,
		type: row.type as EngagementType,
		badge: row.badge,
		description: row.description,
		defaultSubjectId: row.defaultSubjectId || subjects[0]?.id || '',
		defaultDocId: row.defaultDocId || corpusDocuments[0]?.id || '',
		strategy: parseJsonSafe<ProjectStrategy>(row.strategy, {
			objectives: [],
			principles: [],
			constraints: []
		}),
		participants,
		subjects,
		drafts,
		statements,
		corpusDocuments,
		dialogueMessages,
		createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
		...(row.status === 'archived' ? { status: 'archived' as const } : { status: 'active' as const })
	};
}

const RELATIONAL_PROJECT_INCLUDE = {
	members: true,
	subjects: {
		include: {
			criteria: true,
			options: { include: { evaluations: true } },
			arguments: true,
			questions: true,
			decision: true,
			draft: true
		},
		orderBy: { unlocksCount: 'desc' as const }
	},
	statements: { orderBy: { createdAt: 'asc' as const } },
	dialogueMessages: { orderBy: { createdAt: 'asc' as const } }
};

/**
 * Récupère tous les espaces / projets depuis les tables relationnelles Prisma (source unique de vérité #386).
 */
export async function getAllEngagementsFromDb(options: {
	includeCorpusKeyClauses?: boolean;
	stripSubjectProposals?: boolean;
} = {}): Promise<EngagementProfile[]> {
	const [rows, allDocs] = await Promise.all([
		prisma.project.findMany({
			where: { status: { not: 'deleted' } },
			include: RELATIONAL_PROJECT_INCLUDE,
			orderBy: { createdAt: 'desc' }
		}),
		getAllCorpusDocumentsFromDb({ includeKeyClauses: options.includeCorpusKeyClauses ?? false })
	]);

	if (rows.length === 0) return [];

	const projectsById = new Map(rows.map((r) => [r.id, { id: r.id, strategy: r.strategy }]));
	const allSubjects = rows.flatMap((r) => r.subjects);
	const maturityBySubjectId = await resolveProjectSubjectsMaturity(
		rows.map((r) => r.id),
		{ projectsById, subjects: allSubjects }
	);

	return rows.map((r) => mapRelationalProjectToEngagementProfile(r, allDocs, maturityBySubjectId));
}

/**
 * Récupère un projet / engagement par son identifiant depuis les tables relationnelles Prisma (#386).
 */
export async function getEngagementByIdFromDb(id: string): Promise<EngagementProfile | null> {
	const [row, allDocs] = await Promise.all([
		prisma.project.findUnique({
			where: { id },
			include: RELATIONAL_PROJECT_INCLUDE
		}),
		getAllCorpusDocumentsFromDb({ includeKeyClauses: true })
	]);

	if (!row || row.status === 'deleted') return null;

	const maturityBySubjectId = await resolveProjectSubjectsMaturity([row.id], {
		projectsById: new Map([[row.id, { id: row.id, strategy: row.strategy }]]),
		subjects: row.subjects
	});

	return mapRelationalProjectToEngagementProfile(row, allDocs, maturityBySubjectId);
}

/**
 * Persiste ou met à jour un espace de travail exclusivement dans les tables relationnelles Prisma (#386).
 */
export async function saveEngagementToDb(profile: EngagementProfile): Promise<EngagementProfile> {
	const strategyJson = JSON.stringify(profile.strategy || {});
	const proposalsToSeed: Array<{ subjectId: string; proposal: any }> = [];
	const subjectsToRecompute = new Set<string>();

	await prisma.$transaction(async (tx) => {
		await tx.project.upsert({
			where: { id: profile.id },
			create: {
				id: profile.id,
				title: profile.title,
				shortName: profile.shortName,
				type: profile.type,
				badge: profile.badge,
				description: profile.description,
				defaultSubjectId: profile.defaultSubjectId || null,
				defaultDocId: profile.defaultDocId || null,
				status: profile.status || 'active',
				strategy: strategyJson,
				version: 1
			},
			update: {
				title: profile.title,
				shortName: profile.shortName,
				type: profile.type,
				badge: profile.badge,
				description: profile.description,
				...(profile.defaultSubjectId ? { defaultSubjectId: profile.defaultSubjectId } : {}),
				...(profile.defaultDocId ? { defaultDocId: profile.defaultDocId } : {}),
				status: profile.status || 'active',
				strategy: strategyJson
			}
		});

		const existingProjectSubjects = await tx.subject.findMany({
			where: { projectId: profile.id },
			select: { id: true }
		});
		const projectSubjectIds = new Set<string>(existingProjectSubjects.map((s) => s.id));
		const ownedSubjectIds = new Set<string>();
		if (profile.subjects && profile.subjects.length > 0) {
			for (const s of profile.subjects) {
				const subjectId = s.id;
				if (!subjectId) continue;
				const existing = await tx.subject.findUnique({
					where: { id: subjectId },
					select: { projectId: true }
				});
				if (existing && existing.projectId !== profile.id) {
					console.warn(
						`[engagementsDb] Sujet ${subjectId} déjà rattaché au projet ${existing.projectId} : ignoré pour ${profile.id}.`
					);
					continue;
				}
				ownedSubjectIds.add(subjectId);
				projectSubjectIds.add(subjectId);
				const problemStatement = (s.problem_statement || (s as any).problemStatement || '').trim();
				const proposal = s.proposal;
				if (!existing) {
					await tx.subject.create({
						data: {
							id: subjectId,
							projectId: profile.id,
							sectionRef: s.section_ref || '§0.0',
							name: s.name || 'Sujet sans titre',
							domain: (s as any).domain || 'general',
							problemStatement,
							maturityLevel: s.level || 'L0_named',
							deliberationStatus: (s as any).deliberationStatus || 'open',
							waitingForRole: s.waiting_for_role || 'lead_architect',
							relativeEffort: s.relative_effort || 'M',
							blockingCount: s.blocking_count ?? 0,
							unlocksCount: s.unlocks_count ?? 0,
							requirementRefs: JSON.stringify(s.requirement_ids ?? []),
							nature: s.nature ?? null,
							dependsOn: JSON.stringify(s.depends_on_subject_ids ?? []),
							singleOptionRationale: proposal?.singleOptionRationale ?? null,
							version: 1
						}
					});
					if (proposal) {
						proposalsToSeed.push({ subjectId, proposal });
						subjectsToRecompute.add(subjectId);
					}
				} else {
					// SSOT (#386) : ne jamais écraser `maturityLevel` / `deliberationStatus` depuis un JSON client périmé
					// ni promouvoir aveuglément une décision K16 en attente de validation 4-yeux.
					await tx.subject.update({
						where: { id: subjectId },
						data: {
							sectionRef: s.section_ref || '§0.0',
							name: s.name || 'Sujet sans titre',
							...((s as any).domain ? { domain: (s as any).domain } : {}),
							...(problemStatement ? { problemStatement } : {}),
							waitingForRole: s.waiting_for_role || 'lead_architect',
							relativeEffort: s.relative_effort || 'M',
							blockingCount: s.blocking_count ?? 0,
							unlocksCount: s.unlocks_count ?? 0,
							...(s.nature ? { nature: s.nature } : {}),
							...(s.depends_on_subject_ids ? { dependsOn: JSON.stringify(s.depends_on_subject_ids) } : {}),
							...(s.requirement_ids ? { requirementRefs: JSON.stringify(s.requirement_ids) } : {})
						}
					});
					subjectsToRecompute.add(subjectId);
				}
			}
		}

		// Persister les brouillons télégraphiques & spécifications HLD dans `subject_drafts` (sans colonne maturity)
		if (profile.drafts) {
			for (const [subjectId, draft] of Object.entries(profile.drafts)) {
				if (!draft || !projectSubjectIds.has(subjectId)) continue;
				const draftData = {
					isProvisional: draft.is_provisional ?? true,
					retenu: JSON.stringify(Array.isArray(draft.retenu) ? draft.retenu : []),
					suppose: JSON.stringify(Array.isArray(draft.suppose) ? draft.suppose : []),
					conflit: JSON.stringify(Array.isArray(draft.conflit) ? draft.conflit : []),
					manque: JSON.stringify(Array.isArray(draft.manque) ? draft.manque : []),
					varianteB: draft.variante_b ? JSON.stringify(draft.variante_b) : null,
					expertQuestions: JSON.stringify(Array.isArray(draft.expertQuestions) ? draft.expertQuestions : []),
					expertAnswers: JSON.stringify(draft.expertAnswers || {}),
					detailedSpec: draft.detailedSpec ?? null,
					updatedBy: (draft as { updatedBy?: string | null }).updatedBy ?? null
				};
				await tx.subjectDraft.upsert({
					where: { subjectId },
					create: {
						subjectId,
						...draftData,
						version: 1
					},
					update: {
						...draftData,
						version: { increment: 1 }
					}
				});
			}
		}

		if (profile.participants && profile.participants.length > 0) {
			for (const p of profile.participants) {
				const emailNorm = p.email ? p.email.trim().toLowerCase() : null;
				const userId = p.id || (emailNorm ? `pending:${emailNorm}` : '');
				if (!userId) continue;
				await tx.projectMember.upsert({
					where: {
						projectId_userId: {
							projectId: profile.id,
							userId
						}
					},
					create: {
						projectId: profile.id,
						userId,
						name: p.name || null,
						email: emailNorm,
						role: p.role || 'lead_architect',
						domains: '[]'
					},
					update: {
						...(p.name ? { name: p.name } : {}),
						...(emailNorm ? { email: emailNorm } : {}),
						role: p.role || 'lead_architect'
					}
				});
			}
		}

		if (profile.statements && profile.statements.length > 0) {
			const subjectIdsBySection = new Map<string, string>();
			const knownSubjectIds = new Set<string>();
			for (const s of profile.subjects || []) {
				if (s.id) {
					knownSubjectIds.add(s.id);
					if (s.section_ref) subjectIdsBySection.set(s.section_ref, s.id);
				}
			}

			for (const st of profile.statements) {
				if (!st.id || !st.triplet) continue;
				const existingStmt = await tx.statement.findUnique({
					where: { id: st.id },
					select: { projectId: true, confidence: true }
				});
				if (existingStmt && existingStmt.projectId !== profile.id) continue;

				const resolvedSubjectId = knownSubjectIds.has(st.triplet.subject)
					? st.triplet.subject
					: subjectIdsBySection.get(st.section) || null;

				const stmtData = {
					projectId: profile.id,
					subjectId: resolvedSubjectId,
					section: st.section || '§0.0',
					subjectRef: String(st.triplet.subject || ''),
					predicate: String(st.triplet.predicate || 'specifies'),
					value: String(st.triplet.value ?? ''),
					unit: st.triplet.unit ? String(st.triplet.unit) : null,
					basedOn: JSON.stringify(st.justification?.basedOn || st.revisability?.antecedents || []),
					appliedRule: st.justification?.appliedRule || null,
					author: st.authority?.author || 'Architecte',
					role: String(st.authority?.role || 'lead_architect'),
					productionMode: st.authority?.productionMode || 'human-authored',
					confidence:
						existingStmt?.confidence === 'verified'
							? 'verified'
							: st.maturity?.confidence || 'designed',
					subjectLevel: st.maturity?.subjectLevel || 'L1_framed',
					consequences: st.revisability?.consequencesIfInvalidated || null,
					status:
						st.status === 'contested'
							? 'contested'
							: st.status === 'superseded'
								? 'retracted'
								: 'active'
				};

				if (!existingStmt) {
					await tx.statement.create({
						data: {
							id: st.id,
							...stmtData,
							version: 1
						}
					});
				} else {
					await tx.statement.update({
						where: { id: st.id },
						data: stmtData
					});
				}
			}
		}

		if (profile.dialogueMessages && profile.dialogueMessages.length > 0) {
			for (const m of profile.dialogueMessages) {
				if (!m.id || !m.content) continue;
				const msgSubjectId = m.subjectId && projectSubjectIds.has(m.subjectId) ? m.subjectId : null;
				await tx.dialogueMessage.upsert({
					where: { id: m.id },
					create: {
						id: m.id,
						projectId: profile.id,
						subjectId: msgSubjectId,
						channel: m.channel || 'internal',
						author: m.author || 'Architecte',
						role: m.role || 'lead_architect',
						content: m.content,
						timestamp: m.timestamp || '',
						isAi: Boolean(m.isAi)
					},
					update: {
						subjectId: msgSubjectId,
						channel: m.channel || 'internal',
						author: m.author || 'Architecte',
						role: m.role || 'lead_architect',
						content: m.content,
						timestamp: m.timestamp || '',
						isAi: Boolean(m.isAi)
					}
				});
			}
		}
	}, { timeout: 15000 });

	for (const { subjectId, proposal } of proposalsToSeed) {
		await seedSubjectProposal(subjectId, proposal);
	}

	for (const subjectId of subjectsToRecompute) {
		await recomputeAndSyncSubjectMaturity(profile.id, subjectId);
	}

	if (profile.corpusDocuments && profile.corpusDocuments.length > 0) {
		for (const doc of profile.corpusDocuments) {
			await saveCorpusDocumentToDb(doc);
		}
	}

	return (await getEngagementByIdFromDb(profile.id)) ?? profile;
}

/**
 * Met à jour partiellement un projet / engagement dans les tables relationnelles Prisma (#386).
 */
export async function updateEngagementInDb(
	id: string,
	updates: Partial<EngagementProfile>
): Promise<EngagementProfile | null> {
	const existingProject = await prisma.project.findUnique({ where: { id } });
	if (!existingProject || existingProject.status === 'deleted') return null;

	const hasCollectionUpdates =
		updates.subjects !== undefined ||
		updates.drafts !== undefined ||
		updates.participants !== undefined ||
		updates.statements !== undefined ||
		updates.dialogueMessages !== undefined ||
		updates.corpusDocuments !== undefined;

	if (!hasCollectionUpdates) {
		await prisma.project.update({
			where: { id },
			data: {
				...(updates.title !== undefined ? { title: updates.title } : {}),
				...(updates.shortName !== undefined ? { shortName: updates.shortName } : {}),
				...(updates.type !== undefined ? { type: updates.type } : {}),
				...(updates.badge !== undefined ? { badge: updates.badge } : {}),
				...(updates.description !== undefined ? { description: updates.description } : {}),
				...(updates.status !== undefined ? { status: updates.status } : {}),
				...(updates.defaultSubjectId !== undefined ? { defaultSubjectId: updates.defaultSubjectId || null } : {}),
				...(updates.defaultDocId !== undefined ? { defaultDocId: updates.defaultDocId || null } : {}),
				...(updates.strategy !== undefined ? { strategy: JSON.stringify(updates.strategy || {}) } : {}),
				version: { increment: 1 }
			}
		});
		return getEngagementByIdFromDb(id);
	}

	const existing = await getEngagementByIdFromDb(id);
	if (!existing) return null;

	const updatedProfile: EngagementProfile = {
		...existing,
		...updates,
		id
	};

	return saveEngagementToDb(updatedProfile);
}

/**
 * Supprime un projet / engagement de la base relationnelle Prisma (ou le marque deleted).
 */
export async function deleteEngagementFromDb(id: string): Promise<boolean> {
	try {
		await prisma.project.delete({ where: { id } });
		return true;
	} catch (err) {
		console.warn(`[engagementsDb] Échec suppression dure projet ${id}, tentative soft-delete:`, err);
		try {
			await prisma.project.update({
				where: { id },
				data: { status: 'deleted' }
			});
			return true;
		} catch {
			return false;
		}
	}
}

/**
 * Récupère tous les documents du patrimoine de connaissances depuis Prisma
 */
export async function getAllCorpusDocumentsFromDb(
	options: { includeKeyClauses?: boolean } = {}
): Promise<CorpusDocument[]> {
	const rows = await prisma.corpusDocument.findMany({
		orderBy: { addedDate: 'asc' }
	});

	return rows.map((r) => mapPrismaToCorpusDocument(r, options));
}

/**
 * Sauvegarde un document du corpus dans Prisma
 */
export async function saveCorpusDocumentToDb(doc: CorpusDocument): Promise<CorpusDocument> {
	const data = {
		id: doc.id,
		title: doc.title,
		origin: doc.origin,
		category: doc.category,
		categoryLabel: doc.categoryLabel,
		sourceOrAuthor: doc.sourceOrAuthor,
		contributorRole: doc.contributorRole || null,
		version: doc.version || 'v1.0',
		pageCount: doc.pageCount || 0,
		extractedClausesCount: doc.extractedClausesCount || doc.keyClauses?.length || 0,
		summary: doc.summary,
		relatedSubjectIds: JSON.stringify(doc.relatedSubjectIds || []),
		keyIdeas: JSON.stringify(doc.keyIdeas || []),
		inducedRules: JSON.stringify(doc.inducedRules || []),
		keyClauses: JSON.stringify(doc.keyClauses || []),
		engagementIds: JSON.stringify(doc.engagementIds || []),
		isGlobalStandard: Boolean(doc.isGlobalStandard),
		addedDate: doc.addedDate ? new Date(doc.addedDate) : new Date()
	};

	await prisma.corpusDocument.upsert({
		where: { id: doc.id },
		create: data,
		update: data
	});

	return doc;
}
