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
import {
  detectEmergentCapabilityNeed,
  resolveTogafDomain,
  type TogafDomainId
} from '../../domain/edp/togafTaxonomy.js';
import {
  type AccessPathEntry,
  type AxisActivationReason,
  type AxisActivationSource,
  type AxisCoverageItem,
  type AxisCoverageStatus,
  type AxisRelevanceLevel,
  type BindingOrigin,
  type CandidateLeafSummary,
  type ClauseCoverageItem,
  type ConscientiousCoverageMetrics,
  type CrossAxisDependencyIssue,
  type DecisionSlotItem,
  type DecisionSlotStatus,
  type HldConceptSummary,
  type HydratedCapacitySummary,
  type LldHydrationOverrides,
  type MultiAxisHydratedInventory,
  type MultiAxisOracleEvaluationResult,
  type MultiAxisOracleViolation,
  type OracleRuleProjectionGap,
  type OracleVerdictSource,
  type PlanningGranularity,
  type PlanningStageLabel,
  type RefinementCoverageReport,
  type StructuredFactInput,
  type SubjectRefinementInput
} from './refinementCoverageTypes.js';
import {
  collectInstantiatedComponents,
  computeTransitivePrerequisiteAxes,
  decomposeIntentionClauses,
  extractClauseIdentifiers,
  findStrongLinkForLeaf,
  inferOracleVerdictSource,
  loadImplementedRegoRuleNames,
  matchEntityAgainstCorpus,
  normalizeText,
  ratifyDefaultDecisionSlots,
  resolveSubjectConcepts,
  sanitizeHostnameSegment,
  scoreEntityAgainstCorpus,
  toCandidateSummary,
  type TransitivePrerequisiteMatch
} from './refinementConceptMatcher.js';

export type {
  AccessPathEntry,
  AxisActivationReason,
  AxisActivationSource,
  AxisCoverageItem,
  AxisCoverageStatus,
  AxisRelevanceLevel,
  BindingOrigin,
  CandidateLeafSummary,
  ClauseCoverageItem,
  ConscientiousCoverageMetrics,
  CrossAxisDependencyIssue,
  DecisionSlotItem,
  DecisionSlotStatus,
  HldConceptSummary,
  HydratedCapacitySummary,
  LldHydrationOverrides,
  MultiAxisHydratedInventory,
  MultiAxisOracleEvaluationResult,
  MultiAxisOracleViolation,
  OracleRuleProjectionGap,
  OracleVerdictSource,
  PlanningGranularity,
  PlanningStageLabel,
  RefinementCoverageReport,
  StructuredFactInput,
  SubjectRefinementInput,
  TransitivePrerequisiteMatch
};

export {
  collectInstantiatedComponents,
  computeTransitivePrerequisiteAxes,
  decomposeIntentionClauses,
  extractClauseIdentifiers,
  findStrongLinkForLeaf,
  inferOracleVerdictSource,
  loadImplementedRegoRuleNames,
  ratifyDefaultDecisionSlots,
  resolveSubjectConcepts,
  sanitizeHostnameSegment
};

export { composeMultiAxisHydration } from './refinementMultiAxisHydration.js';
export {
  computeRefinementCoverageAsync,
  decomposeIntentionClausesAsync,
  evaluateMultiAxisOracle,
  findLeavesWithOracleRulesWithoutProjections
} from './refinementOracleEvaluator.js';

