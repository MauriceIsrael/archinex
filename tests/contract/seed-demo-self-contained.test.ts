import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPrismaClient, type PrismaClient } from '../../src/lib/server/prismaFactory';
import {
  seedDemo,
  PROJECT_ID,
  SUBJECT_ID,
  RETAINED_OPTION_ID
} from '../../scripts/seed-demo';
import { buildUnifiedMaturitySnapshot } from '../../src/lib/domain/maturityCriteria';

describe('seedDemo — Démonstration Autonome (§14 Lulu Lot 3 ↔ Lot 1) sur Base Vierge', () => {
  let tmpDir: string;
  let dbFile: string;
  let testPrisma: PrismaClient;

  beforeEach(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), 'archinex-seed-demo-test-'));
    dbFile = join(tmpDir, 'test_seed_demo.db');

    // Cloner la structure DDL réelle de dev.db pour un test rapide et isolé
    copyFileSync('prisma/dev.db', dbFile);
    testPrisma = createPrismaClient(`file:${dbFile}`);

    // Vider explicitement toutes les tables métier pour créer une base 100% vierge
    await (testPrisma as any).executableDecisionPackage.deleteMany();
    await testPrisma.decision.deleteMany();
    await testPrisma.option.deleteMany();
    await testPrisma.subjectDraft.deleteMany();
    await testPrisma.subject.deleteMany();
    await testPrisma.engagement.deleteMany();
    await testPrisma.project.deleteMany();
    await testPrisma.user.deleteMany();
    await testPrisma.casbinRule.deleteMany();
  });

  afterEach(async () => {
    if (testPrisma) {
      await testPrisma.$disconnect();
    }
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it('s’exécute avec succès sur une base de données totalement vierge (0 projets, 0 sujets)', async () => {
    // Vérification de la vacuité initiale
    const initialProjectCount = await testPrisma.project.count();
    const initialSubjectCount = await testPrisma.subject.count();
    const initialUserCount = await testPrisma.user.count();

    expect(initialProjectCount).toBe(0);
    expect(initialSubjectCount).toBe(0);
    expect(initialUserCount).toBe(0);

    // Exécution du seed autonome
    const result = await seedDemo(testPrisma);

    expect(result).toBeDefined();
    expect(result.projectId).toBe(PROJECT_ID);
    expect(result.subjectId).toBe(SUBJECT_ID);
    expect(result.oracleEval.violations, JSON.stringify(result.oracleEval.violations)).toEqual([]);
    expect(result.oracleEval.verdict).toBe('compliant');
    expect(result.coverage.metrics.axisCoveragePercent).toBe(100);

    // Vérification de la création automatique du projet et du sujet
    const project = await testPrisma.project.findUnique({
      where: { id: PROJECT_ID }
    });
    expect(project).toBeDefined();
    expect(project?.title).toBe('Lulu (avec options et critères proposés)');
    expect(project?.defaultSubjectId).toBe(SUBJECT_ID);

    const subject = await testPrisma.subject.findUnique({
      where: { id: SUBJECT_ID }
    });
    expect(subject).toBeDefined();
    expect(subject?.sectionRef).toBe('§14');
    expect(subject?.maturityLevel).toBe('L3_decided');

    // Vérification de la décision et de l'option retenue
    const decision = await testPrisma.decision.findUnique({
      where: { subjectId: SUBJECT_ID }
    });
    expect(decision?.retainedOptionId).toBe(RETAINED_OPTION_ID);
    expect(decision?.rationale).toContain('ANSSI RGS / NIS2');

    // Vérification de la persistance de l'EDP Phase 4
    const edp = await (testPrisma as any).executableDecisionPackage.findUnique({
      where: { id: `EDP-${SUBJECT_ID}` }
    });
    expect(edp).toBeDefined();
    expect(edp.status).toBe('proposed');

    // Vérification de la complétude du SubjectDraft relationnel (SSOT #386, zéro engagement JSON)
    const draftRow = await testPrisma.subjectDraft.findUnique({
      where: { subjectId: SUBJECT_ID }
    });
    expect(draftRow).toBeDefined();
    expect(draftRow?.isProvisional).toBe(false);
    expect(draftRow?.detailedSpec).toContain('SecGW');
    const suppose = JSON.parse(draftRow?.suppose || '[]');
    const retenu = JSON.parse(draftRow?.retenu || '[]');
    const conflit = JSON.parse(draftRow?.conflit || '[]');
    const manque = JSON.parse(draftRow?.manque || '[]');
    expect(Array.isArray(suppose)).toBe(true);
    expect(suppose.length).toBeGreaterThan(0);
    expect(Array.isArray(retenu)).toBe(true);
    expect(Array.isArray(conflit)).toBe(true);
    expect(Array.isArray(manque)).toBe(true);
    expect(() => {
      for (const hyp of suppose) {
        expect(hyp.text).toBeDefined();
      }
    }).not.toThrow();

    // Vérifier que seedDemo n'écrit plus rien dans la table legacy engagements
    const legacyEngagementsCount = await testPrisma.engagement.count();
    expect(legacyEngagementsCount).toBe(0);

    // Vérifier la cohérence SSOT de maturité sur le sujet démo (§14)
    const demoSnapshot = buildUnifiedMaturitySnapshot({
      maturityInput: {
        subject: {
          id: subject!.id,
          name: subject!.name,
          problemStatement: subject!.problemStatement,
          maturityLevel: subject!.maturityLevel as any,
          deliberationStatus: subject!.deliberationStatus
        },
        criteria: [],
        options: [],
        evaluations: [],
        arguments: [],
        decision: {
          id: decision!.id,
          subjectId: subject!.id,
          retainedOptionId: decision!.retainedOptionId,
          rejected: [],
          rationale: decision!.rationale,
          reversibility: decision!.reversibility as any,
          arbiterId: decision!.arbiterId,
          arbiterRole: decision!.arbiterRole,
          decidedAt: decision!.decidedAt.toISOString(),
          acceptedViolations: [],
          kbCandidateIds: []
        }
      },
      criteriaInput: {
        subject: {
          id: subject!.id,
          name: subject!.name,
          level: subject!.maturityLevel as any,
          problemStatement: subject!.problemStatement,
          sectionRef: subject!.sectionRef
        },
        specificationPresent: Boolean(draftRow?.detailedSpec)
      }
    });
    expect(demoSnapshot.level).toBe('L3_decided');
    expect(demoSnapshot.awaitingReview).toBe(false);
    expect(demoSnapshot.criteriaReport.displayedLevel).toBe('L3_decided');

    // Vérification de l'administrateur démo créé pour l'accès IHM direct
    const adminUser = await testPrisma.user.findUnique({
      where: { email: 'admin@archinex.local' }
    });
    expect(adminUser).toBeDefined();
    expect(adminUser?.role).toBe('admin');
  }, 20000);

  it('est strictement idempotent lors de multiples exécutions successives', async () => {
    // 1ère exécution sur base vierge
    await seedDemo(testPrisma);
    // 2ème exécution
    const secondResult = await seedDemo(testPrisma);

    expect(secondResult.oracleEval.verdict).toBe('compliant');
    const projectCount = await testPrisma.project.count();
    expect(projectCount).toBe(1);
    const subjectCount = await testPrisma.subject.count();
    expect(subjectCount).toBe(1);
  }, 20000);
});
