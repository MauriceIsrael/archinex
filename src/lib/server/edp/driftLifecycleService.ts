/**
 * Service serveur du cycle de vie de la dérive (Issue #378) :
 *  - mise à l'état `stale` des EDP + `DomainEvent` + notifications (fil sujet & `KbNotification`)
 *    lorsqu'un `DriftFinding` ouvert atteint la sévérité >= `high` ;
 *  - réouverture automatique des dérogations (`waived`) expirées ;
 *  - 3 résolutions humaines tracées (*Remédier*, *Amender*, *Déroger*) avec interdiction
 *    formelle de tout acteur ou mode `llm-derived` ;
 *  - réhydratation post-amendement, rétractation de l'EDP caduc et clôture de l'écart.
 */

import { prisma } from '../prisma.js';
import { InvariantViolationError, UnauthorizedRoleError } from './edpRepository.js';
import {
  assertHumanDriftActor,
  buildStaleReasonForFinding,
  canDecisionFeedGateG4,
  isAuthorizedDriftActorRole,
  isAutomatedActorId,
  isLlmDerivedMode,
  normalizeDriftActorRole,
  shouldMarkEdpStale,
  validateDriftResolution
} from '../../domain/edp/driftLifecycle.js';
import {
  buildProjectCompletenessLedger,
  buildPromotedSlotSubjectId,
  loadProjectSlotState,
  promoteSlotToDeliberationSubject
} from './decisionSlotRegistry.js';
import { loadOntologyCatalog } from './ontologyClient.js';
import {
  composeMultiAxisHydration,
  computeRefinementCoverage,
  evaluateMultiAxisOracle
} from './refinementCoverage.js';
import {
  resolveProjectNautobotOptions,
  syncHydratedInventoryToNautobot,
  type NautobotSyncSummary
} from './nautobotSync.js';
import type {
  DriftFindingRecord,
  DriftKind,
  DriftObjectRef,
  DriftSeverity,
  DriftState
} from './driftTypes.js';

export class DriftNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriftNotFoundError';
  }
}

export interface DriftLifecycleActor {
  userId: string;
  role: string;
  productionMode?: string | null;
  domains?: string[];
  userName?: string;
}

