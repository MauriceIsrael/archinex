/**
 * Évaluation de l'état de réalisation d'un objet Nautobot selon le contrat de write-back (#399)
 * et génération de liens directs vers Nautobot (Issue #379).
 *
 * Module pur (sans E/S) partagé entre le job de réconciliation, la vue « Dérive » (#379)
 * et la vue de couverture (#402).
 *
 * États de réalisation :
 *  - `unverified`        : Nautobot injoignable, réconciliation jamais exécutée, donnée périmée ou connecteur muet.
 *  - `realized_proven`   : objet actif/réalisé ET `realized_revision` === révision de la décision ET `evidence_ref` présent.
 *  - `declared_unproven` : objet déclaré actif/réalisé sans preuve (`evidence_ref`) ou révision divergente.
 *  - `planned`           : objet planifié (non encore réalisé) dans une réconciliation fraîche.
 */

import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import writeBackSchemaV1 from '../../schemas/write-back-contract.v1.schema.json' with { type: 'json' };
import { normalizeStatus } from './fieldOwnership.js';

const AjvConstructor = (Ajv as unknown as { default?: typeof Ajv }).default ?? Ajv;
const applyFormats = (addFormats as unknown as { default?: typeof addFormats }).default ?? addFormats;
const ajv = new AjvConstructor({ allErrors: true, strict: false });
applyFormats(ajv);
const validateWriteBackSchema = ajv.compile(writeBackSchemaV1);

export interface WriteBackRecordValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Valide un enregistrement complet du contrat de write-back (#399) côté lecture Archinex
 * contre le schéma JSON versionné `write-back-contract.v1.schema.json` (Ajv Draft-07).
 */
export function validateWriteBackRecord(payload: unknown): WriteBackRecordValidationResult {
  const schemaOk = Boolean(validateWriteBackSchema(payload));
  const errors = schemaOk
    ? []
    : (validateWriteBackSchema.errors || []).map((err) => {
        const path = err.instancePath || '#';
        return `${path}: ${err.message || 'Erreur de validation du contrat write-back'}`;
      });

  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const rev = (payload as Record<string, unknown>).realized_revision;
    if (
      typeof rev === 'number' &&
      (!Number.isFinite(rev) || !Number.isInteger(rev) || rev < 1) &&
      !errors.some((e) => e.startsWith('/realized_revision:'))
    ) {
      errors.push('/realized_revision: must be a finite integer >= 1');
    }
  }

  return { valid: errors.length === 0, errors };
}

export type RealizationState =
  | 'planned'
  | 'realized_proven'
  | 'declared_unproven'
  | 'unverified';

export interface WriteBackEvidence {
  realizedStatus: string | null;
  realizedAt: string | null;
  realizedRevision: number | null;
  realizedBy: string | null;
  evidenceRef: string | null;
}

export interface RealizationEvaluation {
  state: RealizationState;
  reason: string;
  observedStatus: string | null;
  evidence: WriteBackEvidence;
}

export interface RealizationItem {
  objectType: string;
  objectId: string;
  objectName: string;
  subjectId: string | null;
  decisionId: string | null;
  decisionRevision: number | null;
  clauseRefs: string[];
  state: RealizationState;
  reason: string;
  observedStatus: string | null;
  evidence: WriteBackEvidence;
  nautobotUrl: string | null;
  plannedSince?: string | null;
}

export interface RealizationCounts {
  planned: number;
  realized_proven: number;
  declared_unproven: number;
  unverified: number;
  total: number;
}

