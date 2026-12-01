import { resolve } from 'node:path';
import type { OntologyBindingItem, OntologyCatalog, OntologyEntity } from './ontologyClient.js';
import { compileOntologyProjections } from './projectionCompiler.js';
import { runOpaEval } from './opaRunner.js';
import {
  findLeavesRequiringReconciliationGraph,
  isReconciliationGraphEmpty
} from './reconciliationGraph.js';
import type { Encoder } from '../similarity/encoder.js';
import { matchEntitiesSemantically, tryResolveSemanticEncoder } from '../similarity/semanticClassifier.js';
import type {
  ClauseCoverageItem,
  MultiAxisHydratedInventory,
  MultiAxisOracleEvaluationResult,
  MultiAxisOracleViolation,
  OracleRuleProjectionGap,
  OracleVerdictSource,
  RefinementCoverageReport,
  SubjectRefinementInput
} from './refinementCoverageTypes.js';
import {
  decomposeIntentionClauses,
  inferOracleVerdictSource,
  normalizeText
} from './refinementConceptMatcher.js';
import { computeRefinementCoverage } from './refinementCoverage.js';

/**
 * Garde anti-vacuité (#417) : détecte toute feuille liée qui déclare des `oracle_rules`
 * sans `projections` exploitable (ou sans les paramètres exigés par `rule_cards`),
 * afin d'empêcher un faux positif « compliant » par vacuité dans OPA.
 */
export function findLeavesWithOracleRulesWithoutProjections(
  bindings: ReadonlyArray<OntologyBindingItem>,
  catalog: OntologyCatalog
): OracleRuleProjectionGap[] {
  const gaps: OracleRuleProjectionGap[] = [];
  const seen = new Set<string>();

  for (const b of bindings) {
    if (!b?.urn || seen.has(b.urn)) continue;
    seen.add(b.urn);

    if (/^urn:archinex:ontology:application:emergent:(new|allocate)_/i.test(b.urn)) {
      continue;
    }

    const entity = catalog.entities?.[b.urn];
    if (!entity) {
      gaps.push({ urn: b.urn, reason: 'missing_entity', rules: [] });
      continue;
    }

    const rules = Array.isArray(entity.oracle_rules)
      ? entity.oracle_rules.map((r) => String(r).trim()).filter(Boolean)
      : [];
    if (rules.length === 0) continue;

    const proj = entity.projections;
    if (!proj || typeof proj !== 'object' || Array.isArray(proj) || Object.keys(proj).length === 0) {
      gaps.push({ urn: b.urn, reason: 'missing_projections', rules });
      continue;
    }

    if (catalog.rule_cards && typeof catalog.rule_cards === 'object') {
      const missingParams = new Set<string>();
      const affectedRules: string[] = [];
      for (const rule of rules) {
        const card = catalog.rule_cards[rule];
        if (!card || !Array.isArray(card.parameters)) continue;
        const missingForRule = card.parameters.filter(
          (param) => (proj as Record<string, unknown>)[param] === undefined
        );
        if (missingForRule.length > 0) {
          affectedRules.push(rule);
          for (const param of missingForRule) missingParams.add(param);
        }
      }
      if (missingParams.size > 0) {
        gaps.push({
          urn: b.urn,
          reason: 'missing_rule_parameters',
          rules: affectedRules,
          missingParameters: Array.from(missingParams)
        });
      }
    }
  }

  return gaps;
}

/**
 * Évalue formellement l'inventaire LLD hydraté du sujet face à la politique Rego multi-axes
 * (`edp/policies/multi_axis_refinement.rego`) et aux projections `data.ontology` compilées.
 */
