import { describe, expect, it } from 'vitest';
import {
	COMPLETE_COMPONENT_CATALOG,
	DEFAULT_ENVIRONMENT_OVERLAYS,
	DEFAULT_VALUE_CATALOGS,
	deriveCarriedByIndex,
	deriveEnvironmentTenants,
	deriveHardwareParticipationEnvironments,
	evaluateHeadroomGate,
	lintBaseComponentNoHardcodedEnv,
	validateCableBackupDiversity,
	validateDedaleV073Integrity,
	validateEnvironmentCompositionPair,
	validateFirewallAcceptedOrigins,
	validateHardwareAssets,
	validateStretchedClusterQuorum,
	validateSynthesisDisengagement,
	validateVrfDnsBijectionAndTransit,
	type CableLinkSpec,
	type ClusterTopologySpec,
	type EnvironmentComposition,
	type HardwareAssetSpec,
	type LogicalComponent,
	type SynthesisRuleSpec
} from '../../src/lib/domain/edp/componentCatalog.js';
import {
	TOGAF_REFERENCE_BUILDING_BLOCKS,
	matchReferenceBuildingBlock
} from '../../src/lib/domain/edp/togafTaxonomy.js';

describe('Dédale / IMP v0.73 Model Parity (Epic #529)', () => {
	it('expose les 6 networkDomains et les locations avec label dans DEFAULT_VALUE_CATALOGS', () => {
		expect(DEFAULT_VALUE_CATALOGS.networkDomains?.map((d) => d.name)).toEqual([
			'user',
			'application',
			'infrastructure',
			'devsecops',
			'supervision',
			'admin'
		]);
		expect(DEFAULT_VALUE_CATALOGS.locations?.length).toBeGreaterThanOrEqual(3);
		expect(DEFAULT_VALUE_CATALOGS.locations?.[0]?.label).toBe('Paris Nord');
	});

	it('valide l’atomicité EnvironmentComposition <-> Bindings et rejette les clés de composition dans les bindings', () => {
		const composition: EnvironmentComposition = {
			apiVersion: 'imp.example.io/v1',
			kind: 'EnvironmentComposition',
			metadata: { name: 'prod-composition', environment: 'prod', version: '1.0.0', manifestVersion: 1 },
			spec: {
				components: [
					{ component: 'pki-service', componentTenant: 'componentTenant-pki', instances: { api: 3 }, status: 'active' },
					{ component: 'iam-service', componentTenant: 'componentTenant-iam', status: 'active' }
				]
			}
		};

		expect(validateEnvironmentCompositionPair(composition, ['pki-service', 'iam-service'])).toEqual([]);

		const issues = validateEnvironmentCompositionPair(
			composition,
			['pki-service', 'orphan-service'],
			{ 'pki-service': { instances: 2 } }
		);
		expect(issues.map((i) => i.code)).toEqual([
			'composition-binding-mismatch',
			'composition-binding-mismatch',
			'composition-binding-mismatch'
		]);
	});

	it('valide les règles de synthèse HESTIA et les variances déclarées', () => {
		const rules: SynthesisRuleSpec[] = [
			{
				apiVersion: 'imp.example.io/v1',
				kind: 'SynthesisRule',
				metadata: { name: 'siem-forwarding', version: 1 },
				spec: {
					match: { kind: 'vm-or-container' },
					emit: {},
					guards: { ownership: 'platform', override: 'forbidden' }
				}
			},
			{
				apiVersion: 'imp.example.io/v1',
				kind: 'SynthesisRule',
				metadata: { name: 'ntp-flow', version: 3 },
				spec: {
					match: { kind: 'vm-or-container' },
					emit: {},
					guards: { ownership: 'platform', override: 'declared-variance-only' }
				}
			}
		];

		expect(
			validateSynthesisDisengagement(
				'hsm-appliance',
				{
					rules: {
						'ntp-flow': {
							disabled: true,
							reason: 'Air-gapped HSM with internal oscillator',
							variance: { approver: 'ref(domain.security)', expires: '2099-12-31' }
						}
					}
				},
				rules
			)
		).toEqual([]);

		const violations = validateSynthesisDisengagement(
			'orders-api',
			{
				rules: {
					'siem-forwarding': {
						disabled: true,
						reason: 'test',
						variance: { approver: 'sec', expires: '2099-12-31' }
					},
					'ntp-flow': {
						disabled: true,
						reason: '',
						variance: { approver: '', expires: '' }
					}
				}
			},
			rules
		);
		expect(violations).toHaveLength(2);
		expect(violations.every((v) => v.code === 'invalid-synthesis-variance')).toBe(true);
	});

	it('valide HardwareAsset claims exclusifs, rôles compute, alimentation A/B et dérive participation.environments', () => {
		const validAsset: HardwareAssetSpec = {
			name: 'srv-dc1-r01-u10',
			type: 'compute-server',
			site: 'dc1',
			rackRef: 'ref(locations[dc1].racks[r01])',
			positionU: 10,
			heightU: 2,
			manufacturer: 'Dell',
			model: 'PowerEdge R760',
			availabilityZoneRef: 'az-dc1-data-01',
			power: {
				feeds: [
					{ psuIndex: 1, feedRef: 'r01-feed-A' },
					{ psuIndex: 2, feedRef: 'r01-feed-B' }
				]
			},
			claims: [{ environment: 'prod', claimer: 'wc-core', mode: 'exclusive', computeRole: 'workload' }]
		};

		expect(validateHardwareAssets([validAsset])).toEqual([]);
		expect(deriveHardwareParticipationEnvironments(validAsset)).toEqual(['prod']);

		const invalidAsset: HardwareAssetSpec = {
			...validAsset,
			name: 'sw-dc1-r01-u42',
			type: 'switch',
			power: {
				feeds: [
					{ psuIndex: 1, feedRef: 'r01-feed-A' },
					{ psuIndex: 2, feedRef: 'r01-feed-A' }
				]
			},
			claims: [
				{ environment: 'prod', claimer: 'c1', mode: 'exclusive', computeRole: 'master' },
				{ environment: 'lab', claimer: 'c2', mode: 'exclusive' }
			]
		};
		const issues = validateHardwareAssets([invalidAsset]);
		expect(issues.map((i) => i.code)).toContain('invalid-hardware-claim');
		expect(issues.map((i) => i.code)).toContain('power-feed-single-domain');
	});

	it('valide la diversité SRLG/corridor de backupOf et calcule l’index inverse carriedBy', () => {
		const links: CableLinkSpec[] = [
			{
				name: 'fiber-dc1-dc2-north',
				kind: 'intersite-fiber',
				endpointA: 'wdm-dc1:p1',
				endpointB: 'wdm-dc2:p1',
				speedGbps: 100,
				srlgRefs: ['srlg-corridor-north'],
				clients: ['vrf-core', 'lag-intersite-1']
			},
			{
				name: 'fiber-dc1-dc2-south',
				kind: 'intersite-fiber',
				endpointA: 'wdm-dc1:p2',
				endpointB: 'wdm-dc2:p2',
				speedGbps: 100,
				srlgRefs: ['srlg-corridor-south'],
				backupOf: 'fiber-dc1-dc2-north',
				clients: ['vrf-core']
			}
		];

		expect(validateCableBackupDiversity(links)).toEqual([]);
		expect(deriveCarriedByIndex(links)).toEqual([
			{ carrier: 'fiber-dc1-dc2-north', carriedEntities: ['lag-intersite-1', 'vrf-core'] },
			{ carrier: 'fiber-dc1-dc2-south', carriedEntities: ['vrf-core'] }
		]);

		const badBackup: CableLinkSpec = {
			...links[1],
			name: 'fiber-dc1-dc2-bad',
			srlgRefs: ['srlg-corridor-north']
		};
		const issues = validateCableBackupDiversity([links[0], badBackup]);
		expect(issues).toHaveLength(1);
		expect(issues[0].code).toBe('invalid-cable-backup');
	});

	it('valide la bijection VRF <-> domaine DNS et interdit les subnets dans une transit VRF', () => {
		const issues = validateVrfDnsBijectionAndTransit(
			[
				{ name: 'vrf-app', dnsDomain: 'app.example.io', type: 'standard' },
				{ name: 'vrf-dup', dnsDomain: 'app.example.io', type: 'standard' },
				{ name: 'vrf-transit', dnsDomain: 'transit.example.io', type: 'transit' }
			],
			[{ name: 'sn-workload', vrf: 'vrf-transit' }]
		);
		expect(issues.map((i) => i.code)).toEqual([
			'vrf-dns-bijection-violation',
			'transit-vrf-not-empty'
		]);
	});

	it('valide le quorum multi-sites des clusters stretched et le seuil critique de Headroom', () => {
		const validStretched: ClusterTopologySpec = {
			name: 'wc-stretched-ok',
			mode: 'stretched',
			securityZone: 'confiance',
			voterSites: [
				{ site: 'dc1', voters: 2 },
				{ site: 'dc2', voters: 2 },
				{ site: 'dc3-witness', voters: 1, isWitness: true }
			]
		};
		expect(validateStretchedClusterQuorum(validStretched)).toEqual([]);

		const brokenStretched: ClusterTopologySpec = {
			name: 'wc-stretched-ko',
			mode: 'stretched',
			securityZone: 'confiance',
			voterSites: [
				{ site: 'dc1', voters: 2 },
				{ site: 'dc2', voters: 1 }
			]
		};
		expect(validateStretchedClusterQuorum(brokenStretched)[0]?.code).toBe('stretched-quorum-violation');

		const headroomIssues = evaluateHeadroomGate([
			{
				family: 'cpu',
				scope: 'dc1-prod',
				total: 100,
				allocated: 75,
				reservedNPlus1: 20,
				warnThresholdPercent: 75,
				criticalThresholdPercent: 90
			}
		]);
		expect(headroomIssues).toHaveLength(1);
		expect(headroomIssues[0].code).toBe('headroom-critical-exceeded');
	});

	it('enregistre les 8 nouveaux axes de refinement Dédale v0.73 dans TOGAF_REFERENCE_BUILDING_BLOCKS', () => {
		const expectedAxes = [
			'urn:archinex:ontology:axis:environment_composition',
			'urn:archinex:ontology:axis:synthesis_governance',
			'urn:archinex:ontology:axis:site_hardware_inventory',
			'urn:archinex:ontology:axis:physical_transport_optical',
			'urn:archinex:ontology:axis:cluster_ha_topology',
			'urn:archinex:ontology:axis:network_domains_crossing',
			'urn:archinex:ontology:axis:capacity_licensing_batch',
			'urn:archinex:ontology:axis:procedure_e2e_verification'
		];
		const registered = new Set(TOGAF_REFERENCE_BUILDING_BLOCKS.map((b) => b.axisUrn));
		for (const axis of expectedAxes) {
			expect(registered.has(axis)).toBe(true);
		}

		expect(matchReferenceBuildingBlock('Protection SRLG et grille WDM avec TAP et NPB')?.axisUrn).toBe(
			'urn:archinex:ontology:axis:physical_transport_optical'
		);
		expect(matchReferenceBuildingBlock('Split EnvironmentComposition et ComponentBlueprint')?.axisUrn).toBe(
			'urn:archinex:ontology:axis:environment_composition'
		);

		// Tout logicalComponentName défini sur une brique TOGAF doit correspondre à un composant réel du catalogue complet
		const catalogNames = new Set(COMPLETE_COMPONENT_CATALOG.map((c) => c.metadata.name));
		for (const block of TOGAF_REFERENCE_BUILDING_BLOCKS) {
			if (block.logicalComponentName) {
				expect(catalogNames.has(block.logicalComponentName)).toBe(true);
			}
		}
	});

	it('valide un ComponentCatalogBundle complet via validateDedaleV073Integrity, acceptedOrigins, EnvironmentTenant et lintBaseComponentNoHardcodedEnv', () => {
		// Rétro-compatibilité à 100 % sur le catalogue complet existant
		expect(
			validateDedaleV073Integrity({
				catalogs: DEFAULT_VALUE_CATALOGS,
				components: COMPLETE_COMPONENT_CATALOG,
				overlays: DEFAULT_ENVIRONMENT_OVERLAYS
			})
		).toEqual([]);

		const composition: EnvironmentComposition = {
			apiVersion: 'archinex.io/v1alpha1',
			kind: 'EnvironmentComposition',
			metadata: { name: 'prod-comp', environment: 'prod', version: '1.0.0', manifestVersion: 1 },
			spec: {
				components: [
					{ component: 'hsm-appliance', componentTenant: 'tenant-security-trust', status: 'active' }
				]
			}
		};

		expect(deriveEnvironmentTenants(composition)).toEqual([
			{
				id: 'prod:tenant-security-trust',
				environment: 'prod',
				componentTenant: 'tenant-security-trust',
				component: 'hsm-appliance',
				status: 'active'
			}
		]);

		expect(
			validateFirewallAcceptedOrigins('hsm-appliance', [
				{ id: 'fw-derived-no-origin', derived: true }
			])[0]?.code
		).toBe('missing-accepted-origins');

		const baseClone: LogicalComponent = structuredClone(COMPLETE_COMPONENT_CATALOG[0]);
		baseClone.spec.appDeployments = [
			{
				name: 'app-bad',
				chartRef: 'oci://harbor.internal/charts/app',
				version: 'latest',
				valuesContract: []
			}
		];
		baseClone.spec.natEntries = [
			{
				name: 'nat-bad',
				type: 'snat',
				ownerComponent: baseClone.metadata.name,
				justifyingFlowRef: 'flow-1',
				sourcePoolRef: '10.10.0.0/24',
				translatedPoolRef: 'ref(param.nat.pool)',
				firewallRef: 'fw-external'
			}
		];
		const baseLintIssues = lintBaseComponentNoHardcodedEnv(baseClone);
		expect(baseLintIssues.filter((i) => i.code === 'hardcoded-env-value')).toHaveLength(2);
	});
});
