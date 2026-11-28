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
  normalizeDriftActorRole,
  shouldMarkEdpStale,
  validateDriftResolution
} from '../../domain/edp/driftLifecycle.js';
import {
  buildProjectCompletenessLedger,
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
  now: Date
): { parsedExpiresAt?: Date } {
  const actorCheck = assertHumanDriftActor({
    actorId: actor.userId,
    actorRole: actor.role,
    productionMode: actor.productionMode ?? 'human-authored'
  });
  if (!actorCheck.valid) {
    if (actor.productionMode !== 'llm-derived' && actor.role && !isAuthorizedDriftActorRole(actor.role)) {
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
  assertValidResolution('remediated', hydratedBefore.state, input.actor, input.reason, null, now);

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
    now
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
  assertValidResolution('amended', hydratedBefore.state, input.actor, input.reason, null, now);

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
              `subj-${s.slotId.replace(/[^a-zA-Z0-9_-]/g, '-')}` === hydratedBefore.subjectId) ||
            (clauseSet.size > 0 && s.coveredRequirementRefs.some((r) => clauseSet.has(r)))
        );

    if (matchedSlot) {
      const candidateSlotSubjectId = `subj-${matchedSlot.slotId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
      const existingOnSlotSubject = await db.subject.findUnique({
        where: { id: candidateSlotSubjectId },
        include: { decision: true }
      });

      // Si le sujet issu de cet emplacement ne porte pas déjà une décision supplantée,
      // on délègue directement à `promoteSlotToDeliberationSubject`.
      if (!existingOnSlotSubject?.decision && candidateSlotSubjectId !== hydratedBefore.subjectId) {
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
    if (input.actor.productionMode !== 'llm-derived' && input.actor.role && !isAuthorizedDriftActorRole(input.actor.role)) {
      throw new UnauthorizedRoleError(actorCheck.reason || 'Rôle non habilité.');
    }
    throw new InvariantViolationError(actorCheck.reason || 'Acteur humain requis.');
  }

  const existing = await db.driftFinding.findUnique({ where: { id: input.findingId } });
  if (!existing || existing.projectId !== input.projectId) {
    throw new DriftNotFoundError(`DriftFinding introuvable : ${input.findingId}`);
  }

  const finding = hydrateDriftFindingLifecycleRow(existing);
  const targetSubjectId = input.amendedSubjectId || finding.amendedSubjectId;
  if (!targetSubjectId) {
    throw new InvariantViolationError(
      `Aucun sujet d'amendement associé à l'écart ${finding.id}. Lancez d'abord l'action Amender.`
    );
  }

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
      productionMode:
        targetSubject.decision.arbiterId?.startsWith('agent:') ||
        targetSubject.decision.arbiterId?.startsWith('llm')
          ? 'llm-derived'
          : 'human-authored'
    },
    subjectDeliberationStatus: targetSubject.deliberationStatus,
    linkedEdpStatus: null,
    hasHumanAssertion: Boolean(assertionEvent && assertionEvent.productionMode !== 'llm-derived')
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
      autoBindFromText: true
    },
    catalog
  );
  const hydratedInventory = composeMultiAxisHydration(
    targetSubjectId,
    coverage.composedBindings,
    catalog,
    {}
  );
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
      ontology_bindings: coverage.composedBindings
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
