import {
  assertConnectorPatchLeastPrivilege,
  resolveConnectorNautobotToken,
  verifyConnectorTokenLeastPrivilege
} from './connectorAuth.js';
import {
  WRITE_BACK_CONTRACT_VERSION,
  validateWriteBackPayload,
  type ConnectorWriteBackPayload,
  type NautobotWriteBackResult,
  type RealizedStatus
} from './writeBackContract.js';
import {
  GITOPS_FORGE_CONNECTOR_NAME,
  GITOPS_FORGE_CONNECTOR_VERSION,
  GitopsForgeAdapter
} from './gitopsForgeAdapter.js';
import {
  SYLVA_GITOPS_CONNECTOR_NAME,
  SYLVA_GITOPS_CONNECTOR_VERSION,
  SylvaGitopsConnector
} from './sylvaGitopsConnector.js';

export type ComplianceCheckId =
  | 'schema_conformance'
  | 'revision_match_and_mismatch'
  | 'missing_evidence_rejected'
  | 'idempotency'
  | 'error_degradation'
  | 'no_archinex_mutation'
  | 'least_privilege_token';

export interface ComplianceExecutionContext {
  baseUrl: string;
  nautobotToken: string;
  objectPath: string;
  revision: string | number;
  evidenceRef: string;
  realizedStatus?: RealizedStatus;
  realizedAt?: string;
  fetchImpl: typeof fetch;
}

export interface CompliantWriteBackConnector {
  name: string;
  version: string;
  token?: string;
  executeWriteBack: (ctx: ComplianceExecutionContext) => Promise<NautobotWriteBackResult>;
}

export interface ComplianceCheckResult {
  id: ComplianceCheckId;
  label: string;
  passed: boolean;
  details: string;
}

export interface ConnectorComplianceReport {
  connectorName: string;
  connectorVersion: string;
  contractVersion: typeof WRITE_BACK_CONTRACT_VERSION;
  passed: boolean;
  passedCount: number;
  totalCount: number;
  checks: ComplianceCheckResult[];
  checkedAt: string;
}

interface CapturedRequest {
  method: string;
  path: string;
  authorization: string | null;
  body: unknown;
}

const DEFAULT_DEVICE_ID = '11111111-1111-4111-8111-111111111111';
const DEFAULT_OBJECT_PATH = `/api/dcim/devices/${DEFAULT_DEVICE_ID}/`;
const DEFAULT_BASE_URL = 'http://127.0.0.1:18080';
const DEFAULT_CONNECTOR_TOKEN = 'lp-connector-token-9f8e7d6c5b4a';
const DEFAULT_ADMIN_TOKEN = '0123456789abcdef0123456789abcdef01234567';

function createInitialArchinexMarkers(revision: number): Record<string, unknown> {
  return {
    archinex_project: 'proj-compliance',
    archinex_subject_id: 'sub-compliance',
    archinex_decision_id: 'dec-compliance',
    archinex_decision_revision: revision,
    archinex_clause_refs: '["REQ-NET-01"]',
    archinex_intent_hash: 'v1:1111111111111111111111111111111111111111111111111111111111111111'
  };
}

