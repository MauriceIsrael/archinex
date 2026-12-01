/**
 * Migration réversible des métadonnées Decision hors de `acceptedViolations` (Issue #387).
 *
 * Historiquement, `Decision.acceptedViolations` stockait des pseudo-entrées
 * `COMPLIANCE_STATUS:*`, `PORTABILITY:*` et `DECISION_MODE:*` aux côtés des
 * violations réellement acceptées. Ce module extrait ces métadonnées vers les
 * colonnes dédiées (`complianceStatus`, `complianceRationale`, `portability`,
 * `decisionMode`, `fastTrackRationale`) et permet un rollback sans perte (`down`).
 */

export type DecisionComplianceStatus = 'Compliant' | 'Partially compliant' | 'Non-compliant';
export type DecisionPortability =
	| 'project_specific'
	| 'reusable_product_capability'
	| 'reusable_architecture_doctrine';
export type DecisionMode = 'standard' | 'fast_track';

export interface AcceptedViolationItem {
	typedId: string;
	justification: string;
}

export const DECISION_METADATA_PREFIXES = [
	'COMPLIANCE_STATUS:',
	'PORTABILITY:',
	'DECISION_MODE:'
] as const;

export function isDecisionMetadataPrefix(typedId: string | null | undefined): boolean {
	if (!typedId) return false;
	return DECISION_METADATA_PREFIXES.some((prefix) => typedId.startsWith(prefix));
}

export function stripMetadataFromAcceptedViolations(
	violations: AcceptedViolationItem[] | null | undefined
): AcceptedViolationItem[] {
	return (violations || []).filter((v) => v && typeof v.typedId === 'string' && !isDecisionMetadataPrefix(v.typedId));
}

export interface ExtractedDecisionMetadata {
	realViolations: AcceptedViolationItem[];
	complianceStatus?: DecisionComplianceStatus;
	complianceRationale?: string | null;
	portability?: DecisionPortability;
	decisionMode?: DecisionMode;
	fastTrackRationale?: string | null;
	hadLegacyEntries: boolean;
}

const VALID_COMPLIANCE_STATUSES = new Set<DecisionComplianceStatus>([
	'Compliant',
	'Partially compliant',
	'Non-compliant'
]);

const VALID_PORTABILITIES = new Set<DecisionPortability>([
	'project_specific',
	'reusable_product_capability',
	'reusable_architecture_doctrine'
]);

export function extractDecisionMetadataFromViolations(
	rawAcceptedViolations: string | AcceptedViolationItem[] | null | undefined
): ExtractedDecisionMetadata {
	let parsed: AcceptedViolationItem[] = [];
	if (Array.isArray(rawAcceptedViolations)) {
		parsed = rawAcceptedViolations;
	} else if (typeof rawAcceptedViolations === 'string' && rawAcceptedViolations.trim().length > 0) {
		try {
			const candidate = JSON.parse(rawAcceptedViolations);
			if (Array.isArray(candidate)) {
				parsed = candidate.filter((v): v is AcceptedViolationItem => Boolean(v && typeof v.typedId === 'string'));
			}
		} catch {
			parsed = [];
		}
	}

	let complianceStatus: DecisionComplianceStatus | undefined;
	let complianceRationale: string | null | undefined;
	let portability: DecisionPortability | undefined;
	let decisionMode: DecisionMode | undefined;
	let fastTrackRationale: string | null | undefined;
	let hadLegacyEntries = false;
	const realViolations: AcceptedViolationItem[] = [];

	for (const entry of parsed) {
		if (entry.typedId.startsWith('COMPLIANCE_STATUS:')) {
			hadLegacyEntries = true;
			const rawStatus = entry.typedId.slice('COMPLIANCE_STATUS:'.length) as DecisionComplianceStatus;
			if (VALID_COMPLIANCE_STATUSES.has(rawStatus)) {
				complianceStatus = rawStatus;
			}
			complianceRationale = entry.justification?.trim() ? entry.justification : null;
			continue;
		}
		if (entry.typedId.startsWith('PORTABILITY:')) {
			hadLegacyEntries = true;
			const rawPort = entry.typedId.slice('PORTABILITY:'.length) as DecisionPortability;
			if (VALID_PORTABILITIES.has(rawPort)) {
				portability = rawPort;
			}
			continue;
		}
		if (entry.typedId.startsWith('DECISION_MODE:')) {
			hadLegacyEntries = true;
			const rawMode = entry.typedId.slice('DECISION_MODE:'.length);
			decisionMode = rawMode === 'fast_track' ? 'fast_track' : 'standard';
			fastTrackRationale = entry.justification?.trim() ? entry.justification : null;
			continue;
		}
		realViolations.push({
			typedId: entry.typedId,
			justification: entry.justification ?? ''
		});
	}

	return {
		realViolations,
		complianceStatus,
		complianceRationale,
		portability,
		decisionMode,
		fastTrackRationale,
		hadLegacyEntries
	};
}

