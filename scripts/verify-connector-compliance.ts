import {
  formatComplianceReport,
  runConnectorComplianceKit,
  wrapGitopsForgeAdapterForCompliance
} from '../connectors/complianceKit.js';
import { GitopsForgeAdapter } from '../connectors/gitopsForgeAdapter.js';

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

async function main(): Promise<void> {
  const connectorArg = (readArg('--connector') || 'gitops-forge').trim().toLowerCase();
  const jsonMode = process.argv.includes('--json');
  const nautobotUrl = readArg('--nautobot-url');
  const liveToken = readArg('--token');

  if (connectorArg !== 'gitops-forge' && connectorArg !== 'gitops-forge-connector') {
    console.error(
      `Connecteur inconnu "${connectorArg}". Connecteurs disponibles : gitops-forge.`
    );
    process.exit(1);
  }

  const connector = wrapGitopsForgeAdapterForCompliance(new GitopsForgeAdapter());
  const report = await runConnectorComplianceKit(connector, {
    ...(nautobotUrl && liveToken
      ? {
          liveProbe: {
            baseUrl: nautobotUrl,
            token: liveToken
          }
        }
      : {})
  });

  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatComplianceReport(report));
  }

  process.exit(report.passed ? 0 : 1);
}

main().catch((err) => {
  console.error('Erreur fatale du kit de conformité :', err);
  process.exit(1);
});
