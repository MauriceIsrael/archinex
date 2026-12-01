import type { RequestEvent } from '@sveltejs/kit';
import type { ActorInfo } from './projectsDb';
import { prisma } from '../prisma';

export function getActorFromEvent(event: RequestEvent): ActorInfo {
	const sessionUser = event.locals?.session?.user;

	const userId =
		event.request.headers.get('x-user-id') ||
		sessionUser?.id ||
		'lead-architect';

	const role =
		event.request.headers.get('x-user-role') ||
		sessionUser?.role ||
		'lead_architect';

	const productionMode =
		event.request.headers.get('x-production-mode') ||
		'human-authored';

	const domainsHeader = event.request.headers.get('x-user-domains');
	let domains: string[] | undefined = undefined;
	if (domainsHeader) {
		try {
			domains = JSON.parse(domainsHeader);
		} catch {
			domains = domainsHeader.split(',').map((d) => d.trim());
		}
	} else if ((sessionUser as any)?.domains) {
		domains = (sessionUser as any).domains;
	}

	const isCuidOrTechnical = (val: string) =>
		/^c[a-z0-9]{20,32}$/i.test(val) || /^usr_[a-z0-9_-]+$/i.test(val);

	const userName =
		event.request.headers.get('x-user-name') ||
		sessionUser?.name ||
		sessionUser?.email ||
		(userId && !isCuidOrTechnical(userId) ? userId : undefined);

	return {
		userId,
		role,
		productionMode,
		domains,
		userName
	};
}

/**
 * Acteur d'une requête dans le contexte d'un projet : le rôle d'architecte d'une personne connectée vient de sa
 * fiche participant dans l'espace (retrouvée par son e-mail) ou de `project_members`, pas de son rôle applicatif (`admin` / `user`).
 * Un rôle fourni explicitement par en-tête (scripts, tests) prime.
 */
export async function resolveProjectActor(event: RequestEvent, projectId: string): Promise<ActorInfo> {
	const actor = getActorFromEvent(event);
	const sessionUser = event.locals?.session?.user;
	const email = sessionUser?.email?.toLowerCase();
	const userId = sessionUser?.id;
	if (event.request.headers.get('x-user-role')) return actor;
	try {
		if (userId || email) {
			const member = await prisma.projectMember.findFirst({
				where: {
					projectId,
					OR: [
						...(userId ? [{ userId }] : []),
						...(email ? [{ email }] : [])
					]
				}
			});
			if (member?.role) return { ...actor, role: member.role };
		}
	} catch {
		// membres illisibles : on garde le rôle de session
	}
	return actor;
}

export function getActorInfo(input: RequestEvent | Request): ActorInfo {
	if ('request' in input) {
		return getActorFromEvent(input as RequestEvent);
	}
	const req = input as Request;
	const domainsHeader = req.headers.get('x-user-domains');
	let domains: string[] | undefined = undefined;
	if (domainsHeader) {
		try {
			domains = JSON.parse(domainsHeader);
		} catch {
			domains = domainsHeader.split(',').map((d) => d.trim());
		}
	}
	const userId = req.headers.get('x-user-id') || 'lead-architect';
	const isCuidOrTechnical = (val: string) =>
		/^c[a-z0-9]{20,32}$/i.test(val) || /^usr_[a-z0-9_-]+$/i.test(val);
	const userName =
		req.headers.get('x-user-name') ||
		(userId && !isCuidOrTechnical(userId) ? userId : undefined);

	return {
		userId,
		role: req.headers.get('x-user-role') || 'lead_architect',
		productionMode: req.headers.get('x-production-mode') || 'human-authored',
		domains,
		userName
	};
}
