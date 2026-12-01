import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  queryOntologyTriplets,
  type OntologyBindingItem,
  type OntologyCatalog,
  type OntologyEntity,
  type OntologyTriplet
} from './ontologyClient.js';
import {
  DEFAULT_URN_TO_COMPONENT,
  resolveTargetComponentsForUrns
} from '../../domain/edp/componentCatalog.js';
import { detectEmergentCapabilityNeed } from '../../domain/edp/togafTaxonomy.js';
import type {
  CandidateLeafSummary,
  ClauseCoverageItem,
  DecisionSlotItem,
  HldConceptSummary,
  OracleVerdictSource,
  RefinementCoverageReport,
  SubjectRefinementInput
} from './refinementCoverageTypes.js';

export function inferOracleVerdictSource(
  bindings: Array<OntologyBindingItem & { source?: string; ratificationStatus?: string }>,
  options?: { source?: OracleVerdictSource; hasRealInventory?: boolean; allRatified?: boolean }
): OracleVerdictSource {
  if (options?.source) return options.source;
  if (options?.hasRealInventory) return 'inventaire_reel';
  if (options?.allRatified && bindings.length > 0) return 'catalogue';
  if (
    bindings.length > 0 &&
    bindings.every(
      (b) =>
        b.source !== 'default' &&
        b.ratificationStatus !== 'default_proposed' &&
        (b.source !== undefined || b.ratificationStatus !== undefined)
    )
  ) {
    return 'catalogue';
  }
  return 'defaults';
}

export function sanitizeHostnameSegment(raw: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  const tail = cleaned.slice(-12).replace(/^-+|-+$/g, '');
  return tail || 'edge';
}

/**
 * Extrait les URNs de clauses doctrinales et identifiants d'exigences (ex: REQ-Lot1-1343) d'un texte ou d'un fait.
 */
export function extractClauseIdentifiers(text: string): string[] {
  const matches = new Set<string>();
  if (!text) return [];

  // URNs: urn:archinex:kb:clause:...
  const urnRegex = /urn:[a-zA-Z0-9._:-]+/g;
  let m: RegExpExecArray | null;
  while ((m = urnRegex.exec(text)) !== null) {
    const cleaned = m[0].replace(/[.,;:!?)]+$/, '');
    if (cleaned) matches.add(cleaned);
  }

  // Identifiants d'exigences ou clauses : REQ-..., EXIG-..., etc.
  const reqRegex = /\b(?:REQ|EXIG|CLAUSE)-[A-Za-z0-9_-]+\b/gi;
  while ((m = reqRegex.exec(text)) !== null) {
    const cleaned = m[0].replace(/[.,;:!?)]+$/, '');
    if (cleaned) matches.add(cleaned);
  }

  return Array.from(matches);
}

/**
 * Recherche un lien fort formel et déterministe entre une feuille d'ontologie et des identifiants de clauses/exigences.
 * Priorise `leaf.governed_by_clauses` et les triplets portant le prédicat `satisfies_clause`.
 */
export function findStrongLinkForLeaf(
  leaf: OntologyEntity,
  candidateIdentifiers: string[],
  catalog: OntologyCatalog
): { matchedIdentifier: string; tripletId?: string; isUrn: boolean } | null {
  const governed = Array.isArray(leaf.governed_by_clauses) ? leaf.governed_by_clauses : [];
  for (const id of candidateIdentifiers) {
    if (governed.includes(id)) {
      return { matchedIdentifier: id, isUrn: id.startsWith('urn:') };
    }
  }

  const triplets = queryOntologyTriplets(catalog, {
    subject: leaf.urn,
    predicate: 'satisfies_clause'
  });
  for (const id of candidateIdentifiers) {
    const matchingTriplet = triplets.find((t) => t.object === id);
    if (matchingTriplet) {
      return { matchedIdentifier: id, tripletId: matchingTriplet.id, isUrn: id.startsWith('urn:') };
    }
  }

  for (const id of candidateIdentifiers) {
    if (leaf.urn === id) {
      return { matchedIdentifier: id, isUrn: true };
    }
  }

  return null;
}

