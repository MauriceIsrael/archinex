import { describe, it, expect } from 'vitest';
import { compareFrozenIntentWithNautobotObject } from '$lib/server/edp/driftService';

describe('driftService findPlannedObjectInFrozenIntent alignment', () => {
	const frozenEdp = {
		hydratedInventory: {
			nautobot_planned_devices: [
				{
					name: 'srv-edge-01',
					oob_ip: '192.0.2.10',
					interfaces: [{ name: 'eth0', type: 'data', ip: '10.20.0.10/24' }]
				}
			],
			reconciliation_graph: {
				external_shadow_nodes: [{ id: 'ext-mme-lot3-01', status: 'planned' }],
				internal_mediation_nodes: [{ id: 'secgw-lot1-01', status: 'planned' }],
				ip_underlay_links: [{ id: 'link-ip-lot3-secgw1', subnet: '100.64.14.0/30', vlan_id: 1403 }]
			}
		}
	};

	const markers = {
		projectId: 'proj-1',
		subjectId: 'subj-1',
		decisionId: 'dec-1',
		decisionRevision: 1,
		clauseRefs: ['REQ-1']
	};

	it('reconnaît les devices du reconciliation_graph, les VLANs/préfixes d underlay et les IPs/préfixes d interfaces sans émettre unplanned_object', () => {
		const cases = [
			{ modelName: 'dcim.device', dataSnapshot: { id: 'uuid-1', name: 'ext-mme-lot3-01', status: 'planned' } },
			{ modelName: 'dcim.device', dataSnapshot: { id: 'uuid-2', name: 'secgw-lot1-01', status: 'planned' } },
			{ modelName: 'ipam.prefix', dataSnapshot: { id: 'uuid-3', prefix: '100.64.14.0/30', status: 'planned' } },
			{ modelName: 'ipam.prefix', dataSnapshot: { id: 'uuid-4', prefix: '10.20.0.0/24', status: 'planned' } },
			{ modelName: 'ipam.prefix', dataSnapshot: { id: 'uuid-5', prefix: '192.0.2.0/24', status: 'planned' } },
			{ modelName: 'ipam.vlan', dataSnapshot: { id: 'uuid-6', name: 'vlan-1403-link-ip-lot3-secgw1', vid: 1403, status: 'planned' } },
			{ modelName: 'ipam.ipaddress', dataSnapshot: { id: 'uuid-7', address: '192.0.2.10/24', status: 'planned' } },
			{ modelName: 'ipam.ipaddress', dataSnapshot: { id: 'uuid-8', address: '10.20.0.10/24', status: 'planned' } }
		];

		for (const c of cases) {
			const drafts = compareFrozenIntentWithNautobotObject({
				projectId: 'proj-1',
				modelName: c.modelName,
				eventType: 'reconcile',
				dataSnapshot: c.dataSnapshot,
				markers,
				frozenEdp,
				subjectId: 'subj-1',
				decisionId: 'dec-1',
				sourceEvent: 'test'
			});
			expect(drafts.filter((d) => d.attributeKey === 'unplanned_object')).toEqual([]);
		}
	});
});