export function computeRefinementCoverage(
  input: SubjectRefinementInput,
  catalog: OntologyCatalog
): RefinementCoverageReport {
  const matchedConcepts = resolveSubjectConcepts(input, catalog);
  const implementedRegoRules = loadImplementedRegoRuleNames();
  const factsText = (input.structuredFacts || []).map((f) => f.statement).join(' ');
  const rawCombinedText = [
    input.title || '',
    input.problem || '',
    input.decisionText || '',
    input.detailedSpec || '',
    factsText
  ].join(' ');
  const corpus = normalizeText(rawCombinedText);

  const corpusCandidateIds = extractClauseIdentifiers(
    [
      rawCombinedText,
      ...(input.structuredFacts || []).map((f) => `${f.id || ''} ${f.target || ''}`)
    ].join(' ')
  );

  const explicitBindingSet = new Set<string>(
    (input.explicitBindings || []).map((b) => b.urn)
  );
  const excludedLeafSet = new Set<string>(input.excludedLeafUrns || []);
  const excludedAxisSet = new Set<string>(input.excludedAxisUrns || []);
  const customComponentMap = input.componentUrnMap;
  const boundLeafUrns = new Set<string>(explicitBindingSet);
  const shouldAutoBind = input.autoBindFromText ?? explicitBindingSet.size === 0;
  const isAutoConceptMode =
    !input.selectedConceptUrn ||
    input.selectedConceptUrn === 'AUTO' ||
    input.selectedConceptUrn === 'ALL';
  const isManualConceptSelection =
    Boolean(input.selectedConceptUrn && input.selectedConceptUrn !== 'AUTO');

  // 1. Collecte des axes de raffinement obligatoires (axes applicatifs contextuels + triplets `requires_aspect` des concepts retenus)
  const mandatoryAxisMap = new Map<string, OntologyTriplet>();

  const CONTEXTUAL_EXTENDED_AXIS_PREFIXES = [
    'urn:archinex:ontology:axis:endpoint_',
    'urn:archinex:ontology:axis:esim_',
    'urn:archinex:ontology:axis:oss_',
    'urn:archinex:ontology:axis:cmdb_',
    'urn:archinex:ontology:axis:service_assurance_',
    'urn:archinex:ontology:axis:non3gpp_',
    'urn:archinex:ontology:axis:core_5g_',
    'urn:archinex:ontology:axis:embms_',
    'urn:archinex:ontology:axis:pqc_'
  ];
  const isContextualExtendedAxis = (urn: string): boolean =>
    CONTEXTUAL_EXTENDED_AXIS_PREFIXES.some((p) => urn.startsWith(p));

  if (
    isAutoConceptMode ||
    Array.from(explicitBindingSet).some(
      (u) =>
        u.includes(':application:') ||
        u.includes(':endpoint:') ||
        u.includes(':esim:') ||
        u.includes(':oss:') ||
        u.includes(':smo:') ||
        u.includes(':cmdb:') ||
        u.includes(':assurance:') ||
        u.includes(':interworking:') ||
        u.includes(':pqc:')
    )
  ) {
    const isContextualDomainAxis = (e: OntologyEntity): boolean =>
      e.kind === 'axis' &&
      (e.domain === 'application' ||
        e.togaf_domain === 'application-business' ||
        isContextualExtendedAxis(e.urn));

    const appAxes = Object.values(catalog.entities).filter(isContextualDomainAxis);

    const paddedCorpus = ` ${corpus.replace(/[^a-z0-9-]+/g, ' ')} `;
    const matchesEntityKeywords = (entity: OntologyEntity): boolean => {
      const kws = Array.isArray(entity.keywords) ? entity.keywords : [];
      for (const kw of kws) {
        const normKw = normalizeText(String(kw)).replace(/[^a-z0-9-]+/g, ' ').trim();
        if (!normKw) continue;
        if (paddedCorpus.includes(` ${normKw} `) || (normKw.length >= 6 && corpus.includes(normKw))) {
          return true;
        }
      }
      return false;
    };

    const matchedAppAxisUrns = new Set<string>();
    for (const appAxis of appAxes) {
      const implTriplets = queryOntologyTriplets(catalog, {
        subject: appAxis.urn,
        predicate: 'implemented_by'
      });
      const axisMatched = isAutoConceptMode && matchesEntityKeywords(appAxis);
      let leafMatched = false;
      for (const t of implTriplets) {
        if (explicitBindingSet.has(t.object)) {
          leafMatched = true;
          break;
        }
        const leaf = catalog.entities[t.object];
        if (!leaf || !isAutoConceptMode || excludedLeafSet.has(leaf.urn)) continue;
        if (
          matchesEntityKeywords(leaf) ||
          (corpusCandidateIds.length > 0 && Boolean(findStrongLinkForLeaf(leaf, corpusCandidateIds, catalog)))
        ) {
          leafMatched = true;
          break;
        }
      }
      if (axisMatched || leafMatched) {
        matchedAppAxisUrns.add(appAxis.urn);
      }
    }

    // Inclure également tout axe prérequis des axes contextuels détectés
    if (matchedAppAxisUrns.size > 0) {
      const hasExtendedContextAxis = Array.from(matchedAppAxisUrns).some(isContextualExtendedAxis);
      const allowedPrereqTransverseAxes = new Set([
        'urn:archinex:ontology:axis:hsm_key_custody',
        'urn:archinex:ontology:axis:pki_hierarchy',
        'urn:archinex:ontology:axis:wan_interco_encryption',
        'urn:archinex:ontology:axis:oss_smo_mediation'
      ]);
      const appPrereqs = computeTransitivePrerequisiteAxes(matchedAppAxisUrns, catalog);
      for (const prereqUrn of appPrereqs.keys()) {
        const prereqEntity = catalog.entities[prereqUrn];
        if (
          prereqEntity?.kind === 'axis' &&
          (prereqEntity.domain === 'application' ||
            prereqEntity.togaf_domain === 'application-business' ||
            isContextualExtendedAxis(prereqEntity.urn) ||
            (hasExtendedContextAxis && allowedPrereqTransverseAxes.has(prereqEntity.urn)))
        ) {
          matchedAppAxisUrns.add(prereqUrn);
        }
      }
    }

    for (const appAxisUrn of matchedAppAxisUrns) {
      mandatoryAxisMap.set(appAxisUrn, {
        id: `tr-ctx-${appAxisUrn}`,
        subject: matchedConcepts[0]?.urn || 'urn:archinex:ontology:concept:application_allocation',
        predicate: 'requires_aspect',
        object: appAxisUrn,
        rationale:
          'Axe d’allocation fonctionnelle et de responsabilité de composant logique requis par le périmètre du sujet (Zéro Défaut Silencieux).'
      });
    }
  }

  for (const concept of matchedConcepts) {
    const reqTriplets = queryOntologyTriplets(catalog, {
      subject: concept.urn,
      predicate: 'requires_aspect'
    });
    for (const t of reqTriplets) {
      if (!mandatoryAxisMap.has(t.object)) {
        mandatoryAxisMap.set(t.object, t);
      }
    }
  }

  // Inclure tout axe contenant une feuille explicitement liée (même si aucun concept parent n'a scoré)
  for (const explicitUrn of explicitBindingSet) {
    const implTriplet = (catalog.triplets || []).find(
      (t) => t.predicate === 'implemented_by' && t.object === explicitUrn
    );
    if (implTriplet && !mandatoryAxisMap.has(implTriplet.subject)) {
      mandatoryAxisMap.set(implTriplet.subject, {
        id: `tr-explicit-${implTriplet.subject}`,
        subject: matchedConcepts[0]?.urn || 'urn:archinex:ontology:concept:explicit_binding',
        predicate: 'requires_aspect',
        object: implTriplet.subject,
        rationale: 'Axe activé par liaison explicite d’une feuille ontologique.'
      });
    }
  }

  const axes: AxisCoverageItem[] = [];
  const outOfScopeAxes: AxisCoverageItem[] = [];

  // 1bis. Détection d'un besoin fonctionnel inédit / émergent (ex: IoT / LoRaWAN / MQTT ou sujet `isNovelSubject`)
  const catalogComponentNames = Array.from(
    new Set(
      (input.availableComponents && input.availableComponents.length > 0
        ? input.availableComponents
        : Object.values(catalog.entities || {})
            .map((e) => (e.instantiated_component ? String(e.instantiated_component).replace(/^urn:archinex:component:/, '') : ''))
            .filter(Boolean))
    )
  );
  const explicitEmergentUrn = Array.from(explicitBindingSet).find((u) =>
    u.startsWith('urn:archinex:ontology:application:emergent:')
  );
  const hasExplicitEmergentBinding = Boolean(explicitEmergentUrn);
  const detectedEmergent =
    input.emergentCapability ??
    (isAutoConceptMode || hasExplicitEmergentBinding
      ? detectEmergentCapabilityNeed(rawCombinedText, undefined, {
          isNovelSubject: input.isNovelSubject,
          fallbackTitle: input.title,
          availableComponents: catalogComponentNames
        })
      : undefined);

  if (detectedEmergent || hasExplicitEmergentBinding) {
    const inferredNewCompMatch = explicitEmergentUrn
      ? /^urn:archinex:ontology:application:emergent:new_([a-z0-9_-]+)$/i.exec(explicitEmergentUrn)
      : null;
    const inferredCompName = inferredNewCompMatch
      ? inferredNewCompMatch[1].replace(/_/g, '-').toLowerCase()
      : 'custom-domain-service';
    const emergent = detectedEmergent ?? {
      isEmergent: true,
      capabilityId: `emergent-${inferredCompName}`,
      title: input.title || 'Capacité Fonctionnelle Émergente',
      togafDomain: 'application-business' as TogafDomainId,
      documentEngineLayer: 'application' as const,
      suggestedComponentName: inferredCompName,
      suggestedTier: 'application' as const,
      candidateExistingComponents: catalogComponentNames.slice(0, 6),
      rationale:
        'Besoin fonctionnel émergent exigeant une allocation explicite de responsabilité de composant logique.'
    };

    const emergentAxisUrn = 'urn:archinex:ontology:axis:emergent_component_allocation';
    const newCompSlug = emergent.suggestedComponentName.replace(/[^a-z0-9_]/gi, '_').toLowerCase();
    const emergentCandidates: CandidateLeafSummary[] = [
      {
        urn: `urn:archinex:ontology:application:emergent:new_${newCompSlug}`,
        title: `Instancier un nouveau composant logique dédié (${emergent.suggestedComponentName})`,
        domain: 'application',
        revision: 1,
        oracleRules: ['data.archinex.edp.multiaxis.deny_component_substrate_mismatch'],
        projections: {
          allocation_mode: 'new_dedicated_component',
          instantiated_component: emergent.suggestedComponentName,
          tier: emergent.suggestedTier
        },
        targetComponents: [emergent.suggestedComponentName]
      },
      ...emergent.candidateExistingComponents.map((compName) => ({
        urn: `urn:archinex:ontology:application:emergent:allocate_${compName.replace(/[^a-z0-9_]/gi, '_').toLowerCase()}`,
        title: `Allouer la responsabilité au composant existant (${compName})`,
        domain: 'application',
        revision: 1,
        oracleRules: ['data.archinex.edp.multiaxis.deny_component_substrate_mismatch'],
        projections: {
          allocation_mode: 'existing_component',
          instantiated_component: compName
        },
        targetComponents: [compName]
      }))
    ];

    const emergentBound: CandidateLeafSummary[] = [];
    let emergentHasExplicit = false;
    let emergentHasExcluded = false;
    for (const cand of emergentCandidates) {
      if (excludedLeafSet.has(cand.urn)) {
        emergentHasExcluded = true;
      }
      if (explicitBindingSet.has(cand.urn)) {
        emergentBound.push(cand);
        boundLeafUrns.add(cand.urn);
        emergentHasExplicit = true;
      }
    }

    if (!emergentHasExplicit && !emergentHasExcluded && shouldAutoBind && emergentCandidates.length > 0) {
      emergentBound.push(emergentCandidates[0]);
      boundLeafUrns.add(emergentCandidates[0].urn);
    }

    const emergentOrigin: BindingOrigin =
      emergentBound.length === 0
        ? 'none'
        : emergentHasExplicit
          ? 'explicit'
          : 'default_proposed';
    const emergentRequiresRatification = emergentOrigin === 'default_proposed';
    const emergentRules = Array.from(new Set(emergentBound.flatMap((l) => l.oracleRules)));
    const emergentExecRules = emergentRules.filter((r) => implementedRegoRules.has(r));
    const emergentPhantomRules = emergentRules.filter((r) => !implementedRegoRules.has(r));

    const emergentComponents = collectInstantiatedComponents(
      [emergentAxisUrn, ...emergentBound.map((l) => l.urn)],
      catalog,
      customComponentMap
    );
    const isEmergentExcluded = excludedAxisSet.has(emergentAxisUrn);
    const emergentAxisItem: AxisCoverageItem = {
      axisUrn: emergentAxisUrn,
      axisTitle: `Axe Émergent : ${emergent.title}`,
      domain: 'application',
      togafDomain: emergent.togafDomain,
      rationale: emergent.rationale,
      status:
        emergentBound.length === 0
          ? 'missing_refinement'
          : emergentRules.length > 0
            ? 'covered_executable'
            : 'covered_no_oracle',
      bindingOrigin: emergentOrigin,
      requiresRatification: emergentRequiresRatification,
      boundLeaves: emergentBound,
      candidateLeaves: emergentCandidates,
      oracleRulesCount: emergentRules.length,
      executableOracleRules: emergentExecRules,
      phantomOracleRules: emergentPhantomRules,
      hasPhantomOracle: emergentPhantomRules.length > 0,
      instantiatedComponents: emergentComponents,
      activationReason: {
        source: 'emergent_capability',
        summary: `Besoin fonctionnel émergent détecté (${emergent.suggestedComponentName})`,
        matchedKeywords: [],
        matchedRequirementIds: [],
        matchedClauseUrns: [],
        matchedComponents: emergentComponents
      },
      relevanceScore: 10,
      relevanceLevel: isEmergentExcluded ? 'out_of_scope' : 'high',
      isOutOfScope: isEmergentExcluded,
      isManuallyExcluded: isEmergentExcluded
    };

    if (isEmergentExcluded) {
      for (const l of emergentBound) {
        boundLeafUrns.delete(l.urn);
      }
      outOfScopeAxes.push(emergentAxisItem);
      if (input.includeOutOfScopeAxes) {
        axes.push(emergentAxisItem);
      }
    } else {
      axes.push(emergentAxisItem);
    }
  }

  for (const [axisUrn, reqTriplet] of mandatoryAxisMap.entries()) {
    const axisEntity = catalog.entities[axisUrn];
    const isApplicationAxis =
      axisEntity?.domain === 'application' || axisEntity?.togaf_domain === 'application-business';
    const implTriplets = queryOntologyTriplets(catalog, {
      subject: axisUrn,
      predicate: 'implemented_by'
    });

    const candidateLeaves: CandidateLeafSummary[] = [];
    const boundLeaves: CandidateLeafSummary[] = [];
    let hasExplicitBinding = false;
    let hasStrongLinkBinding = false;
    let bestAutoAppCandidate: { summary: CandidateLeafSummary; score: number } | null = null;
    const axisMatchDetails = axisEntity
      ? matchEntityAgainstCorpus(axisEntity, corpus)
      : { score: 0, directKeywordScore: 0, matchedKeywords: [] };
    const matchedKeywordsSet = new Set<string>(axisMatchDetails.matchedKeywords);
    const matchedRequirementIdsSet = new Set<string>();
    const matchedClauseUrnsSet = new Set<string>();
    let bestLeafCorpusScore = 0;
    let componentMentionedInCorpus = false;

    for (const implT of implTriplets) {
      const leafEntity = catalog.entities[implT.object];
      if (!leafEntity) continue;

      const summary = toCandidateSummary(leafEntity, catalog, customComponentMap);
      candidateLeaves.push(summary);

      const isExplicitlyBound = explicitBindingSet.has(leafEntity.urn);
      const isExcluded = excludedLeafSet.has(leafEntity.urn);
      const strongLinkMatch =
        !isExcluded && corpusCandidateIds.length > 0
          ? findStrongLinkForLeaf(leafEntity, corpusCandidateIds, catalog)
          : null;
      const hasStrongLinkInCorpus = shouldAutoBind && Boolean(strongLinkMatch);
      if (strongLinkMatch) {
        if (strongLinkMatch.isUrn) {
          matchedClauseUrnsSet.add(strongLinkMatch.matchedIdentifier);
        } else {
          matchedRequirementIdsSet.add(strongLinkMatch.matchedIdentifier);
        }
      }

      const leafMatchDetails = !isExcluded
        ? matchEntityAgainstCorpus(leafEntity, corpus)
        : { score: 0, directKeywordScore: 0, matchedKeywords: [] };
      for (const kw of leafMatchDetails.matchedKeywords) {
        matchedKeywordsSet.add(kw);
      }
      if (leafMatchDetails.score > bestLeafCorpusScore) {
        bestLeafCorpusScore = leafMatchDetails.score;
      }
      for (const comp of summary.targetComponents || []) {
        if (corpus.includes(normalizeText(comp))) {
          componentMentionedInCorpus = true;
        }
      }

      const semanticScore = shouldAutoBind ? leafMatchDetails.score : 0;
      // Liaison automatique sur un MOT-CLÉ de la feuille, jamais sur un simple mot de son titre : le titre est un libellé
      // éditorial du Knowledge Hub (il change sans que le sens change) et un seul mot courant (« alimentation ») liait
      // une variante concurrente (UPS N+1) en plus de la feuille 2N, qui en écrasait l'hydratation.
      const hasKeywordHit = shouldAutoBind && leafMatchDetails.directKeywordScore > 0;
      const isDefaultStandard =
        shouldAutoBind && !isExcluded && leafEntity.is_default_standard === true;

      if (isExplicitlyBound) {
        boundLeafUrns.add(leafEntity.urn);
        boundLeaves.push(summary);
        hasExplicitBinding = true;
      } else if (isApplicationAxis) {
        // Pour un axe d'allocation applicative (ex: SIG), on ne pré-sélectionne qu'une seule variante
        // proposée par défaut (jamais toutes les variantes contradictoires en même temps) et on exige la ratification humaine.
        const combinedScore = semanticScore + (hasStrongLinkInCorpus ? 5 : 0) + (isDefaultStandard ? 1 : 0);
        if (combinedScore > 0 && (!bestAutoAppCandidate || combinedScore > bestAutoAppCandidate.score)) {
          bestAutoAppCandidate = { summary, score: combinedScore };
        }
      } else if (hasStrongLinkInCorpus || hasKeywordHit || isDefaultStandard) {
        boundLeafUrns.add(leafEntity.urn);
        boundLeaves.push(summary);
        if (hasStrongLinkInCorpus) {
          hasStrongLinkBinding = true;
        }
      }
    }

    const axisHasExcludedLeaf = candidateLeaves.some((c) => excludedLeafSet.has(c.urn));

    const parentConceptEntity = catalog.entities[reqTriplet.subject];
    const conceptMatchDetails = parentConceptEntity
      ? matchEntityAgainstCorpus(parentConceptEntity, corpus)
      : { score: 0, directKeywordScore: 0, matchedKeywords: [] };
    const axisDirectScore =
      axisMatchDetails.score + bestLeafCorpusScore + (componentMentionedInCorpus ? 4 : 0);
    const isManuallyExcluded = excludedAxisSet.has(axisUrn);
    const isScopeRelevant =
      isManualConceptSelection ||
      hasExplicitBinding ||
      hasStrongLinkBinding ||
      matchedRequirementIdsSet.size > 0 ||
      matchedClauseUrnsSet.size > 0 ||
      isApplicationAxis ||
      reqTriplet.id.startsWith('tr-ctx-') ||
      axisDirectScore >= 2 ||
      conceptMatchDetails.directKeywordScore >= 4;
    const isOutOfScope = isManuallyExcluded || !isScopeRelevant;

    if (isOutOfScope) {
      for (const l of boundLeaves) {
        if (!explicitBindingSet.has(l.urn) || isManuallyExcluded) {
          boundLeafUrns.delete(l.urn);
        }
      }
    } else {
      if (
        isApplicationAxis &&
        !hasExplicitBinding &&
        !axisHasExcludedLeaf &&
        shouldAutoBind &&
        boundLeaves.length === 0
      ) {
        const chosen =
          bestAutoAppCandidate?.summary ||
          candidateLeaves.find((c) => c.oracleRules.length > 0) ||
          candidateLeaves[0];
        if (chosen) {
          boundLeafUrns.add(chosen.urn);
          boundLeaves.push(chosen);
        }
      }

      // Auto-raffinement par défaut (KAOS OR-Refinement) : tant qu'une feuille standard homologuée existe
      // dans l'ontologie pour cet axe obligatoire, on la propose comme défaut (à ratifier).
      if (!axisHasExcludedLeaf && shouldAutoBind && boundLeaves.length === 0 && candidateLeaves.length > 0) {
        const defaultCandidate =
          candidateLeaves.find((c) => c.oracleRules.length > 0) || candidateLeaves[0];
        boundLeafUrns.add(defaultCandidate.urn);
        boundLeaves.push(defaultCandidate);
      }
    }

    const effectiveBoundLeaves = isOutOfScope && isManuallyExcluded ? [] : boundLeaves;
    const oracleRulesCount = effectiveBoundLeaves.reduce((acc, l) => acc + l.oracleRules.length, 0);
    const uniqueAxisOracleRules = Array.from(
      new Set(effectiveBoundLeaves.flatMap((l) => l.oracleRules))
    );
    const executableOracleRules = uniqueAxisOracleRules.filter((r) => implementedRegoRules.has(r));
    const phantomOracleRules = uniqueAxisOracleRules.filter((r) => !implementedRegoRules.has(r));

    const bindingOrigin: BindingOrigin =
      effectiveBoundLeaves.length === 0
        ? 'none'
        : hasExplicitBinding
          ? 'explicit'
          : isApplicationAxis
            ? 'default_proposed'
            : hasStrongLinkBinding
              ? 'strong_link'
              : 'default_proposed';

    const requiresRatification = bindingOrigin === 'default_proposed';

    let status: AxisCoverageStatus = 'missing_refinement';
    if (effectiveBoundLeaves.length > 0) {
      status = oracleRulesCount > 0 ? 'covered_executable' : 'covered_no_oracle';
    }

    const instantiatedComponents = collectInstantiatedComponents(
      [axisUrn, ...effectiveBoundLeaves.map((l) => l.urn)],
      catalog,
      customComponentMap
    );
    const matchedKeywords = Array.from(matchedKeywordsSet);
    const matchedRequirementIds = Array.from(matchedRequirementIdsSet);
    const matchedClauseUrns = Array.from(matchedClauseUrnsSet);
    const relevanceScore =
      (hasExplicitBinding ? 10 : 0) +
      (hasStrongLinkBinding || matchedRequirementIds.length > 0 ? 8 : 0) +
      axisDirectScore +
      Math.min(4, conceptMatchDetails.directKeywordScore);
    const relevanceLevel: AxisRelevanceLevel = isOutOfScope
      ? 'out_of_scope'
      : relevanceScore >= 6
        ? 'high'
        : relevanceScore >= 2
          ? 'medium'
          : 'low';

    const conceptTitle = parentConceptEntity?.title || reqTriplet.subject;
    let activationSource: AxisActivationSource = 'concept_match';
    let activationSummary = '';
    if (hasExplicitBinding) {
      activationSource = 'explicit_binding';
      const boundNames = effectiveBoundLeaves
        .filter((l) => explicitBindingSet.has(l.urn))
        .map((l) => l.title);
      activationSummary = `Rattaché explicitement via « ${boundNames.join(', ')} »`;
    } else if (hasStrongLinkBinding || matchedRequirementIds.length > 0 || matchedClauseUrns.length > 0) {
      activationSource = 'strong_link';
      activationSummary = `Déclenché par exigence / clause : ${[...matchedRequirementIds, ...matchedClauseUrns].join(', ')}`;
    } else if (matchedKeywords.length > 0 || axisDirectScore > 0) {
      activationSource = 'axis_keyword_match';
      activationSummary =
        matchedKeywords.length > 0
          ? `Activé par les mots-clés du sujet : ${matchedKeywords.slice(0, 6).join(', ')}`
          : `Activé par correspondance lexicale avec le titre de l’axe ou ses variantes`;
    } else if (isManualConceptSelection) {
      activationSource = 'manual_concept_selection';
      activationSummary = `Rattaché au concept sélectionné « ${conceptTitle} »`;
    } else {
      activationSource = 'concept_match';
      activationSummary =
        conceptMatchDetails.matchedKeywords.length > 0
          ? `Hérité du concept « ${conceptTitle} » (${conceptMatchDetails.matchedKeywords.slice(0, 4).join(', ')})`
          : `Hérité du concept « ${conceptTitle} »`;
    }

    if (isManuallyExcluded) {
      activationSummary = `Écarté manuellement du périmètre par l’architecte (${activationSummary})`;
    } else if (isOutOfScope) {
      activationSummary = `Hors-périmètre du sujet (aucun mot-clé, exigence ou composant cible direct ; ${activationSummary})`;
    }

    const axisItem: AxisCoverageItem = {
      axisUrn,
      axisTitle: axisEntity?.title || axisUrn,
      domain: axisEntity?.domain || 'architecture',
      togafDomain: resolveTogafDomain(axisEntity?.togaf_domain || axisEntity?.domain),
      rationale: reqTriplet.rationale || 'Axe obligatoire requis par le concept parent.',
      status,
      bindingOrigin,
      requiresRatification,
      boundLeaves: effectiveBoundLeaves,
      candidateLeaves,
      oracleRulesCount,
      executableOracleRules,
      phantomOracleRules,
      hasPhantomOracle: phantomOracleRules.length > 0,
      instantiatedComponents,
      activationReason: {
        source: activationSource,
        summary: activationSummary,
        matchedConceptUrn: parentConceptEntity?.urn,
        matchedConceptTitle: parentConceptEntity?.title,
        matchedKeywords,
        matchedRequirementIds,
        matchedClauseUrns,
        matchedComponents: instantiatedComponents
      },
      relevanceScore,
      relevanceLevel,
      isOutOfScope,
      isManuallyExcluded
    };

    if (isOutOfScope) {
      outOfScopeAxes.push(axisItem);
      if (input.includeOutOfScopeAxes) {
        axes.push(axisItem);
      }
    } else {
      axes.push(axisItem);
    }
  }

  // 2bis. Emplacements de décision (conscientisation : défaut proposé != décision ratifiée + prérequis transitifs)
  const decisionSlots: DecisionSlotItem[] = axes.map((axis) => {
    const execCount = axis.executableOracleRules?.length ?? 0;
    let slotStatus: DecisionSlotStatus = 'open';
    if (axis.boundLeaves.length > 0) {
      if (axis.requiresRatification) {
        slotStatus = 'default_proposed';
      } else {
        slotStatus = execCount > 0 ? 'bound_verified' : 'bound_unverified';
      }
    }

    return {
      slotId: `slot:${axis.axisUrn}`,
      axisUrn: axis.axisUrn,
      axisTitle: axis.axisTitle,
      togafDomain: axis.togafDomain || resolveTogafDomain(axis.domain),
      status: slotStatus,
      bindingOrigin: axis.bindingOrigin || 'none',
      requiresRatification: Boolean(axis.requiresRatification),
      boundLeafUrns: axis.boundLeaves.map((l) => l.urn),
      candidateLeafUrns: axis.candidateLeaves.map((l) => l.urn),
      executableOracleRules: axis.executableOracleRules || [],
      phantomOracleRules: axis.phantomOracleRules || [],
      instantiatedComponents: axis.instantiatedComponents || [],
      isTransitivePrerequisite: false
    };
  });

  const transitivePrereqs = computeTransitivePrerequisiteAxes(
    [...mandatoryAxisMap.keys(), ...boundLeafUrns, ...explicitBindingSet],
    catalog
  );

  for (const [targetAxisUrn, prereqMatch] of transitivePrereqs.entries()) {
    if (
      mandatoryAxisMap.has(targetAxisUrn) ||
      excludedAxisSet.has(targetAxisUrn)
    ) {
      continue;
    }
    const axisEntity = catalog.entities[targetAxisUrn];
    const implTriplets = queryOntologyTriplets(catalog, {
      subject: targetAxisUrn,
      predicate: 'implemented_by'
    });

    const candidateLeaves: CandidateLeafSummary[] = [];
    const slotBoundLeaves: CandidateLeafSummary[] = [];
    let hasExplicit = false;
    let hasStrongLink = false;

    for (const implT of implTriplets) {
      const leafEntity = catalog.entities[implT.object];
      if (!leafEntity) continue;
      const summary = toCandidateSummary(leafEntity, catalog, customComponentMap);
      candidateLeaves.push(summary);

      const isExplicitlyBound = explicitBindingSet.has(leafEntity.urn);
      const isExcluded = excludedLeafSet.has(leafEntity.urn);
      const hasStrongLinkInCorpus =
        shouldAutoBind && !isExcluded && corpusCandidateIds.length > 0
          ? Boolean(findStrongLinkForLeaf(leafEntity, corpusCandidateIds, catalog))
          : false;

      if (isExplicitlyBound || hasStrongLinkInCorpus) {
        slotBoundLeaves.push(summary);
        if (isExplicitlyBound) {
          hasExplicit = true;
        } else {
          hasStrongLink = true;
        }
      }
    }

    const slotHasExcludedLeaf = candidateLeaves.some((c) => excludedLeafSet.has(c.urn));
    let slotOrigin: BindingOrigin = 'none';
    if (slotBoundLeaves.length > 0) {
      slotOrigin = hasExplicit ? 'explicit' : hasStrongLink ? 'strong_link' : 'default_proposed';
    } else if (!slotHasExcludedLeaf && shouldAutoBind && candidateLeaves.length > 0) {
      const proposed =
        candidateLeaves.find((c) => Boolean(catalog.entities[c.urn]?.is_default_standard)) ||
        candidateLeaves.find((c) => c.oracleRules.length > 0) ||
        candidateLeaves[0];
      slotBoundLeaves.push(proposed);
      slotOrigin = 'default_proposed';
    }

    const requiresRatification = slotOrigin === 'default_proposed';
    const uniqueSlotRules = Array.from(new Set(slotBoundLeaves.flatMap((l) => l.oracleRules)));
    const executableOracleRules = uniqueSlotRules.filter((r) => implementedRegoRules.has(r));
    const phantomOracleRules = uniqueSlotRules.filter((r) => !implementedRegoRules.has(r));

    let slotStatus: DecisionSlotStatus = 'open';
    if (slotBoundLeaves.length > 0) {
      if (requiresRatification) {
        slotStatus = 'default_proposed';
      } else {
        slotStatus = executableOracleRules.length > 0 ? 'bound_verified' : 'bound_unverified';
      }
    }

    decisionSlots.push({
      slotId: `slot:${targetAxisUrn}`,
      axisUrn: targetAxisUrn,
      axisTitle: axisEntity?.title || targetAxisUrn,
      togafDomain: resolveTogafDomain(axisEntity?.togaf_domain || axisEntity?.domain),
      status: slotStatus,
      bindingOrigin: slotOrigin,
      requiresRatification,
      boundLeafUrns: slotBoundLeaves.map((l) => l.urn),
      candidateLeafUrns: candidateLeaves.map((l) => l.urn),
      executableOracleRules,
      phantomOracleRules,
      instantiatedComponents: collectInstantiatedComponents(
        [targetAxisUrn, ...slotBoundLeaves.map((l) => l.urn)],
        catalog,
        customComponentMap
      ),
      isTransitivePrerequisite: true,
      triggeredByAxisUrn: prereqMatch.triggeredByAxisUrn
    });
  }

  // 3. Vérification des dépendances inter-axes (`depends_on`, `constrains`, `conflicts_with`)
  const dependencyIssues: CrossAxisDependencyIssue[] = [];
  const allTriplets = catalog.triplets || [];
  for (const t of allTriplets) {
    if (t.predicate === 'depends_on' || t.predicate === 'constrains') {
      if (boundLeafUrns.has(t.subject) && !boundLeafUrns.has(t.object)) {
        const srcTitle = catalog.entities[t.subject]?.title || t.subject;
        const dstTitle = catalog.entities[t.object]?.title || t.object;
        dependencyIssues.push({
          tripletId: t.id,
          sourceUrn: t.subject,
          predicate: t.predicate,
          targetUrn: t.object,
          message: `Dépendance inter-axes non résolue : "${srcTitle}" (${t.predicate}) requiert "${dstTitle}" (${t.object}).`
        });
      }
    } else if (t.predicate === 'conflicts_with') {
      if (boundLeafUrns.has(t.subject) && boundLeafUrns.has(t.object)) {
        const srcTitle = catalog.entities[t.subject]?.title || t.subject;
        const dstTitle = catalog.entities[t.object]?.title || t.object;
        dependencyIssues.push({
          tripletId: t.id,
          sourceUrn: t.subject,
          predicate: 'conflicts_with',
          targetUrn: t.object,
          message: `Conflit ontologique : "${srcTitle}" est incompatible avec "${dstTitle}".`
        });
      }
    }
  }

  // 4. Construction de la liste déterministe des liaisons multi-axes
  const composedBindings: OntologyBindingItem[] = Array.from(boundLeafUrns)
    .sort()
    .map((urn) => ({
      urn,
      revision: catalog.entities[urn]?.revision ?? 1
    }));

  // 5. Analyse des clauses d'intention atomiques
  const clauses = decomposeIntentionClauses(input, catalog, boundLeafUrns);

  // 6. Calcul des métriques de complétude KAOS
  const coveredExecutableAxes = axes.filter((a) => a.status === 'covered_executable').length;
  const coveredNoOracleAxes = axes.filter((a) => a.status === 'covered_no_oracle').length;
  const missingAxes = axes.filter((a) => a.status === 'missing_refinement').length;
  const totalMandatoryAxes = axes.length;

  const axisCoveragePercent =
    totalMandatoryAxes > 0
      ? Math.round(((coveredExecutableAxes + coveredNoOracleAxes * 0.5) / totalMandatoryAxes) * 100)
      : 100;

  const coveredClauses = clauses.filter((c) => c.status === 'covered').length;
  const totalClauses = clauses.length;
  const clauseCoveragePercent =
    totalClauses > 0 ? Math.round((coveredClauses / totalClauses) * 100) : 100;

  const isComplete =
    totalMandatoryAxes > 0 &&
    missingAxes === 0 &&
    coveredNoOracleAxes === 0 &&
    dependencyIssues.length === 0;

  const totalSlots = decisionSlots.length;
  const openSlots = decisionSlots.filter((s) => s.status === 'open').length;
  const defaultProposedSlots = decisionSlots.filter((s) => s.status === 'default_proposed').length;
  const boundUnverifiedSlots = decisionSlots.filter((s) => s.status === 'bound_unverified').length;
  const boundVerifiedSlots = decisionSlots.filter((s) => s.status === 'bound_verified').length;
  const waivedSlots = decisionSlots.filter((s) => s.status === 'waived').length;
  const ratifiedCount = boundVerifiedSlots + boundUnverifiedSlots + waivedSlots;
  const humanRatifiedRatio =
    totalSlots > 0 ? Math.round((ratifiedCount / totalSlots) * 1000) / 1000 : 0;
  const verifiedOracleRatio =
    totalSlots > 0 ? Math.round((boundVerifiedSlots / totalSlots) * 1000) / 1000 : 0;
  const phantomOracleCount = decisionSlots.reduce(
    (acc, s) => acc + s.phantomOracleRules.length,
    0
  );
  const transitivePrerequisitesCount = decisionSlots.filter(
    (s) => s.isTransitivePrerequisite
  ).length;
  const isConscientiouslyComplete =
    totalSlots > 0 &&
    openSlots === 0 &&
    defaultProposedSlots === 0 &&
    boundUnverifiedSlots === 0 &&
    phantomOracleCount === 0 &&
    dependencyIssues.length === 0;

  const allConcepts: HldConceptSummary[] = Object.values(catalog.entities)
    .filter((e) => e.kind === 'concept')
    .map((e) => {
      const reqCount = queryOntologyTriplets(catalog, {
        subject: e.urn,
        predicate: 'requires_aspect'
      }).length;
      const matchEntry = matchedConcepts.find((m) => m.urn === e.urn);
      return {
        urn: e.urn,
        title: e.title || e.urn,
        domain: e.domain || 'architecture',
        axesCount: reqCount,
        score: matchEntry?.score ?? scoreEntityAgainstCorpus(e, corpus)
      };
    });

  return {
    matchedConcepts,
    allConcepts,
    selectedConceptUrn: input.selectedConceptUrn || 'AUTO',
    emergentCapability: detectedEmergent,
    axes,
    outOfScopeAxes,
    filteredOutAxesCount: outOfScopeAxes.length,
    clauses,
    dependencyIssues,
    composedBindings,
    decisionSlots,
    conscientiousMetrics: {
      totalSlots,
      openSlots,
      defaultProposedSlots,
      boundUnverifiedSlots,
      boundVerifiedSlots,
      waivedSlots,
      humanRatifiedRatio,
      verifiedOracleRatio,
      phantomOracleCount,
      transitivePrerequisitesCount,
      isConscientiouslyComplete
    },
    metrics: {
      coveredExecutableAxes,
      coveredNoOracleAxes,
      missingAxes,
      totalMandatoryAxes,
      axisCoveragePercent,
      coveredClauses,
      totalClauses,
      clauseCoveragePercent,
      isComplete
    }
  };
}

