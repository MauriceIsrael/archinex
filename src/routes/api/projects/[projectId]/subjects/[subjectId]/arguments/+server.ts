import { json } from '@sveltejs/kit';
import { getApplicableFrameworks } from '$lib/server/compliance/complianceService';
import type { RequestHandler } from './$types';
import { prisma } from '$lib/server/prisma';
import { listArguments, createArgument } from '$lib/server/projects/debateDb';
import { ensureSubjectExists } from '$lib/server/projects/projectsDb';
import { CreateArgumentSchema } from '$lib/schemas/debateApiSchemas';
import { getActorInfo } from '$lib/server/projects/actorHelper';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { doctrineService } from '$lib/server/doctrine/doctrineService';
import { extractMentions } from '$lib/domain/debate';
import { invokeSpecificAgent } from '$lib/server/agents/debateOrchestrator';
import { recomputeAndSyncSubjectMaturity } from '$lib/server/projects/maturitySelector';

export const GET: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;
	const { params, url } = event;

	const { subjectId } = params;
	const optionId = url.searchParams.get('optionId');

	try {
		const args = await listArguments(subjectId, optionId);
		return json(args);
	} catch (err: any) {
		return json({ message: err.message }, { status: 500 });
	}
};

export const POST: RequestHandler = async (event) => {
	const { params, request } = event;
	const { projectId, subjectId } = params;
	const auth = await authorizeProjectAccess(event, projectId);
	if (auth.error) return auth.error;
	const body = await request.json();
	const parsed = CreateArgumentSchema.safeParse(body);

	if (!parsed.success) {
		return json({ message: 'Validation invalide', errors: parsed.error.format() }, { status: 400 });
	}

	const actor = getActorInfo(event);

	// S'assurer de la présence du sujet dans la base relationnelle
	const subject = await ensureSubjectExists(projectId, subjectId);

	// Récupérer doctrine context pour vérifier les kbRefs (LLMOps exige le sujet interrogé)
	let allowedKbRefs: string[] = [];
	try {
		const docCtx = await doctrineService.getDoctrineContext({
			topics: [subject.name],
			domains: subject.domain ? [subject.domain] : [],
			frameworks: await getApplicableFrameworks(subject.projectId)
		});
		if (docCtx && Array.isArray(docCtx.items)) {
			allowedKbRefs = docCtx.items.map((i: any) => i.id);
		}
	} catch (err) {
		// Pas bloquant si doctrine inaccessible
	}

	// Extraire les mentions (#base et @agent)
	const mentions = extractMentions(`${parsed.data.claim} ${parsed.data.grounds}`);
	const combinedKbRefs = Array.from(new Set([...(parsed.data.kbRefs || []), ...mentions.kbRefs]));

	// Enrichir allowedKbRefs pour inclure les doctrines locales du corpus
	try {
		const projectDocs = await prisma.corpusDocument.findMany({ select: { id: true, inducedRules: true } });
		for (const doc of projectDocs) {
			allowedKbRefs.push(doc.id);
			try {
				const rules = JSON.parse(doc.inducedRules || '[]');
				for (const r of rules) if (r.id) allowedKbRefs.push(r.id);
			} catch {}
		}
	} catch {}

	try {
		const argId = `arg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
		const created = await createArgument(
			subjectId,
			{
				id: argId,
				...parsed.data,
				kbRefs: combinedKbRefs,
				authorKind: 'human'
			},
			actor,
			allowedKbRefs.length > 0 ? allowedKbRefs : undefined
		);

		// Si un ou plusieurs agents sont mentionnés (@challenger, @proposer, @verifier, @synthesizer),
		// déclencher l'agent visé dans le fil du sujet courant
		const triggeredAgentArguments: any[] = [];
		for (const agentRole of mentions.agentMentions) {
			try {
				const agentResults = await invokeSpecificAgent(
					subjectId,
					agentRole,
					`${parsed.data.claim} - ${parsed.data.grounds}`,
					actor
				);
				triggeredAgentArguments.push(...agentResults);
			} catch (agentErr) {
				console.warn(`[Agent Trigger] Échec invocation @${agentRole}:`, agentErr);
			}
		}

		const maturity = await recomputeAndSyncSubjectMaturity(projectId, subjectId, actor);
		return json(
			{
				...created,
				triggeredAgentArguments,
				subjectLevel: maturity.level,
				awaitingReview: maturity.awaitingReview,
				maturityResult: maturity.maturityResult
			},
			{ status: 201 }
		);
	} catch (err: any) {
		return json({ message: err.message }, { status: 400 });
	}
};
