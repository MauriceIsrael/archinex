import { runMigration, type MigrationOptions, type MigrationStats } from './migrate-json-engagements';

export { runMigration, type MigrationOptions, type MigrationStats };

if (process.argv[1] && process.argv[1].endsWith('migrate-engagement-ssot.ts')) {
	const args = process.argv.slice(2);
	const dryRun = args.includes('--dry-run');
	const verify = args.includes('--verify');
	const backupIndex = args.indexOf('--backup');
	const backupFile = backupIndex !== -1 ? args[backupIndex + 1] : undefined;

	runMigration({ dryRun, backupFile, verify })
		.then((stats) => {
			if (stats.verificationErrors.length > 0) {
				console.error(`[Migration SSOT] Échecs de vérification :`, stats.verificationErrors);
				process.exit(1);
			}
			process.exit(0);
		})
		.catch((err) => {
			console.error(`[Migration SSOT] Erreur fatale :`, err);
			process.exit(1);
		});
}
