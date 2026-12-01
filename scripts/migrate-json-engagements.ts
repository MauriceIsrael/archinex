import { createPrismaClient, type PrismaClient } from '../src/lib/server/prismaFactory';
import * as fs from 'fs';
import * as path from 'path';

const MATURITY_ORDER = [
	'L0_named',
	'L1_framed',
	'L2_decomposed',
	'L3_decided',
	'L4_specified',
	'L5_archived'
] as const;

function maturityRank(level: string | null | undefined): number {
	const idx = MATURITY_ORDER.indexOf((level || 'L0_named') as (typeof MATURITY_ORDER)[number]);
	return idx === -1 ? 0 : idx;
}

function normalizeEmail(email: unknown): string | null {
	if (typeof email !== 'string') return null;
	const trimmed = email.trim().toLowerCase();
	return trimmed.length > 0 ? trimmed : null;
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
	if (!raw) return fallback;
	try {
		return JSON.parse(raw) as T;
	} catch {
		return fallback;
	}
}

export interface MigrationOptions {
	dryRun?: boolean;
	backupFile?: string;
	verify?: boolean;
	client?: PrismaClient;
}

export interface MigrationStats {
	projects: number;
	members: number;
	subjects: number;
	drafts: number;
	dialogueMessages: number;
	statements: number;
	antecedents: number;
	skippedDowngrades: number;
	verificationErrors: string[];
}

