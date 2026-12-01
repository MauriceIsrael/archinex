import {
	InvariantViolationError,
	UnauthorizedRoleError,
	transitionEdpStatus
} from '$lib/server/edp/edpRepository';
import type { EdpActionContext, EdpActionResult } from './context';
import type { ChallengeEdpInput, ValidateEdpInput } from './schemas';

export async function handleValidateEdp(
	_ctx: EdpActionContext,
	input: ValidateEdpInput
): Promise<EdpActionResult> {
	try {
		const updated = await transitionEdpStatus({
			id: input.edpId,
			newStatus: 'validated',
			userId: input.validatorId || _ctx.actor.id,
			userRole: input.validatorRole || _ctx.actor.role
		});
		return { body: { success: true, edp: updated } };
	} catch (err: any) {
		if (err instanceof UnauthorizedRoleError) {
			return { status: 403, body: { success: false, error: err.message } };
		}
		if (err instanceof InvariantViolationError) {
			return { status: 422, body: { success: false, error: err.message } };
		}
		if (typeof err?.message === 'string' && err.message.includes('EDP introuvable')) {
			return { status: 404, body: { success: false, error: err.message } };
		}
		return { status: 500, body: { success: false, error: err?.message || 'Erreur validation EDP.' } };
	}
}

export async function handleChallengeEdp(
	_ctx: EdpActionContext,
	input: ChallengeEdpInput
): Promise<EdpActionResult> {
	return {
		body: {
			success: true,
			challenge: {
				edpId: input.edpId,
				reason: input.reason,
				recordedAt: new Date().toISOString()
			}
		}
	};
}
