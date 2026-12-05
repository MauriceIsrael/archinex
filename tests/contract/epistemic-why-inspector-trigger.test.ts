import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('SubjectDiscussionPane epistemic statements & WhyInspector trigger', () => {
	it('affiche la chaîne causale épistémique du sujet et ouvre WhyInspector au clic', () => {
		const source = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/thread/SubjectDiscussionPane.svelte'),
			'utf-8'
		);
		expect(source).toContain('data-testid="subject-epistemic-statements-panel"');
		expect(source).toContain('deliberationStore.openWhyInspector(stmt)');
	});
});
