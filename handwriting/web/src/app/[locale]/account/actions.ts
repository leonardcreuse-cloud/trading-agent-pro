'use server';

import { revalidatePath } from 'next/cache';
import { getSessionUser } from '@/lib/auth';
import { withUser } from '@/lib/db';

/** Préférence de communication : modifiable par l'utilisateur lui-même, sous RLS (la base refuse toute autre colonne ou autre profil). */
export async function setMarketing(formData: FormData): Promise<void> {
  const user = await getSessionUser();
  if (!user) return;
  const optIn = formData.get('marketing') === 'on';
  await withUser(user.id, (c) => c.query('update public.profiles set marketing_opt_in = $1 where id = $2', [optIn, user.id]));
  revalidatePath('/[locale]/account', 'page');
}
