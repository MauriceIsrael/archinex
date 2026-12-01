import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadOntologyCatalog } from '$lib/server/edp/ontologyClient';
import { parseDotEnvFile } from '$lib/server/llm/localLlmClient';
import { LLMOpsClient } from '$lib/server/llmops/client';
import { resolveAgentTimeouts } from '$lib/server/agents/agentConfig';

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
	for (const entry of readdirSync(dir)) {
		if (entry === 'generated') continue;
		const full = path.join(dir, entry);
		const st = statSync(full);
		if (st.isDirectory()) {
			collectSourceFiles(full, acc);
		} else if (full.endsWith('.ts') || full.endsWith('.svelte')) {
			acc.push(full);
		}
	}
	return acc;
}

describe("Issue #387 — Zéro branchement d'environnement de test dans src/ & injection de dépendance", () => {
	it("ne contient aucun branchement process.env.VITEST ni NODE_ENV === 'test' dans src/", () => {
		const srcRoot = path.resolve(process.cwd(), 'src');
		const files = collectSourceFiles(srcRoot);
		const violations: string[] = [];

		for (const file of files) {
			const content = readFileSync(file, 'utf-8');
			if (/process\.env\.VITEST\b/.test(content)) {
				violations.push(`${path.relative(process.cwd(), file)}: process.env.VITEST`);
			}
			if (/NODE_ENV\s*[!=]==?\s*['"]test['"]/.test(content)) {
				violations.push(`${path.relative(process.cwd(), file)}: NODE_ENV === 'test'`);
			}
		}

		expect(violations).toEqual([]);
	});

	it('permet d’injecter fetchImpl, sourceMode et strictProduction sur loadOntologyCatalog', async () => {
		let calledUrl = '';
		const mockFetch: typeof fetch = (async (input: RequestInfo | URL) => {
			calledUrl = String(input);
			return new Response(
				JSON.stringify({
					catalog_version: 'injected-1.0',
					entities: {
						'urn:archinex:ontology:test:injected': { urn: 'urn:archinex:ontology:test:injected', revision: 1 }
					},
					triplets: []
				}),
				{ status: 200, headers: { 'Content-Type': 'application/json' } }
			);
		}) as typeof fetch;

		const catalog = await loadOntologyCatalog({
			hubUrl: 'http://injected-hub.local',
			projectOverlayPath: '',
			fetchImpl: mockFetch,
			strictProduction: true
		});

		expect(calledUrl).toBe('http://injected-hub.local/api/knowledge/ontology/export');
		expect(catalog.catalog_version).toBe('injected-1.0');

		await expect(
			loadOntologyCatalog({
				hubUrl: 'http://unreachable.local',
				fallbackToFixture: true,
				strictProduction: true,
				fetchImpl: (async () => {
					throw new Error('ECONNREFUSED');
				}) as typeof fetch
			})
		).rejects.toThrow(/aucun mock en dur ni repli gracieux n'est autorisé en production/i);
	});

	it('permet la configuration explicite de parseDotEnvFile, LLMOpsClient et resolveAgentTimeouts', () => {
		expect(parseDotEnvFile(undefined, { disableDotEnv: true })).toEqual({});

		const client = new LLMOpsClient({ baseUrl: 'http://127.0.0.1:1', cacheTtlMs: 4200 });
		expect(client.cacheTtlMs).toBe(4200);

		expect(resolveAgentTimeouts({ AGENT_TIMEOUT_MS: '500', INTERACTIVE_AGENT_TIMEOUT_MS: '250' })).toEqual({
			agentTimeoutMs: 500,
			interactiveAgentTimeoutMs: 250
		});
		expect(resolveAgentTimeouts({})).toEqual({
			agentTimeoutMs: 15 * 60_000,
			interactiveAgentTimeoutMs: 2 * 60_000
		});
	});
});
