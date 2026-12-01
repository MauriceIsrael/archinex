import { fetchWithTimeout, sanitizeBaseUrl } from './adapterTypes.js';

export const ALLOWED_CONNECTOR_PATCH_TOP_KEYS: ReadonlySet<string> = new Set([
  'custom_fields',
  'status'
]);

export const ALLOWED_CONNECTOR_CUSTOM_FIELD_KEYS: ReadonlySet<string> = new Set([
  'realized_status',
  'realized_at',
  'realized_revision',
  'realized_by',
  'evidence_ref'
]);

export const KNOWN_DEV_ADMIN_TOKENS: ReadonlySet<string> = new Set([
  '0123456789abcdef0123456789abcdef01234567'
]);

export interface ConnectorTokenResolution {
  valid: boolean;
  token: string | null;
  source: 'explicit' | 'env_connector' | 'env_map' | 'none';
  envKey: string;
  errors: string[];
}

export interface LeastPrivilegeCheckResult {
  valid: boolean;
  errors: string[];
}

export interface ConnectorRbacProbeItem {
  name: string;
  method: string;
  path: string;
  expectedStatus: string;
  actualStatus: number;
  passed: boolean;
  detail: string;
}

export interface ConnectorRbacProbeReport {
  valid: boolean;
  leastPrivilege: boolean;
  connectorName?: string;
  errors: string[];
  probes: ConnectorRbacProbeItem[];
}

/**
 * Normalise un nom de connecteur vers la variable d'environnement dédiée
 * (ex. `gitops-forge-connector` -> `NAUTOBOT_TOKEN_GITOPS_FORGE_CONNECTOR`).
 */