export interface PersistedDriftLifecycleItem {
  finding: DriftFindingRecord;
  newlyOpened: boolean;
  reopenedFromExpiredWaiver: boolean;
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function hydrateDriftFindingLifecycleRow(row: any): DriftFindingRecord {
  const toIsoOrNull = (val: unknown): string | null => {
    if (!val) return null;
    return val instanceof Date ? val.toISOString() : String(val);
  };

  return {
    id: row.id,
    projectId: row.projectId,
    subjectId: row.subjectId ?? null,
    decisionId: row.decisionId ?? null,
    clauseRefs: safeJsonParse(row.clauseRefs, []) as string[],
    objectRef: safeJsonParse(row.objectRef, {
      type: row.objectType,
      id: row.objectId
    }) as DriftObjectRef,
    attributeKey: row.attributeKey || '',
    fingerprint: row.fingerprint,
    kind: row.kind as DriftKind,
    outOfDecision: Boolean(row.outOfDecision),
    expected: safeJsonParse(row.expected, null),
    observed: safeJsonParse(row.observed, null),
    severity: (row.severity || 'medium') as DriftSeverity,
    firstSeenAt: row.firstSeenAt instanceof Date ? row.firstSeenAt.toISOString() : String(row.firstSeenAt),
    lastSeenAt: row.lastSeenAt instanceof Date ? row.lastSeenAt.toISOString() : String(row.lastSeenAt),
    resolvedAt: toIsoOrNull(row.resolvedAt),
    detectedDelayMs:
      typeof row.detectedDelayMs === 'number' && Number.isFinite(row.detectedDelayMs)
        ? row.detectedDelayMs
        : null,
    state: (row.state || 'open') as DriftState,
    sourceEvent: row.sourceEvent,
    resolutionActorId: row.resolutionActorId ?? null,
    resolutionActorRole: row.resolutionActorRole ?? null,
    resolutionReason: row.resolutionReason ?? null,
    waiverExpiresAt: toIsoOrNull(row.waiverExpiresAt),
    reopenedAt: toIsoOrNull(row.reopenedAt),
    amendedSubjectId: row.amendedSubjectId ?? null,
    supersededDecisionId: row.supersededDecisionId ?? null,
    revisedDecisionId: row.revisedDecisionId ?? null,
    rehydratedAt: toIsoOrNull(row.rehydratedAt)
  };
}

function assertValidResolution(
  action: 'remediated' | 'amended' | 'waived',
  currentState: DriftState,
  actor: DriftLifecycleActor,
  reason: string | null | undefined,
  expiresAt: Date | string | null | undefined,
  now: Date,
  pendingContext?: { amendedSubjectId?: string | null; rehydratedAt?: Date | string | null }
): { parsedExpiresAt?: Date } {
  const actorCheck = assertHumanDriftActor({
    actorId: actor.userId,
    actorRole: actor.role,
    productionMode: actor.productionMode ?? 'human-authored'
  });
  if (!actorCheck.valid) {
    if (!isLlmDerivedMode(actor.productionMode) && actor.role && !isAuthorizedDriftActorRole(actor.role)) {
      throw new UnauthorizedRoleError(actorCheck.reason || 'Rôle non habilité.');
    }
    throw new InvariantViolationError(actorCheck.reason || 'Acteur humain requis.');
  }

  const res = validateDriftResolution({
    action,
    currentState,
    actor: {
      actorId: actor.userId,
      actorRole: actor.role,
      productionMode: actor.productionMode ?? 'human-authored'
    },
    reason,
    expiresAt,
    amendedSubjectId: pendingContext?.amendedSubjectId,
    rehydratedAt: pendingContext?.rehydratedAt,
    now
  });
  if (!res.valid) {
    throw new InvariantViolationError(res.reason || 'Transition de dérive invalide.');
  }
  return { parsedExpiresAt: res.parsedExpiresAt };
}

async function emitDomainEventSafe(
  db: any,
  input: {
    projectId: string;
    entityType: string;
    entityId: string;
    type: string;
    actorId: string;
    actorRole: string;
    productionMode: string;
    payload: Record<string, unknown>;
  }
): Promise<void> {
  if (typeof db?.domainEvent?.create !== 'function') return;
  try {
    await db.domainEvent.create({
      data: {
        projectId: input.projectId,
        entityType: input.entityType,
        entityId: input.entityId,
        type: input.type,
        actorId: input.actorId,
        actorRole: input.actorRole,
        productionMode: input.productionMode,
        payload: JSON.stringify(input.payload)
      }
    });
  } catch (err) {
    console.warn('[DriftLifecycle] Échec non bloquant émission DomainEvent:', err);
  }
}

async function dispatchDriftNotifications(
  db: any,
  params: {
    finding: DriftFindingRecord;
    eventType: 'drift.detected' | 'drift.waiver_expired';
    staleReason: string | null;
    edpIds: string[];
    lifecycleTag: string;
    subjectDomain?: string | null;
    subjectName?: string | null;
    decisionArbiterId?: string | null;
    edpValidatorIds: string[];
  }
): Promise<void> {
  if (
    typeof db?.kbNotification?.create !== 'function' ||
    typeof db?.user?.findMany !== 'function'
  ) {
    return;
  }

  const { finding } = params;
  const candidateIdentifiers = new Set<string>();

  if (typeof db?.projectMember?.findMany === 'function') {
    try {
      const members = await db.projectMember.findMany({
        where: { projectId: finding.projectId }
      });
      for (const m of members || []) {
        const normRole = normalizeDriftActorRole(m.role);
        if (!isAuthorizedDriftActorRole(normRole)) continue;
        const memberDomains = safeJsonParse<string[]>(m.domains, []);
        const isLeadOrDecider = normRole === 'lead_architect' || normRole === 'decider' || normRole === 'admin';
        const matchesDomain =
          !params.subjectDomain ||
          memberDomains.length === 0 ||
          memberDomains.includes(params.subjectDomain);
        if (isLeadOrDecider || matchesDomain) {
          if (m.userId) candidateIdentifiers.add(String(m.userId));
        }
      }
    } catch {
      // ignore defensive mock errors
    }
  }

  if (params.decisionArbiterId) candidateIdentifiers.add(params.decisionArbiterId);
  for (const vid of params.edpValidatorIds) {
    if (vid) candidateIdentifiers.add(vid);
  }

  if (candidateIdentifiers.size === 0) return;

  const idList = Array.from(candidateIdentifiers);
  let users: Array<{ id: string; email: string; name?: string | null }> = [];
  try {
    users = await db.user.findMany({
      where: {
        OR: [{ id: { in: idList } }, { email: { in: idList } }]
      },
      select: { id: true, email: true, name: true }
    });
  } catch {
    return;
  }

  const objectLabel = finding.objectRef.name || finding.objectRef.id;
  const subjectLabel = params.subjectName || finding.subjectId || 'Hors décision';
  const title =
    params.eventType === 'drift.waiver_expired'
      ? `Dérogation expirée : ${objectLabel} (${finding.severity})`
      : `Dérive ${finding.severity} : ${objectLabel}`;
  const message =
    params.eventType === 'drift.waiver_expired'
      ? `La dérogation de dérive (${finding.id}) sur « ${subjectLabel} » a expiré et l'écart est réouvert.${params.staleReason ? ` ${params.staleReason}` : ''}`
      : `Un écart de sévérité ${finding.severity} (${finding.kind}) a été détecté sur « ${subjectLabel} ».${params.staleReason ? ` ${params.staleReason}` : ''}`;

  for (const user of users) {
    const idempotencyMarker = `"lifecycleTag":"${params.lifecycleTag}"`;
    const findingMarker = `"findingId":"${finding.id}"`;
    let existing: any = null;
    if (typeof db.kbNotification.findFirst === 'function') {
      existing = await db.kbNotification.findFirst({
        where: {
          userId: user.id,
          AND: [
            { metadata: { contains: findingMarker } },
            { metadata: { contains: idempotencyMarker } }
          ]
        }
      });
    }
    if (existing) continue;

    await db.kbNotification.create({
      data: {
        userId: user.id,
        recipientHandle: user.email,
        eventType: params.eventType,
        candidateId: null,
        title,
        message,
        read: false,
        metadata: JSON.stringify({
          findingId: finding.id,
          projectId: finding.projectId,
          subjectId: finding.subjectId,
          decisionId: finding.decisionId,
          edpIds: params.edpIds,
          severity: finding.severity,
          lifecycleTag: params.lifecycleTag
        })
      }
    });
  }
}

/**
 * Exécute les transitions de cycle de vie lorsqu'un ou plusieurs `DriftFinding` sont
 * ouverts ou réouverts lors de la persistance (webhook, réconciliation périodique, verify).
 * Défensif face aux mocks partiels de base de données.
 */
export async function handleDriftOpeningLifecycle(
  entries: PersistedDriftLifecycleItem[],
  db: any = prisma,
  now: Date = new Date()
): Promise<void> {
  for (const entry of entries) {
    const { finding, newlyOpened, reopenedFromExpiredWaiver } = entry;
    if (finding.state !== 'open') continue;

    const triggersStale = shouldMarkEdpStale(finding);
    let staleReason: string | null = null;
    const affectedEdpIds: string[] = [];
    const edpValidatorIds: string[] = [];

    if (
      triggersStale &&
      (finding.decisionId || finding.subjectId) &&
      typeof db?.executableDecisionPackage?.findMany === 'function' &&
      typeof db?.executableDecisionPackage?.update === 'function'
    ) {
      const orClauses: Array<Record<string, unknown>> = [];
      if (finding.decisionId) orClauses.push({ decisionId: finding.decisionId });
      if (finding.subjectId) orClauses.push({ subjectId: finding.subjectId });

      const edps = await db.executableDecisionPackage.findMany({
        where: {
          OR: orClauses,
          status: { in: ['draft', 'proposed', 'validated', 'stale'] }
        },
        orderBy: { revision: 'desc' }
      });

      staleReason = buildStaleReasonForFinding(finding);

      for (const edp of edps || []) {
        affectedEdpIds.push(edp.id);
        if (edp.validatorId) edpValidatorIds.push(edp.validatorId);

        if (edp.status !== 'stale') {
          await db.executableDecisionPackage.update({
            where: { id: edp.id },
            data: {
              status: 'stale',
              staleReason
            }
          });

          await emitDomainEventSafe(db, {
            projectId: finding.projectId,
            entityType: 'edp',
            entityId: edp.id,
            type: 'EDP_MARKED_STALE',
            actorId: 'system:drift-reconciliation',
            actorRole: 'system',
            productionMode: 'system',
            payload: {
              edpId: edp.id,
              findingId: finding.id,
              decisionId: edp.decisionId,
              subjectId: edp.subjectId,
              severity: finding.severity,
              kind: finding.kind,
              attributeKey: finding.attributeKey,
              objectRef: finding.objectRef,
              staleReason,
              markedAt: now.toISOString()
            }
          });
        }
      }
    }

    if (!newlyOpened && !reopenedFromExpiredWaiver) continue;
    if (!triggersStale && !reopenedFromExpiredWaiver) continue;

    const eventType = reopenedFromExpiredWaiver ? 'DRIFT_WAIVER_EXPIRED' : 'DRIFT_DETECTED';
    await emitDomainEventSafe(db, {
      projectId: finding.projectId,
      entityType: finding.subjectId ? 'subject' : 'drift_finding',
      entityId: finding.subjectId || finding.id,
      type: eventType,
      actorId: 'system:drift-reconciliation',
      actorRole: 'system',
      productionMode: 'system',
      payload: {
        findingId: finding.id,
        projectId: finding.projectId,
        subjectId: finding.subjectId,
        decisionId: finding.decisionId,
        severity: finding.severity,
        kind: finding.kind,
        attributeKey: finding.attributeKey,
        objectRef: finding.objectRef,
        staleReason,
        edpIds: affectedEdpIds,
        reopenedAt: finding.reopenedAt
      }
    });

    let subjectDomain: string | null = null;
    let subjectName: string | null = null;
    let decisionArbiterId: string | null = null;

    if (finding.subjectId && typeof db?.subject?.findUnique === 'function') {
      try {
        const subjectRow = await db.subject.findUnique({
          where: { id: finding.subjectId },
          select: {
            domain: true,
            name: true,
            decision: { select: { arbiterId: true } }
          }
        });
        subjectDomain = subjectRow?.domain ?? null;
        subjectName = subjectRow?.name ?? null;
        decisionArbiterId = subjectRow?.decision?.arbiterId ?? null;
      } catch {
        // ignore if mock db lacks include
      }
    }

    await dispatchDriftNotifications(db, {
      finding,
      eventType: reopenedFromExpiredWaiver ? 'drift.waiver_expired' : 'drift.detected',
      staleReason,
      edpIds: affectedEdpIds,
      lifecycleTag: reopenedFromExpiredWaiver
        ? `waiver_expired:${finding.reopenedAt || now.toISOString()}`
        : 'opened',
      subjectDomain,
      subjectName,
      decisionArbiterId,
      edpValidatorIds
    });
  }
}

/**
 * Réouvre automatiquement tous les `DriftFinding` `waived` dont `waiverExpiresAt <= now`.
 * Appelée en début de réconciliation et lors de la lecture de la vue dérive.
 */
export async function reopenExpiredWaivedFindings(
  projectId: string,
  now: Date = new Date(),
  db: any = prisma
): Promise<{ reopenedCount: number; findings: DriftFindingRecord[] }> {
  if (
    typeof db?.driftFinding?.findMany !== 'function' ||
    typeof db?.driftFinding?.update !== 'function'
  ) {
    return { reopenedCount: 0, findings: [] };
  }

  const expiredRows = await db.driftFinding.findMany({
    where: {
      projectId,
      state: 'waived',
      waiverExpiresAt: { lte: now }
    }
  });

  if (!Array.isArray(expiredRows) || expiredRows.length === 0) {
    return { reopenedCount: 0, findings: [] };
  }

  const reopened: DriftFindingRecord[] = [];
  const lifecycleEntries: PersistedDriftLifecycleItem[] = [];

  for (const row of expiredRows) {
    const updated = await db.driftFinding.update({
      where: { id: row.id },
      data: {
        state: 'open',
        resolvedAt: null,
        reopenedAt: now
      }
    });
    const hydrated = hydrateDriftFindingLifecycleRow(updated);
    reopened.push(hydrated);
    lifecycleEntries.push({
      finding: hydrated,
      newlyOpened: false,
      reopenedFromExpiredWaiver: true
    });
  }

  await handleDriftOpeningLifecycle(lifecycleEntries, db, now);
  return { reopenedCount: reopened.length, findings: reopened };
}

async function maybeRestoreStaleEdpAfterHumanResolution(
  db: any,
  finding: DriftFindingRecord,
  actor: DriftLifecycleActor,
  eventType: string,
  now: Date
): Promise<string[]> {
  if (
    (!finding.decisionId && !finding.subjectId) ||
    typeof db?.executableDecisionPackage?.findMany !== 'function' ||
    typeof db?.executableDecisionPackage?.update !== 'function' ||
    typeof db?.driftFinding?.count !== 'function'
  ) {
    return [];
  }

  const orClauses: Array<Record<string, unknown>> = [];
  if (finding.decisionId) orClauses.push({ decisionId: finding.decisionId });
  if (finding.subjectId) orClauses.push({ subjectId: finding.subjectId });

  const staleEdps = await db.executableDecisionPackage.findMany({
    where: {
      OR: orClauses,
      status: 'stale'
    }
  });

  const restoredIds: string[] = [];
  for (const edp of staleEdps || []) {
    const blockingFilter: Array<Record<string, unknown>> = [];
    if (edp.decisionId) blockingFilter.push({ decisionId: edp.decisionId });
    if (edp.subjectId) blockingFilter.push({ subjectId: edp.subjectId });

    const remainingBlocking = await db.driftFinding.count({
      where: {
        projectId: finding.projectId,
        id: { not: finding.id },
        state: 'open',
        OR: blockingFilter,
        AND: [
          {
            OR: [
              { severity: { in: ['high', 'critical'] } },
              { amendedSubjectId: { not: null } }
            ]
          }
        ]
      }
    });

    if (remainingBlocking > 0) continue;

    const restoredStatus = edp.validatorId ? 'validated' : 'proposed';
    await db.executableDecisionPackage.update({
      where: { id: edp.id },
      data: {
        status: restoredStatus,
        staleReason: null
      }
    });
    restoredIds.push(edp.id);

    await emitDomainEventSafe(db, {
      projectId: finding.projectId,
      entityType: 'edp',
      entityId: edp.id,
      type: eventType,
      actorId: actor.userId,
      actorRole: normalizeDriftActorRole(actor.role),
      productionMode: 'human-authored',
      payload: {
        edpId: edp.id,
        restoredStatus,
        findingId: finding.id,
        restoredAt: now.toISOString()
      }
    });
  }

  return restoredIds;
}

/**
 * Résolution 1 : *Remédier* (`remediated`) — correction dans Nautobot/LLD attestée par un humain.
 */
export async function remediateDriftFinding(input: {
  projectId: string;
  findingId: string;
  actor: DriftLifecycleActor;
  reason: string;
  db?: any;
  now?: Date;
}): Promise<{ finding: DriftFindingRecord; restoredEdpIds: string[] }> {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();

  const existing = await db.driftFinding.findUnique({ where: { id: input.findingId } });
  if (!existing || existing.projectId !== input.projectId) {
    throw new DriftNotFoundError(`DriftFinding introuvable : ${input.findingId}`);
  }

  const hydratedBefore = hydrateDriftFindingLifecycleRow(existing);
  assertValidResolution('remediated', hydratedBefore.state, input.actor, input.reason, null, now, {
    amendedSubjectId: hydratedBefore.amendedSubjectId,
    rehydratedAt: hydratedBefore.rehydratedAt
  });

  const normalizedRole = normalizeDriftActorRole(input.actor.role);
  const updated = await db.driftFinding.update({
    where: { id: existing.id },
    data: {
      state: 'remediated',
      resolvedAt: now,
      resolutionActorId: input.actor.userId,
      resolutionActorRole: normalizedRole,
      resolutionReason: input.reason.trim()
    }
  });

  const finding = hydrateDriftFindingLifecycleRow(updated);
  await emitDomainEventSafe(db, {
    projectId: input.projectId,
    entityType: finding.subjectId ? 'subject' : 'drift_finding',
    entityId: finding.subjectId || finding.id,
    type: 'DRIFT_REMEDIATED',
    actorId: input.actor.userId,
    actorRole: normalizedRole,
    productionMode: 'human-authored',
    payload: {
      findingId: finding.id,
      decisionId: finding.decisionId,
      subjectId: finding.subjectId,
      reason: finding.resolutionReason
    }
  });

  const restoredEdpIds = await maybeRestoreStaleEdpAfterHumanResolution(
    db,
    finding,
    input.actor,
    'EDP_RESTORED_AFTER_REMEDIATION',
    now
  );

  return { finding, restoredEdpIds };
}

/**
 * Résolution 3 : *Déroger* (`waived`) — dérogation humaine motivée avec date d'expiration obligatoire.
 */
export async function waiveDriftFinding(input: {
  projectId: string;
  findingId: string;
  actor: DriftLifecycleActor;
  reason: string;
  expiresAt: Date | string;
  db?: any;
  now?: Date;
}): Promise<{ finding: DriftFindingRecord; restoredEdpIds: string[] }> {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();

  const existing = await db.driftFinding.findUnique({ where: { id: input.findingId } });
  if (!existing || existing.projectId !== input.projectId) {
    throw new DriftNotFoundError(`DriftFinding introuvable : ${input.findingId}`);
  }

  const hydratedBefore = hydrateDriftFindingLifecycleRow(existing);
  const { parsedExpiresAt } = assertValidResolution(
    'waived',
    hydratedBefore.state,
    input.actor,
    input.reason,
    input.expiresAt,
    now,
    {
      amendedSubjectId: hydratedBefore.amendedSubjectId,
      rehydratedAt: hydratedBefore.rehydratedAt
    }
  );

  const normalizedRole = normalizeDriftActorRole(input.actor.role);
  const updated = await db.driftFinding.update({
    where: { id: existing.id },
    data: {
      state: 'waived',
      resolvedAt: now,
      waiverExpiresAt: parsedExpiresAt!,
      reopenedAt: null,
      resolutionActorId: input.actor.userId,
      resolutionActorRole: normalizedRole,
      resolutionReason: input.reason.trim()
    }
  });

  const finding = hydrateDriftFindingLifecycleRow(updated);
  await emitDomainEventSafe(db, {
    projectId: input.projectId,
    entityType: finding.subjectId ? 'subject' : 'drift_finding',
    entityId: finding.subjectId || finding.id,
    type: 'DRIFT_WAIVED',
    actorId: input.actor.userId,
    actorRole: normalizedRole,
    productionMode: 'human-authored',
    payload: {
      findingId: finding.id,
      decisionId: finding.decisionId,
      subjectId: finding.subjectId,
      reason: finding.resolutionReason,
      waiverExpiresAt: finding.waiverExpiresAt
    }
  });

  const restoredEdpIds = await maybeRestoreStaleEdpAfterHumanResolution(
    db,
    finding,
    input.actor,
    'EDP_RESTORED_ON_WAIVER',
    now
  );

  return { finding, restoredEdpIds };
}

/**
 * Résolution 2 : *Amender* (`amended`) — promeut l'écart en un nouveau sujet de délibération
 * (réutilisant `promoteSlotToDeliberationSubject` lorsqu'un emplacement correspond dans le registre,
 * ou créant un sujet d'amendement contextualisé sur l'écart si aucun emplacement n'est applicable).
 */
export async function amendDriftFinding(input: {
  projectId: string;
  findingId: string;
  actor: DriftLifecycleActor;
  reason: string;
  slotId?: string;
  subjectTitle?: string;
  db?: any;
  now?: Date;
}): Promise<{
  finding: DriftFindingRecord;
  amendedSubject: { id: string; name: string; sectionRef: string; domain: string };
  usedSlotPromotion: boolean;
}> {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();

  const existing = await db.driftFinding.findUnique({ where: { id: input.findingId } });
  if (!existing || existing.projectId !== input.projectId) {
    throw new DriftNotFoundError(`DriftFinding introuvable : ${input.findingId}`);
  }

  const hydratedBefore = hydrateDriftFindingLifecycleRow(existing);
  assertValidResolution('amended', hydratedBefore.state, input.actor, input.reason, null, now, {
    amendedSubjectId: hydratedBefore.amendedSubjectId,
    rehydratedAt: hydratedBefore.rehydratedAt
  });

  if (hydratedBefore.amendedSubjectId && !hydratedBefore.rehydratedAt) {
    const existingSubj = await db.subject.findUnique({
      where: { id: hydratedBefore.amendedSubjectId },
      select: { id: true, name: true, sectionRef: true, domain: true }
    });
    if (existingSubj) {
      return {
        finding: hydratedBefore,
        amendedSubject: existingSubj,
        usedSlotPromotion: false
      };
    }
  }

  const normalizedRole = normalizeDriftActorRole(input.actor.role);
  const objectLabel = hydratedBefore.objectRef.name || hydratedBefore.objectRef.id;
  const targetTitle =
    input.subjectTitle?.trim() ||
    `Amendement dérive : ${objectLabel} (${hydratedBefore.attributeKey || hydratedBefore.kind})`;

  let originalSubject: { id: string; domain: string; name: string; sectionRef: string } | null = null;
  if (hydratedBefore.subjectId) {
    originalSubject = await db.subject.findUnique({
      where: { id: hydratedBefore.subjectId },
      select: { id: true, domain: true, name: true, sectionRef: true }
    });
  }

  // Tentative de résolution d'emplacement pour réutiliser `promoteSlotToDeliberationSubject`
  let usedSlotPromotion = false;
  let promotedSubjectId: string | null = null;
  let promotedSectionRef = `§AMEND-${hydratedBefore.id.slice(-6).toUpperCase()}`;
  let promotedDomain = originalSubject?.domain || 'infrastructure';

  try {
    const slotState = loadProjectSlotState(input.projectId);
    const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
    const ledger = await buildProjectCompletenessLedger(
      { ...(slotState.lastCoverageInput ?? {}), projectId: input.projectId },
      catalog
    );

    const clauseSet = new Set(hydratedBefore.clauseRefs);
    const matchedSlot = input.slotId
      ? ledger.slots.find((s) => s.slotId === input.slotId)
      : ledger.slots.find(
          (s) =>
            (hydratedBefore.subjectId &&
              (s.promotedToSubjectId === hydratedBefore.subjectId ||
                buildPromotedSlotSubjectId(input.projectId, s.slotId) === hydratedBefore.subjectId ||
                `subj-${s.slotId.replace(/[^a-zA-Z0-9_-]/g, '-')}` === hydratedBefore.subjectId)) ||
            (clauseSet.size > 0 && s.coveredRequirementRefs.some((r) => clauseSet.has(r)))
        );

    if (matchedSlot) {
      const candidateSlotSubjectId = buildPromotedSlotSubjectId(input.projectId, matchedSlot.slotId);
      const existingOnSlotSubject = await db.subject.findUnique({
        where: { id: candidateSlotSubjectId },
        include: { decision: true }
      });
      const sameProjectSubject =
        existingOnSlotSubject && existingOnSlotSubject.projectId === input.projectId
          ? existingOnSlotSubject
          : null;

      // Si le sujet issu de cet emplacement dans ce projet ne porte pas déjà une décision supplantée,
      // on délègue directement à `promoteSlotToDeliberationSubject`.
      if (!sameProjectSubject?.decision && candidateSlotSubjectId !== hydratedBefore.subjectId) {
        const descriptor = await promoteSlotToDeliberationSubject(
          {
            projectId: input.projectId,
            slotId: matchedSlot.slotId,
            actorId: input.actor.userId,
            actorRole: normalizedRole,
            reason: input.reason.trim(),
            subjectTitle: targetTitle
          },
          catalog
        );
        usedSlotPromotion = true;
        promotedSubjectId = descriptor.subjectId;
        promotedDomain = descriptor.togafDomain;
      } else {
        promotedDomain = matchedSlot.togafDomain;
      }
    }
  } catch {
    // Repli contextualisé ci-dessous si le registre de slots est absent ou inapplicable (hors décision, etc.)
  }

  if (!promotedSubjectId) {
    const safeFindingSuffix = hydratedBefore.id.replace(/[^a-zA-Z0-9_-]/g, '-');
    promotedSubjectId = `subj-amend-${safeFindingSuffix}`;
    const expectedText =
      hydratedBefore.expected !== null && hydratedBefore.expected !== undefined
        ? JSON.stringify(hydratedBefore.expected)
        : 'non spécifié';
    const observedText =
      hydratedBefore.observed !== null && hydratedBefore.observed !== undefined
        ? JSON.stringify(hydratedBefore.observed)
        : 'absent';

    const problemStatement = [
      `Amendement déclenché suite à l'écart de dérive ${hydratedBefore.id} (${hydratedBefore.severity} · ${hydratedBefore.kind}).`,
      `Objet Nautobot : ${hydratedBefore.objectRef.type} "${objectLabel}".`,
      `Attendu : ${expectedText} → Observé : ${observedText}.`,
      `Justification de l'architecte : ${input.reason.trim()}`
    ].join(' ');

    await db.subject.upsert({
      where: { id: promotedSubjectId },
      create: {
        id: promotedSubjectId,
        projectId: input.projectId,
        sectionRef: promotedSectionRef,
        name: targetTitle,
        domain: promotedDomain,
        problemStatement,
        maturityLevel: 'L1_framed',
        deliberationStatus: 'open',
        waitingForRole: normalizedRole || 'lead_architect',
        requirementRefs: JSON.stringify(hydratedBefore.clauseRefs || []),
        dependsOn: JSON.stringify(hydratedBefore.subjectId ? [hydratedBefore.subjectId] : []),
        nature: 'architecture',
        relativeEffort: 'M'
      },
      update: {
        name: targetTitle,
        problemStatement
      }
    });

    await db.option.upsert({
      where: { id: `${promotedSubjectId}-opt-align` },
      create: {
        id: `${promotedSubjectId}-opt-align`,
        subjectId: promotedSubjectId,
        title: `Aligner l'intention sur l'état observé (${objectLabel})`,
        summary: `Adopter la configuration observée dans Nautobot pour ${objectLabel} et réhydrater l'EDP.`,
        origin: 'human',
        kbRefs: JSON.stringify(hydratedBefore.clauseRefs || []),
        status: 'proposed',
        author: input.actor.userId,
        role: normalizedRole,
        productionMode: 'human-authored'
      },
      update: {
        title: `Aligner l'intention sur l'état observé (${objectLabel})`
      }
    });

    await db.option.upsert({
      where: { id: `${promotedSubjectId}-opt-adapt` },
      create: {
        id: `${promotedSubjectId}-opt-adapt`,
        subjectId: promotedSubjectId,
        title: `Adapter l'architecture cible (${objectLabel})`,
        summary: `Définir une variante d'architecture alternative conforme aux clauses impactées.`,
        origin: 'human',
        kbRefs: JSON.stringify(hydratedBefore.clauseRefs || []),
        status: 'proposed',
        author: input.actor.userId,
        role: normalizedRole,
        productionMode: 'human-authored'
      },
      update: {
        title: `Adapter l'architecture cible (${objectLabel})`
      }
    });
  }

  const subjRecord = await db.subject.findUnique({
    where: { id: promotedSubjectId },
    select: { id: true, name: true, sectionRef: true, domain: true }
  });
  promotedSectionRef = subjRecord?.sectionRef || promotedSectionRef;
  promotedDomain = subjRecord?.domain || promotedDomain;

  if (typeof db?.argument?.upsert === 'function') {
    await db.argument.upsert({
      where: { id: `arg-drift-${hydratedBefore.id}` },
      create: {
        id: `arg-drift-${hydratedBefore.id}`,
        subjectId: promotedSubjectId,
        stance: 'pro',
        claim: `Ouverture de délibération d'amendement pour la dérive ${hydratedBefore.id} sur ${objectLabel}.`,
        grounds: `Écart ${hydratedBefore.kind} (${hydratedBefore.severity}) détecté dans Nautobot. Motif humain : ${input.reason.trim()}`,
        kbRefs: JSON.stringify(hydratedBefore.clauseRefs || []),
        confidence: 'designed',
        author: input.actor.userName || input.actor.userId,
        authorKind: 'human',
        productionMode: 'human-authored',
        round: 1,
        resolution: 'open',
        version: 1
      },
      update: {}
    });
  }

  const updated = await db.driftFinding.update({
    where: { id: existing.id },
    data: {
      amendedSubjectId: promotedSubjectId,
      supersededDecisionId: hydratedBefore.decisionId,
      resolutionActorId: input.actor.userId,
      resolutionActorRole: normalizedRole,
      resolutionReason: input.reason.trim()
    }
  });

  const finding = hydrateDriftFindingLifecycleRow(updated);
  const eventPayload = {
    findingId: finding.id,
    originalSubjectId: finding.subjectId,
    supersededDecisionId: finding.supersededDecisionId,
    amendedSubjectId: promotedSubjectId,
    usedSlotPromotion,
    reason: finding.resolutionReason
  };

  await emitDomainEventSafe(db, {
    projectId: input.projectId,
    entityType: 'subject',
    entityId: promotedSubjectId,
    type: 'DRIFT_AMENDMENT_INITIATED',
    actorId: input.actor.userId,
    actorRole: normalizedRole,
    productionMode: 'human-authored',
    payload: eventPayload
  });

  if (finding.subjectId && finding.subjectId !== promotedSubjectId) {
    await emitDomainEventSafe(db, {
      projectId: input.projectId,
      entityType: 'subject',
      entityId: finding.subjectId,
      type: 'DRIFT_AMENDMENT_INITIATED',
      actorId: input.actor.userId,
      actorRole: normalizedRole,
      productionMode: 'human-authored',
      payload: eventPayload
    });
  }

  return {
    finding,
    amendedSubject: {
      id: promotedSubjectId,
      name: subjRecord?.name || targetTitle,
      sectionRef: promotedSectionRef,
      domain: promotedDomain
    },
    usedSlotPromotion
  };
}

type InventoryObjectKind = 'device' | 'tenant' | 'prefix' | 'vlan' | 'ip';

function resolveInventoryObjectKind(modelName: string): InventoryObjectKind | null {
  const model = String(modelName || '').toLowerCase();
  if (model.includes('device')) return 'device';
  if (model.includes('tenant')) return 'tenant';
  if (model.includes('prefix')) return 'prefix';
  if (model.includes('vlan')) return 'vlan';
  if (model.includes('ipaddress') || model.includes('ip_address')) return 'ip';
  return null;
}

function matchesInventoryObject(
  item: any,
  kind: InventoryObjectKind,
  objectRef: DriftObjectRef
): boolean {
  if (!item || typeof item !== 'object') return false;
  const targetId = String(objectRef.id || '').toLowerCase();
  const targetName = String(objectRef.name || objectRef.id || '').toLowerCase();

  if (targetId && String(item.id || '').toLowerCase() === targetId) return true;
  if (!targetName) return false;

  switch (kind) {
    case 'device':
    case 'tenant':
      return String(item.name || '').toLowerCase() === targetName;
    case 'prefix':
      return String(item.prefix || item.cidr || item.id || '').toLowerCase() === targetName;
    case 'vlan':
      return (
        String(item.name || '').toLowerCase() === targetName ||
        String(item.vid ?? '').toLowerCase() === targetName
      );
    case 'ip':
      return String(item.address || item.ip || '').toLowerCase() === targetName;
  }
}

function buildPlannedEntryFromObservedDrift(
  kind: InventoryObjectKind,
  finding: DriftFindingRecord
): Record<string, unknown> {
  const obs =
    finding.observed && typeof finding.observed === 'object' && !Array.isArray(finding.observed)
      ? (finding.observed as Record<string, unknown>)
      : {};
  const label = String(obs.name || finding.objectRef.name || finding.objectRef.id || '').trim();

  switch (kind) {
    case 'device':
      return {
        id: finding.objectRef.id,
        name: label,
        ...(obs.device_type ? { device_type: obs.device_type } : {}),
        ...(obs.role ? { role: obs.role } : {}),
        ...(obs.site || obs.location ? { site: obs.site || obs.location } : {}),
        ...(obs.tenant ? { tenant: obs.tenant } : {}),
        ...(obs.platform ? { platform: obs.platform } : {}),
        status: typeof obs.status === 'string' && obs.status ? obs.status : 'planned'
      };
    case 'tenant':
      return { id: finding.objectRef.id, name: label };
    case 'prefix':
      return {
        id: finding.objectRef.id,
        prefix: String(obs.prefix || label),
        status: typeof obs.status === 'string' && obs.status ? obs.status : 'active'
      };
    case 'vlan':
      return {
        id: finding.objectRef.id,
        name: label,
        ...(obs.vid !== undefined ? { vid: obs.vid } : {}),
        status: typeof obs.status === 'string' && obs.status ? obs.status : 'active'
      };
    case 'ip':
      return {
        id: finding.objectRef.id,
        address: String(obs.address || label),
        status: typeof obs.status === 'string' && obs.status ? obs.status : 'active'
      };
  }
}

/**
 * Applique de façon générique l'évolution d'état portée par un `DriftFinding` amendé
 * sur l'inventaire planifié d'un EDP afin que la réconciliation post-réhydratation reste alignée.
 */
export function applyDriftAmendmentToInventory<T extends Record<string, any>>(
  baseInventory: T,
  finding: DriftFindingRecord
): T {
  const cloned = structuredClone(baseInventory ?? {}) as Record<string, any>;
  const objKind = resolveInventoryObjectKind(finding.objectRef?.type);
  if (!objKind) return cloned as T;

  const listAccessors: Record<InventoryObjectKind, Array<{ get: () => any[]; set: (arr: any[]) => void }>> = {
    device: [
      {
        get: () => (Array.isArray(cloned.nautobot_planned_devices) ? cloned.nautobot_planned_devices : []),
        set: (arr) => {
          cloned.nautobot_planned_devices = arr;
        }
      }
    ],
    tenant: [
      {
        get: () => (Array.isArray(cloned.tenants) ? cloned.tenants : []),
        set: (arr) => {
          cloned.tenants = arr;
        }
      },
      ...(Array.isArray(cloned.reconciliation_graph?.partner_organizations)
        ? [
            {
              get: () => cloned.reconciliation_graph.partner_organizations,
              set: (arr: any[]) => {
                cloned.reconciliation_graph.partner_organizations = arr;
              }
            }
          ]
        : [])
    ],
    prefix: [
      {
        get: () =>
          Array.isArray(cloned.ipam_prefixes)
            ? cloned.ipam_prefixes
            : Array.isArray(cloned.prefixes)
              ? cloned.prefixes
              : [],
        set: (arr) => {
          if (Array.isArray(cloned.prefixes) && !Array.isArray(cloned.ipam_prefixes)) {
            cloned.prefixes = arr;
          } else {
            cloned.ipam_prefixes = arr;
          }
        }
      }
    ],
    vlan: [
      {
        get: () =>
          Array.isArray(cloned.vlans)
            ? cloned.vlans
            : Array.isArray(cloned.ipam_vlans)
              ? cloned.ipam_vlans
              : [],
        set: (arr) => {
          if (Array.isArray(cloned.ipam_vlans) && !Array.isArray(cloned.vlans)) {
            cloned.ipam_vlans = arr;
          } else {
            cloned.vlans = arr;
          }
        }
      }
    ],
    ip: [
      {
        get: () => (Array.isArray(cloned.ip_addresses) ? cloned.ip_addresses : []),
        set: (arr) => {
          cloned.ip_addresses = arr;
        }
      }
    ]
  };

  const accessors = listAccessors[objKind];

  if (finding.kind === 'missing') {
    for (const acc of accessors) {
      const current = acc.get();
      if (current.length > 0) {
        acc.set(current.filter((item) => !matchesInventoryObject(item, objKind, finding.objectRef)));
      }
    }
    return cloned as T;
  }

  if (finding.kind === 'unexpected') {
    const primary = accessors[0];
    const current = [...primary.get()];
    if (!current.some((item) => matchesInventoryObject(item, objKind, finding.objectRef))) {
      current.push(buildPlannedEntryFromObservedDrift(objKind, finding));
      primary.set(current);
    }
    return cloned as T;
  }

  // attribute_mismatch | status_regression
  for (const acc of accessors) {
    const current = acc.get();
    for (const item of current) {
      if (!matchesInventoryObject(item, objKind, finding.objectRef)) continue;
      if (
        finding.attributeKey === 'intent_hash' &&
        finding.observed &&
        typeof finding.observed === 'object' &&
        (finding.observed as Record<string, any>).snapshot &&
        typeof (finding.observed as Record<string, any>).snapshot === 'object'
      ) {
        for (const [k, v] of Object.entries((finding.observed as Record<string, any>).snapshot)) {
          if (k !== 'id' && k !== 'model' && v !== undefined && v !== null) {
            item[k] = v;
          }
        }
      } else if (finding.attributeKey && finding.observed !== undefined && finding.observed !== null) {
        item[finding.attributeKey] = finding.observed;
      }
    }
  }

  return cloned as T;
}

/**
 * Finalise le cycle d'amendement après qu'une nouvelle décision humaine validée a été
 * arbitrée sur `amendedSubjectId` :
 *  - vérifie la validation humaine de la nouvelle décision ;
 *  - synthétise et valide la nouvelle révision d'EDP (et pousse vers Nautobot si joignable / !dryRun) ;
 *  - rétracte l'EDP caduc (`stale` -> `retracted`) ;
 *  - clôture le `DriftFinding` (`state = 'amended'`, `resolvedAt = now`, `rehydratedAt = now`).
 */
export async function rehydrateAmendedSubjectEdp(input: {
  projectId: string;
  findingId: string;
  actor: DriftLifecycleActor;
  amendedSubjectId?: string;
  dryRun?: boolean;
  fetchImpl?: typeof fetch;
  db?: any;
  now?: Date;
}): Promise<{
  finding: DriftFindingRecord;
  newEdp: { id: string; decisionId: string; subjectId: string; revision: number; status: string };
  retractedEdpIds: string[];
  nautobotSyncSummary: NautobotSyncSummary | null;
}> {
  const db = input.db ?? prisma;
  const now = input.now ?? new Date();

  const actorCheck = assertHumanDriftActor({
    actorId: input.actor.userId,
    actorRole: input.actor.role,
    productionMode: input.actor.productionMode ?? 'human-authored'
  });
  if (!actorCheck.valid) {
    if (
      !isLlmDerivedMode(input.actor.productionMode) &&
      input.actor.role &&
      !isAuthorizedDriftActorRole(input.actor.role)
    ) {
      throw new UnauthorizedRoleError(actorCheck.reason || 'Rôle non habilité.');
    }
    throw new InvariantViolationError(actorCheck.reason || 'Acteur humain requis.');
  }

  const existing = await db.driftFinding.findUnique({ where: { id: input.findingId } });
  if (!existing || existing.projectId !== input.projectId) {
    throw new DriftNotFoundError(`DriftFinding introuvable : ${input.findingId}`);
  }

  const finding = hydrateDriftFindingLifecycleRow(existing);
  if (finding.state !== 'open' || finding.rehydratedAt) {
    throw new InvariantViolationError(
      `Réhydratation refusée : l'écart ${finding.id} est déjà à l'état "${finding.state}"${finding.rehydratedAt ? ' (déjà réhydraté)' : ''}.`
    );
  }
  if (!finding.amendedSubjectId) {
    throw new InvariantViolationError(
      `Aucun sujet d'amendement associé à l'écart ${finding.id}. Lancez d'abord l'action Amender.`
    );
  }
  if (input.amendedSubjectId && input.amendedSubjectId.trim() !== finding.amendedSubjectId) {
    throw new InvariantViolationError(
      `Sujet d'amendement incohérent : "${input.amendedSubjectId}" ne correspond pas au sujet "${finding.amendedSubjectId}" associé à l'écart ${finding.id}.`
    );
  }
  const targetSubjectId = finding.amendedSubjectId;

  const targetSubject = await db.subject.findUnique({
    where: { id: targetSubjectId },
    include: { decision: true, options: true }
  });
  if (!targetSubject || targetSubject.projectId !== input.projectId) {
    throw new DriftNotFoundError(`Sujet d'amendement introuvable : ${targetSubjectId}`);
  }

  if (!targetSubject.decision) {
    throw new InvariantViolationError(
      `Le sujet d'amendement ${targetSubjectId} ne dispose pas encore d'une décision arbitrée.`
    );
  }

  const assertionEvent =
    typeof db?.domainEvent?.findFirst === 'function'
      ? await db.domainEvent.findFirst({
          where: {
            projectId: input.projectId,
            entityType: 'decision',
            entityId: targetSubject.decision.id,
            type: 'DECISION_ASSERTED'
          },
          orderBy: { createdAt: 'desc' }
        })
      : null;

  const g4Check = canDecisionFeedGateG4({
    actorProductionMode: input.actor.productionMode ?? 'human-authored',
    decision: {
      arbiterId: targetSubject.decision.arbiterId,
      arbiterRole: targetSubject.decision.arbiterRole,
      productionMode: isAutomatedActorId(targetSubject.decision.arbiterId)
        ? 'llm-derived'
        : 'human-authored'
    },
    subjectDeliberationStatus: targetSubject.deliberationStatus,
    linkedEdpStatus: null,
    hasHumanAssertion: Boolean(assertionEvent && !isLlmDerivedMode(assertionEvent.productionMode))
  });
  if (!g4Check.allowed) {
    throw new InvariantViolationError(g4Check.reason || 'La décision révisée doit être validée par un humain.');
  }

  // Calcul de la révision suivante à partir de l'EDP historique + du sujet amendé
  const priorEdpFilter: Array<Record<string, unknown>> = [{ subjectId: targetSubjectId }];
  if (finding.decisionId) priorEdpFilter.push({ decisionId: finding.decisionId });
  if (finding.subjectId) priorEdpFilter.push({ subjectId: finding.subjectId });

  const priorEdps = await db.executableDecisionPackage.findMany({
    where: { OR: priorEdpFilter },
    orderBy: { revision: 'desc' }
  });
  const maxRevision = (priorEdps || []).reduce(
    (max: number, row: any) => Math.max(max, Number(row.revision) || 0),
    0
  );
  const nextRevision = maxRevision + 1;
  const newEdpId = `EDP-${targetSubjectId}-rev${nextRevision}`;

  // Extraction de l'inventaire planifié & des bindings de l'EDP supplanté (s'il existe)
  const priorSourceEdp = (priorEdps || []).find(
    (e: any) =>
      (e.decisionId === finding.decisionId || e.subjectId === finding.subjectId) &&
      e.content
  );
  const priorParsedContent = priorSourceEdp ? safeJsonParse<Record<string, any> | null>(priorSourceEdp.content, null) : null;
  const priorInventory =
    priorParsedContent?.hydratedInventory && typeof priorParsedContent.hydratedInventory === 'object'
      ? (priorParsedContent.hydratedInventory as Record<string, any>)
      : null;
  const priorBindings = Array.isArray(priorParsedContent?.decision_context?.ontology_bindings)
    ? priorParsedContent.decision_context.ontology_bindings
    : [];
  const priorClauseRefs: string[] = Array.isArray(priorParsedContent?.decision_context?.clause_refs)
    ? priorParsedContent.decision_context.clause_refs
    : [];
  const mergedClauseRefs = Array.from(
    new Set([...priorClauseRefs, ...(finding.clauseRefs || [])].map((c) => String(c).trim()).filter(Boolean))
  );

  const catalog = await loadOntologyCatalog({ includeRuntimeOverlay: true });
  const retainedOption = targetSubject.options?.find(
    (o: any) => o.id === targetSubject.decision.retainedOptionId || o.status === 'retained'
  );
  const decisionText = [
    retainedOption?.title,
    retainedOption?.summary,
    targetSubject.decision.rationale
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join('. ');

  const coverage = computeRefinementCoverage(
    {
      subjectId: targetSubjectId,
      title: targetSubject.name,
      problem: targetSubject.problemStatement,
      decisionText: decisionText || targetSubject.name,
      ...(priorBindings.length > 0 ? { explicitBindings: priorBindings } : {}),
      autoBindFromText: !priorInventory && finding.kind !== 'unexpected'
    },
    catalog
  );
  const composedHydration = composeMultiAxisHydration(
    targetSubjectId,
    coverage.composedBindings,
    catalog,
    {}
  );

  let baseInventory: Record<string, any>;
  if (priorInventory) {
    baseInventory = {
      ...composedHydration,
      ...structuredClone(priorInventory),
      ...(priorInventory.subject_id !== undefined ? { subject_id: targetSubjectId } : {})
    };
  } else if (finding.kind === 'unexpected') {
    baseInventory = {
      ...composedHydration,
      subject_id: targetSubjectId,
      nautobot_planned_devices: []
    };
  } else {
    baseInventory = composedHydration;
  }

  const hydratedInventory = applyDriftAmendmentToInventory(baseInventory, finding) as any;
  const oracleEval = await evaluateMultiAxisOracle(
    hydratedInventory,
    coverage.composedBindings,
    catalog
  );

  const normalizedRole = normalizeDriftActorRole(input.actor.role);
  const newEdpContent = {
    metadata: {
      id: newEdpId,
      title: `Paquet Exécutable Révisé : ${targetSubject.name}`,
      status: 'validated',
      revision: nextRevision
    },
    decision_context: {
      problem: targetSubject.problemStatement,
      decision: decisionText || targetSubject.name,
      ontology_bindings: coverage.composedBindings,
      ...(mergedClauseRefs.length > 0 ? { clause_refs: mergedClauseRefs } : {})
    },
    amendmentTrace: {
      findingId: finding.id,
      supersededDecisionId: finding.supersededDecisionId,
      amendedSubjectId: targetSubjectId,
      revisedDecisionId: targetSubject.decision.id,
      rehydratedBy: input.actor.userId,
      rehydratedAt: now.toISOString()
    },
    refinementCoverage: coverage,
    hydratedInventory,
    lastVerdict: {
      verdict: oracleEval.verdict,
      verified_at: now.toISOString(),
      violations: oracleEval.violationMessages,
      detailedViolations: oracleEval.violations,
      ontologyFingerprint: oracleEval.ontologyFingerprint
    }
  };

  let nautobotSyncSummary: NautobotSyncSummary | null = null;
  if (!input.dryRun) {
    try {
      const project = await db.project.findUnique({
        where: { id: input.projectId },
        select: { id: true, shortName: true, strategy: true }
      });
      const nautobotOpts = resolveProjectNautobotOptions(project || { id: input.projectId }, {
        ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {})
      });
      nautobotSyncSummary = await syncHydratedInventoryToNautobot(hydratedInventory, {
        ...nautobotOpts,
        trace: {
          projectId: input.projectId,
          subjectId: targetSubjectId,
          decisionId: targetSubject.decision.id,
          decisionRevision: nextRevision,
          clauseRefs: finding.clauseRefs
        }
      });
    } catch (err) {
      console.warn('[DriftLifecycle] Sync Nautobot post-amendement ignorée:', err);
    }
  }

  const supersededEdps = (priorEdps || []).filter(
    (e: any) =>
      e.id !== newEdpId &&
      e.status !== 'retracted' &&
      (e.decisionId === finding.decisionId ||
        e.subjectId === finding.subjectId ||
        e.subjectId === targetSubjectId)
  );
  const retractedEdpIds = supersededEdps.map((e: any) => e.id);
  const retractReason = `Remplacée par l'EDP révisé ${newEdpId} suite à l'amendement de dérive ${finding.id}.`;

  for (const oldEdp of supersededEdps) {
    await db.executableDecisionPackage.update({
      where: { id: oldEdp.id },
      data: {
        status: 'retracted',
        staleReason: retractReason
      }
    });
  }

  await db.executableDecisionPackage.upsert({
    where: { id: newEdpId },
    create: {
      id: newEdpId,
      decisionId: targetSubject.decision.id,
      subjectId: targetSubjectId,
      revision: nextRevision,
      status: 'validated',
      content: JSON.stringify(newEdpContent),
      policyHash: oracleEval.ontologyFingerprint,
      ontologyRefs: JSON.stringify(coverage.composedBindings),
      productionMode: 'human-authored',
      validatorId: input.actor.userId,
      validatorRole: normalizedRole,
      validatedAt: now,
      staleReason: null
    },
    update: {
      decisionId: targetSubject.decision.id,
      subjectId: targetSubjectId,
      revision: nextRevision,
      status: 'validated',
      content: JSON.stringify(newEdpContent),
      policyHash: oracleEval.ontologyFingerprint,
      ontologyRefs: JSON.stringify(coverage.composedBindings),
      validatorId: input.actor.userId,
      validatorRole: normalizedRole,
      validatedAt: now,
      staleReason: null
    }
  });

  const updatedFindingRow = await db.driftFinding.update({
    where: { id: finding.id },
    data: {
      state: 'amended',
      revisedDecisionId: targetSubject.decision.id,
      rehydratedAt: now,
      resolvedAt: now,
      resolutionActorId: input.actor.userId,
      resolutionActorRole: normalizedRole
    }
  });

  if (finding.supersededDecisionId) {
    await emitDomainEventSafe(db, {
      projectId: input.projectId,
      entityType: 'decision',
      entityId: targetSubject.decision.id,
      type: 'DECISION_SUPERSEDED',
      actorId: input.actor.userId,
      actorRole: normalizedRole,
      productionMode: 'human-authored',
      payload: {
        supersededDecisionId: finding.supersededDecisionId,
        newDecisionId: targetSubject.decision.id,
        findingId: finding.id,
        amendedSubjectId: targetSubjectId
      }
    });
  }

  await emitDomainEventSafe(db, {
    projectId: input.projectId,
    entityType: 'edp',
    entityId: newEdpId,
    type: 'EDP_REHYDRATED_FROM_AMENDMENT',
    actorId: input.actor.userId,
    actorRole: normalizedRole,
    productionMode: 'human-authored',
    payload: {
      newEdpId,
      revision: nextRevision,
      retractedEdpIds,
      findingId: finding.id,
      amendedSubjectId: targetSubjectId,
      revisedDecisionId: targetSubject.decision.id,
      nautobotSynced: nautobotSyncSummary?.reachable ?? false
    }
  });

  await emitDomainEventSafe(db, {
    projectId: input.projectId,
    entityType: 'subject',
    entityId: targetSubjectId,
    type: 'DRIFT_AMENDED_CLOSED',
    actorId: input.actor.userId,
    actorRole: normalizedRole,
    productionMode: 'human-authored',
    payload: {
      findingId: finding.id,
      newEdpId,
      retractedEdpIds,
      revisedDecisionId: targetSubject.decision.id
    }
  });

  if (finding.subjectId && finding.subjectId !== targetSubjectId) {
    await emitDomainEventSafe(db, {
      projectId: input.projectId,
      entityType: 'subject',
      entityId: finding.subjectId,
      type: 'DRIFT_AMENDED_CLOSED',
      actorId: input.actor.userId,
      actorRole: normalizedRole,
      productionMode: 'human-authored',
      payload: {
        findingId: finding.id,
        newEdpId,
        retractedEdpIds,
        amendedSubjectId: targetSubjectId,
        revisedDecisionId: targetSubject.decision.id
      }
    });
  }

  return {
    finding: hydrateDriftFindingLifecycleRow(updatedFindingRow),
    newEdp: {
      id: newEdpId,
      decisionId: targetSubject.decision.id,
      subjectId: targetSubjectId,
      revision: nextRevision,
      status: 'validated'
    },
    retractedEdpIds,
    nautobotSyncSummary
  };
}
