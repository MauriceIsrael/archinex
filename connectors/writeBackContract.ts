import { readFileSync } from 'node:fs';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { fetchWithTimeout, sanitizeBaseUrl, type AdapterMode, type BaseAdapterOptions } from './adapterTypes.js';
import { assertConnectorPatchLeastPrivilege } from './connectorAuth.js';

/**
 * Contrat de write-back Nautobot pour les connecteurs derrière Nautobot (ADR-017, #399, #411).
 *
 * Un connecteur lit les objets Nautobot, agit (ou vérifie) dans l'outil d'implémentation,
 * puis remonte son statut réalisé et sa preuve vérifiable dans Nautobot via son propre jeton
 * au moindre privilège (champs `realized_*` et `status` uniquement — jamais de champ d'intention).
 */
export const WRITE_BACK_CONTRACT_VERSION = '1.0' as const;

export const WRITE_BACK_CONTRACT_SCHEMA_PATH = new URL(
  './write-back-contract.v1.schema.json',
  import.meta.url
);

const WRITE_BACK_CONTRACT_SCHEMA = JSON.parse(
  readFileSync(WRITE_BACK_CONTRACT_SCHEMA_PATH, 'utf-8')
) as Record<string, unknown>;

export function getWriteBackContractSchema(): Record<string, unknown> {
  return structuredClone(WRITE_BACK_CONTRACT_SCHEMA);
}

const AjvConstructor = (Ajv as unknown as { default?: typeof Ajv }).default ?? Ajv;
const applyFormats = (addFormats as unknown as { default?: typeof addFormats }).default ?? addFormats;
const ajv = new AjvConstructor({ allErrors: true, strict: false });
applyFormats(ajv);
const validateWriteBackJsonSchema = ajv.compile(WRITE_BACK_CONTRACT_SCHEMA);

export type RealizedStatus =
  | 'staged'
  | 'provisioning'
  | 'active'
  | 'failed'
  | 'decommissioning'
  | 'decommissioned'
  | 'unverified';

export interface ConnectorWriteBackPayload {
  schema_version: typeof WRITE_BACK_CONTRACT_VERSION;
  realized_status: RealizedStatus;
  realized_at: string;
  realized_revision: string | number;
  realized_by: string;
  evidence_ref: string;
}

export interface WriteBackValidationResult {
  valid: boolean;
  proven: boolean;
  errors: string[];
}

export interface NautobotWriteBackTarget extends BaseAdapterOptions {
  /** Jeton Nautobot dédié au connecteur (moindre privilège : champs realized_* et status). */
  nautobotToken: string;
  /** Chemin REST Nautobot de l'objet cible, ex. `/api/dcim/devices/<uuid>/`. */
  objectPath: string;
  /** Optionnel : statut Nautobot à mettre à jour en parallèle des custom fields. */
  nautobotStatus?: string;
}

export interface NautobotWriteBackResult {
  reachable: boolean;
  mode: AdapterMode;
  applied: boolean;
  objectPath: string;
  statusCode: number;
  payload: ConnectorWriteBackPayload;
  checkedAt: string;
  errors: string[];
}

/**
 * Construit un payload de write-back conforme au contrat #399.
 */
export function buildConnectorWriteBackPayload(input: {
  realizedStatus: RealizedStatus;
  realizedRevision: string | number;
  connectorName: string;
  connectorVersion: string;
  evidenceRef: string;
  realizedAt?: string;
}): ConnectorWriteBackPayload {
  return {
    schema_version: WRITE_BACK_CONTRACT_VERSION,
    realized_status: input.realizedStatus,
    realized_at: input.realizedAt || new Date().toISOString(),
    realized_revision: input.realizedRevision,
    realized_by: `${input.connectorName}@${input.connectorVersion}`,
    evidence_ref: input.evidenceRef.trim()
  };
}

const CANONICAL_CONTRACT_FIELDS = [
  'schema_version',
  'realized_status',
  'realized_at',
  'realized_revision',
  'realized_by',
  'evidence_ref'
] as const;

type ContractField = (typeof CANONICAL_CONTRACT_FIELDS)[number];

function formatFieldValidationMessage(field: ContractField, payload: Record<string, unknown>): string {
  switch (field) {
    case 'schema_version':
      return `schema_version invalide (attendu "${WRITE_BACK_CONTRACT_VERSION}")`;
    case 'realized_status':
      return `realized_status invalide ("${String(payload.realized_status ?? '')}")`;
    case 'realized_at':
      return 'realized_at doit être un horodatage ISO-8601 valide';
    case 'realized_revision':
      return 'realized_revision est obligatoire';
    case 'realized_by':
      return 'realized_by (connecteur + version) est obligatoire';
    case 'evidence_ref':
      return 'evidence_ref (URL de run, commit, PR ou résultat de Job) est obligatoire';
  }
}

/**
 * Valide un payload de write-back selon le schéma JSON versionné v1.0 (#399, Ajv Draft-07).
 * Un objet n'est considéré « prouvé » que si `realized_revision` correspond à la révision
 * attendue (si fournie) ET `evidence_ref` est non vide.
 */