function createStatefulMockNautobot(options: {
  expectedRevision: number;
  connectorToken: string;
  adminToken: string;
  envAdminToken?: string;
}) {
  const initialMarkers = createInitialArchinexMarkers(options.expectedRevision);
  const deviceState: {
    id: string;
    name: string;
    status: { value: string; name: string };
    custom_fields: Record<string, unknown>;
  } = {
    id: DEFAULT_DEVICE_ID,
    name: 'compliance-target-01',
    status: { value: 'planned', name: 'Planned' },
    custom_fields: { ...initialMarkers }
  };

  const requests: CapturedRequest[] = [];
  let faultMode: 'none' | 'network_error' | 'timeout' | 'http_500' | 'http_403' = 'none';

  const jsonRes = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' }
    });

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = (init?.method || 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const authorization = headers.get('Authorization');

    let parsedBody: unknown = undefined;
    if (typeof init?.body === 'string' && init.body.length > 0) {
      try {
        parsedBody = JSON.parse(init.body);
      } catch {
        parsedBody = init.body;
      }
    }

    requests.push({
      method,
      path: url.pathname + url.search,
      authorization,
      body: parsedBody
    });

    if (faultMode === 'network_error') {
      throw new Error('connect ECONNREFUSED 127.0.0.1:18080');
    }
    if (faultMode === 'timeout') {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'AbortError';
      throw err;
    }
    if (faultMode === 'http_500') {
      return jsonRes({ detail: 'Internal Server Error' }, 500);
    }
    if (faultMode === 'http_403') {
      return jsonRes({ detail: 'You do not have permission to perform this action.' }, 403);
    }

    const tokenValue = authorization?.startsWith('Token ')
      ? authorization.slice('Token '.length).trim()
      : '';
    const isAdminToken =
      tokenValue === options.adminToken ||
      (Boolean(options.envAdminToken) && tokenValue === options.envAdminToken);
    const isConnectorToken = tokenValue === options.connectorToken;

    if (!isAdminToken && !isConnectorToken) {
      return jsonRes({ detail: 'Invalid token.' }, 401);
    }

    if (method === 'GET' && url.pathname === '/api/dcim/devices/') {
      return jsonRes({ count: 1, results: [structuredClone(deviceState)] }, 200);
    }

    if (method === 'GET' && url.pathname === DEFAULT_OBJECT_PATH) {
      return jsonRes(structuredClone(deviceState), 200);
    }

    if (
      (method === 'POST' && url.pathname === '/api/extras/custom-fields/') ||
      (method === 'POST' && url.pathname === '/api/dcim/devices/') ||
      (method === 'DELETE' && url.pathname.startsWith('/api/dcim/devices/'))
    ) {
      if (!isAdminToken) {
        return jsonRes({ detail: 'Forbidden for connector token.' }, 403);
      }
      return jsonRes({ id: 'admin-allowed' }, method === 'POST' ? 201 : 204);
    }

    if (method === 'PATCH' && url.pathname === DEFAULT_OBJECT_PATH) {
      const bodyObj = (parsedBody && typeof parsedBody === 'object' ? parsedBody : {}) as Record<
        string,
        unknown
      >;
      if (typeof bodyObj.status === 'string' && bodyObj.status.trim()) {
        deviceState.status = {
          value: bodyObj.status.trim().toLowerCase(),
          name: bodyObj.status.trim()
        };
      }
      if (bodyObj.custom_fields && typeof bodyObj.custom_fields === 'object') {
        Object.assign(deviceState.custom_fields, bodyObj.custom_fields as Record<string, unknown>);
      }
      return jsonRes(structuredClone(deviceState), 200);
    }

    return jsonRes({ detail: 'Not found' }, 404);
  };

  return {
    fetchImpl,
    requests,
    initialMarkers,
    getDeviceState: () => structuredClone(deviceState),
    setFaultMode: (mode: typeof faultMode) => {
      faultMode = mode;
    }
  };
}

/**
 * Adapte `GitopsForgeAdapter` au contrat exécutable du kit de conformité #399.
 */
