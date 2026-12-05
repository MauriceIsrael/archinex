import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('Isolation par sujet de la réconciliation VRF OOB et auto-réhabilitation EDP', () => {
	it('filtre liveDevices par subjectId avant pullAndEvaluateOobVrfDrift dans reconciliationJob et nautobotLivePull', () => {
		const jobSource = readFileSync(
			resolve(process.cwd(), 'src/lib/server/edp/reconciliationJob.ts'),
			'utf-8'
		);
		expect(jobSource).toContain('const scopedOobDevices = liveDevicesList.filter((dev) => {');
		expect(jobSource).toContain('if (devMarkers.subjectId) return devMarkers.subjectId === edpRow.subjectId;');
		expect(jobSource).toContain('liveDevices: scopedOobDevices');
		expect(jobSource).toContain('if (remainingBlocking === 0)');

		const pullSource = readFileSync(
			resolve(process.cwd(), 'src/lib/server/edp/nautobotLivePull.ts'),
			'utf-8'
		);
		expect(pullSource).toContain('const scopedLiveDevices = driftCtx.subjectId');
		expect(pullSource).toContain('liveDevices: scopedLiveDevices');
	});
});
