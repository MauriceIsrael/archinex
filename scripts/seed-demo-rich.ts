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
import { seedDemo, PROJECT_ID, SUBJECT_ID, RETAINED_OPTION_ID } from './seed-demo.js';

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

  // 1b. Enrichir §14 avec une 2e option non conforme (contournement IPsec/DEA) et sa matrice MCDA
  const nonCompliantOptId = 'opt-lot3-direct-bypass-noncompliant';
  await db.option.upsert({
    where: { id: nonCompliantOptId },
    create: {
      id: nonCompliantOptId,
      subjectId: SUBJECT_ID,
      title: 'Interconnexion Diameter S6a directe Lot 3 ↔ HSS-Lot1 sans chiffrement IPsec ESP ni médiation DEA',
      summary:
        'Exposition directe du HSS-Lot1 au MME tiers Lot 3 en clair (direct_bypass_allowed=true) pour réduire la latence. Contredit NIS2 Art. 21, 3GPP TS 33.501 (S6a/N32) et REQ-Lot1-1343.',
      origin: 'llm-proposed',
      status: 'rejected',
      author: 'Consultant Externe',
      role: 'domain_architect',
      productionMode: 'llm-proposed-human-approved'
    },
    update: {
      status: 'rejected'
    }
  });

  const s14Criteria = [
    {
      id: 'crit-14-sec',
      name: 'Conformité NIS2 Art. 21 & 3GPP TS 33.501 (REQ-Lot1-1343)',
      description: 'Chiffrement de bout en bout IPsec ESP et médiation Diameter DEA obligatoire',
      kind: 'compliance',
      weight: 0.5,
      evals: [
        {
          optId: RETAINED_OPTION_ID,
          score: 2,
          justification: 'Conforme : IPsec ESP (AES-256-GCM / DH-20) + médiation DEA avec masquage topologique.'
        },
        {
          optId: nonCompliantOptId,
          score: -2,
          justification: 'VIOLATION RÉGLEMENTAIRE : contournement DEA et trafic S6a en clair vers le HSS-Lot1 (NIS2 Art. 21 / 3GPP TS 33.501).'
        }
      ]
    },
    {
      id: 'crit-14-iso',
      name: 'Isolation des domaines & Supervision NOC (REQ-Lot1-1274)',
      description: 'Cloisonnement strict entre zone partenaire non fiable et cœur HSS',
      kind: 'technical',
      weight: 0.3,
      evals: [
        {
          optId: RETAINED_OPTION_ID,
          score: 2,
          justification: 'Cloisonnement strict ZONE-PARTNER-LOT3-UNTRUSTED -> DMZ -> Médiation -> HSS.'
        },
        {
          optId: nonCompliantOptId,
          score: -2,
          justification: 'Surface d’attaque exposée directement sur le cœur HSS-Lot1.'
        }
      ]
    },
    {
      id: 'crit-14-cost',
      name: 'Simplicité & CAPEX initial',
      description: 'Coût d’infrastructure d’interconnexion initial',
      kind: 'cost',
      weight: 0.2,
      evals: [
        {
          optId: RETAINED_OPTION_ID,
          score: 0,
          justification: 'Surcoût modéré des passerelles SecGW/DEA mutualisées.'
        },
        {
          optId: nonCompliantOptId,
          score: 1,
          justification: 'Économie apparente à court terme, annulée par la non-conformité bloquante.'
        }
      ]
    }
  ];

  for (const c of s14Criteria) {
    await db.criterion.upsert({
      where: { id: c.id },
      create: {
        id: c.id,
        subjectId: SUBJECT_ID,
        name: c.name,
        description: c.description,
        kind: c.kind,
        weight: c.weight,
        author: 'Lead Architect (Admin)',
        productionMode: 'llm-proposed-human-approved'
      },
      update: { description: c.description, weight: c.weight }
    });
    for (const ev of c.evals) {
      await db.optionEvaluation.upsert({
        where: { optionId_criterionId: { optionId: ev.optId, criterionId: c.id } },
        create: {
          optionId: ev.optId,
          criterionId: c.id,
          score: ev.score,
          justification: ev.justification,
          author: 'Lead Architect (Admin)',
          role: 'lead_architect',
          productionMode: 'llm-proposed-human-approved'
        },
        update: { score: ev.score, justification: ev.justification }
      });
    }
  }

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
    const criterionIdMap = new Map<string, string>();
    const criterionWeights = new Map<string, number>();

    for (let idx = 0; idx < criteria.length; idx++) {
      const crit = criteria[idx];
      const critId = `rich-${subj.id}-crit-${idx}`;
      if (crit.id) criterionIdMap.set(String(crit.id), critId);
      if (crit.name) criterionIdMap.set(String(crit.name), critId);
      const w = typeof crit.weight === 'number' ? crit.weight : 1;
      criterionWeights.set(critId, w);
      await db.criterion.upsert({
        where: { id: critId },
        create: {
          id: critId,
          subjectId: targetSubjectId,
          name: crit.name,
          description: crit.description || crit.name,
          kind: crit.kind || 'technical',
          weight: w,
          author: 'Lead Architect (Admin)',
          productionMode: 'llm-proposed-human-approved'
        },
        update: {
          description: crit.description || crit.name,
          weight: w
        }
      });
    }

    for (let idx = 0; idx < options.length; idx++) {
      const opt = options[idx];
      const optId = `rich-${opt.id || `${subj.id}-opt-${idx}`}`;
      if (opt.id) optionIdMap.set(String(opt.id), optId);
      if (opt.title) optionIdMap.set(String(opt.title), optId);
    }

    const weightedScores = new Map<string, number>();
    for (const ev of evaluations) {
      const optId = optionIdMap.get(String(ev.optionId || ev.option || ''));
      const critId = criterionIdMap.get(String(ev.criterionId || ev.criterion || ''));
      if (!optId || !critId) continue;
      const w = criterionWeights.get(critId) ?? 1;
      weightedScores.set(optId, (weightedScores.get(optId) || 0) + (Number(ev.score) || 0) * w);
    }

    let bestOpt = options[0];
    let bestScore = -Infinity;
    for (let idx = 0; idx < options.length; idx++) {
      const opt = options[idx];
      const optId = `rich-${opt.id || `${subj.id}-opt-${idx}`}`;
      const sc = weightedScores.get(optId) ?? 0;
      if (sc > bestScore) {
        bestScore = sc;
        bestOpt = opt;
      }
    }
    const retainedOptIdFinal = bestOpt
      ? `rich-${bestOpt.id || `${subj.id}-opt-${options.indexOf(bestOpt)}`}`
      : '';

    for (let idx = 0; idx < options.length; idx++) {
      const opt = options[idx];
      const optId = `rich-${opt.id || `${subj.id}-opt-${idx}`}`;
      const isRetained = optId === retainedOptIdFinal;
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

    for (const ev of evaluations) {
      const optId = optionIdMap.get(String(ev.optionId || ev.option || ''));
      const critId = criterionIdMap.get(String(ev.criterionId || ev.criterion || ''));
      if (!optId || !critId) continue;
      const rawScore = Number(ev.score) || 5;
      const normalizedScore =
        rawScore >= -2 && rawScore <= 2 && !evaluations.some((e: any) => Number(e.score) > 2)
          ? Math.round(rawScore)
          : rawScore >= 9
            ? 2
            : rawScore >= 7
              ? 1
              : rawScore >= 5
                ? 0
                : rawScore >= 3
                  ? -1
                  : -2;
      const justification = String(ev.justification || '').trim() || 'Évaluation MCDA Lulu';
      await db.optionEvaluation.upsert({
        where: { optionId_criterionId: { optionId: optId, criterionId: critId } },
        create: {
          optionId: optId,
          criterionId: critId,
          score: normalizedScore,
          justification,
          author: 'Lead Architect (Admin)',
          role: 'lead_architect',
          productionMode: 'llm-proposed-human-approved'
        },
        update: {
          score: normalizedScore,
          justification
        }
      });
    }

    const effectiveRetainedOpt = bestOpt || retainedOpt;
    if (effectiveRetainedOpt) {
      await db.decision.upsert({
        where: { subjectId: targetSubjectId },
        create: {
          id: `dec-${targetSubjectId}`,
          subjectId: targetSubjectId,
          retainedOptionId: retainedOptIdFinal,
          rationale: effectiveRetainedOpt.summary || 'Arbitrage cardinal Lulu Lot 1',
          reversibility: 'reversible',
          arbiterId: 'Lead Architect (Admin)',
          arbiterRole: 'lead_architect'
        },
        update: {
          retainedOptionId: retainedOptIdFinal,
          rationale: effectiveRetainedOpt.summary || 'Arbitrage cardinal Lulu Lot 1',
          reversibility: 'reversible',
          arbiterId: 'Lead Architect (Admin)',
          arbiterRole: 'lead_architect'
        }
      });
    }

    const detailedSpec = buildRichDetailedSpec(subj, draft, effectiveRetainedOpt);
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
