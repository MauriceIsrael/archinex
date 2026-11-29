import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import {
	getSubject,
	ensureSubjectExists,
	updateSubject,
	deleteSubject,
	ConcurrencyConflictError
} from '$lib/server/projects/projectsDb';
import { UpdateSubjectSchema } from '$lib/schemas/projectApiSchemas';
import { resolveProjectActor } from '$lib/server/projects/actorHelper';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';
import { computeSubjectMaturity, recomputeAndSyncSubjectMaturity } from '$lib/server/projects/maturitySelector';
import { z } from 'zod';

export const GET: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;
	const { params } = event;

	try {
		let subject = await getSubject(params.projectId, params.subjectId);
		if (!subject) {
			subject = await ensureSubjectExists(params.projectId, params.subjectId);
		}
		const actor = await resolveProjectActor(event, params.projectId);
		const snapshot = await computeSubjectMaturity({
			projectId: params.projectId,
			subjectId: params.subjectId,
			actor,
			includeSemanticClassification: false,
			syncDbIfDrifted: false
		});
		return json({
			subject: {
				...subject,
				maturityLevel: snapshot.level,
				awaitingReview: snapshot.awaitingReview,
				deliberationStatus: snapshot.awaitingReview ? 'awaiting_review' : subject.deliberationStatus
			},
			maturityResult: snapshot.maturityResult,
			criteriaReport: snapshot.criteriaReport
		});
	} catch (err: any) {
		return json({ error: err.message || 'Internal server error' }, { status: 500 });
	}
};

export const PATCH: RequestHandler = async (event) => {
	const { params } = event;
	const auth = await authorizeProjectAccess(event, params.projectId);
	if (auth.error) return auth.error;
	try {
		const body = await event.request.json();
		const parsed = UpdateSubjectSchema.safeParse(body);
		if (!parsed.success) {
			return json({ error: 'Validation failed', details: parsed.error.format() }, { status: 400 });
		}
		// L3 s'obtient uniquement par l'arbitrage formel (POST …/decision), qui enregistre la décision.
		if (parsed.data.maturityLevel === 'L3_decided') {
			return json(
				{ error: "Le niveau L3 (décidé) s'obtient uniquement par l'arbitrage formel du sujet (POST …/decision).", code: 'FORMAL_DECISION_REQUIRED' },
				{ status: 422 }
			);
		}
		const actor = await resolveProjectActor(event, params.projectId);
		if (parsed.data.maturityLevel && ['L4_specified', 'L5_archived'].includes(parsed.data.maturityLevel)) {
			const isLeadOrAdmin =
				actor.role === 'lead_architect' ||
				actor.role === 'Lead Architect' ||
				actor.role === 'admin';
			if (!isLeadOrAdmin) {
				return json(
					{
						error: "Seul le Lead Architect peut homologuer ou archiver un sujet au jalon L4/L5.",
						code: 'LEAD_ARCHITECT_REQUIRED'
					},
					{ status: 403 }
				);
			}
			const currentSubj = await getSubject(params.projectId, params.subjectId);
			if (currentSubj && !['L3_decided', 'L4_specified', 'L5_archived'].includes(currentSubj.maturityLevel)) {
				return json(
					{ error: "Le niveau L3 (décidé) préalable est requis avant d'homologuer ou d'archiver (L4/L5).", code: 'FORMAL_DECISION_REQUIRED' },
					{ status: 422 }
				);
			}
		}

		await ensureSubjectExists(params.projectId, params.subjectId);
		const updated = await updateSubject(params.projectId, params.subjectId, parsed.data, actor);
		const snapshot = await recomputeAndSyncSubjectMaturity(params.projectId, params.subjectId, actor);
		return json({
			subject: {
				...updated,
				maturityLevel: snapshot.level,
				awaitingReview: snapshot.awaitingReview,
				deliberationStatus: snapshot.awaitingReview ? 'awaiting_review' : updated.deliberationStatus,
				version: snapshot.subjectVersion
			},
			maturityResult: snapshot.maturityResult,
			criteriaReport: snapshot.criteriaReport
		});
	} catch (err: any) {
		if (err instanceof ConcurrencyConflictError) {
			return json(
				{
					error: err.message,
					currentVersion: err.currentVersion,
					expectedVersion: err.expectedVersion,
					currentData: err.currentData
				},
				{ status: 409 }
			);
		}
		return json({ error: err.message || 'Internal server error' }, { status: 500 });
	}
};

const DeleteSubjectSchema = z.object({
	expectedVersion: z.number().int().positive()
});

export const DELETE: RequestHandler = async (event) => {
	const { params } = event;
	const auth = await authorizeProjectAccess(event, params.projectId);
	if (auth.error) return auth.error;
	try {
		let expectedVersion = 1;
		const queryVer = event.url.searchParams.get('expectedVersion');
		if (queryVer) {
			expectedVersion = parseInt(queryVer, 10);
		} else {
			const body = await event.request.json().catch(() => ({}));
			const parsed = DeleteSubjectSchema.safeParse(body);
			if (parsed.success) {
				expectedVersion = parsed.data.expectedVersion;
			}
		}

		const actor = await resolveProjectActor(event, params.projectId);
		const result = await deleteSubject(params.projectId, params.subjectId, expectedVersion, actor);
		return json(result);
	} catch (err: any) {
		if (err instanceof ConcurrencyConflictError) {
			return json(
				{
					error: err.message,
					currentVersion: err.currentVersion,
					expectedVersion: err.expectedVersion,
					currentData: err.currentData
				},
				{ status: 409 }
			);
		}
		return json({ error: err.message || 'Internal server error' }, { status: 500 });
	}
};