export async function evaluateMultiAxisOracle(
  hydratedInventory: MultiAxisHydratedInventory,
  bindings: Array<OntologyBindingItem & { source?: string; ratificationStatus?: string }>,
  catalog: OntologyCatalog,
  options?: {
    source?: OracleVerdictSource;
    hasRealInventory?: boolean;
    allRatified?: boolean;
    ontologyRevision?: string;
    now?: Date;
  }
): Promise<MultiAxisOracleEvaluationResult> {
  const compiled = compileOntologyProjections(bindings, catalog);
  const policyPath = resolve(process.cwd(), 'edp/policies/multi_axis_refinement.rego');
  const source = inferOracleVerdictSource(bindings, options);
  const evaluatedAt = (options?.now ?? new Date()).toISOString();
  const ontologyRevision =
    options?.ontologyRevision ?? catalog.catalog_version ?? compiled.fingerprint.slice(0, 12);

  const opaRes = await runOpaEval<{
    verdict: 'compliant' | 'violated' | 'insufficient_input';
    violations: MultiAxisOracleViolation[];
    violation_messages: string[];
    insufficient_inputs?: string[];
    evaluated_axes_count: number;
  }>({
    query: 'data.archinex.edp.multiaxis.evaluation',
    policyFiles: [policyPath],
    data: { ontology: compiled.ontology, enumerations: compiled.enumerations },
    input: hydratedInventory
  });

  if (opaRes.status === 'pass' && opaRes.output) {
    const violations = Array.isArray(opaRes.output.violations) ? opaRes.output.violations : [];
    const violationMessages = Array.isArray(opaRes.output.violation_messages)
      ? opaRes.output.violation_messages
      : violations.map((v) => v.message);

    // Garde anti-vacuité (#414 / #380) : si une feuille liée exige un graphe de réconciliation
    // (via `reconciliation_model` ou `oracle_rules`) et qu'aucune instance n'est fournie,
    // le verdict ne peut JAMAIS être « conforme » par vacuité.
    const insufficientInputReasons: string[] = Array.isArray(opaRes.output.insufficient_inputs)
      ? [...opaRes.output.insufficient_inputs]
      : [];

    const requiringLeaves = findLeavesRequiringReconciliationGraph(bindings, catalog);
    if (requiringLeaves.length > 0 && isReconciliationGraphEmpty(hydratedInventory.reconciliation_graph)) {
      for (const req of requiringLeaves) {
        const detail =
          req.rules.length > 0
            ? `règles ${req.rules.join(', ')}`
            : `modèle (${req.requiredClasses.join(', ') || 'reconciliation_model'})`;
        const reason = `Graphe de réconciliation vide : aucune instance projet fournie pour la feuille '${req.urn}' (${detail}).`;
        if (!insufficientInputReasons.includes(reason)) {
          insufficientInputReasons.push(reason);
        }
      }
    }

    const projectionGaps = findLeavesWithOracleRulesWithoutProjections(bindings, catalog);
    for (const gap of projectionGaps) {
      let reason: string;
      if (gap.reason === 'missing_entity') {
        reason = `Feuille liée introuvable dans le catalogue : '${gap.urn}'.`;
      } else if (gap.reason === 'missing_projections') {
        reason = `Feuille '${gap.urn}' déclare des règles d'oracle (${gap.rules.join(', ')}) sans projections dans le catalogue.`;
      } else {
        reason = `Feuille '${gap.urn}' déclare les règles (${gap.rules.join(', ')}) mais ses projections ne fournissent pas le(s) paramètre(s) requis (${(gap.missingParameters || []).join(', ')}).`;
      }
      if (!insufficientInputReasons.includes(reason)) {
        insufficientInputReasons.push(reason);
      }
    }

    const verdict: 'compliant' | 'violated' | 'insufficient_input' =
      violations.length > 0
        ? 'violated'
        : insufficientInputReasons.length > 0 || opaRes.output.verdict === 'insufficient_input'
          ? 'insufficient_input'
          : 'compliant';

    return {
      verdict,
      source,
      evaluatedAt,
      ontologyRevision,
      violations,
      violationMessages,
      ...(insufficientInputReasons.length > 0 ? { insufficientInputReasons } : {}),
      evaluatedAxesCount: opaRes.output.evaluated_axes_count ?? Object.keys(compiled.ontology).length,
      ontologyFingerprint: compiled.fingerprint,
      durationMs: opaRes.durationMs
    };
  }

  return {
    verdict: 'violated',
    source,
    evaluatedAt,
    ontologyRevision,
    violations: [
      {
        rule: 'data.archinex.edp.multiaxis.opa_runtime_error',
        axis: 'system',
        message: opaRes.error || 'Échec d’exécution du binaire OPA.'
      }
    ],
    violationMessages: [opaRes.error || 'Échec d’exécution du binaire OPA.'],
    evaluatedAxesCount: Object.keys(compiled.ontology).length,
    ontologyFingerprint: compiled.fingerprint,
    durationMs: opaRes.durationMs
  };
}

