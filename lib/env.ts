import { z } from 'zod';

// Only the PUBLIC (publishable) key ever reaches the app. The app has no secret key at all:
// every read and write goes through RLS as the signed-in user.
const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .min(20)
    .refine((k) => !k.startsWith('sb_secret_'), 'a SECRET key must never be a NEXT_PUBLIC_ variable'),
});

export const env = schema.parse({
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});
