/**
 * Script CLI de migration réversible des métadonnées Decision (Issue #387).
 *
 * Usage :
 *   npx tsx scripts/migrate-decision-metadata.ts [--up | --down] [--dry-run] [--db ./dev.db]
 */
import Database from 'better-sqlite3';
import path from 'node:path';
import {
	migrateDecisionMetadataUp,
	migrateDecisionMetadataDown
} from '../src/lib/server/projects/decisionMetadataMigration';

function resolveDbPath(args: string[]): string {
	const dbIdx = args.indexOf('--db');
	if (dbIdx >= 0 && args[dbIdx + 1]) {
		return path.resolve(args[dbIdx + 1]);
	}
	const envUrl = process.env.DATABASE_URL || 'file:./dev.db';
	const cleaned = envUrl.replace(/^file:/, '');
	return path.resolve(cleaned);
}

function main() {
	const args = process.argv.slice(2);
	const direction = args.includes('--down') ? 'down' : 'up';
	const dryRun = args.includes('--dry-run');
	const dbPath = resolveDbPath(args);

	const db = new Database(dbPath);
	try {
		const summary =
			direction === 'down'
				? migrateDecisionMetadataDown(db, { dryRun })
				: migrateDecisionMetadataUp(db, { dryRun });

		console.log(
			`[migrate-decision-metadata] direction=${summary.direction} dryRun=${summary.dryRun} db=${dbPath} total=${summary.totalRows} migrated=${summary.migratedRows} unchanged=${summary.unchangedRows} columnsAdded=${summary.columnsAdded.join(',') || 'none'}`
		);
	} finally {
		db.close();
	}
}

main();