export function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export interface EntityMatchDetails {
  score: number;
  directKeywordScore: number;
  matchedKeywords: string[];
}

const CORPUS_STOP_WORDS = new Set([
  'avec',
  'pour',
  'dans',
  'sans',
  'sous',
  'vers',
  'entre',
  'tout',
  'tous',
  'toute',
  'toutes',
  'plus',
  'cette',
  'sont',
  'être',
  'etre',
  'avoir',
  'faire',
  'comme',
  'aussi',
  'afin',
  'selon',
  'ainsi',
  'dont',
  'leur',
  'leurs',
  'mode',
  'with',
  'from',
  'that',
  'this',
  'into',
  'only'
]);

export function matchEntityAgainstCorpus(entity: OntologyEntity, normalizedCorpus: string): EntityMatchDetails {
  const keywords = Array.isArray(entity.keywords) ? entity.keywords : [];
  const paddedCorpus = ` ${normalizedCorpus.replace(/[^a-z0-9-]+/g, ' ')} `;
  let directKeywordScore = 0;
  let score = 0;
  const matchedKeywords: string[] = [];
  for (const kw of keywords) {
    const rawKw = String(kw);
    const normKw = normalizeText(rawKw).replace(/[^a-z0-9-]+/g, ' ').trim();
    if (!normKw) continue;
    if (paddedCorpus.includes(` ${normKw} `)) {
      directKeywordScore += 2;
      score += 2;
      matchedKeywords.push(rawKw);
    }
  }
  const titleWords = normalizeText(entity.title || '')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3 && !CORPUS_STOP_WORDS.has(w));
  for (const w of titleWords) {
    if (paddedCorpus.includes(` ${w} `)) {
      score += 1;
    }
  }
  return { score, directKeywordScore, matchedKeywords };
}

export function scoreEntityAgainstCorpus(entity: OntologyEntity, normalizedCorpus: string): number {
  return matchEntityAgainstCorpus(entity, normalizedCorpus).score;
}

export function toCandidateSummary(
  entity: OntologyEntity,
  catalog?: OntologyCatalog,
  customComponentMap?: Record<string, string>
): CandidateLeafSummary {
  const targetComponents = catalog
    ? collectInstantiatedComponents([entity.urn], catalog, customComponentMap)
    : resolveTargetComponentsForUrns([entity.urn], {
        customMap: customComponentMap,
        entities: { [entity.urn]: entity }
      });
  return {
    urn: entity.urn,
    title: entity.title || entity.urn,
    domain: entity.domain || 'general',
    revision: entity.revision ?? 1,
    oracleRules: Array.isArray(entity.oracle_rules) ? (entity.oracle_rules as string[]) : [],
    projections: (entity.projections as Record<string, unknown>) || {},
    targetComponents
  };
}

/**
 * Identifie les concepts de haut niveau (HLD) dans l'ontologie qui correspondent au sujet,
 * en interrogeant les triplets `requires_aspect` et les mots-clés/faits du graphe (sans aiguillage en dur).
 */