export interface SqliteLikeStatement {
	all(...params: unknown[]): any[];
	run(...params: unknown[]): { changes: number };
}

export interface SqliteLikeDatabase {
	prepare(sql: string): SqliteLikeStatement;
	exec(sql: string): unknown;
}

export interface DecisionMetadataMigrationSummary {
	direction: 'up' | 'down';
	dryRun: boolean;
	totalRows: number;
	migratedRows: number;
	unchangedRows: number;
	columnsAdded: string[];
}

const REQUIRED_COLUMNS: Array<{ name: string; ddl: string }> = [
	{ name: 'complianceStatus', ddl: `ALTER TABLE "decisions" ADD COLUMN "complianceStatus" TEXT NOT NULL DEFAULT 'Compliant'` },
	{ name: 'complianceRationale', ddl: `ALTER TABLE "decisions" ADD COLUMN "complianceRationale" TEXT` },
	{ name: 'portability', ddl: `ALTER TABLE "decisions" ADD COLUMN "portability" TEXT NOT NULL DEFAULT 'project_specific'` },
	{ name: 'decisionMode', ddl: `ALTER TABLE "decisions" ADD COLUMN "decisionMode" TEXT NOT NULL DEFAULT 'standard'` },
	{ name: 'fastTrackRationale', ddl: `ALTER TABLE "decisions" ADD COLUMN "fastTrackRationale" TEXT` }
];

export function ensureDecisionMetadataColumns(db: SqliteLikeDatabase, dryRun = false): string[] {
	const existingCols = new Set(
		(db.prepare(`PRAGMA table_info("decisions")`).all() as Array<{ name: string }>).map((c) => c.name)
	);
	const added: string[] = [];
	for (const col of REQUIRED_COLUMNS) {
		if (!existingCols.has(col.name)) {
			if (!dryRun) {
				db.exec(col.ddl);
			}
			added.push(col.name);
		}
	}
	return added;
}

interface RawSqliteDecisionRow {
	id: string;
	acceptedViolations: string;
	complianceStatus?: string | null;
	complianceRationale?: string | null;
	portability?: string | null;
	decisionMode?: string | null;
	fastTrackRationale?: string | null;
}

/**
 * Migration ascendante (idempotente) :
 * - garantit la présence des colonnes dédiées sur `decisions` ;
 * - extrait `COMPLIANCE_STATUS:*`, `PORTABILITY:*` et `DECISION_MODE:*` hors de `acceptedViolations` ;
 * - persiste uniquement les violations réellement acceptées dans `acceptedViolations`.
 */
export function migrateDecisionMetadataUp(
	db: SqliteLikeDatabase,
	options: { dryRun?: boolean } = {}
): DecisionMetadataMigrationSummary {
	const dryRun = Boolean(options.dryRun);
	const columnsAdded = ensureDecisionMetadataColumns(db, dryRun);

	const hasColumnsAfterCheck = dryRun ? columnsAdded.length === 0 : true;
	const selectSql = hasColumnsAfterCheck
		? `SELECT id, acceptedViolations, complianceStatus, complianceRationale, portability, decisionMode, fastTrackRationale FROM "decisions"`
		: `SELECT id, acceptedViolations FROM "decisions"`;
	const rows = db.prepare(selectSql).all() as RawSqliteDecisionRow[];

	const updateStmt = dryRun
		? null
		: db.prepare(
				`UPDATE "decisions"
				 SET acceptedViolations = ?,
				     complianceStatus = ?,
				     complianceRationale = ?,
				     portability = ?,
				     decisionMode = ?,
				     fastTrackRationale = ?
				 WHERE id = ?`
			);

	let migratedRows = 0;
	let unchangedRows = 0;

	const runUpdates = () => {
		for (const row of rows) {
			const extracted = extractDecisionMetadataFromViolations(row.acceptedViolations);
			const nextViolationsJson = JSON.stringify(extracted.realViolations);

			const nextComplianceStatus: DecisionComplianceStatus =
				extracted.complianceStatus ??
				(row.complianceStatus && VALID_COMPLIANCE_STATUSES.has(row.complianceStatus as DecisionComplianceStatus)
					? (row.complianceStatus as DecisionComplianceStatus)
					: extracted.realViolations.length > 0
						? 'Partially compliant'
						: 'Compliant');

			const nextComplianceRationale =
				extracted.complianceRationale !== undefined
					? extracted.complianceRationale
					: row.complianceRationale ?? null;

			const nextPortability: DecisionPortability =
				extracted.portability ??
				(row.portability && VALID_PORTABILITIES.has(row.portability as DecisionPortability)
					? (row.portability as DecisionPortability)
					: 'project_specific');

			const nextDecisionMode: DecisionMode =
				extracted.decisionMode ??
				(row.decisionMode === 'fast_track' ? 'fast_track' : 'standard');

			const nextFastTrackRationale =
				extracted.fastTrackRationale !== undefined
					? extracted.fastTrackRationale
					: row.fastTrackRationale ?? null;

			const changed =
				extracted.hadLegacyEntries ||
				nextViolationsJson !== (row.acceptedViolations || '[]') ||
				nextComplianceStatus !== (row.complianceStatus ?? 'Compliant') ||
				nextComplianceRationale !== (row.complianceRationale ?? null) ||
				nextPortability !== (row.portability ?? 'project_specific') ||
				nextDecisionMode !== (row.decisionMode ?? 'standard') ||
				nextFastTrackRationale !== (row.fastTrackRationale ?? null);

			if (!changed) {
				unchangedRows++;
				continue;
			}

			if (!dryRun && updateStmt) {
				updateStmt.run(
					nextViolationsJson,
					nextComplianceStatus,
					nextComplianceRationale,
					nextPortability,
					nextDecisionMode,
					nextFastTrackRationale,
					row.id
				);
			}
			migratedRows++;
		}
	};

	if (!dryRun) {
		db.exec('BEGIN IMMEDIATE');
		try {
			runUpdates();
			db.exec('COMMIT');
		} catch (err) {
			db.exec('ROLLBACK');
			throw err;
		}
	} else {
		runUpdates();
	}

	return {
		direction: 'up',
		dryRun,
		totalRows: rows.length,
		migratedRows,
		unchangedRows,
		columnsAdded
	};
}

