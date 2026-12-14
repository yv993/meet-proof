import { z } from 'zod';
import { maxBirthYear } from '@/lib/age';

// One set of schemas, used by the forms (client) and by every Server Action and Route Handler (server).
// The database repeats the important limits as CHECK constraints, so a bypassed client still cannot win.

export const TERMS_VERSION = 'v1';
export const REPORT_REASONS = ['spam', 'harassment', 'fake', 'underage', 'other'] as const;
export const DECISIONS = ['none', 'warn', 'remove_photo', 'ban'] as const;
export const PHOTO_EXTENSIONS = ['jpg', 'png', 'webp'] as const;
export const PHOTO_PATH_RE = /^([0-9a-f-]{36})\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

export const credentialsInput = z.object({
  email: z.email('Enter a valid email').max(254),
  // NIST SP 800-63B-4: length, not character-class rules (file 19)
  password: z.string().min(10, 'At least 10 characters').max(128),
});

export const signUpInput = credentialsInput.extend({
  acceptTerms: z.literal('on', { error: 'Please accept the terms and community rules' }),
});

export const profileInput = z.object({
  displayName: z.string().trim().min(2, 'At least 2 characters').max(40),
  birthYear: z.coerce
    .number()
    .int()
    .min(1900, 'Check the year')
    .refine((y) => y <= maxBirthYear(), 'Meet is for people aged 18 and over'),
  city: z.string().trim().min(2, 'Which city?').max(60),
  bio: z.string().trim().max(500).default(''),
});

export const discoverQuery = z.object({
  city: z.string().trim().max(60).optional().catch(undefined),
  minAge: z.coerce.number().int().min(18).max(99).catch(18),
  maxAge: z.coerce.number().int().min(18).max(99).catch(99),
});

export const uuid = z.uuid();

export const messageInput = z.object({
  conversationId: z.uuid(),
  clientId: z.uuid(),
  body: z.string().trim().min(1, 'Write something').max(2000),
});

export const reportInput = z.object({
  targetUserId: z.uuid(),
  conversationId: z.uuid().optional(),
  messageId: z.coerce.number().int().positive().optional(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).default(''),
  alsoBlock: z.boolean().default(false),
});

export const moderateInput = z.object({
  reportId: z.uuid(),
  decision: z.enum(DECISIONS),
  reason: z.string().trim().min(3, 'Give the user a reason').max(500),
});

export const uploadRequest = z.object({ ext: z.enum(PHOTO_EXTENSIONS) });
export const attachPhotoRequest = z.object({ path: z.string().regex(PHOTO_PATH_RE) });

export type ProfileInput = z.infer<typeof profileInput>;
export type MessageInput = z.infer<typeof messageInput>;
export type ReportInput = z.infer<typeof reportInput>;
export type ModerateInput = z.infer<typeof moderateInput>;

/** The shape every Server Action returns to useActionState. */
export type ActionState = { ok: boolean; message?: string; fieldErrors?: Record<string, string[] | undefined> };

export function fieldErrors(error: z.ZodError): ActionState {
  return { ok: false, message: 'Please fix the marked fields', fieldErrors: z.flattenError(error).fieldErrors };
}