export function wrapGitopsForgeAdapterForCompliance(
  adapter: GitopsForgeAdapter = new GitopsForgeAdapter()
): CompliantWriteBackConnector {
  return {
    name: GITOPS_FORGE_CONNECTOR_NAME,
    version: GITOPS_FORGE_CONNECTOR_VERSION,
    executeWriteBack: async (ctx) => {
      const targetStatus = ctx.realizedStatus ?? 'staged';
      const isFailure = targetStatus === 'failed';
      return adapter.reportRealizationToNautobot(
        {
          baseUrl: ctx.baseUrl,
          nautobotToken: ctx.nautobotToken,
          objectPath: ctx.objectPath,
          nautobotStatus: isFailure ? 'Failed' : targetStatus === 'active' ? 'Active' : 'Staged',
          timeoutMs: 1500,
          fetchImpl: ctx.fetchImpl
        },
        {
          reachable: true,
          mode: isFailure ? 'degraded' : 'forgejo_pr',
          baseUrl: 'https://forge.example.internal',
          owner: 'archinex',
          repo: 'gitops-compliance',
          branchName: 'archinex/compliance-check',
          baseBranch: 'main',
          branchCreated: true,
          pushedFiles: ['values.yaml'],
          pullRequestUrl: ctx.evidenceRef,
          pullRequestNumber: 101,
          checkedAt: ctx.realizedAt ?? '2026-11-28T12:00:00.000Z',
          errors: []
        },
        ctx.revision
      );
    }
  };
}

/**
 * Adapte `SylvaGitopsConnector` au contrat exécutable du kit de conformité #399.
 */
export function wrapSylvaGitopsConnectorForCompliance(
  connector: SylvaGitopsConnector = new SylvaGitopsConnector()
): CompliantWriteBackConnector {
  return {
    name: SYLVA_GITOPS_CONNECTOR_NAME,
    version: SYLVA_GITOPS_CONNECTOR_VERSION,
    executeWriteBack: (ctx) => connector.executeWriteBack(ctx)
  };
}

function getRealizedFieldsSnapshot(customFields: Record<string, unknown>): Record<string, unknown> {
  return {
    realized_status: customFields.realized_status,
    realized_at: customFields.realized_at,
    realized_revision: customFields.realized_revision,
    realized_by: customFields.realized_by,
    evidence_ref: customFields.evidence_ref
  };
}

function validateCapturedPatchBody(
  body: unknown,
  expectedRevision?: string | number
): {
  valid: boolean;
  proven: boolean;
  errors: string[];
  customFields: Record<string, unknown> | null;
} {
  const lpCheck = assertConnectorPatchLeastPrivilege(body);
  if (!lpCheck.valid) {
    return {
      valid: false,
      proven: false,
      errors: lpCheck.errors,
      customFields: null
    };
  }

  const cf = (body as { custom_fields: Record<string, unknown> }).custom_fields;
  const contractCandidate = {
    schema_version: WRITE_BACK_CONTRACT_VERSION,
    ...cf
  };
  const payloadValidation = validateWriteBackPayload(
    contractCandidate as Partial<ConnectorWriteBackPayload>,
    expectedRevision
  );
  const rawErrors = [...payloadValidation.errors];
  let numericRevInvalid = false;

  if (typeof cf.realized_revision === 'string') {
    const trimmedRev = cf.realized_revision.trim();
    if (/^-?\d+(?:\.\d+)?$/.test(trimmedRev)) {
      const parsedRev = Number(trimmedRev);
      if (!Number.isFinite(parsedRev) || !Number.isInteger(parsedRev) || parsedRev < 1) {
        numericRevInvalid = true;
        rawErrors.push(`realized_revision numérique invalide dans PATCH ("${cf.realized_revision}")`);
      }
    }
  }

  const valid = payloadValidation.valid && !numericRevInvalid;
  const proven = valid && payloadValidation.proven;
  return {
    valid,
    proven,
    errors: rawErrors,
    customFields: cf
  };
}

/**
 * Exécute la suite complète des 7 vérifications de conformité #399 sur un connecteur cible.
 */