export function resolveSubjectConcepts(
  input: SubjectRefinementInput,
  catalog: OntologyCatalog
): Array<{ urn: string; title: string; score: number }> {
  const factsText = (input.structuredFacts || [])
    .map((f) => `${f.category || ''} ${f.statement} ${f.target || ''}`)
    .join(' ');

  const corpus = normalizeText(
    [
      input.title || '',
      input.problem || '',
      input.decisionText || '',
      input.detailedSpec || '',
      factsText,
      input.subjectId || ''
    ].join(' ')
  );

  const requiresTriplets = queryOntologyTriplets(catalog, { predicate: 'requires_aspect' });
  const conceptUrnSet = new Set<string>();

  for (const t of requiresTriplets) {
    conceptUrnSet.add(t.subject);
  }
  for (const [urn, entity] of Object.entries(catalog.entities)) {
    if (entity.kind === 'concept') {
      conceptUrnSet.add(urn);
    }
  }

  const scored: Array<{ urn: string; title: string; score: number }> = [];

  for (const conceptUrn of conceptUrnSet) {
    const conceptEntity = catalog.entities[conceptUrn];
    if (!conceptEntity) continue;

    let score = scoreEntityAgainstCorpus(conceptEntity, corpus);

    // Propagation ascendante depuis les feuilles rattachées aux sous-axes du concept
    const axisTriplets = queryOntologyTriplets(catalog, {
      subject: conceptUrn,
      predicate: 'requires_aspect'
    });
    for (const axT of axisTriplets) {
      const leafTriplets = queryOntologyTriplets(catalog, {
        subject: axT.object,
        predicate: 'implemented_by'
      });
      for (const lfT of leafTriplets) {
        const leafEntity = catalog.entities[lfT.object];
        if (leafEntity) {
          score += scoreEntityAgainstCorpus(leafEntity, corpus);
        }
      }
    }

    scored.push({
      urn: conceptUrn,
      title: conceptEntity.title || conceptUrn,
      score
    });
  }

  scored.sort((a, b) => b.score - a.score || a.urn.localeCompare(b.urn));

  if (input.selectedConceptUrn && input.selectedConceptUrn !== 'AUTO') {
    if (input.selectedConceptUrn === 'ALL') {
      return scored;
    }
    const exact = scored.find((s) => s.urn === input.selectedConceptUrn);
    if (exact) {
      return [exact];
    }
  }

  const positiveMatches = scored.filter((s) => s.score > 0);
  if (positiveMatches.length > 0) {
    const maxScore = positiveMatches[0].score;
    return positiveMatches.filter(
      (s, idx) => idx === 0 || s.score >= Math.max(4, Math.ceil(maxScore * 0.65))
    );
  }

  return [];
}

/**
 * Décompose les faits structurés K18 et l'énoncé de décision / spécification L4 en clauses d'intention atomiques
 * et vérifie leur ancrage sur les feuilles de l'ontologie.
 */
