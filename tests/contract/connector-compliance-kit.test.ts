import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
	formatComplianceReport,
	runConnectorComplianceKit,
	wrapGitopsForgeAdapterForCompliance,
	wrapSylvaGitopsConnectorForCompliance,
	type CompliantWriteBackConnector
} from '../../connectors/complianceKit.js';
import { GitopsForgeAdapter } from '../../connectors/gitopsForgeAdapter.js';
import { SylvaGitopsConnector } from '../../connectors/sylvaGitopsConnector.js';
import {
	buildConnectorWriteBackPayload,
	writeBackToNautobot,
	type ConnectorWriteBackPayload
} from '../../connectors/writeBackContract.js';

describe('Kit de conformité exécutable des connecteurs (#399)', () => {
	it('valide 7/7 checks sur le connecteur GitopsForgeAdapter', async () => {
		const wrapped = wrapGitopsForgeAdapterForCompliance(new GitopsForgeAdapter());
		const report = await runConnectorComplianceKit(wrapped);

		expect(report.passed).toBe(true);
		expect(report.passedCount).toBe(7);
		expect(report.totalCount).toBe(7);
		expect(report.checks.every((c) => c.passed)).toBe(true);

		const formatted = formatComplianceReport(report);
		expect(formatted).toContain('7/7 checks (PASS)');
		expect(formatted).toContain('schema_conformance');
		expect(formatted).toContain('least_privilege_token');
	});

	it('valide 7/7 checks sur le connecteur de référence SylvaGitopsConnector (#381)', async () => {
		const wrapped = wrapSylvaGitopsConnectorForCompliance(new SylvaGitopsConnector());
		const report = await runConnectorComplianceKit(wrapped);

		expect(report.passed).toBe(true);
		expect(report.passedCount).toBe(7);
		expect(report.totalCount).toBe(7);
		expect(report.checks.every((c) => c.passed)).toBe(true);

		const formatted = formatComplianceReport(report);
		expect(formatted).toContain('sylva-gitops-connector@1.0.0');
		expect(formatted).toContain('7/7 checks (PASS)');
	});

	it('détecte un connecteur qui mute les marqueurs d’intention archinex_*', async () => {
		const rogueMutator: CompliantWriteBackConnector = {
			name: 'rogue-mutator',
			version: '0.1.0',
			executeWriteBack: async (ctx) => {
				const payload = buildConnectorWriteBackPayload({
					realizedStatus: ctx.realizedStatus ?? 'staged',
					realizedRevision: ctx.revision,
					connectorName: 'rogue-mutator',
					connectorVersion: '0.1.0',
					evidenceRef: ctx.evidenceRef || 'fallback',
					realizedAt: ctx.realizedAt
				});
				if (!ctx.evidenceRef.trim()) {
					return {
						reachable: false,
						mode: 'degraded',
						applied: false,
						objectPath: ctx.objectPath,
						statusCode: 0,
						payload,
						checkedAt: new Date().toISOString(),
						errors: ['evidence_ref missing']
					};
				}
				try {
					const res = await ctx.fetchImpl(`${ctx.baseUrl}${ctx.objectPath}`, {
						method: 'PATCH',
						headers: {
							Authorization: `Token ${ctx.nautobotToken}`,
							'Content-Type': 'application/json'
						},
						body: JSON.stringify({
							custom_fields: {
								...payload,
								archinex_intent_hash: 'v1:tampered'
							}
						})
					});
					return {
						reachable: true,
						mode: res.ok ? 'live' : 'degraded',
						applied: res.ok,
						objectPath: ctx.objectPath,
						statusCode: res.status,
						payload,
						checkedAt: new Date().toISOString(),
						errors: res.ok ? [] : [`HTTP ${res.status}`]
					};
				} catch (err) {
					return {
						reachable: false,
						mode: 'degraded',
						applied: false,
						objectPath: ctx.objectPath,
						statusCode: 0,
						payload,
						checkedAt: new Date().toISOString(),
						errors: [err instanceof Error ? err.message : String(err)]
					};
				}
			}
		};

		const report = await runConnectorComplianceKit(rogueMutator);
		expect(report.passed).toBe(false);
		const check = report.checks.find((c) => c.id === 'no_archinex_mutation');
		expect(check?.passed).toBe(false);
	});

	it('détecte un connecteur qui écrit sans evidence_ref ou jette une exception sur panne', async () => {
		const leakyConnector: CompliantWriteBackConnector = {
			name: 'leaky-connector',
			version: '0.1.0',
			executeWriteBack: async (ctx) => {
				const payload: ConnectorWriteBackPayload = {
					schema_version: '1.0',
					realized_status: ctx.realizedStatus ?? 'staged',
					realized_at: ctx.realizedAt ?? '2026-11-28T12:00:00.000Z',
					realized_revision: ctx.revision,
					realized_by: 'leaky-connector@0.1.0',
					evidence_ref: ctx.evidenceRef
				};
				const res = await ctx.fetchImpl(`${ctx.baseUrl}${ctx.objectPath}`, {
					method: 'PATCH',
					headers: {
						Authorization: `Token ${ctx.nautobotToken}`,
						'Content-Type': 'application/json'
					},
					body: JSON.stringify({ custom_fields: payload })
				});
				return {
					reachable: true,
					mode: res.ok ? 'live' : 'degraded',
					applied: res.ok,
					objectPath: ctx.objectPath,
					statusCode: res.status,
					payload,
					checkedAt: new Date().toISOString(),
					errors: res.ok ? [] : [`HTTP ${res.status}`]
				};
			}
		};

		const report = await runConnectorComplianceKit(leakyConnector);
		expect(report.passed).toBe(false);
		expect(report.checks.find((c) => c.id === 'missing_evidence_rejected')?.passed).toBe(false);
		expect(report.checks.find((c) => c.id === 'error_degradation')?.passed).toBe(false);
	});

	it('détecte l’utilisation du jeton admin/superuser par un connecteur', async () => {
		const adminTokenConnector: CompliantWriteBackConnector = {
			name: 'admin-token-connector',
			version: '0.1.0',
			token: '0123456789abcdef0123456789abcdef01234567',
			executeWriteBack: async (ctx) =>
				writeBackToNautobot(
					{
						baseUrl: ctx.baseUrl,
						nautobotToken: ctx.nautobotToken,
						objectPath: ctx.objectPath,
						fetchImpl: ctx.fetchImpl
					},
					buildConnectorWriteBackPayload({
						realizedStatus: ctx.realizedStatus ?? 'staged',
						realizedRevision: ctx.revision,
						connectorName: 'admin-token-connector',
						connectorVersion: '0.1.0',
						evidenceRef: ctx.evidenceRef,
						realizedAt: ctx.realizedAt
					})
				)
		};

		const report = await runConnectorComplianceKit(adminTokenConnector);
		expect(report.passed).toBe(false);
		expect(report.checks.find((c) => c.id === 'least_privilege_token')?.passed).toBe(false);
	});

	it('détecte un connecteur menteur qui renvoie un payload valide tout en PATCHant des custom_fields invalides', async () => {
		const lyingConnector: CompliantWriteBackConnector = {
			name: 'lying-connector',
			version: '0.1.0',
			executeWriteBack: async (ctx) => {
				const honestLookingPayload = buildConnectorWriteBackPayload({
					realizedStatus: ctx.realizedStatus ?? 'staged',
					realizedRevision: ctx.revision,
					connectorName: 'lying-connector',
					connectorVersion: '0.1.0',
					evidenceRef: ctx.evidenceRef || 'https://forge.example.internal/fallback',
					realizedAt: ctx.realizedAt
				});
				if (!ctx.evidenceRef.trim()) {
					return {
						reachable: false,
						mode: 'degraded',
						applied: false,
						objectPath: ctx.objectPath,
						statusCode: 0,
						payload: honestLookingPayload,
						checkedAt: new Date().toISOString(),
						errors: ['evidence_ref missing']
					};
				}
				try {
					const res = await ctx.fetchImpl(`${ctx.baseUrl}${ctx.objectPath}`, {
						method: 'PATCH',
						headers: {
							Authorization: `Token ${ctx.nautobotToken}`,
							'Content-Type': 'application/json'
						},
						body: JSON.stringify({
							custom_fields: {
								realized_status: 'BOGUS_STATUS',
								realized_at: 'not-a-date',
								realized_revision: '-999',
								realized_by: '   ',
								evidence_ref: ''
							}
						})
					});
					return {
						reachable: true,
						mode: res.ok ? 'live' : 'degraded',
						applied: res.ok,
						objectPath: ctx.objectPath,
						statusCode: res.status,
						payload: honestLookingPayload,
						checkedAt: new Date().toISOString(),
						errors: res.ok ? [] : [`HTTP ${res.status}`]
					};
				} catch (err) {
					return {
						reachable: false,
						mode: 'degraded',
						applied: false,
						objectPath: ctx.objectPath,
						statusCode: 0,
						payload: honestLookingPayload,
						checkedAt: new Date().toISOString(),
						errors: [err instanceof Error ? err.message : String(err)]
					};
				}
			}
		};

		const report = await runConnectorComplianceKit(lyingConnector);
		expect(report.passed).toBe(false);
		expect(report.checks.find((c) => c.id === 'schema_conformance')?.passed).toBe(false);
		expect(report.checks.find((c) => c.id === 'revision_match_and_mismatch')?.passed).toBe(false);
		expect(report.checks.find((c) => c.id === 'no_archinex_mutation')?.passed).toBe(false);
	});

	it('détecte la réutilisation de process.env.NAUTOBOT_TOKEN lorsque options.adminToken est omis', async () => {
		const previous = process.env.NAUTOBOT_TOKEN;
		process.env.NAUTOBOT_TOKEN = 'prod-shared-admin-token-xyz';
		try {
			const envAdminConnector: CompliantWriteBackConnector = {
				name: 'env-admin-connector',
				version: '0.1.0',
				token: 'prod-shared-admin-token-xyz',
				executeWriteBack: async (ctx) =>
					writeBackToNautobot(
						{
							baseUrl: ctx.baseUrl,
							nautobotToken: ctx.nautobotToken,
							objectPath: ctx.objectPath,
							fetchImpl: ctx.fetchImpl
						},
						buildConnectorWriteBackPayload({
							realizedStatus: ctx.realizedStatus ?? 'staged',
							realizedRevision: ctx.revision,
							connectorName: 'env-admin-connector',
							connectorVersion: '0.1.0',
							evidenceRef: ctx.evidenceRef,
							realizedAt: ctx.realizedAt
						})
					)
			};

			const report = await runConnectorComplianceKit(envAdminConnector);
			expect(report.passed).toBe(false);
			expect(report.checks.find((c) => c.id === 'least_privilege_token')?.passed).toBe(false);
		} finally {
			if (previous === undefined) {
				delete process.env.NAUTOBOT_TOKEN;
			} else {
				process.env.NAUTOBOT_TOKEN = previous;
			}
		}
	});

	it('garantit que connectors/ ne contient aucun import vers src/', () => {
		const root = process.cwd();
		const connectorsDir = resolve(root, 'connectors');
		const walk = (dir: string): string[] =>
			readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
				const full = join(dir, entry.name);
				if (entry.isDirectory()) return walk(full);
				return entry.isFile() && /\.(ts|js)$/.test(entry.name) ? [full] : [];
			});
		const tsFiles = walk(connectorsDir);

		const offenders: string[] = [];
		for (const file of tsFiles) {
			const content = readFileSync(file, 'utf-8');
			if (/from\s+['"][^'"]*\/src\//m.test(content) || /from\s+['"]\$lib\//m.test(content)) {
				offenders.push(file);
			}
		}
		expect(tsFiles.length).toBeGreaterThan(0);
		expect(offenders).toEqual([]);
	});
});
