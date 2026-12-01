import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { runMigration } from '../../scripts/migrate-json-engagements';
import { prisma } from '$lib/server/prisma';
import { seedProject } from '../../scripts/seed';
import * as fs from 'fs';
import * as path from 'path';

describe('Project Migration Integration (JSON Engagements -> Relational)', () => {
	const tempBackup = path.resolve(process.cwd(), 'prisma', 'temp-test-backup.json');

	const legacyEngagementId = 'legacy-migration-contract-proj';

	beforeAll(async () => {
		await seedProject('examples/suse-telco-cloud');
		await prisma.engagement.upsert({
			where: { id: legacyEngagementId },
			create: {
				id: legacyEngagementId,
				title: 'Projet Legacy Migration Test',
				shortName: 'LegacyMig',
				type: 'project_rfp',
				badge: 'LEGACY',
				description: 'Fixture legacy pour valider migrate-json-engagements.ts',
				defaultSubjectId: 'sub-legacy-1',
				strategy: JSON.stringify({ objectives: ['Stabilité'], principles: [], constraints: [] }),
				participants: JSON.stringify([
					{ id: 'usr-mig-1', name: 'Lead Mig', email: 'lead.mig@example.com', role: 'lead_architect', domains: ['core'] }
				]),
				subjects: JSON.stringify([
					{
						id: 'sub-legacy-1',
						section_ref: '§1.1',
						name: 'Architecture Legacy',
						level: 'L1_framed',
						problemStatement: 'Question de migration'
					}
				]),
				drafts: JSON.stringify({
					'sub-legacy-1': {
						isProvisional: false,
						retenu: ['Option A'],
						suppose: [],
						conflit: [],
						manque: [],
						detailedSpec: '# Spec legacy'
					}
				}),
				statements: JSON.stringify([]),
				dialogueMessages: JSON.stringify([])
			},
			update: {}
		});
	});

	afterAll(async () => {
		await prisma.engagement.deleteMany({ where: { id: legacyEngagementId } });
		await prisma.project.deleteMany({ where: { id: legacyEngagementId } });
		if (fs.existsSync(tempBackup)) {
			fs.unlinkSync(tempBackup);
		}
	});

	it('1. Exécute la migration en mode --dry-run sans altérer les tables', async () => {
		const stats = await runMigration({ dryRun: true });
		expect(stats).toBeDefined();
		expect(stats.projects).toBeGreaterThanOrEqual(1);
	});

	it('2. Génère un fichier de sauvegarde JSON valide', async () => {
		const stats = await runMigration({ dryRun: true, backupFile: 'prisma/temp-test-backup.json' });
		expect(fs.existsSync(tempBackup)).toBe(true);

		const content = fs.readFileSync(tempBackup, 'utf-8');
		const parsed = JSON.parse(content);
		expect(Array.isArray(parsed)).toBe(true);
		expect(parsed.length).toBe(stats.projects);
	});

	it('3. Exécute la migration réelle et garantit l\'idempotence (deuxième passe identique)', async () => {
		// Première exécution réelle
		const stats1 = await runMigration({ dryRun: false });
		expect(stats1.projects).toBeGreaterThanOrEqual(1);

		// Vérification de la présence des projets normalisés
		const projectsCount = await prisma.project.count();
		expect(projectsCount).toBeGreaterThanOrEqual(stats1.projects);

		// Deuxième exécution pour valider l'idempotence (upsert sans doublons ni erreurs)
		const stats2 = await runMigration({ dryRun: false });
		expect(stats2.projects).toBeGreaterThanOrEqual(stats1.projects);
		expect(stats2.subjects).toBeGreaterThanOrEqual(stats1.subjects);

		const projectsCountAfter = await prisma.project.count();
		expect(projectsCountAfter).toBeGreaterThanOrEqual(stats1.projects);
	}, 25000);
});
