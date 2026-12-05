import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('SubjectThreadView $effect loop guard', () => {
	it('wraps loadArgumentsAndContext in untrack() and deduplicates by projectId:subjectId', () => {
		const source = readFileSync(
			resolve(process.cwd(), 'src/lib/components/deliberation/SubjectThreadView.svelte'),
			'utf-8'
		);

		expect(source).toContain("import { untrack } from 'svelte';");
		expect(source).toContain('if (nextKey === lastLoadedEffectKey) return;');
		expect(source).toMatch(/untrack\(\(\)\s*=>\s*\{\s*void loadArgumentsAndContext\(\{\s*force:\s*false\s*\}\);/s);
	});
});