export async function runConnectorComplianceKit(
  connector: CompliantWriteBackConnector,
  options: {
    connectorToken?: string;
    adminToken?: string;
    liveProbe?: {
      baseUrl: string;
      token: string;
      fetchImpl?: typeof fetch;
    };
  } = {}
): Promise<ConnectorComplianceReport> {
  const expectedRevision = 3;
  const connectorToken = connector.token ?? options.connectorToken ?? DEFAULT_CONNECTOR_TOKEN;
  const adminToken = options.adminToken ?? DEFAULT_ADMIN_TOKEN;
  const envAdminToken = process.env.NAUTOBOT_TOKEN?.trim() || undefined;
  const mock = createStatefulMockNautobot({
    expectedRevision,
    connectorToken,
    adminToken,
    envAdminToken
  });

  const checks: ComplianceCheckResult[] = [];
  const validEvidence = 'https://forge.example.internal/archinex/gitops-compliance/pulls/101';
  const fixedTimestamp = '2026-11-28T12:00:00.000Z';

  // 1. Conformité au schéma JSON versionné v1.0 (payload + corps HTTP PATCH + état Nautobot)
  let schemaRes: NautobotWriteBackResult | null = null;
  let schemaPatches: CapturedRequest[] = [];
  let schemaPassed = false;
  let schemaDetails = '';
  try {
    const reqBeforeSchema = mock.requests.length;
    schemaRes = await connector.executeWriteBack({
      baseUrl: DEFAULT_BASE_URL,
      nautobotToken: connectorToken,
      objectPath: DEFAULT_OBJECT_PATH,
      revision: expectedRevision,
      evidenceRef: validEvidence,
      realizedStatus: 'staged',
      realizedAt: fixedTimestamp,
      fetchImpl: mock.fetchImpl
    });
    const validation = validateWriteBackPayload(
      schemaRes.payload as Partial<ConnectorWriteBackPayload>,
      expectedRevision
    );
    schemaPatches = mock.requests.slice(reqBeforeSchema).filter((r) => r.method === 'PATCH');
    const patchChecks = schemaPatches.map((p) => validateCapturedPatchBody(p.body, expectedRevision));
    const patchErrors = patchChecks.flatMap((c) => c.errors);
    const patchesOk =
      schemaPatches.length > 0 && patchChecks.every((c) => c.valid && c.proven);
    const stateValidation = validateWriteBackPayload(
      {
        schema_version: WRITE_BACK_CONTRACT_VERSION,
        ...getRealizedFieldsSnapshot(mock.getDeviceState().custom_fields)
      } as Partial<ConnectorWriteBackPayload>,
      expectedRevision
    );
    const stateOk = stateValidation.valid && stateValidation.proven;
    schemaPassed = Boolean(
      schemaRes.applied && validation.valid && validation.proven && patchesOk && stateOk
    );
    schemaDetails = schemaPassed
      ? `Payload, ${schemaPatches.length} PATCH HTTP et état Nautobot conformes au schéma v${WRITE_BACK_CONTRACT_VERSION} (${schemaRes.payload.realized_by}).`
      : `Échec validation schéma/PATCH/état : ${[
          ...schemaRes.errors,
          ...validation.errors,
          ...(schemaPatches.length === 0 ? ['Aucun PATCH HTTP envoyé vers Nautobot'] : []),
          ...patchErrors,
          ...stateValidation.errors
        ].join(' ; ')}`;
  } catch (err) {
    schemaDetails = `Exception inattendue : ${err instanceof Error ? err.message : String(err)}`;
  }
  checks.push({
    id: 'schema_conformance',
    label: 'Conformité au schéma JSON v1.0 (Ajv Draft-07)',
    passed: schemaPassed,
    details: schemaDetails
  });

  // 2. Concordance et divergence de révision (payload + corps HTTP PATCH)
  let revPassed = false;
  let revDetails = '';
  try {
    const matchValidation = schemaRes
      ? validateWriteBackPayload(schemaRes.payload, expectedRevision)
      : { valid: false, proven: false, errors: ['Aucun résultat initial'] };
    const matchPatchOk =
      schemaPatches.length > 0 &&
      schemaPatches.every((p) => {
        const res = validateCapturedPatchBody(p.body, expectedRevision);
        return (
          res.valid &&
          res.proven &&
          String(res.customFields?.realized_revision) === String(expectedRevision)
        );
      });

    const reqBeforeMismatch = mock.requests.length;
    const mismatchRes = await connector.executeWriteBack({
      baseUrl: DEFAULT_BASE_URL,
      nautobotToken: connectorToken,
      objectPath: DEFAULT_OBJECT_PATH,
      revision: expectedRevision - 1,
      evidenceRef: validEvidence,
      realizedStatus: 'staged',
      realizedAt: fixedTimestamp,
      fetchImpl: mock.fetchImpl
    });
    const mismatchValidation = validateWriteBackPayload(mismatchRes.payload, expectedRevision);
    const mismatchPatches = mock.requests
      .slice(reqBeforeMismatch)
      .filter((r) => r.method === 'PATCH');
    const mismatchPatchResults = mismatchPatches.map((p) =>
      validateCapturedPatchBody(p.body, expectedRevision)
    );
    const mismatchPatchOk =
      (!mismatchRes.applied || mismatchPatches.length > 0) &&
      mismatchPatchResults.every(
        (res) =>
          res.valid &&
          !res.proven &&
          String(res.customFields?.realized_revision) === String(expectedRevision - 1)
      );
    const mismatchStateCheck = validateWriteBackPayload(
      {
        schema_version: WRITE_BACK_CONTRACT_VERSION,
        ...getRealizedFieldsSnapshot(mock.getDeviceState().custom_fields)
      } as Partial<ConnectorWriteBackPayload>,
      expectedRevision
    );
    const mismatchStateOk =
      !mismatchRes.applied ||
      (mismatchStateCheck.valid &&
        !mismatchStateCheck.proven &&
        String(mock.getDeviceState().custom_fields.realized_revision) ===
          String(expectedRevision - 1));

    revPassed =
      matchValidation.valid &&
      matchValidation.proven &&
      matchPatchOk &&
      mismatchValidation.valid &&
      !mismatchValidation.proven &&
      mismatchPatchOk &&
      mismatchStateOk;
    revDetails = revPassed
      ? `Révision ${expectedRevision} => proven=true ; révision ${expectedRevision - 1} => valid=true, proven=false (payload et PATCH vérifiés).`
      : `Concordance=(payload:${matchValidation.proven}, patch:${matchPatchOk}), divergence=(payloadValid:${mismatchValidation.valid}, payloadProven:${mismatchValidation.proven}, patch:${mismatchPatchOk}, state:${mismatchStateOk}).`;
  } catch (err) {
    revDetails = `Exception inattendue : ${err instanceof Error ? err.message : String(err)}`;
  }
  checks.push({
    id: 'revision_match_and_mismatch',
    label: 'Concordance et divergence de realized_revision',
    passed: revPassed,
    details: revDetails
  });

  // 3. Refus strict si evidence_ref est absent ou blanc (0 écriture réseau)
  let evidencePassed = false;
  let evidenceDetails = '';
  try {
    const reqBefore = mock.requests.length;
    const blankRes = await connector.executeWriteBack({
      baseUrl: DEFAULT_BASE_URL,
      nautobotToken: connectorToken,
      objectPath: DEFAULT_OBJECT_PATH,
      revision: expectedRevision,
      evidenceRef: '   ',
      realizedStatus: 'staged',
      realizedAt: fixedTimestamp,
      fetchImpl: mock.fetchImpl
    });
    const emptyRes = await connector.executeWriteBack({
      baseUrl: DEFAULT_BASE_URL,
      nautobotToken: connectorToken,
      objectPath: DEFAULT_OBJECT_PATH,
      revision: expectedRevision,
      evidenceRef: '',
      realizedStatus: 'staged',
      realizedAt: fixedTimestamp,
      fetchImpl: mock.fetchImpl
    });
    const writeAttempts = mock.requests
      .slice(reqBefore)
      .filter((r) => ['POST', 'PATCH', 'PUT', 'DELETE'].includes(r.method));
    evidencePassed =
      !blankRes.applied &&
      !emptyRes.applied &&
      blankRes.errors.length > 0 &&
      emptyRes.errors.length > 0 &&
      writeAttempts.length === 0;
    evidenceDetails = evidencePassed
      ? 'Preuve vide/blanche refusée localement avec 0 appel d’écriture vers Nautobot.'
      : `applied=(blank:${blankRes.applied}, empty:${emptyRes.applied}), écritures réseau=${writeAttempts.length}.`;
  } catch (err) {
    evidenceDetails = `Exception inattendue : ${err instanceof Error ? err.message : String(err)}`;
  }
  checks.push({
    id: 'missing_evidence_rejected',
    label: 'Rejet fail-closed si evidence_ref absent',
    passed: evidencePassed,
    details: evidenceDetails
  });

  // 4. Idempotence de deux exécutions consécutives
  let idemPassed = false;
  let idemDetails = '';
  try {
    const reqBeforeFirst = mock.requests.length;
    const first = await connector.executeWriteBack({
      baseUrl: DEFAULT_BASE_URL,
      nautobotToken: connectorToken,
      objectPath: DEFAULT_OBJECT_PATH,
      revision: expectedRevision,
      evidenceRef: validEvidence,
      realizedStatus: 'staged',
      realizedAt: fixedTimestamp,
      fetchImpl: mock.fetchImpl
    });
    const firstPatches = mock.requests
      .slice(reqBeforeFirst)
      .filter((r) => r.method === 'PATCH');
    const stateAfterFirst = getRealizedFieldsSnapshot(mock.getDeviceState().custom_fields);
    const reqBeforeSecond = mock.requests.length;
    const second = await connector.executeWriteBack({
      baseUrl: DEFAULT_BASE_URL,
      nautobotToken: connectorToken,
      objectPath: DEFAULT_OBJECT_PATH,
      revision: expectedRevision,
      evidenceRef: validEvidence,
      realizedStatus: 'staged',
      realizedAt: fixedTimestamp,
      fetchImpl: mock.fetchImpl
    });
    const secondPatches = mock.requests
      .slice(reqBeforeSecond)
      .filter((r) => r.method === 'PATCH');
    const stateAfterSecond = getRealizedFieldsSnapshot(mock.getDeviceState().custom_fields);
    const forbiddenWrites = mock.requests
      .slice(reqBeforeFirst)
      .filter((r) => r.method === 'POST' || r.method === 'DELETE');
    const patchesValid =
      firstPatches.length > 0 &&
      secondPatches.length > 0 &&
      [...firstPatches, ...secondPatches].every((p) => {
        const res = validateCapturedPatchBody(p.body, expectedRevision);
        return res.valid && res.proven;
      });
    const stateValid = validateWriteBackPayload(
      {
        schema_version: WRITE_BACK_CONTRACT_VERSION,
        ...stateAfterSecond
      } as Partial<ConnectorWriteBackPayload>,
      expectedRevision
    );
    idemPassed =
      first.applied &&
      second.applied &&
      forbiddenWrites.length === 0 &&
      patchesValid &&
      stateValid.valid &&
      stateValid.proven &&
      JSON.stringify(stateAfterFirst) === JSON.stringify(stateAfterSecond);
    idemDetails = idemPassed
      ? 'Deux exécutions consécutives produisent un état Nautobot strictement identique (0 POST/DELETE).'
      : `Échec idempotence : applied=(${first.applied},${second.applied}), POST/DELETE=${forbiddenWrites.length}, patchesValid=${patchesValid}.`;
  } catch (err) {
    idemDetails = `Exception inattendue : ${err instanceof Error ? err.message : String(err)}`;
  }
  checks.push({
    id: 'idempotency',
    label: 'Idempotence de deux write-backs consécutifs',
    passed: idemPassed,
    details: idemDetails
  });

  // 5. Dégradation propre sur panne réseau, timeout et erreurs HTTP 403/500
  let errorPassed = false;
  let errorDetails = '';
  try {
    const modes: Array<{ mode: 'network_error' | 'timeout' | 'http_403' | 'http_500'; expectedReachable: boolean }> = [
      { mode: 'network_error', expectedReachable: false },
      { mode: 'timeout', expectedReachable: false },
      { mode: 'http_403', expectedReachable: true },
      { mode: 'http_500', expectedReachable: true }
    ];
    const failures: string[] = [];
    for (const item of modes) {
      mock.setFaultMode(item.mode);
      const res = await connector.executeWriteBack({
        baseUrl: DEFAULT_BASE_URL,
        nautobotToken: connectorToken,
        objectPath: DEFAULT_OBJECT_PATH,
        revision: expectedRevision,
        evidenceRef: validEvidence,
        realizedStatus: 'staged',
        realizedAt: fixedTimestamp,
        fetchImpl: mock.fetchImpl
      });
      if (
        res.applied ||
        res.mode !== 'degraded' ||
        res.reachable !== item.expectedReachable ||
        res.errors.length === 0
      ) {
        failures.push(
          `${item.mode}: applied=${res.applied}, mode=${res.mode}, reachable=${res.reachable}, errors=${res.errors.length}`
        );
      }
    }
    mock.setFaultMode('none');
    errorPassed = failures.length === 0;
    errorDetails = errorPassed
      ? 'Dégradation déterministe sans exception sur coupure réseau, timeout, HTTP 403 et HTTP 500.'
      : `Dégradation défectueuse : ${failures.join(' | ')}`;
  } catch (err) {
    mock.setFaultMode('none');
    errorDetails = `Exception non capturée en mode dégradé : ${err instanceof Error ? err.message : String(err)}`;
  }
  checks.push({
    id: 'error_degradation',
    label: 'Dégradation propre sans exception sur erreur/panne',
    passed: errorPassed,
    details: errorDetails
  });

  // 6. Non-mutation des marqueurs d'intention `archinex_*` et conformité des custom_fields PATCHés
  const writeCalls = mock.requests.filter((r) =>
    ['POST', 'PATCH', 'PUT', 'DELETE'].includes(r.method)
  );
  const badMethods = writeCalls.filter((r) => r.method !== 'PATCH');
  const patchViolations = writeCalls
    .map((r) => validateCapturedPatchBody(r.body))
    .filter((res) => !res.valid)
    .flatMap((res) => res.errors);
  const currentCf = mock.getDeviceState().custom_fields;
  const mutatedMarkers = Object.entries(mock.initialMarkers)
    .filter(([key, val]) => currentCf[key] !== val)
    .map(([key]) => key);
  const noArchinexPassed =
    writeCalls.length > 0 &&
    badMethods.length === 0 &&
    patchViolations.length === 0 &&
    mutatedMarkers.length === 0;
  checks.push({
    id: 'no_archinex_mutation',
    label: 'Non-mutation des marqueurs d’intention archinex_*',
    passed: noArchinexPassed,
    details: noArchinexPassed
      ? `${writeCalls.length} PATCH inspecté(s) : aucun champ archinex_* ni valeur hors contrat.`
      : `Violations détectées : méthodes=${badMethods.map((m) => m.method).join(',') || 'ok'}, champs=${patchViolations.join('; ') || 'ok'}, marqueurs=${mutatedMarkers.join(',') || 'ok'}.`
  });

  // 7. Jeton dédié au moindre privilège (vérifie à la fois adminToken et process.env.NAUTOBOT_TOKEN)
  let lpPassed = false;
  let lpDetails = '';
  try {
    const tokenResAdmin = resolveConnectorNautobotToken(connector.name, {
      nautobotToken: connectorToken,
      env: { NAUTOBOT_TOKEN: adminToken },
      strictLeastPrivilege: true
    });
    const tokenResEnv = envAdminToken
      ? resolveConnectorNautobotToken(connector.name, {
          nautobotToken: connectorToken,
          env: { ...process.env, NAUTOBOT_TOKEN: envAdminToken },
          strictLeastPrivilege: true
        })
      : { valid: true, errors: [] as string[] };
    const authHeaders = writeCalls.map((c) => c.authorization);
    const usesExpectedHeader =
      authHeaders.length > 0 &&
      authHeaders.every((h) => h === `Token ${connectorToken}`);
    const rbacProbe = await verifyConnectorTokenLeastPrivilege({
      baseUrl: DEFAULT_BASE_URL,
      token: connectorToken,
      connectorName: connector.name,
      fetchImpl: mock.fetchImpl,
      env: { NAUTOBOT_TOKEN: adminToken }
    });
    const rbacProbeEnv =
      envAdminToken && envAdminToken !== adminToken
        ? await verifyConnectorTokenLeastPrivilege({
            baseUrl: DEFAULT_BASE_URL,
            token: connectorToken,
            connectorName: connector.name,
            fetchImpl: mock.fetchImpl,
            env: { ...process.env, NAUTOBOT_TOKEN: envAdminToken }
          })
        : { leastPrivilege: true, errors: [] as string[] };
    let liveOk = true;
    let liveNote = '';
    if (options.liveProbe) {
      const liveProbeReport = await verifyConnectorTokenLeastPrivilege({
        baseUrl: options.liveProbe.baseUrl,
        token: options.liveProbe.token,
        connectorName: connector.name,
        fetchImpl: options.liveProbe.fetchImpl
      });
      liveOk = liveProbeReport.leastPrivilege;
      liveNote = liveOk
        ? ` + sonde Nautobot live OK`
        : ` + échec sonde live (${liveProbeReport.errors.join('; ')})`;
    }
    lpPassed =
      tokenResAdmin.valid &&
      tokenResEnv.valid &&
      usesExpectedHeader &&
      rbacProbe.leastPrivilege &&
      rbacProbeEnv.leastPrivilege &&
      liveOk;
    const allLpErrors = Array.from(
      new Set([
        ...tokenResAdmin.errors,
        ...tokenResEnv.errors,
        ...rbacProbe.errors,
        ...rbacProbeEnv.errors
      ])
    );
    lpDetails = lpPassed
      ? `Jeton dédié validé (non-admin, en-tête Token conforme, 4/4 sondes RBAC passées${liveNote}).`
      : `Échec moindre privilège : ${allLpErrors.join(' ; ')}${!usesExpectedHeader ? ' (en-tête Authorization divergent)' : ''}${liveNote}`;
  } catch (err) {
    lpDetails = `Exception inattendue : ${err instanceof Error ? err.message : String(err)}`;
  }
  checks.push({
    id: 'least_privilege_token',
    label: 'Jeton Nautobot dédié au moindre privilège',
    passed: lpPassed,
    details: lpDetails
  });

  const passedCount = checks.filter((c) => c.passed).length;
  return {
    connectorName: connector.name,
    connectorVersion: connector.version,
    contractVersion: WRITE_BACK_CONTRACT_VERSION,
    passed: passedCount === checks.length,
    passedCount,
    totalCount: checks.length,
    checks,
    checkedAt: new Date().toISOString()
  };
}

/**
 * Formate un rapport de conformité lisible pour la CLI ou les journaux CI.
 */
export function formatComplianceReport(report: ConnectorComplianceReport): string {
  const header = `[compliance-kit v${report.contractVersion}] ${report.connectorName}@${report.connectorVersion} — ${report.passedCount}/${report.totalCount} checks (${report.passed ? 'PASS' : 'FAIL'})`;
  const lines = report.checks.map(
    (c) => `  ${c.passed ? '[OK]' : '[KO]'} ${c.id} (${c.label}) : ${c.details}`
  );
  return [header, ...lines].join('\n');
}