export async function runMigration(options: MigrationOptions = {}): Promise<MigrationStats> {
	const dryRun = options.dryRun ?? false;
	const backupFile = options.backupFile;
	const verify = options.verify ?? false;
	const prisma = options.client ?? createPrismaClient();

	console.log(`[Migration] Démarrage de la migration JSON Engagement -> Tables relationnelles`);
	console.log(
		`[Migration] Options : dryRun = ${dryRun}, verify = ${verify}, backup = ${backupFile || 'aucun'}`
	);

	const engagements = await prisma.engagement.findMany();
	console.log(`[Migration] ${engagements.length} engagements trouvés dans la table 'engagements'`);

	if (backupFile) {
		const backupPath = path.resolve(process.cwd(), backupFile);
		const dir = path.dirname(backupPath);
		if (!fs.existsSync(dir)) {
			fs.mkdirSync(dir, { recursive: true });
		}
		fs.writeFileSync(backupPath, JSON.stringify(engagements, null, 2), 'utf-8');
		console.log(`[Migration] Sauvegarde effectuée dans ${backupPath}`);
	}

	const stats: MigrationStats = {
		projects: 0,
		members: 0,
		subjects: 0,
		drafts: 0,
		dialogueMessages: 0,
		statements: 0,
		antecedents: 0,
		skippedDowngrades: 0,
		verificationErrors: []
	};

	for (const eng of engagements) {
		console.log(`[Migration] Traitement de l'engagement ${eng.id} ("${eng.title}")`);

		const strategy = eng.strategy || '{}';
		const participants: Array<Record<string, any>> = safeParseJson(eng.participants, []);
		const subjects: Array<Record<string, any>> = safeParseJson(eng.subjects, []);
		const drafts: Record<string, Record<string, any>> = safeParseJson(eng.drafts, {});
		const statements: Array<Record<string, any>> = safeParseJson(eng.statements, []);
		const dialogueMessages: Array<Record<string, any>> = safeParseJson(eng.dialogueMessages, []);

		// 1. Projet (conservation des defaultSubjectId / defaultDocId existants s'ils sont déjà définis)
		if (!dryRun) {
			const existingProject = await prisma.project.findUnique({
				where: { id: eng.id },
				select: { defaultSubjectId: true, defaultDocId: true }
			});
			await prisma.project.upsert({
				where: { id: eng.id },
				create: {
					id: eng.id,
					title: eng.title,
					shortName: eng.shortName,
					type: eng.type,
					badge: eng.badge,
					description: eng.description,
					defaultSubjectId: eng.defaultSubjectId || null,
					defaultDocId: eng.defaultDocId || null,
					status: eng.status || 'active',
					strategy,
					version: 1
				},
				update: {
					title: eng.title,
					shortName: eng.shortName,
					type: eng.type,
					badge: eng.badge,
					description: eng.description,
					defaultSubjectId: existingProject?.defaultSubjectId ?? eng.defaultSubjectId ?? null,
					defaultDocId: existingProject?.defaultDocId ?? eng.defaultDocId ?? null,
					status: eng.status || 'active',
					strategy
				}
			});
		}
		stats.projects++;

		// 2. Membres / Participants (support participants email pré-compte #61 / #76)
		for (const p of participants) {
			const email = normalizeEmail(p.email);
			const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : null;
			const explicitId =
				typeof p.userId === 'string' && p.userId.trim()
					? p.userId.trim()
					: typeof p.id === 'string' && p.id.trim()
						? p.id.trim()
						: null;

			if (!explicitId && !email) continue;

			const role = typeof p.role === 'string' && p.role ? p.role : 'contributor';
			const domains = JSON.stringify(Array.isArray(p.domains) ? p.domains : []);

			if (!dryRun) {
				// Vérifier d'abord si un membre avec cet e-mail existe déjà sur le projet (éviter doublon pending:email vs userId)
				const existingByEmail = email
					? await prisma.projectMember.findFirst({
							where: { projectId: eng.id, email }
						})
					: null;
				const targetUserId = existingByEmail?.userId || explicitId || `pending:${email}`;

				await prisma.projectMember.upsert({
					where: {
						projectId_userId: {
							projectId: eng.id,
							userId: targetUserId
						}
					},
					create: {
						projectId: eng.id,
						userId: targetUserId,
						name,
						email,
						role,
						domains
					},
					update: {
						name: name ?? existingByEmail?.name ?? undefined,
						email: email ?? existingByEmail?.email ?? undefined,
						role,
						domains
					}
				});
			}
			stats.members++;
		}

		// 3. Sujets (avec garde anti-rétrogradation pour ne jamais écraser L3+ ou Decision)
		const validSubjectIds = new Set<string>();
		for (const s of subjects) {
			const subjectId = typeof s.id === 'string' ? s.id : '';
			if (!subjectId) continue;
			validSubjectIds.add(subjectId);

			const sectionRef = s.section_ref || s.sectionRef || '§0.0';
			const name = s.name || 'Sujet sans titre';
			const domain = s.domain || 'general';
			const incomingProblem = s.problemStatement || s.problem_statement || '';
			const incomingLevel = s.level || s.maturityLevel || 'L0_named';
			const incomingStatus = s.deliberationStatus || 'open';
			const waitingForRole = s.waiting_for_role || s.waitingForRole || 'lead_architect';
			const relativeEffort = s.relative_effort || s.relativeEffort || 'M';
			const blockingCount = s.blocking_count ?? s.blockingCount ?? 0;
			const unlocksCount = s.unlocks_count ?? s.unlocksCount ?? 0;
			const incomingReqRefs = JSON.stringify(
				Array.isArray(s.requirement_refs || s.requirementRefs || s.requirement_ids || s.requirementIds)
					? s.requirement_refs || s.requirementRefs || s.requirement_ids || s.requirementIds
					: []
			);
			const incomingDependsOn = JSON.stringify(
				Array.isArray(s.depends_on || s.dependsOn || s.depends_on_subject_ids || s.dependsOnSubjectIds)
					? s.depends_on || s.dependsOn || s.depends_on_subject_ids || s.dependsOnSubjectIds
					: []
			);
			const incomingNature = typeof s.nature === 'string' ? s.nature : null;
			const incomingSingleOptionRationale =
				typeof (s.singleOptionRationale || s.single_option_rationale) === 'string'
					? s.singleOptionRationale || s.single_option_rationale
					: null;

			if (!dryRun) {
				const existing = await prisma.subject.findUnique({
					where: { id: subjectId },
					include: { decision: { select: { id: true, arbiterRole: true } } }
				});

				if (existing) {
					const existingRank = maturityRank(existing.maturityLevel);
					const incomingRank = maturityRank(incomingLevel);
					const hasHigherRelationalState =
						existingRank > incomingRank ||
						existingRank >= maturityRank('L3_decided') ||
						Boolean(existing.decision);

					if (existingRank > incomingRank || (existing.decision && incomingRank < maturityRank('L3_decided'))) {
						stats.skippedDowngrades++;
					}

					const finalMaturityLevel = hasHigherRelationalState
						? existing.maturityLevel
						: incomingLevel;
					const finalDeliberationStatus = hasHigherRelationalState
						? existing.deliberationStatus
						: incomingStatus;
					const finalProblemStatement =
						existing.problemStatement && existing.problemStatement.trim().length > 0
							? existing.problemStatement
							: incomingProblem;
					const finalReqRefs =
						existing.requirementRefs && existing.requirementRefs !== '[]'
							? existing.requirementRefs
							: incomingReqRefs;
					const finalDependsOn =
						existing.dependsOn && existing.dependsOn !== '[]'
							? existing.dependsOn
							: incomingDependsOn;

					await prisma.subject.update({
						where: { id: subjectId },
						data: {
							sectionRef,
							name,
							domain,
							problemStatement: finalProblemStatement,
							maturityLevel: finalMaturityLevel,
							deliberationStatus: finalDeliberationStatus,
							waitingForRole,
							requirementRefs: finalReqRefs,
							nature: existing.nature ?? incomingNature,
							dependsOn: finalDependsOn,
							singleOptionRationale:
								existing.singleOptionRationale ?? incomingSingleOptionRationale,
							relativeEffort,
							blockingCount,
							unlocksCount
						}
					});
				} else {
					await prisma.subject.create({
						data: {
							id: subjectId,
							projectId: eng.id,
							sectionRef,
							name,
							domain,
							problemStatement: incomingProblem,
							maturityLevel: incomingLevel,
							deliberationStatus: incomingStatus,
							waitingForRole,
							requirementRefs: incomingReqRefs,
							nature: incomingNature,
							dependsOn: incomingDependsOn,
							singleOptionRationale: incomingSingleOptionRationale,
							relativeEffort,
							blockingCount,
							unlocksCount,
							version: 1
						}
					});
				}
			}
			stats.subjects++;
		}

		// 4. Brouillons télégraphiques & spécifications détaillées (SubjectDraft 1:1)
		if (!dryRun) {
			const dbSubjects = await prisma.subject.findMany({
				where: { projectId: eng.id },
				select: { id: true }
			});
			for (const row of dbSubjects) validSubjectIds.add(row.id);
		}

		for (const [subjectId, draft] of Object.entries(drafts || {})) {
			if (!draft || typeof draft !== 'object') continue;
			if (!validSubjectIds.has(subjectId)) continue;

			const incomingSpec =
				typeof draft.detailedSpec === 'string'
					? draft.detailedSpec
					: typeof draft.detailed_spec === 'string'
						? draft.detailed_spec
						: null;
			const incomingVarianteB = draft.varianteB ?? draft.variante_b ?? null;
			const incomingIsProvisional = Boolean(draft.isProvisional ?? draft.is_provisional ?? true);

			if (!dryRun) {
				const existingDraft = await prisma.subjectDraft.findUnique({
					where: { subjectId },
					select: { detailedSpec: true }
				});
				await prisma.subjectDraft.upsert({
					where: { subjectId },
					create: {
						subjectId,
						isProvisional: incomingIsProvisional,
						retenu: JSON.stringify(Array.isArray(draft.retenu) ? draft.retenu : []),
						suppose: JSON.stringify(Array.isArray(draft.suppose) ? draft.suppose : []),
						conflit: JSON.stringify(Array.isArray(draft.conflit) ? draft.conflit : []),
						manque: JSON.stringify(Array.isArray(draft.manque) ? draft.manque : []),
						varianteB: incomingVarianteB ? JSON.stringify(incomingVarianteB) : null,
						expertQuestions: JSON.stringify(
							Array.isArray(draft.expertQuestions) ? draft.expertQuestions : []
						),
						expertAnswers: JSON.stringify(
							draft.expertAnswers && typeof draft.expertAnswers === 'object'
								? draft.expertAnswers
								: {}
						),
						detailedSpec: incomingSpec,
						updatedBy: typeof draft.updatedBy === 'string' ? draft.updatedBy : null,
						version: 1
					},
					update: {
						isProvisional: incomingIsProvisional,
						retenu: JSON.stringify(Array.isArray(draft.retenu) ? draft.retenu : []),
						suppose: JSON.stringify(Array.isArray(draft.suppose) ? draft.suppose : []),
						conflit: JSON.stringify(Array.isArray(draft.conflit) ? draft.conflit : []),
						manque: JSON.stringify(Array.isArray(draft.manque) ? draft.manque : []),
						varianteB: incomingVarianteB ? JSON.stringify(incomingVarianteB) : null,
						expertQuestions: JSON.stringify(
							Array.isArray(draft.expertQuestions) ? draft.expertQuestions : []
						),
						expertAnswers: JSON.stringify(
							draft.expertAnswers && typeof draft.expertAnswers === 'object'
								? draft.expertAnswers
								: {}
						),
						detailedSpec:
							existingDraft?.detailedSpec && existingDraft.detailedSpec.trim().length > 0
								? existingDraft.detailedSpec
								: incomingSpec,
						updatedBy: typeof draft.updatedBy === 'string' ? draft.updatedBy : null
					}
				});
			}
			stats.drafts++;
		}

		// 5. Messages de dialogue (DialogueMessage)
		for (let idx = 0; idx < dialogueMessages.length; idx++) {
			const msg = dialogueMessages[idx];
			if (!msg || typeof msg !== 'object') continue;
			const msgId = typeof msg.id === 'string' && msg.id.trim() ? msg.id.trim() : `${eng.id}-msg-${idx}`;
			const msgSubjectId =
				typeof msg.subjectId === 'string' && validSubjectIds.has(msg.subjectId)
					? msg.subjectId
					: null;
			const channel = typeof msg.channel === 'string' && msg.channel ? msg.channel : 'internal';
			const author = String(msg.author || msg.senderName || msg.sender || 'Participant');
			const role = String(msg.role || msg.senderRole || 'contributor');
			const content = String(msg.content || msg.text || '');
			const timestamp = String(msg.timestamp || msg.createdAt || new Date().toISOString());
			const isAi = Boolean(msg.isAi ?? false);

			if (!dryRun) {
				await prisma.dialogueMessage.upsert({
					where: { id: msgId },
					create: {
						id: msgId,
						projectId: eng.id,
						subjectId: msgSubjectId,
						channel,
						author,
						role,
						content,
						timestamp,
						isAi
					},
					update: {
						subjectId: msgSubjectId,
						channel,
						author,
						role,
						content,
						timestamp,
						isAi
					}
				});
			}
			stats.dialogueMessages++;
		}

		// 6. Énoncés (Statements — passe 1 pour garantir l'existence de tous les IDs)
		for (const stmt of statements) {
			const stmtId = stmt.id;
			if (!stmtId) continue;

			const subjectId =
				typeof stmt.subjectId === 'string' && validSubjectIds.has(stmt.subjectId)
					? stmt.subjectId
					: null;
			const section = stmt.section || '§0.0';
			const subjectRef = stmt.triplet?.subject || stmt.subjectRef || 'system';
			const predicate = stmt.triplet?.predicate || stmt.predicate || 'requires';
			const value = String(stmt.triplet?.value ?? stmt.value ?? '');
			const unit = stmt.triplet?.unit || stmt.unit || null;
			const basedOn = JSON.stringify(stmt.justification?.basedOn || stmt.basedOn || []);
			const appliedRule = stmt.justification?.appliedRule || stmt.appliedRule || null;
			const author = stmt.authority?.author || stmt.author || 'system';
			const role = stmt.authority?.role || stmt.role || 'lead_architect';
			const productionMode = stmt.authority?.productionMode || stmt.productionMode || 'human-authored';
			const incomingConfidence = stmt.maturity?.confidence || stmt.confidence || 'assumed';
			const subjectLevel = stmt.maturity?.subjectLevel || stmt.subjectLevel || 'L1_framed';
			const consequences = stmt.revisability?.consequencesIfInvalidated || stmt.consequences || null;
			const status = stmt.status || 'active';

			if (!dryRun) {
				const existingStmt = await prisma.statement.findUnique({
					where: { id: stmtId },
					select: { confidence: true }
				});
				const finalConfidence =
					existingStmt?.confidence === 'verified' ? 'verified' : incomingConfidence;

				await prisma.statement.upsert({
					where: { id: stmtId },
					create: {
						id: stmtId,
						projectId: eng.id,
						subjectId,
						section,
						subjectRef,
						predicate,
						value,
						unit,
						basedOn,
						appliedRule,
						author,
						role,
						productionMode,
						confidence: incomingConfidence,
						subjectLevel,
						consequences,
						status,
						version: 1
					},
					update: {
						subjectId,
						section,
						subjectRef,
						predicate,
						value,
						unit,
						basedOn,
						appliedRule,
						author,
						role,
						productionMode,
						confidence: finalConfidence,
						subjectLevel,
						consequences,
						status
					}
				});
			}
			stats.statements++;
		}

		// 7. Antécédents (passe 2 après insertion de tous les énoncés)
		for (const stmt of statements) {
			const stmtId = stmt.id;
			if (!stmtId) continue;
			const antecedentList: string[] = stmt.revisability?.antecedents || stmt.antecedentIds || [];
			for (const antId of antecedentList) {
				if (!dryRun) {
					const exists = await prisma.statement.findUnique({ where: { id: antId } });
					if (exists) {
						await prisma.statementAntecedent.upsert({
							where: {
								statementId_antecedentId: {
									statementId: stmtId,
									antecedentId: antId
								}
							},
							create: {
								statementId: stmtId,
								antecedentId: antId
							},
							update: {}
						});
						stats.antecedents++;
					}
				} else {
					stats.antecedents++;
				}
			}
		}

		// 8. Vérification d'intégrité si demandée (--verify)
		if (verify && !dryRun) {
			const dbProject = await prisma.project.findUnique({
				where: { id: eng.id },
				include: {
					members: true,
					subjects: { include: { draft: true } },
					dialogueMessages: true,
					statements: true
				}
			});
			if (!dbProject) {
				stats.verificationErrors.push(`Projet manquant après migration : ${eng.id}`);
				continue;
			}
			if (eng.defaultSubjectId && !dbProject.defaultSubjectId) {
				stats.verificationErrors.push(
					`defaultSubjectId manquant sur ${eng.id} (attendu: ${eng.defaultSubjectId})`
				);
			}
			for (const p of participants) {
				const email = normalizeEmail(p.email);
				const id = p.userId || p.id;
				if (!id && !email) continue;
				const foundMember = dbProject.members.find(
					(m: { userId: string; email: string | null }) =>
						(id && m.userId === id) || (email && m.email === email)
				);
				if (!foundMember) {
					stats.verificationErrors.push(
						`Membre manquant sur ${eng.id} : ${id || email}`
					);
				}
			}
			for (const s of subjects) {
				if (!s.id) continue;
				const dbSub = dbProject.subjects.find(
					(sub: { id: string; draft: { varianteB?: string | null } | null }) => sub.id === s.id
				);
				if (!dbSub) {
					stats.verificationErrors.push(`Sujet manquant sur ${eng.id} : ${s.id}`);
					continue;
				}
				const jsonDraft = drafts[s.id];
				if (jsonDraft && !dbSub.draft) {
					stats.verificationErrors.push(`SubjectDraft manquant pour ${s.id}`);
				} else if (jsonDraft && (jsonDraft.varianteB || jsonDraft.variante_b) && !dbSub.draft?.varianteB) {
					stats.verificationErrors.push(`SubjectDraft.varianteB manquant pour ${s.id}`);
				}
			}
			if (dbProject.dialogueMessages.length < dialogueMessages.length) {
				stats.verificationErrors.push(
					`DialogueMessages incomplets sur ${eng.id} : ${dbProject.dialogueMessages.length} < ${dialogueMessages.length}`
				);
			}
			if (dbProject.statements.length < statements.length) {
				stats.verificationErrors.push(
					`Statements incomplets sur ${eng.id} : ${dbProject.statements.length} < ${statements.length}`
				);
			}
		}
	}

	console.log(`[Migration] Terminée ! Statistiques :`, stats);
	return stats;
}

// Exécution directe CLI
if (
	process.argv[1] &&
	(process.argv[1].endsWith('migrate-json-engagements.ts') ||
		process.argv[1].endsWith('migrate-engagement-ssot.ts'))
) {
	const args = process.argv.slice(2);
	const dryRun = args.includes('--dry-run');
	const verify = args.includes('--verify');
	const backupIndex = args.indexOf('--backup');
	const backupFile = backupIndex !== -1 ? args[backupIndex + 1] : undefined;

	runMigration({ dryRun, backupFile, verify })
		.then((stats) => {
			if (stats.verificationErrors.length > 0) {
				console.error(`[Migration] Échecs de vérification :`, stats.verificationErrors);
				process.exit(1);
			}
			process.exit(0);
		})
		.catch((err) => {
			console.error(`[Migration] Erreur fatale :`, err);
			process.exit(1);
		});
}
