import { describe, it, expect } from 'vitest';
import { compareFrozenIntentWithNautobotObject } from '../../src/lib/server/edp/driftService';
import { collectPlannedObjectsFromEdp } from '../../src/lib/server/edp/reconciliationJob';

describe('Nautobot Reconciliation Alignment', () => {
	it('accepte les équivalences PowerEdge R750 / Dell-PowerEdge-R750 et worker / telco-baremetal-worker sans faux positif', () => {
		const frozenEdp = {
			hydratedInventory: {
				nautobot_planned_devices: [
					{
						name: 'srv-bm-01',
						device_type: 'Dell-PowerEdge-R750',
						role: 'worker',
						status: 'planned'
					}
				]
			}
		};

		const noDrift = compareFrozenIntentWithNautobotObject({
			projectId: 'proj-1',
			modelName: 'dcim.device',
			eventType: 'reconcile',
			dataSnapshot: {
				id: 'nb-1',
				name: 'srv-bm-01',
				device_type: { model: 'PowerEdge R750' },
				role: { name: 'telco-baremetal-worker' },
				status: { value: 'planned' }
			},
			markers: {
				projectId: 'proj-1',
				subjectId: 'sub-1',
				decisionId: 'dec-1',
				clauseRefs: []
			},
			frozenEdp,
			subjectId: 'sub-1',
			decisionId: 'dec-1',
			sourceEvent: 'test'
		});
		expect(noDrift).toEqual([]);

		const realDrift = compareFrozenIntentWithNautobotObject({
			projectId: 'proj-1',
			modelName: 'dcim.device',
			eventType: 'reconcile',
			dataSnapshot: {
				id: 'nb-1',
				name: 'srv-bm-01',
				device_type: { model: 'Whitebox-Server' },
				role: { name: 'telco-baremetal-worker' },
				status: { value: 'planned' }
			},
			markers: {
				projectId: 'proj-1',
				subjectId: 'sub-1',
				decisionId: 'dec-1',
				clauseRefs: []
			},
			frozenEdp,
			subjectId: 'sub-1',
			decisionId: 'dec-1',
			sourceEvent: 'test'
		});
		expect(realDrift.map((d) => d.attributeKey)).toEqual(['device_type']);
	});

	it('collecte les objets du reconciliation_graph, oob_segments et IPs d interfaces dans les objets planifiés', () => {
		const entries = collectPlannedObjectsFromEdp(
			{ subjectId: 'sub-1', decisionId: 'dec-1' },
			{
				hydratedInventory: {
					nautobot_planned_devices: [
						{ name: 'srv-bm-01', interfaces: [{ name: 'oob0', ip: '10.20.0.10/24' }] }
					],
					oob_segments: [{ subnet: '10.20.0.0/24' }],
					reconciliation_graph: {
						partner_organizations: [{ id: 'org-partner-a', name: 'Opérateur A' }],
						external_shadow_nodes: [{ id: 'ext-peer-01' }],
						internal_mediation_nodes: [{ id: 'gw-01' }],
						ip_underlay_links: [{ id: 'link-01', subnet: '100.64.14.0/30', vlan_id: 1403 }]
					}
				}
			}
		);

		const keys = entries.map((e) => `${e.modelName}:${e.name}`);
		expect(keys).toContain('dcim.device:srv-bm-01');
		expect(keys).toContain('dcim.device:ext-peer-01');
		expect(keys).toContain('dcim.device:gw-01');
		expect(keys).toContain('tenancy.tenant:org-partner-a');
		expect(keys).toContain('ipam.prefix:10.20.0.0/24');
		expect(keys).toContain('ipam.prefix:100.64.14.0/30');
		expect(keys).toContain('ipam.vlan:vlan-1403-link-01');
		expect(keys).toContain('ipam.ipaddress:10.20.0.10/24');
	});
});