const REALIZED_STATUSES = new Set(['active', 'deployed', 'running', 'online']);
const PLANNED_STATUSES = new Set(['planned', 'staged', 'provisioning']);
const REGRESSED_STATUSES = new Set([
  'failed',
  'offline',
  'quarantined',
  'deprecated',
  'decommissioning',
  'decommissioned',
  'retired'
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MS_PER_DAY = 1000 * 60 * 60 * 24;

function readStringField(obj: Record<string, unknown>, key: string): string | null {
  const val = obj[key];
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readPositiveIntField(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (Number.isFinite(n) && Number.isInteger(n) && n > 0) return n;
  return null;
}

function parseValidTimestampMs(val: Date | string | null | undefined): number | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Extrait les champs du contrat de write-back (#399) depuis un objet Nautobot
 * (`_custom_field_data` ou `custom_fields`).
 */
export function extractWriteBackEvidence(
  nautobotObject: Record<string, unknown> | null | undefined
): WriteBackEvidence {
  if (!nautobotObject || typeof nautobotObject !== 'object') {
    return {
      realizedStatus: null,
      realizedAt: null,
      realizedRevision: null,
      realizedBy: null,
      evidenceRef: null
    };
  }
  const cf = (nautobotObject._custom_field_data ||
    nautobotObject.custom_fields ||
    {}) as Record<string, unknown>;

  return {
    realizedStatus: readStringField(cf, 'realized_status'),
    realizedAt: readStringField(cf, 'realized_at'),
    realizedRevision: readPositiveIntField(cf, 'realized_revision'),
    realizedBy: readStringField(cf, 'realized_by'),
    evidenceRef: readStringField(cf, 'evidence_ref')
  };
}

/**
 * Évalue l'état de réalisation d'un objet attendu face à son observation dans Nautobot.
 * Règle stricte (#399 / #379) :
 *  - Nautobot injoignable, donnée périmée ou connecteur muet => toujours `unverified` (jamais `realized_proven`).
 *  - Statut actif sans `evidence_ref`, avec `realized_revision` != révision de la décision ou `realized_at` invalide => `declared_unproven`.
 */
export function evaluateRealizationStatus(input: {
  nautobotReachable: boolean;
  isStale?: boolean;
  observedObject: Record<string, unknown> | null | undefined;
  expectedDecisionRevision?: number | null;
  now?: Date;
  connectorSilentDays?: number;
  plannedSince?: Date | string | null;
}): RealizationEvaluation {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const evidence = extractWriteBackEvidence(input.observedObject);
  const observedStatus = input.observedObject
    ? normalizeStatus(input.observedObject.status) || null
    : null;

  if (!input.nautobotReachable) {
    return {
      state: 'unverified',
      reason: 'Nautobot injoignable : état de réalisation non vérifiable.',
      observedStatus,
      evidence
    };
  }

  if (input.isStale) {
    return {
      state: 'unverified',
      reason: 'Dernière réconciliation périmée : état de réalisation non vérifié.',
      observedStatus,
      evidence
    };
  }

  const rawSilentDays = input.connectorSilentDays ?? 7;
  const silentDays = Number.isFinite(rawSilentDays) ? rawSilentDays : 7;

  if (!input.observedObject) {
    const plannedTs = parseValidTimestampMs(input.plannedSince);
    if (silentDays > 0 && plannedTs !== null) {
      const waitDays = (nowMs - plannedTs) / MS_PER_DAY;
      if (waitDays > silentDays) {
        return {
          state: 'unverified',
          reason: `Aucun retour connecteur depuis ${Math.floor(waitDays)} j (seuil : ${silentDays} j).`,
          observedStatus: null,
          evidence
        };
      }
    }
    return {
      state: 'planned',
      reason: 'Objet planifié dans Archinex mais non encore observé dans Nautobot.',
      observedStatus: null,
      evidence
    };
  }

  const effectiveStatus = normalizeStatus(evidence.realizedStatus || observedStatus || '');
  const realizedAtMs = parseValidTimestampMs(evidence.realizedAt);

  // Connecteur muet depuis plus de N jours sur un objet qui n'a aucune preuve récente (#399)
  if (silentDays > 0 && realizedAtMs !== null) {
    const ageDays = (nowMs - realizedAtMs) / MS_PER_DAY;
    if (ageDays > silentDays && !evidence.evidenceRef) {
      return {
        state: 'unverified',
        reason: `Connecteur muet depuis ${Math.floor(ageDays)} j (seuil : ${silentDays} j) sans preuve d'exécution.`,
        observedStatus,
        evidence
      };
    }
  }

  if (REGRESSED_STATUSES.has(effectiveStatus)) {
    return {
      state: 'declared_unproven',
      reason: `Statut observé en régression (« ${effectiveStatus} ») : non conforme à la réalisation attendue.`,
      observedStatus,
      evidence
    };
  }

  if (REALIZED_STATUSES.has(effectiveStatus)) {
    const hasEvidence = Boolean(evidence.evidenceRef);
    const hasValidRealizedAt = evidence.realizedAt === null || realizedAtMs !== null;
    const expectedRev = input.expectedDecisionRevision ?? null;
    const revisionMatches =
      expectedRev !== null && expectedRev > 0
        ? evidence.realizedRevision === expectedRev
        : evidence.realizedRevision !== null && evidence.realizedRevision > 0;

    if (hasEvidence && revisionMatches && hasValidRealizedAt) {
      return {
        state: 'realized_proven',
        reason: `Réalisé et prouvé (rév. ${evidence.realizedRevision}${evidence.realizedBy ? `, par ${evidence.realizedBy}` : ''}).`,
        observedStatus,
        evidence
      };
    }

    const missingParts: string[] = [];
    if (!hasEvidence) missingParts.push('preuve `evidence_ref` absente');
    if (!hasValidRealizedAt) missingParts.push('horodatage `realized_at` invalide');
    if (!revisionMatches) {
      missingParts.push(
        expectedRev
          ? `révision réalisée (${evidence.realizedRevision ?? 'absente'}) ≠ révision décidée (${expectedRev})`
          : 'révision réalisée (`realized_revision`) absente'
      );
    }

    return {
      state: 'declared_unproven',
      reason: `Déclaré « ${effectiveStatus} » mais non prouvé (${missingParts.join(' ; ')}).`,
      observedStatus,
      evidence
    };
  }

  if (!effectiveStatus || PLANNED_STATUSES.has(effectiveStatus)) {
    // Détecte tout silence connecteur prolongé, y compris si l'objet est resté bloqué en `staged`/`provisioning`
    // avec une ancienne date `realized_at` et un `evidence_ref` provisoire (ex. PR non fusionnée).
    const lastActivityTs =
      realizedAtMs ??
      parseValidTimestampMs(input.plannedSince) ??
      parseValidTimestampMs(input.observedObject.last_updated as string | undefined) ??
      parseValidTimestampMs(input.observedObject.created as string | undefined);
    if (silentDays > 0 && lastActivityTs !== null) {
      const waitDays = (nowMs - lastActivityTs) / MS_PER_DAY;
      if (waitDays > silentDays) {
        return {
          state: 'unverified',
          reason: `Aucun retour connecteur depuis ${Math.floor(waitDays)} j (seuil : ${silentDays} j).`,
          observedStatus,
          evidence
        };
      }
    }
    return {
      state: 'planned',
      reason: effectiveStatus
        ? `Objet au statut « ${effectiveStatus} » (en attente de réalisation par un connecteur).`
        : 'Objet planifié (en attente de réalisation).',
      observedStatus,
      evidence
    };
  }

  return {
    state: 'declared_unproven',
    reason: `Statut « ${effectiveStatus} » sans preuve conforme au contrat de write-back.`,
    observedStatus,
    evidence
  };
}

/**
 * Réévalue à la lecture le seuil de silence connecteur (`connectorSilentDays`) sur un élément `planned`.
 * Permet un basculement immédiat vers `unverified` lorsque le seuil est abaissé ou que le temps s'écoule
 * entre deux passes de réconciliation.
 */
export function applyConnectorSilenceToRealizationItem(
  item: RealizationItem,
  options: { connectorSilentDays: number; now?: Date }
): RealizationItem {
  if (item.state !== 'planned') return item;
  const silentDays = Number.isFinite(options.connectorSilentDays) ? options.connectorSilentDays : 7;
  if (silentDays <= 0) return item;

  const nowMs = (options.now ?? new Date()).getTime();
  const lastActivityTs =
    parseValidTimestampMs(item.evidence?.realizedAt) ??
    parseValidTimestampMs(item.plannedSince);
  if (lastActivityTs === null) return item;

  const waitDays = (nowMs - lastActivityTs) / MS_PER_DAY;
  if (waitDays > silentDays) {
    return {
      ...item,
      state: 'unverified',
      reason: `Aucun retour connecteur depuis ${Math.floor(waitDays)} j (seuil : ${silentDays} j).`
    };
  }
  return item;
}

/**
 * Agrège les compteurs de réalisation d'une liste d'éléments.
 */
export function summarizeRealizationItems(items: ReadonlyArray<{ state: RealizationState }>): RealizationCounts {
  const counts: RealizationCounts = {
    planned: 0,
    realized_proven: 0,
    declared_unproven: 0,
    unverified: 0,
    total: items.length
  };
  for (const item of items) {
    if (item.state in counts) {
      counts[item.state] += 1;
    }
  }
  return counts;
}

/**
 * Construit un lien direct vers la fiche de l'objet dans l'interface web Nautobot.
 * Retourne `null` si aucune URL de base valide n'est configurée.
 */
export function buildNautobotObjectUrl(
  baseUrl: string | null | undefined,
  objectRef: { type: string; id: string; name?: string }
): string | null {
  if (!baseUrl) return null;
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  if (!cleanBase || !/^https?:\/\//i.test(cleanBase)) return null;

  const type = String(objectRef.type || '').trim().toLowerCase();
  const id = String(objectRef.id || '').trim();
  const name = String(objectRef.name || '').trim();
  const isUuid = UUID_RE.test(id);

  const pathByType: Record<string, string> = {
    'dcim.device': '/dcim/devices',
    'tenancy.tenant': '/tenancy/tenants',
    'ipam.prefix': '/ipam/prefixes',
    'ipam.vlan': '/ipam/vlans',
    'ipam.ipaddress': '/ipam/ip-addresses',
    'circuits.circuit': '/circuits/circuits'
  };

  const basePath = pathByType[type];
  if (basePath && isUuid) {
    return `${cleanBase}${basePath}/${encodeURIComponent(id)}/`;
  }
  if (basePath) {
    const query = name || id;
    return query ? `${cleanBase}${basePath}/?q=${encodeURIComponent(query)}` : `${cleanBase}${basePath}/`;
  }

  const query = name || id;
  return query ? `${cleanBase}/search/?q=${encodeURIComponent(query)}` : `${cleanBase}/`;
}