export function validateWriteBackPayload(
  payload: Partial<ConnectorWriteBackPayload>,
  expectedRevision?: string | number
): WriteBackValidationResult {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      valid: false,
      proven: false,
      errors: ['Payload write-back invalide (objet JSON attendu).']
    };
  }

  const record = payload as Record<string, unknown>;
  const schemaOk = Boolean(validateWriteBackJsonSchema(record));
  const fieldErrors = new Map<ContractField, string>();
  const extraErrors: string[] = [];

  if (!schemaOk) {
    for (const err of validateWriteBackJsonSchema.errors ?? []) {
      if (err.keyword === 'additionalProperties') {
        const extraProp = String((err.params as { additionalProperty?: string })?.additionalProperty ?? '');
        extraErrors.push(
          `Champ non autorisé par le contrat v${WRITE_BACK_CONTRACT_VERSION} : "${extraProp}"`
        );
        continue;
      }
      const missingProp = (err.params as { missingProperty?: string })?.missingProperty;
      const pathProp = err.instancePath.split('/').filter(Boolean)[0];
      const prop = (missingProp || pathProp) as ContractField | undefined;
      if (prop && (CANONICAL_CONTRACT_FIELDS as readonly string[]).includes(prop)) {
        if (!fieldErrors.has(prop)) {
          fieldErrors.set(prop, formatFieldValidationMessage(prop, record));
        }
      } else {
        extraErrors.push(err.message || 'Erreur de validation du schéma write-back');
      }
    }
  }

  if (
    !fieldErrors.has('realized_revision') &&
    typeof record.realized_revision === 'number' &&
    (!Number.isFinite(record.realized_revision) ||
      !Number.isInteger(record.realized_revision) ||
      record.realized_revision < 1)
  ) {
    fieldErrors.set('realized_revision', formatFieldValidationMessage('realized_revision', record));
  }

  if (
    !fieldErrors.has('realized_at') &&
    (typeof record.realized_at !== 'string' || Number.isNaN(Date.parse(record.realized_at)))
  ) {
    fieldErrors.set('realized_at', formatFieldValidationMessage('realized_at', record));
  }

  const errors: string[] = [];
  for (const field of CANONICAL_CONTRACT_FIELDS) {
    const msg = fieldErrors.get(field);
    if (msg) errors.push(msg);
  }
  errors.push(...extraErrors);

  const revisionMatches =
    expectedRevision === undefined ||
    String(payload.realized_revision) === String(expectedRevision);

  const valid = errors.length === 0;
  const proven = valid && revisionMatches && Boolean(payload.evidence_ref?.trim());

  if (valid && !revisionMatches) {
    errors.push(
      `realized_revision ("${String(payload.realized_revision)}") ne correspond pas à la révision attendue ("${String(expectedRevision)}")`
    );
  }

  return { valid, proven, errors };
}

/**
 * Formate le corps PATCH REST Nautobot en ne touchant exclusivement qu'aux champs
 * `realized_*` / `evidence_ref` (custom_fields) et éventuellement `status`.
 * Ne touche jamais aux champs d'intention (`archinex_*`, etc.).
 */
export function toNautobotPatchBody(
  payload: ConnectorWriteBackPayload,
  nautobotStatus?: string
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    custom_fields: {
      realized_status: payload.realized_status,
      realized_at: payload.realized_at,
      realized_revision: String(payload.realized_revision),
      realized_by: payload.realized_by,
      evidence_ref: payload.evidence_ref
    }
  };
  if (nautobotStatus) {
    body.status = nautobotStatus;
  }
  return body;
}

/**
 * Exécute le write-back vers Nautobot (PATCH) avec validation préalable du contrat,
 * garde-fou moindre privilège sur les champs écrits, timeout déterministe et dégradation propre
 * si Nautobot est injoignable.
 */
export async function writeBackToNautobot(
  target: NautobotWriteBackTarget,
  payload: ConnectorWriteBackPayload
): Promise<NautobotWriteBackResult> {
  const checkedAt = new Date().toISOString();
  const validation = validateWriteBackPayload(payload);
  if (!validation.valid) {
    return {
      reachable: false,
      mode: 'degraded',
      applied: false,
      objectPath: target.objectPath,
      statusCode: 0,
      payload,
      checkedAt,
      errors: validation.errors
    };
  }

  if (!target.nautobotToken || !target.nautobotToken.trim()) {
    return {
      reachable: false,
      mode: 'degraded',
      applied: false,
      objectPath: target.objectPath,
      statusCode: 0,
      payload,
      checkedAt,
      errors: ['Jeton Nautobot dédié au connecteur manquant (nautobotToken requis).']
    };
  }

  const patchBody = toNautobotPatchBody(payload, target.nautobotStatus);
  const lpCheck = assertConnectorPatchLeastPrivilege(patchBody);
  if (!lpCheck.valid) {
    return {
      reachable: false,
      mode: 'degraded',
      applied: false,
      objectPath: target.objectPath,
      statusCode: 0,
      payload,
      checkedAt,
      errors: lpCheck.errors
    };
  }

  const baseUrl = sanitizeBaseUrl(target.baseUrl || process.env.NAUTOBOT_URL || 'http://127.0.0.1:8080');
  const cleanPath = target.objectPath.startsWith('/') ? target.objectPath : `/${target.objectPath}`;
  const url = `${baseUrl}${cleanPath}`;

  const res = await fetchWithTimeout(
    url,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Token ${target.nautobotToken.trim()}`,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(patchBody)
    },
    target.timeoutMs ?? 5000,
    target.fetchImpl
  );

  if (res.networkError) {
    return {
      reachable: false,
      mode: 'degraded',
      applied: false,
      objectPath: cleanPath,
      statusCode: 0,
      payload,
      checkedAt,
      errors: [res.error || 'Nautobot injoignable lors du write-back']
    };
  }

  return {
    reachable: true,
    mode: res.ok ? 'live' : 'degraded',
    applied: res.ok,
    objectPath: cleanPath,
    statusCode: res.status,
    payload,
    checkedAt,
    errors: res.ok ? [] : [res.error || `Échec PATCH Nautobot (${res.status})`]
  };
}
