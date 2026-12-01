import { json, type RequestEvent } from '@sveltejs/kit';
import { prisma } from '../prisma';
import type { Session } from '../../../app.d.ts';

/**
 * Retourne l'ensemble des identifiants de projets/engagements accessibles par l'utilisateur connecté,
 * ou `null` si l'utilisateur est administrateur (accès complet à tous les projets).
 * Même règle que `authorizeProjectAccess` : admin, membre `ProjectMember` ou participant par e-mail.
 */
export async function getAccessibleProjectIds(session: Session): Promise<Set<string> | null> {
	if (session.user.role === 'admin') {
		return null;
	}

	const email = session.user.email?.toLowerCase();
	const memberships = await prisma.projectMember.findMany({
		where: {
			OR: [
				{ userId: session.user.id },
				...(email ? [{ email }] : [])
			]
		},
		select: { projectId: true }
	});

	return new Set<string>(memberships.map((m) => m.projectId));
}

/**
 * Accès d'un utilisateur connecté à un projet : admin ou membre `ProjectMember` (rattaché par userId ou par e-mail
 * pour les participants saisis avant création de compte, #61 / #386).
 */
export async function authorizeProjectAccess(event: RequestEvent, projectId: string) {
	const session = event.locals?.session;
	if (!session?.user) {
		return { error: json({ status: 'error', error: 'Non authentifié : session requise' }, { status: 401 }) };
	}
	const project = await prisma.project.findUnique({ where: { id: projectId }, include: { members: true } });
	if (!project || project.status === 'deleted') {
		return { error: json({ status: 'error', error: `Projet ${projectId} introuvable` }, { status: 404 }) };
	}
	const email = session.user.email?.toLowerCase();
	if (
		session.user.role === 'admin' ||
		project.members.some(
			(m) => m.userId === session.user.id || (email && m.email?.toLowerCase() === email)
		)
	) {
		return { session, project };
	}

	return { error: json({ status: 'error', error: 'forbidden', reason: 'Réservé aux membres du projet' }, { status: 403 }) };
}

/** Le créateur d'un espace en devient membre (Lead Architect) : sans cela il ne peut pas y enregistrer ses données. */
export async function addCreatorAsMember(projectId: string, userId: string) {
	await prisma.projectMember.upsert({
		where: { projectId_userId: { projectId, userId } },
		create: { projectId, userId, role: 'lead_architect', domains: '[]' },
		update: {}
	});
}
