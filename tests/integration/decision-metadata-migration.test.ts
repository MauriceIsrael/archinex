import { describe, it, expect, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
	extractDecisionMetadataFromViolations,
	isDecisionMetadataPrefix,
	migrateDecisionMetadataDown,
	migrateDecisionMetadataUp,
	stripMetadataFromAcceptedViolations
} from '$lib/server/projects/decisionMetadataMigration';
import { parseSubjectDecision } from '$lib/server/projects/decisionParser';

const tempDirs: string[] = [];

function createTempDir(): string {
	const dir = mkdtempSync(path.join(tmpdir(), 'archinex-387-'));
	tempDirs.push(dir);
	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		const dir = tempDirs.pop()!;
		rmSync(dir, { recursive: true, force: true });
	}
});

describe('Issue #387 — Champs dédiés sur Decision & migration réversible', () => {
	it('extrait proprement les pseudo-entrées legacy hors de acceptedViolations', () => {
		const raw = JSON.stringify([
			{ typedId: 'RULE:NIS2-01', justification: 'Dérogation validée par RSSI' },
			{ typedId: 'COMPLIANCE_STATUS:Partially compliant', justification: 'Plan de remédiation Q3' },
			{ typedId: 'PORTABILITY:reusable_architecture_doctrine', justification: '' },
			{ typedId: 'DECISION_MODE:fast_track', justification: 'Option unique validée en comité' }
		]);

		const extracted = extractDecisionMetadataFromViolations(raw);
		expect(extracted.hadLegacyEntries).toBe(true);
		expect(extracted.complianceStatus).toBe('Partially compliant');
		expect(extracted.complianceRationale).toBe('Plan de remédiation Q3');
		expect(extracted.portability).toBe('reusable_architecture_doctrine');
		expect(extracted.decisionMode).toBe('fast_track');
		expect(extracted.fastTrackRationale).toBe('Option unique validée en comité');
		expect(extracted.realViolations).toEqual([
			{ typedId: 'RULE:NIS2-01', justification: 'Dérogation validée par RSSI' }
		]);
		expect(
			stripMetadataFromAcceptedViolations([
				{ typedId: 'RULE:NIS2-01', justification: 'ok' },
				{ typedId: 'PORTABILITY:project_specific', justification: '' }
			])
		).toEqual([{ typedId: 'RULE:NIS2-01', justification: 'ok' }]);
	});

	it('migre une base legacy (up), reste idempotente et supporte le rollback complet (down -> up)', () => {
		const dir = createTempDir();
		const dbPath = path.join(dir, 'legacy.db');
		const db = new Database(dbPath);
		try {
			db.exec(`
				CREATE TABLE "decisions" (
					"id" TEXT NOT NULL PRIMARY KEY,
					"subjectId" TEXT NOT NULL UNIQUE,
					"retainedOptionId" TEXT NOT NULL,
					"rejected" TEXT NOT NULL DEFAULT '[]',
					"rationale" TEXT NOT NULL,
					"reversibility" TEXT NOT NULL,
					"arbiterId" TEXT NOT NULL,
					"arbiterRole" TEXT NOT NULL,
					"decidedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
					"acceptedViolations" TEXT NOT NULL DEFAULT '[]',
					"complianceCheck" TEXT,
					"kbCandidateIds" TEXT NOT NULL DEFAULT '[]',
					"version" INTEGER NOT NULL DEFAULT 1
				);
			`);

			db.prepare(
				`INSERT INTO "decisions" (id, subjectId, retainedOptionId, rationale, reversibility, arbiterId, arbiterRole, acceptedViolations)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
			).run(
				'dec-1',
				'sub-1',
				'opt-1',
				'Choix souverain',
				'costly',
				'lead-1',
				'lead_architect',
				JSON.stringify([
					{ typedId: 'RULE:ANSSI-01', justification: 'Compensation HSM' },
					{ typedId: 'COMPLIANCE_STATUS:Partially compliant', justification: 'Écart maîtrisé' },
					{ typedId: 'PORTABILITY:reusable_architecture_doctrine', justification: '' },
					{ typedId: 'DECISION_MODE:fast_track', justification: 'Contrainte réglementaire unique' }
				])
			);

			// 1. Dry-run ne modifie ni le schéma ni les données
			const drySummary = migrateDecisionMetadataUp(db, { dryRun: true });
			expect(drySummary.dryRun).toBe(true);
			expect(drySummary.columnsAdded).toHaveLength(5);
			expect(drySummary.migratedRows).toBe(1);

			// 2. Migration ascendante réelle
			const upSummary = migrateDecisionMetadataUp(db);
			expect(upSummary.columnsAdded).toHaveLength(5);
			expect(upSummary.migratedRows).toBe(1);

			const afterUp = db.prepare(`SELECT * FROM "decisions" WHERE id = 'dec-1'`).get() as any;
			expect(JSON.parse(afterUp.acceptedViolations)).toEqual([
				{ typedId: 'RULE:ANSSI-01', justification: 'Compensation HSM' }
			]);
			expect(afterUp.complianceStatus).toBe('Partially compliant');
			expect(afterUp.complianceRationale).toBe('Écart maîtrisé');
			expect(afterUp.portability).toBe('reusable_architecture_doctrine');
			expect(afterUp.decisionMode).toBe('fast_track');
			expect(afterUp.fastTrackRationale).toBe('Contrainte réglementaire unique');

			// 3. Idempotence
			const upAgain = migrateDecisionMetadataUp(db);
			expect(upAgain.columnsAdded).toHaveLength(0);
			expect(upAgain.migratedRows).toBe(0);
			expect(upAgain.unchangedRows).toBe(1);

			// 4. Rollback réversible (down)
			const downSummary = migrateDecisionMetadataDown(db);
			expect(downSummary.migratedRows).toBe(1);
			const afterDown = db.prepare(`SELECT acceptedViolations FROM "decisions" WHERE id = 'dec-1'`).get() as any;
			const restoredList = JSON.parse(afterDown.acceptedViolations) as Array<{ typedId: string; justification: string }>;
			expect(restoredList).toEqual(
				expect.arrayContaining([
					{ typedId: 'RULE:ANSSI-01', justification: 'Compensation HSM' },
					{ typedId: 'COMPLIANCE_STATUS:Partially compliant', justification: 'Écart maîtrisé' },
					{ typedId: 'PORTABILITY:reusable_architecture_doctrine', justification: '' },
					{ typedId: 'DECISION_MODE:fast_track', justification: 'Contrainte réglementaire unique' }
				])
			);

			// 5. Aller-retour complet (re-up)
			const reUp = migrateDecisionMetadataUp(db);
			expect(reUp.migratedRows).toBe(1);
			const afterReUp = db.prepare(`SELECT * FROM "decisions" WHERE id = 'dec-1'`).get() as any;
			expect(JSON.parse(afterReUp.acceptedViolations)).toEqual([
				{ typedId: 'RULE:ANSSI-01', justification: 'Compensation HSM' }
			]);
			expect(afterReUp.complianceStatus).toBe('Partially compliant');
			expect(afterReUp.portability).toBe('reusable_architecture_doctrine');
			expect(afterReUp.decisionMode).toBe('fast_track');
		} finally {
			db.close();
		}
	});

	it('s’exécute de manière réversible sur une copie de la base de démo (prisma/dev.db)', () => {
		const sourceDb = path.resolve(process.cwd(), 'prisma/dev.db');
		if (!existsSync(sourceDb)) {
			// Base de démo absente dans un clone nu : déjà couvert par le test legacy ci-dessus
			return;
		}
		const dir = createTempDir();
		const demoCopy = path.join(dir, 'demo-copy.db');
		copyFileSync(sourceDb, demoCopy);

		const db = new Database(demoCopy);
		try {
			const hasDecisions = db
				.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name='decisions'`)
				.get();
			if (!hasDecisions) return;
			const upSummary = migrateDecisionMetadataUp(db);
			expect(upSummary.direction).toBe('up');

			const rowsAfterUp = db
				.prepare(`SELECT id, acceptedViolations, complianceStatus, portability, decisionMode FROM "decisions"`)
				.all() as Array<{
					id: string;
					acceptedViolations: string;
					complianceStatus: string;
					portability: string;
					decisionMode: string;
				}>;

			// Critère d'acceptation #387 : acceptedViolations ne contient aucune pseudo-entrée métadonnée
			for (const row of rowsAfterUp) {
				const list = JSON.parse(row.acceptedViolations || '[]') as Array<{ typedId?: string }>;
				for (const item of list) {
					expect(isDecisionMetadataPrefix(item.typedId)).toBe(false);
				}
				expect(['Compliant', 'Partially compliant', 'Non-compliant']).toContain(row.complianceStatus);
				expect([
					'project_specific',
					'reusable_product_capability',
					'reusable_architecture_doctrine'
				]).toContain(row.portability);
				expect(['standard', 'fast_track']).toContain(row.decisionMode);
			}

			// Réversibilité vérifiée sur la copie de démo
			const downSummary = migrateDecisionMetadataDown(db);
			expect(downSummary.direction).toBe('down');
			const reUpSummary = migrateDecisionMetadataUp(db);
			expect(reUpSummary.direction).toBe('up');

			const rowsAfterReUp = db
				.prepare(`SELECT id, acceptedViolations, complianceStatus, portability, decisionMode FROM "decisions"`)
				.all();
			expect(rowsAfterReUp).toEqual(rowsAfterUp);
		} finally {
			db.close();
		}
	});

	it('parseSubjectDecision privilégie les colonnes dédiées et expose uniquement les vraies violations', async () => {
		const { parsedDecision, acceptedViolationsFromDecision } = await parseSubjectDecision(
			'proj-1',
			{
				id: 'dec-clean',
				subjectId: 'sub-clean',
				retainedOptionId: 'opt-1',
				rejected: '[]',
				rationale: 'Décision propre',
				reversibility: 'reversible',
				acceptedViolations: JSON.stringify([{ typedId: 'RULE:SEC-02', justification: 'Validé' }]),
				complianceStatus: 'Partially compliant',
				complianceRationale: 'En attente patch Q4',
				portability: 'reusable_product_capability',
				decisionMode: 'fast_track',
				fastTrackRationale: 'Urgence production',
				complianceCheck: null,
				kbCandidateIds: '[]',
				arbiterId: 'lead-1',
				arbiterRole: 'lead_architect',
				decidedAt: new Date('2026-12-01T00:00:00Z'),
				version: 2
			},
			null
		);

		expect(acceptedViolationsFromDecision).toEqual([{ typedId: 'RULE:SEC-02', justification: 'Validé' }]);
		expect(parsedDecision?.acceptedViolations).toEqual([{ typedId: 'RULE:SEC-02', justification: 'Validé' }]);
		expect(parsedDecision?.complianceStatus).toBe('Partially compliant');
		expect(parsedDecision?.complianceRationale).toBe('En attente patch Q4');
		expect(parsedDecision?.portability).toBe('reusable_product_capability');
		expect(parsedDecision?.decisionMode).toBe('fast_track');
		expect(parsedDecision?.fastTrackRationale).toBe('Urgence production');
	});
});