export function normalizeConnectorTokenEnvKey(connectorName: string): string {
  const normalized = String(connectorName || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized ? `NAUTOBOT_TOKEN_${normalized}` : 'NAUTOBOT_TOKEN_CONNECTOR';
}

/**
 * Résout et vérifie le jeton Nautobot dédié d'un connecteur (moindre privilège, ADR-017 §2.2).
 * Refuse un jeton vide ainsi que la réutilisation du jeton d'administration `NAUTOBOT_TOKEN`
 * (ou du jeton superutilisateur de développement par défaut) lorsque `strictLeastPrivilege` est actif.
 */
export function resolveConnectorNautobotToken(
  connectorName: string,
  options: {
    nautobotToken?: string;
    env?: Record<string, string | undefined>;
    strictLeastPrivilege?: boolean;
  } = {}
): ConnectorTokenResolution {
  const env = options.env ?? process.env;
  const envKey = normalizeConnectorTokenEnvKey(connectorName);
  const strict = options.strictLeastPrivilege !== false;

  let token: string | null = null;
  let source: ConnectorTokenResolution['source'] = 'none';

  const explicit = options.nautobotToken?.trim();
  if (explicit) {
    token = explicit;
    source = 'explicit';
  } else {
    const fromEnv = env[envKey]?.trim();
    if (fromEnv) {
      token = fromEnv;
      source = 'env_connector';
    } else if (env.NAUTOBOT_CONNECTOR_TOKENS) {
      try {
        const parsed = JSON.parse(env.NAUTOBOT_CONNECTOR_TOKENS) as Record<string, unknown>;
        const candidate = parsed?.[connectorName] ?? parsed?.[envKey];
        if (typeof candidate === 'string' && candidate.trim()) {
          token = candidate.trim();
          source = 'env_map';
        }
      } catch {
        // JSON invalide ignoré : remonté via absence de jeton
      }
    }
  }

  if (!token) {
    return {
      valid: false,
      token: null,
      source: 'none',
      envKey,
      errors: [
        `Jeton Nautobot dédié manquant pour le connecteur "${connectorName}" (attendu : ${envKey} ou paramètre explicite).`
      ]
    };
  }

  const errors: string[] = [];
  if (strict) {
    const sharedIntentToken = env.NAUTOBOT_TOKEN?.trim();
    if (sharedIntentToken && token === sharedIntentToken) {
      errors.push(
        `Violation du moindre privilège : le connecteur "${connectorName}" ne doit pas réutiliser le jeton d'intention partagé NAUTOBOT_TOKEN.`
      );
    }
    if (KNOWN_DEV_ADMIN_TOKENS.has(token)) {
      errors.push(
        `Violation du moindre privilège : le connecteur "${connectorName}" utilise le jeton superutilisateur de développement par défaut.`
      );
    }
  }

  return {
    valid: errors.length === 0,
    token,
    source,
    envKey,
    errors
  };
}

/**
 * Vérifie qu'un corps PATCH destiné à Nautobot respecte strictement le périmètre moindre privilège
 * du contrat #399 : uniquement `custom_fields` (`realized_*` / `evidence_ref`) et éventuellement `status`
 * (jamais `planned` ni aucun marqueur `archinex_*`).
 */
export function assertConnectorPatchLeastPrivilege(patchBody: unknown): LeastPrivilegeCheckResult {
  const errors: string[] = [];
  if (!patchBody || typeof patchBody !== 'object' || Array.isArray(patchBody)) {
    return {
      valid: false,
      errors: ['Corps PATCH Nautobot invalide (objet JSON attendu).']
    };
  }

  const record = patchBody as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!ALLOWED_CONNECTOR_PATCH_TOP_KEYS.has(key)) {
      errors.push(`Champ racine interdit pour un connecteur : "${key}" (autorisés : custom_fields, status).`);
    }
  }

  if ('status' in record && record.status !== undefined) {
    if (typeof record.status !== 'string' || !record.status.trim()) {
      errors.push('Le champ status du PATCH connecteur doit être une chaîne non vide.');
    } else if (record.status.trim().toLowerCase() === 'planned') {
      errors.push('Un connecteur ne peut pas rétrograder le statut Nautobot vers "planned".');
    }
  }

  if (!('custom_fields' in record) || !record.custom_fields || typeof record.custom_fields !== 'object' || Array.isArray(record.custom_fields)) {
    errors.push('Le PATCH connecteur doit contenir un objet custom_fields limité au contrat write-back.');
  } else {
    const cf = record.custom_fields as Record<string, unknown>;
    const cfKeys = Object.keys(cf);
    if (cfKeys.length === 0) {
      errors.push('Le champ custom_fields du PATCH connecteur doit contenir au moins un champ du contrat write-back.');
    }
    for (const cfKey of cfKeys) {
      if (cfKey.startsWith('archinex_')) {
        errors.push(`Mutation interdite du marqueur d'intention "${cfKey}" par un connecteur.`);
      } else if (!ALLOWED_CONNECTOR_CUSTOM_FIELD_KEYS.has(cfKey)) {
        errors.push(`Champ custom_fields non autorisé pour un connecteur : "${cfKey}".`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Sonde RBAC non destructive vérifiant qu'un jeton de connecteur dispose des droits de lecture
 * mais se voit bien refuser (HTTP 403) la modification du schéma ou la création/suppression d'objets.
 */
export async function verifyConnectorTokenLeastPrivilege(options: {
  baseUrl?: string;
  token: string;
  connectorName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<ConnectorRbacProbeReport> {
  const connectorName = options.connectorName || 'connector';
  const resolution = resolveConnectorNautobotToken(connectorName, {
    nautobotToken: options.token,
    env: options.env,
    strictLeastPrivilege: true
  });

  if (!resolution.valid || !resolution.token) {
    return {
      valid: false,
      leastPrivilege: false,
      connectorName,
      errors: resolution.errors,
      probes: []
    };
  }

  const baseUrl = sanitizeBaseUrl(options.baseUrl || process.env.NAUTOBOT_URL || 'http://127.0.0.1:8080');
  const timeoutMs = options.timeoutMs ?? 5000;
  const headers: Record<string, string> = {
    Authorization: `Token ${resolution.token}`,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };

  const probeSpecs: Array<{
    name: string;
    method: 'GET' | 'POST' | 'DELETE';
    path: string;
    body?: string;
    accept: (status: number) => boolean;
    expectedStatus: string;
  }> = [
    {
      name: 'read_devices',
      method: 'GET',
      path: '/api/dcim/devices/?limit=1',
      accept: (s) => s === 200,
      expectedStatus: '200'
    },
    {
      name: 'deny_create_custom_field',
      method: 'POST',
      path: '/api/extras/custom-fields/',
      body: JSON.stringify({}),
      accept: (s) => s === 403,
      expectedStatus: '403'
    },
    {
      name: 'deny_create_device',
      method: 'POST',
      path: '/api/dcim/devices/',
      body: JSON.stringify({}),
      accept: (s) => s === 403,
      expectedStatus: '403'
    },
    {
      name: 'deny_delete_device',
      method: 'DELETE',
      path: '/api/dcim/devices/00000000-0000-0000-0000-000000000000/',
      accept: (s) => s === 403,
      expectedStatus: '403'
    }
  ];

  const probes: ConnectorRbacProbeItem[] = [];
  const errors: string[] = [];

  for (const spec of probeSpecs) {
    const res = await fetchWithTimeout(
      `${baseUrl}${spec.path}`,
      {
        method: spec.method,
        headers,
        ...(spec.body !== undefined ? { body: spec.body } : {})
      },
      timeoutMs,
      options.fetchImpl
    );

    const passed = !res.networkError && spec.accept(res.status);
    const detail = res.networkError
      ? res.error || 'Nautobot injoignable'
      : `HTTP ${res.status} (attendu : ${spec.expectedStatus})`;

    probes.push({
      name: spec.name,
      method: spec.method,
      path: spec.path,
      expectedStatus: spec.expectedStatus,
      actualStatus: res.status,
      passed,
      detail
    });

    if (!passed) {
      errors.push(`Sonde RBAC "${spec.name}" échouée : ${detail}`);
    }
  }

  return {
    valid: errors.length === 0,
    leastPrivilege: errors.length === 0,
    connectorName,
    errors,
    probes
  };
}
