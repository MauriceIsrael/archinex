import { z } from 'zod';

const ReasonSchema = z
	.string()
	.trim()
	.min(5, 'Une justification explicite d’au moins 5 caractères est obligatoire.');

export const DriftResolveSchema = z.discriminatedUnion('resolution', [
	z.object({
		resolution: z.literal('remediated'),
		reason: ReasonSchema
	}),
	z.object({
		resolution: z.literal('amended'),
		reason: ReasonSchema,
		slotId: z.string().trim().min(1).optional(),
		subjectTitle: z.string().trim().min(1).optional()
	}),
	z.object({
		resolution: z.literal('waived'),
		reason: ReasonSchema,
		expiresAt: z.string().trim().min(1, 'La date d’expiration (expiresAt) est obligatoire.')
	})
]);

export const DriftRehydrateSchema = z.object({
	amendedSubjectId: z.string().trim().min(1).optional(),
	dryRun: z.boolean().optional()
});

export type DriftResolvePayload = z.infer<typeof DriftResolveSchema>;
export type DriftRehydratePayload = z.infer<typeof DriftRehydrateSchema>;
