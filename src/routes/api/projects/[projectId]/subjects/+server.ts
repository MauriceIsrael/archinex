import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { listSubjects, createSubject } from '$lib/server/projects/projectsDb';
import { resolveProjectSubjectsMaturity } from '$lib/server/projects/maturitySelector';
import { CreateSubjectSchema } from '$lib/schemas/projectApiSchemas';
import { getActorFromEvent } from '$lib/server/projects/actorHelper';
import { authorizeProjectAccess } from '$lib/server/projects/projectAccess';

export const GET: RequestHandler = async (event) => {
	const auth = await authorizeProjectAccess(event, event.params.projectId);
	if (auth.error) return auth.error;
	const { params } = event;

	try {
		const [rawSubjects, maturityMap] = await Promise.all([
			listSubjects(params.projectId),
			resolveProjectSubjectsMaturity([params.projectId])
		]);
		const subjects = rawSubjects.map((s) => {
			const snap = maturityMap.get(s.id);
			if (!snap) return s;
			return {
				...s,
				maturityLevel: snap.level,
				awaitingReview: snap.awaitingReview,
				deliberationStatus: snap.awaitingReview ? 'awaiting_review' : s.deliberationStatus
			};
		});
		return json({ subjects });
	} catch (err: any) {
		return json({ error: err.message || 'Internal server error' }, { status: 500 });
	}
};

export const POST: RequestHandler = async (event) => {
	const { params } = event;
	const auth = await authorizeProjectAccess(event, params.projectId);
	if (auth.error) return auth.error;
	try {
		const body = await event.request.json();
		const parsed = CreateSubjectSchema.safeParse(body);
		if (!parsed.success) {
			return json({ error: 'Validation failed', details: parsed.error.format() }, { status: 400 });
		}

		const actor = getActorFromEvent(event);
		const subject = await createSubject(params.projectId, parsed.data, actor);
		return json({ subject }, { status: 201 });
	} catch (err: any) {
		return json({ error: err.message || 'Internal server error' }, { status: 500 });
	}
};
