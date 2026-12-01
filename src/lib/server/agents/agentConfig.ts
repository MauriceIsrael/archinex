/**
 * Réglages communs aux agents de délibération.
 *
 * Les agents raisonnent (réflexion adaptative) : on leur laisse le temps de répondre, les humains seront de toute
 * façon bien plus longs. Délai réglable par AGENT_TIMEOUT_MS (15 min par défaut) ou injection explicite (#387).
 */
export function resolveAgentTimeouts(env: Record<string, string | undefined> = process.env): {
	agentTimeoutMs: number;
	interactiveAgentTimeoutMs: number;
} {
	const agentTimeoutMs = Number(env.AGENT_TIMEOUT_MS) || 15 * 60_000;
	const interactiveAgentTimeoutMs =
		Number(env.INTERACTIVE_AGENT_TIMEOUT_MS || env.AGENT_TIMEOUT_MS) || 2 * 60_000;
	return { agentTimeoutMs, interactiveAgentTimeoutMs };
}

const resolvedTimeouts = resolveAgentTimeouts();

export const AGENT_TIMEOUT_MS = resolvedTimeouts.agentTimeoutMs;

/**
 * Délai des agents de délibération invoqués interactivement depuis l'interface (@verifier, @challenger,
 * @proposer, @synthesizer) : borné à 2 min par défaut pour éviter les attentes silencieuses ou coupures proxy
 * avant bascule sur le repli déterministe. Surchargeable par INTERACTIVE_AGENT_TIMEOUT_MS ou AGENT_TIMEOUT_MS.
 */
export const INTERACTIVE_AGENT_TIMEOUT_MS = resolvedTimeouts.interactiveAgentTimeoutMs;

/**
 * Préfixe des contributions de repli (modèle injoignable ou réponse inexploitable) : elles restent utiles comme
 * amorce, mais ne doivent jamais passer pour une analyse réelle du modèle.
 */
export const FALLBACK_PREFIX = "[Repli automatique : le modèle n'a pas répondu] ";