/**
 * Migration descendante (réversible) :
 * Réinjecte sans doublon les pseudo-entrées legacy `COMPLIANCE_STATUS:*`, `PORTABILITY:*`
 * et `DECISION_MODE:fast_track` dans `acceptedViolations` à partir des colonnes dédiées,
 * permettant un retour arrière sûr vers un binaire antérieur à #387.
 */
export function migrateDecisionMetadataDown(
	db: SqliteLikeDatabase,
	options: { dryRun?: boolean } = {}
): DecisionMetadataMigrationSummary {
	const dryRun = Boolean(options.dryRun);
	const existingCols = new Set(
		(db.prepare(`PRAGMA table_info("decisions")`).all() as Array<{ name: string }>).map((c) => c.name)
	);
	if (!existingCols.has('complianceStatus') || !existingCols.has('portability')) {
		return {
			direction: 'down',
			dryRun,
			totalRows: 0,
			migratedRows: 0,
			unchangedRows: 0,
			columnsAdded: []
		};
	}

	const rows = db
		.prepare(
			`SELECT id, acceptedViolations, complianceStatus, complianceRationale, portability, decisionMode, fastTrackRationale FROM "decisions"`
		)
		.all() as RawSqliteDecisionRow[];

	const updateStmt = dryRun
		? null
		: db.prepare(`UPDATE "decisions" SET acceptedViolations = ? WHERE id = ?`);

	let migratedRows = 0;
	let unchangedRows = 0;

	const runRollback = () => {
		for (const row of rows) {
			const extracted = extractDecisionMetadataFromViolations(row.acceptedViolations);
			const restored: AcceptedViolationItem[] = [...extracted.realViolations];

			const status = (row.complianceStatus || extracted.complianceStatus || 'Compliant') as DecisionComplianceStatus;
			const rationale = row.complianceRationale ?? extracted.complianceRationale ?? '';
			restored.push({
				typedId: `COMPLIANCE_STATUS:${status}`,
				justification: rationale
			});

			const portability = (row.portability || extracted.portability || 'project_specific') as DecisionPortability;
			restored.push({
				typedId: `PORTABILITY:${portability}`,
				justification: ''
			});

			const mode = (row.decisionMode || extracted.decisionMode || 'standard') as DecisionMode;
			if (mode === 'fast_track') {
				restored.push({
					typedId: 'DECISION_MODE:fast_track',
					justification: row.fastTrackRationale ?? extracted.fastTrackRationale ?? ''
				});
			}

			const nextJson = JSON.stringify(restored);
			if (nextJson === row.acceptedViolations) {
				unchangedRows++;
				continue;
			}
			if (!dryRun && updateStmt) {
				updateStmt.run(nextJson, row.id);
			}
			migratedRows++;
		}
	};

	if (!dryRun) {
		db.exec('BEGIN IMMEDIATE');
		try {
			runRollback();
			db.exec('COMMIT');
		} catch (err) {
			db.exec('ROLLBACK');
			throw err;
		}
	} else {
		runRollback();
	}

	return {
		direction: 'down',
		dryRun,
		totalRows: rows.length,
		migratedRows,
		unchangedRows,
		columnsAdded: []
	};
}
