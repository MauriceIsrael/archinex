/**
 * Super Seed « Demolulu · Lot 3 » — Enrichit le projet de démonstration
 * `lulu-avec-options-et-criteres-proposes` avec les 7 sujets cardinaux de
 * `examples/lulu-ingested` en plus du sujet pivot `§14` (Lot 3 ↔ Lot 1).
 *
 * Objectif : produire un HLD multi-chapitres dense dans Document Engine (8 fragments,
 * tableaux comparatifs MCDA, énoncés épistémiques, figures réseau) et un graphe
 * d'architecture multi-domaines dans Archinex, tout en conservant §14 comme sujet par défaut.
 *
 * Usage :
 *   npx tsx scripts/seed-demo-rich.ts
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { prisma } from '../src/lib/server/prisma.js';
import { seedDemo, PROJECT_ID, SUBJECT_ID } from './seed-demo.js';

const CARDINAL_SUBJECT_IDS = [
  'SUBJ-LULU-01',
  'SUBJ-LULU-02',
  'SUBJ-LULU-03',
  'SUBJ-LULU-04',
  'SUBJ-LULU-05',
  'SUBJ-LULU-06',
  'SUBJ-LULU-07'
];

function formatDraftItem(item: any): string {
  if (typeof item === 'string') return item;
  if (item && typeof item === 'object') {
    const title = item.title ? `**${item.title}** : ` : '';
    return `${title}${item.text || JSON.stringify(item)}`;
  }
  return String(item ?? '');
}

function buildRichDetailedSpec(subj: any, draft: any, retainedOpt: any): string {
  const retenu = Array.isArray(draft?.retenu) ? draft.retenu : [];
  const suppose = Array.isArray(draft?.suppose) ? draft.suppose : [];
  const varianteB = Array.isArray(draft?.variante_b) ? draft.variante_b : [];

  const lines: string[] = [
    `## 1. Contexte & Choix d'Architecture Validé (${subj.section_ref || subj.id})`,
    `- **Option retenue** : ${retainedOpt?.title || subj.name}`,
    `- **Synthèse d'arbitrage** : ${retainedOpt?.summary || subj.problem_statement}`,
    '',
    '## 2. Énoncés d’Architecture Retenus',
    ...(retenu.length > 0
      ? retenu.map((item: any) => `- ${formatDraftItem(item)}`)
      : [`- ${subj.problem_statement}`]),
    ''
  ];

  if (suppose.length > 0) {
    lines.push(
      '## 3. Hypothèses & Points de Vigilance',
      ...suppose.map((item: any) => `- ${formatDraftItem(item)}`),
      ''
    );
  }

  if (varianteB.length > 0) {
    lines.push(
      '## 4. Variantes Écartées & Réversibilité',
      ...varianteB.map((item: any) => `- ${formatDraftItem(item)}`),
      ''
    );
  }

  return lines.join('\n');
}

export async function seedDemoRich(client?: any) {
  const db = client || prisma;

  // 1. Base autonome (§14 Lot 3 ↔ Lot 1 + utilisateur admin)
  await seedDemo(db);

  const ingestedDir = resolve(process.cwd(), 'examples/lulu-ingested');
  const subjectsPath = resolve(ingestedDir, 'subjects.json');
  const draftsPath = resolve(ingestedDir, 'drafts.json');

  if (!existsSync(subjectsPath) || !existsSync(draftsPath)) {
    console.warn('[seed-demo-rich] examples/lulu-ingested introuvable — seul §14 est conservé.');
    return { projectId: PROJECT_ID, subjectCount: 1 };
  }

  const allSubjects = JSON.parse(readFileSync(subjectsPath, 'utf-8')) as any[];
  const allDrafts = JSON.parse(readFileSync(draftsPath, 'utf-8')) as Record<string, any>;
  const selectedSubjects = allSubjects.filter((s) => CARDINAL_SUBJECT_IDS.includes(s.id));

  for (const subj of selectedSubjects) {
    const targetSubjectId = `rich-${subj.id}`;
    const draft = allDrafts[subj.id] || {};
    const options: any[] = Array.isArray(subj.proposal?.options) ? subj.proposal.options : [];
    const criteria: any[] = Array.isArray(subj.proposal?.criteria) ? subj.proposal.criteria : [];
    const evaluations: any[] = Array.isArray(subj.proposal?.evaluations) ? subj.proposal.evaluations : [];
    const retainedOpt = options[0];

    await db.subject.upsert({
      where: { id: targetSubjectId },
      create: {
        id: targetSubjectId,
        projectId: PROJECT_ID,
        sectionRef: subj.section_ref || subj.id,
        name: subj.name,
        domain: 'telecom',
        problemStatement: subj.problem_statement || subj.name,
        maturityLevel: 'L3_decided',
        deliberationStatus: 'arbitrated',
        waitingForRole: subj.waiting_for_role || 'lead_architect',
        requirementRefs: JSON.stringify(subj.requirement_ids || [])
      },
      update: {
        name: subj.name,
        problemStatement: subj.problem_statement || subj.name,
        maturityLevel: 'L3_decided',
        deliberationStatus: 'arbitrated',
        requirementRefs: JSON.stringify(subj.requirement_ids || [])
      }
    });

    const optionIdMap = new Map<string, string>();
    for (let idx = 0; idx < options.length; idx++) {
      const opt = options[idx];
      const optId = `rich-${opt.id || `${subj.id}-opt-${idx}`}`;
      optionIdMap.set(opt.title, optId);
      const isRetained = idx === 0;
      await db.option.upsert({
        where: { id: optId },
        create: {
          id: optId,
          subjectId: targetSubjectId,
          title: opt.title,
          summary: opt.summary || opt.title,
          origin: 'llm-proposed',
          status: isRetained ? 'retained' : 'rejected',
          author: 'Lead Architect (Lulu)',
          role: 'lead_architect',
          productionMode: 'llm-proposed-human-approved'
        },
        update: {
          title: opt.title,
          summary: opt.summary || opt.title,
          status: isRetained ? 'retained' : 'rejected'
        }
      });
    }

    const criterionIdMap = new Map<string, string>();
    for (let idx = 0; idx < criteria.length; idx++) {
      const crit = criteria[idx];
      const critId = `rich-${subj.id}-crit-${idx}`;
      criterionIdMap.set(crit.name, critId);
      await db.criterion.upsert({
        where: { id: critId },
        create: {
          id: critId,
          subjectId: targetSubjectId,
          name: crit.name,
          description: crit.description || crit.name,
          kind: crit.kind || 'technical',
          weight: typeof crit.weight === 'number' ? crit.weight : 1,
          author: 'Lead Architect (Admin)',
          productionMode: 'llm-proposed-human-approved'
        },
        update: {
          description: crit.description || crit.name,
          weight: typeof crit.weight === 'number' ? crit.weight : 1
        }
      });
    }

    for (const ev of evaluations) {
      const optId = optionIdMap.get(ev.option);
      const critId = criterionIdMap.get(ev.criterion);
      if (!optId || !critId) continue;
      const evalId = `rich-eval-${optId}-${critId}`.slice(0, 64);
      await db.evaluation.upsert({
        where: { id: evalId },
        create: {
          id: evalId,
          subjectId: targetSubjectId,
          optionId: optId,
          criterionId: critId,
          score: Number(ev.score) || 3,
          justification: ev.justification || ''
        },
        update: {
          score: Number(ev.score) || 3,
          justification: ev.justification || ''
        }
      });
    }

    if (retainedOpt) {
      const retainedOptId = `rich-${retainedOpt.id || `${subj.id}-opt-0`}`;
      await db.decision.upsert({
        where: { subjectId: targetSubjectId },
        create: {
          id: `dec-${targetSubjectId}`,
          subjectId: targetSubjectId,
          retainedOptionId: retainedOptId,
          rationale: retainedOpt.summary || 'Arbitrage cardinal Lulu Lot 1',
          reversibility: 'reversible',
          arbiterId: 'Lead Architect (Admin)',
          arbiterRole: 'lead_architect'
        },
        update: {
          retainedOptionId: retainedOptId,
          rationale: retainedOpt.summary || 'Arbitrage cardinal Lulu Lot 1',
          reversibility: 'reversible',
          arbiterId: 'Lead Architect (Admin)',
          arbiterRole: 'lead_architect'
        }
      });
    }

    const detailedSpec = buildRichDetailedSpec(subj, draft, retainedOpt);
    const statementDecisions: Record<string, string> = {};
    const retenuItems = Array.isArray(draft?.retenu) ? draft.retenu : [];
    for (let i = 0; i < retenuItems.length; i++) {
      const stId = `rich-st-${subj.id}-${i}`;
      const stText = formatDraftItem(retenuItems[i]);
      statementDecisions[stId] = 'retained';
      await db.statement.upsert({
        where: { id: stId },
        create: {
          id: stId,
          projectId: PROJECT_ID,
          subjectId: targetSubjectId,
          predicate: stText,
          value: stText,
          subjectRef: subj.name,
          subjectLevel: 'L3_decided',
          section: 'retenu',
          status: 'retained',
          confidence: 'high',
          author: 'Lead Architect (Admin)',
          role: 'lead_architect',
          productionMode: 'llm-proposed-human-approved'
        },
        update: {
          predicate: stText,
          value: stText,
          status: 'retained'
        }
      });
    }

    await db.subjectDraft.upsert({
      where: { subjectId: targetSubjectId },
      create: {
        subjectId: targetSubjectId,
        detailedSpec,
        retenu: JSON.stringify(draft?.retenu || []),
        suppose: JSON.stringify(draft?.suppose || [])
      },
      update: {
        detailedSpec,
        retenu: JSON.stringify(draft?.retenu || []),
        suppose: JSON.stringify(draft?.suppose || [])
      }
    });
  }

  // Conserver §14 (Lot 3 ↔ Lot 1) comme sujet par défaut à l'ouverture
  await db.project.update({
    where: { id: PROJECT_ID },
    data: { defaultSubjectId: SUBJECT_ID }
  });

  console.log(`✅ [seed-demo-rich] ${selectedSubjects.length + 1} sujets prêts dans ${PROJECT_ID}.`);
  return { projectId: PROJECT_ID, subjectCount: selectedSubjects.length + 1 };
}

const isCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('seed-demo-rich');

if (isCli) {
  seedDemoRich()
    .catch((err) => {
      console.error('❌ Erreur seed-demo-rich :', err);
      process.exit(1);
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
