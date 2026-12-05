import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface MermaidRenderItem {
	key: string;
	code: string;
}

/**
 * Résout le chemin d'un exécutable Chromium disponible sur le système (Docker Alpine ou local).
 * Retourne `null` si aucun navigateur headless n'est disponible (repli propre sans échec).
 */
export function resolveChromiumExecutablePath(): string | null {
	const candidates = [
		process.env.CHROMIUM_EXECUTABLE_PATH,
		process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
		'/usr/bin/chromium-browser',
		'/usr/bin/chromium',
		'/usr/bin/google-chrome',
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
		'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
		'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
		'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
		'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
	];
	for (const candidate of candidates) {
		if (candidate && existsSync(candidate)) {
			return candidate;
		}
	}
	return null;
}

/**
 * Normalise un SVG produit par Mermaid pour qu'il respecte strictement la politique
 * d'inertie de Document Engine (`checkSvgInertness` + profil `inter-fontsource-5.3.0`)
 * et se rastérise proprement via `@resvg/resvg-js`.
 */
export function sanitizeMermaidSvgForDocumentEngine(rawSvg: string): string {
	let svg = String(rawSvg || '').trim();
	if (!svg) return '';

	// 1. S'assurer de la présence du namespace SVG sur la balise racine
	if (!/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) {
		svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
	}

	// 2. Supprimer d'éventuelles règles @import CSS externes et normaliser font-family -> Inter
	svg = svg.replace(/@import[^;]+;/gi, '');
	svg = svg.replace(/font-family="[^"]*"/gi, 'font-family="Inter"');
	svg = svg.replace(/font-family\s*:\s*[^;}<]+/gi, 'font-family: Inter');

	// 3. resvg 2.6.2 et checkSvgInertness refusent orient="auto-start-reverse"
	svg = svg.replace(/orient="auto-start-reverse"/gi, 'orient="auto"');

	// 4. Éviter les <br> non refermés dans les SVG XML stricts
	svg = svg.replace(/<br\s*\/?>/gi, ' ');

	// 5. Garantir width/height numériques depuis viewBox si width="100%"
	const vbMatch = /viewBox="[^"]*?\s+([\d.]+)\s+([\d.]+)"/i.exec(svg);
	if (vbMatch) {
		const vbW = Math.ceil(Number(vbMatch[1]));
		const vbH = Math.ceil(Number(vbMatch[2]));
		if (Number.isFinite(vbW) && Number.isFinite(vbH) && vbW > 0 && vbH > 0) {
			svg = svg.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
				const cleaned = attrs
					.replace(/\s+width="[^"]*"/gi, '')
					.replace(/\s+height="[^"]*"/gi, '');
				return `<svg${cleaned} width="${vbW}" height="${vbH}">`;
			});
		}
	}

	return svg;
}

/**
 * Rend un lot de diagrammes Mermaid en SVG natifs via Chromium headless côté serveur.
 * Si Chromium ou le bundle Mermaid est indisponible, retourne une Map vide sans lever d'erreur.
 */
export async function renderMermaidBatchInHeadlessChromium(
	items: MermaidRenderItem[],
	options?: {
		executablePath?: string | null;
		timeoutMs?: number;
	}
): Promise<Map<string, string>> {
	const results = new Map<string, string>();
	const nonEmpty = items.filter((it) => it.code && it.code.trim().length > 0);
	if (nonEmpty.length === 0) return results;

	const mermaidPath = resolve(process.cwd(), 'node_modules/mermaid/dist/mermaid.min.js');
	if (!existsSync(mermaidPath)) {
		return results;
	}

	let executablePath = options?.executablePath ?? resolveChromiumExecutablePath();
	let playwrightMod: typeof import('playwright-core') | null = null;
	try {
		playwrightMod = await import('playwright-core');
	} catch {
		return results;
	}

	if (!executablePath) {
		try {
			const pwDefault = playwrightMod.chromium.executablePath();
			if (pwDefault && existsSync(pwDefault)) {
				executablePath = pwDefault;
			}
		} catch {
			// ignore
		}
	}
	if (!executablePath) {
		return results;
	}

	const timeoutMs = options?.timeoutMs ?? 20_000;
	const mermaidScript = readFileSync(mermaidPath, 'utf-8');
	let browser: Awaited<ReturnType<typeof playwrightMod.chromium.launch>> | null = null;

	try {
		browser = await playwrightMod.chromium.launch({
			executablePath,
			headless: true,
			args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu']
		});

		const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
		page.setDefaultTimeout(timeoutMs);
		await page.setContent(
			'<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="m-root"></div></body></html>'
		);
		await page.addScriptTag({ content: mermaidScript });
		await page.evaluate(() => {
			const w = window as unknown as { mermaid?: { initialize: (cfg: unknown) => void } };
			w.mermaid?.initialize({
				startOnLoad: false,
				securityLevel: 'strict',
				theme: 'neutral',
				htmlLabels: false,
				flowchart: { htmlLabels: false, useMaxWidth: false },
				sequence: { useMaxWidth: false }
			});
		});

		for (let i = 0; i < nonEmpty.length; i++) {
			const item = nonEmpty[i];
			try {
				const rawSvg = await page.evaluate(
					async ({ id, code }) => {
						const w = window as unknown as {
							mermaid?: { render: (id: string, code: string) => Promise<{ svg: string }> };
						};
						if (!w.mermaid) return '';
						const out = await w.mermaid.render(id, code);
						return out?.svg || '';
					},
					{ id: `archinex_mmd_${i}`, code: item.code }
				);
				const sanitized = sanitizeMermaidSvgForDocumentEngine(rawSvg);
				if (sanitized.includes('<svg') && !sanitized.includes('<foreignObject')) {
					results.set(item.key, sanitized);
				}
			} catch (err) {
				console.warn(`[MermaidServerRenderer] Échec rendu ${item.key}:`, err);
			}
		}
	} catch (err) {
		console.warn('[MermaidServerRenderer] Chromium headless indisponible:', err);
	} finally {
		if (browser) {
			await browser.close().catch(() => {});
		}
	}

	return results;
}