export function decomposeIntentionClauses(
  input: SubjectRefinementInput,
  catalog: OntologyCatalog,
  boundLeafUrns: Set<string>,
  semanticLeafBySegment?: Map<string, OntologyEntity>
): ClauseCoverageItem[] {
  const rawEntries: Array<{ text: string; source: 'k18_fact' | 'spec_clause' }> = [];

  for (const fact of input.structuredFacts || []) {
    if (fact.statement && fact.statement.trim().length >= 4) {
      rawEntries.push({ text: fact.statement.trim(), source: 'k18_fact' });
    }
  }

  const rawText = [input.decisionText || '', input.detailedSpec || '', input.problem || '']
    .filter(Boolean)
    .join('. ');

  const segments = rawText
    .split(/(?:[.;•\n]|\bavec\b|\bet\b|\bainsi que\b)/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const seen = new Set<string>(rawEntries.map((e) => normalizeText(e.text)));
  for (const seg of segments) {
    const norm = normalizeText(seg);
    if (!seen.has(norm)) {
      seen.add(norm);
      rawEntries.push({ text: seg, source: 'spec_clause' });
    }
  }

  if (rawEntries.length === 0 && input.title) {
    rawEntries.push({ text: input.title.trim(), source: 'spec_clause' });
  }

  const implTriplets = queryOntologyTriplets(catalog, { predicate: 'implemented_by' });
  const leafEntities = Object.values(catalog.entities).filter(
    (e) => e.kind === 'leaf' || implTriplets.some((t) => t.object === e.urn)
  );

  return rawEntries.map((entry, idx) => {
    const normSeg = normalizeText(entry.text);
    const candIds = extractClauseIdentifiers(entry.text);

    if (entry.source === 'k18_fact') {
      const matchingFact = (input.structuredFacts || []).find(
        (f) => f.statement && f.statement.trim() === entry.text
      );
      if (matchingFact) {
        if (matchingFact.id) candIds.push(matchingFact.id);
        if (matchingFact.target) candIds.push(...extractClauseIdentifiers(matchingFact.target));
      }
    }

    let bestLeaf: OntologyEntity | null = null;
    let matchMethod: 'strong_link' | 'heuristic' = 'heuristic';
    let matchedClauseUrn: string | undefined;
    let matchedRequirementId: string | undefined;
    let matchedTripletId: string | undefined;

    // 1. Priorisation stricte du Lien Fort formel (déterministe sans scoring heuristique flou)
    if (candIds.length > 0) {
      for (const leaf of leafEntities) {
        const link = findStrongLinkForLeaf(leaf, candIds, catalog);
        if (link) {
          bestLeaf = leaf;
          matchMethod = 'strong_link';
          matchedTripletId = link.tripletId;
          if (link.isUrn) {
            matchedClauseUrn = link.matchedIdentifier;
          } else {
            matchedRequirementId = link.matchedIdentifier;
          }

          if (Array.isArray(leaf.governed_by_clauses)) {
            if (!matchedClauseUrn) {
              matchedClauseUrn = leaf.governed_by_clauses.find((c) => c.startsWith('urn:'));
            }
            if (!matchedRequirementId) {
              matchedRequirementId = leaf.governed_by_clauses.find((c) => !c.startsWith('urn:'));
            }
          }
          break;
        }
      }
    }

    // 2. Repli sémantique (embeddings cosinus si pré-calculés) ou heuristique lexicale bornée
    if (!bestLeaf) {
      const semanticHit = semanticLeafBySegment?.get(entry.text);
      if (semanticHit) {
        bestLeaf = semanticHit;
      }
    }

    if (!bestLeaf) {
      let bestScore = 0;
      for (const leaf of leafEntities) {
        const sc = scoreEntityAgainstCorpus(leaf, normSeg);
        if (sc > bestScore) {
          bestScore = sc;
          bestLeaf = leaf;
        }
      }

      if (!bestLeaf && boundLeafUrns.size > 0) {
        for (const urn of boundLeafUrns) {
          const entity = catalog.entities[urn];
          if (entity && scoreEntityAgainstCorpus(entity, normSeg) > 0) {
            bestLeaf = entity;
            break;
          }
        }
      }

      if (bestLeaf) {
        matchMethod = 'heuristic';
        if (Array.isArray(bestLeaf.governed_by_clauses)) {
          matchedClauseUrn = bestLeaf.governed_by_clauses.find((c) => c.startsWith('urn:'));
          matchedRequirementId = bestLeaf.governed_by_clauses.find((c) => !c.startsWith('urn:'));
        }
      }
    }

    if (bestLeaf) {
      const parentAxisTriplet = implTriplets.find((t) => t.object === bestLeaf!.urn);
      const isBound = boundLeafUrns.has(bestLeaf.urn);
      return {
        clauseId: `CL-${idx + 1}`,
        text: entry.text,
        source: entry.source,
        matchedAxisUrn: parentAxisTriplet?.subject,
        matchedLeafUrn: bestLeaf.urn,
        matchedLeafTitle: bestLeaf.title || bestLeaf.urn,
        status: isBound ? 'covered' : 'unmapped',
        matchMethod,
        matchedClauseUrn,
        matchedRequirementId,
        tripletId: matchedTripletId
      };
    }

    return {
      clauseId: `CL-${idx + 1}`,
      text: entry.text,
      source: entry.source,
      status: 'unmapped'
    };
  });
}

/**
 * Extrait les règles OPA effectivement implémentées dans `edp/policies/multi_axis_refinement.rego`.
 * Permet de détecter les oracles fantômes déclarés dans l'ontologie sans règle exécutable correspondante.
 */
export function loadImplementedRegoRuleNames(policyPath?: string): Set<string> {
  const targetPath = policyPath ?? resolve(process.cwd(), 'edp/policies/multi_axis_refinement.rego');
  if (!existsSync(targetPath)) {
    return new Set();
  }
  const source = readFileSync(targetPath, 'utf8');
  const implemented = new Set<string>();
  const regex = /"rule"\s*:\s*"([^"]+)"/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(source)) !== null) {
    implemented.add(match[1]);
  }
  return implemented;
}