/**
 * Variante asynchrone de `decomposeIntentionClauses` exploitant le comparateur cosinus
 * sur embeddings lorsque un encodeur réel est configuré.
 */
export async function decomposeIntentionClausesAsync(
  input: SubjectRefinementInput,
  catalog: OntologyCatalog,
  boundLeafUrns: Set<string>,
  encoderOverride?: Encoder
): Promise<ClauseCoverageItem[]> {
  const encoder = tryResolveSemanticEncoder(encoderOverride);
  if (!encoder) {
    return decomposeIntentionClauses(input, catalog, boundLeafUrns);
  }

  const leafCandidates = Object.values(catalog.entities)
    .filter((e) => e.kind === 'leaf')
    .map((leaf) => ({
      item: leaf,
      text: `${leaf.title || leaf.urn}. ${leaf.description || ''} ${(leaf.keywords || []).join(', ')}`
    }));

  const rawText = [
    ...(input.structuredFacts || []).map((f) => f.statement || ''),
    input.decisionText || '',
    input.detailedSpec || '',
    input.problem || ''
  ]
    .filter(Boolean)
    .join('. ');

  const segments = rawText
    .split(/(?:[.;•\n]|\bavec\b|\bet\b|\bainsi que\b)/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const semanticLeafBySegment = new Map<string, OntologyEntity>();
  for (const seg of segments) {
    const matches = await matchEntitiesSemantically(seg, leafCandidates, {
      encoder,
      threshold: 0.70,
      topK: 1
    });
    if (matches.length > 0) {
      semanticLeafBySegment.set(seg, matches[0].item);
    }
  }

  return decomposeIntentionClauses(input, catalog, boundLeafUrns, semanticLeafBySegment);
}

/**
 * Variante asynchrone de `computeRefinementCoverage` enrichissant l'auto-liaison ontologique
 * par similarité cosinus sur embeddings lorsque un encodeur réel est configuré.
 */
export async function computeRefinementCoverageAsync(
  input: SubjectRefinementInput,
  catalog: OntologyCatalog,
  encoderOverride?: Encoder
): Promise<RefinementCoverageReport> {
  const encoder = tryResolveSemanticEncoder(encoderOverride);
  if (!encoder) {
    return computeRefinementCoverage(input, catalog);
  }

  const excluded = new Set(input.excludedLeafUrns || []);
  const combinedText = [
    input.title || '',
    input.problem || '',
    input.decisionText || '',
    input.detailedSpec || '',
    (input.structuredFacts || []).map((f) => f.statement).join(' ')
  ]
    .filter(Boolean)
    .join(' ');

  const leafCandidates = Object.values(catalog.entities)
    .filter((e) => e.kind === 'leaf' && !excluded.has(e.urn))
    .map((leaf) => ({
      item: leaf,
      text: `${leaf.title || leaf.urn}. ${leaf.description || ''} ${(leaf.keywords || []).join(', ')}`
    }));

  const semanticMatches = await matchEntitiesSemantically(combinedText, leafCandidates, {
    encoder,
    threshold: 0.75,
    topK: 8
  });

  const existingBindings = input.explicitBindings || [];
  const existingUrns = new Set<string>(existingBindings.map((b) => b.urn));
  const mergedBindings: OntologyBindingItem[] = [...existingBindings];
  for (const m of semanticMatches) {
    if (!existingUrns.has(m.item.urn)) {
      existingUrns.add(m.item.urn);
      mergedBindings.push({
        urn: m.item.urn,
        revision: m.item.revision ?? 1
      });
    }
  }

  return computeRefinementCoverage(
    {
      ...input,
      explicitBindings: mergedBindings
    },
    catalog
  );
}

