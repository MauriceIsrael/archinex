import {
  formatComplianceReport,
  runConnectorComplianceKit,
  wrapGitopsForgeAdapterForCompliance,
  wrapSylvaGitopsConnectorForCompliance,
  type CompliantWriteBackConnector,
  type ConnectorComplianceReport
} from '../connectors/complianceKit.js';
import { GitopsForgeAdapter } from '../connectors/gitopsForgeAdapter.js';
import { SylvaGitopsConnector } from '../connectors/sylvaGitopsConnector.js';

function readArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return undefined;
  return process.argv[idx + 1];
}

function selectConnectors(connectorArg: string): CompliantWriteBackConnector[] {
  switch (connectorArg) {
    case 'all':
      return [
        wrapGitopsForgeAdapterForCompliance(new GitopsForgeAdapter()),
        wrapSylvaGitopsConnectorForCompliance(new SylvaGitopsConnector())
      ];
    case 'gitops-forge':
    case 'gitops-forge-connector':
      return [wrapGitopsForgeAdapterForCompliance(new GitopsForgeAdapter())];
    case 'sylva-gitops':
    case 'sylva-gitops-connector':
      return [wrapSylvaGitopsConnectorForCompliance(new SylvaGitopsConnector())];
    default:
      console.error(
        `Connecteur inconnu "${connectorArg}". Connecteurs disponibles : all, gitops-forge, sylva-gitops.`
      );
      process.exit(1);
  }
}

async function main(): Promise<void> {
  const connectorArg = (readArg('--connector') || 'all').trim().toLowerCase();
  const jsonMode = process.argv.includes('--json');
  const nautobotUrl = readArg('--nautobot-url');
  const liveToken = readArg('--token');

  const connectors = selectConnectors(connectorArg);
  const reports: ConnectorComplianceReport[] = [];

  for (const connector of connectors) {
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
    reports.push(report);
  }

  const allPassed = reports.every((r) => r.passed);

  if (jsonMode) {
    if (reports.length === 1) {
      console.log(JSON.stringify(reports[0], null, 2));
    } else {
      console.log(JSON.stringify({ passed: allPassed, reports }, null, 2));
    }
  } else {
    console.log(reports.map((r) => formatComplianceReport(r)).join('\n\n'));
  }

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  console.error('Erreur fatale du kit de conformité :', err);
  process.exit(1);
});