export interface TransitivePrerequisiteMatch {
  triggeredByAxisUrn: string;
  triplet: OntologyTriplet;
}

/**
 * Calcule la fermeture transitive des axes prérequis via les triplets `requires_prerequisite_axis`
 * (par ex. IPsec/mTLS -> PKI 3GPP -> Hiérarchie PKI -> HSM, ou OAM -> Bastion PAM -> IAM).
 */
export function computeTransitivePrerequisiteAxes(
  seedUrns: Iterable<string>,
  catalog: OntologyCatalog
): Map<string, TransitivePrerequisiteMatch> {
  const discovered = new Map<string, TransitivePrerequisiteMatch>();
  const visitedSeeds = new Set<string>();
  const queue: string[] = Array.from(seedUrns);
  const prereqTriplets = (catalog.triplets || []).filter(
    (t) => t.predicate === 'requires_prerequisite_axis'
  );

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visitedSeeds.has(current)) continue;
    visitedSeeds.add(current);

    for (const triplet of prereqTriplets) {
      if (triplet.subject !== current) continue;
      const targetAxisUrn = triplet.object;
      if (!discovered.has(targetAxisUrn)) {
        discovered.set(targetAxisUrn, {
          triggeredByAxisUrn: current,
          triplet
        });
      }
      if (!visitedSeeds.has(targetAxisUrn)) {
        queue.push(targetAxisUrn);
      }
    }
  }

  return discovered;
}

/**
 * Transforme les emplacements `default_proposed` (reconnus ou sélectionnés) en liaisons explicites ratifiées.
 */
export function ratifyDefaultDecisionSlots(
  report: RefinementCoverageReport,
  approvedSlotIds?: string[]
): OntologyBindingItem[] {
  const bindingMap = new Map<string, OntologyBindingItem>();
  for (const b of report.composedBindings) {
    bindingMap.set(b.urn, b);
  }

  const axisLeafRevisionMap = new Map<string, number | string>();
  for (const axis of report.axes) {
    for (const leaf of axis.candidateLeaves) {
      axisLeafRevisionMap.set(leaf.urn, leaf.revision);
    }
  }

  for (const slot of report.decisionSlots || []) {
    if (slot.status !== 'default_proposed') continue;
    if (approvedSlotIds && !approvedSlotIds.includes(slot.slotId)) continue;
    const leafUrn = slot.boundLeafUrns[0] || slot.candidateLeafUrns[0];
    if (!leafUrn || bindingMap.has(leafUrn)) continue;
    bindingMap.set(leafUrn, {
      urn: leafUrn,
      revision: axisLeafRevisionMap.get(leafUrn) ?? 1
    });
  }

  return Array.from(bindingMap.values()).sort((a, b) => a.urn.localeCompare(b.urn));
}

export function collectInstantiatedComponents(
  subjectUrns: string[],
  catalog: OntologyCatalog,
  customComponentMap?: Record<string, string>
): string[] {
  return resolveTargetComponentsForUrns(subjectUrns, {
    customMap: customComponentMap,
    entities: catalog.entities,
    triplets: catalog.triplets
  });
}

/**
 * Calcule la Matrice de Couverture du Raffinement (KAOS AND/OR Goal Refinement + Ontologie)
 * et compose les liaisons multi-axes d'un sujet.
 */
