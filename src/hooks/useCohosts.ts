import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../services/supabase';

/** Niveaux de droits d'un co-hôte (table property_cohosts). */
export type CohostRole = 'calendar_messages' | 'full';

export const COHOST_ROLE_LABEL: Record<CohostRole, string> = {
  calendar_messages: 'Calendrier et messages',
  full: 'Gestion complète',
};

export const COHOST_ROLE_DESCRIPTION: Record<CohostRole, string> = {
  calendar_messages: 'Voit les réservations, gère le calendrier et répond aux voyageurs.',
  full: 'Gère aussi l’annonce, les photos, les prix et les réservations. Jamais les paiements.',
};

export interface OwnerCohost {
  id: string;
  invited_email: string;
  role: CohostRole;
  status: 'pending' | 'accepted';
  invited_at: string;
  responded_at: string | null;
  cohost_user_id: string | null;
  cohost_first_name: string | null;
  cohost_last_name: string | null;
  cohost_avatar_url: string | null;
}

export interface PendingCohostInvitation {
  id: string;
  invite_token: string;
  role: CohostRole;
  invited_at: string;
  property_id: string;
  property_title: string;
  property_photo: string | null;
  host_first_name: string | null;
  host_avatar_url: string | null;
}

export interface CohostedProperty {
  cohost_id: string;
  role: CohostRole;
  property_id: string;
  property_title: string;
  property_photo: string | null;
  property_is_active: boolean;
  host_first_name: string | null;
  host_avatar_url: string | null;
}

// La table et les fonctions sont récentes : pas encore dans les types générés.
const db = supabase as any;

/** Messages lisibles pour les erreurs renvoyées par la base. */
export function cohostErrorMessage(error: unknown): string {
  const msg = String((error as any)?.message || error || '');
  if (msg.includes('property_cohosts_active_email_uidx') || msg.includes('duplicate key')) {
    return 'Cette personne est déjà invitée ou co-hôte de ce logement.';
  }
  if (msg.includes('property_cohosts_email_format')) return 'Adresse email invalide.';
  if (msg.includes('row-level security')) return 'Vous ne pouvez pas vous inviter vous-même.';
  if (msg.includes('cannot_cohost_own_property')) return 'Vous êtes déjà l’hôte de ce logement.';
  if (msg.includes('already_cohost')) return 'Vous êtes déjà co-hôte de ce logement.';
  if (msg.includes('invitation_not_found')) return 'Invitation introuvable.';
  if (msg.includes('too_soon')) return 'Invitation déjà envoyée il y a un instant. Réessayez dans 2 minutes.';
  return 'Une erreur est survenue. Réessayez.';
}

/** Co-hôtes d'un logement, côté hôte principal. */
export function usePropertyCohosts(propertyId: string | undefined) {
  const [cohosts, setCohosts] = useState<OwnerCohost[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!propertyId) return;
    const { data, error } = await db.rpc('property_cohosts_for_owner', { p_property_id: propertyId });
    if (!error) setCohosts((data || []) as OwnerCohost[]);
    setLoading(false);
  }, [propertyId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const sendInvitationEmail = useCallback(async (cohostId: string) => {
    const { data, error } = await supabase.functions.invoke('cohost-invite', { body: { cohostId } });
    if (error) {
      let code = '';
      try {
        code = (await (error as any).context?.json())?.error || '';
      } catch {
        /* réponse non JSON */
      }
      throw new Error(code || error.message);
    }
    return data;
  }, []);

  const invite = useCallback(
    async (email: string, role: CohostRole, hostId: string) => {
      const { data, error } = await db
        .from('property_cohosts')
        .insert({ property_id: propertyId, host_id: hostId, invited_email: email.trim().toLowerCase(), role })
        .select('id')
        .single();
      if (error) throw error;
      await refresh();
      // L'invitation existe même si l'email échoue : l'hôte pourra le renvoyer.
      await sendInvitationEmail(data.id);
    },
    [propertyId, refresh, sendInvitationEmail],
  );

  const changeRole = useCallback(
    async (cohostId: string, role: CohostRole) => {
      const { error } = await db.from('property_cohosts').update({ role }).eq('id', cohostId);
      if (error) throw error;
      await refresh();
    },
    [refresh],
  );

  const revoke = useCallback(
    async (cohostId: string) => {
      const { error } = await db.from('property_cohosts').update({ status: 'revoked' }).eq('id', cohostId);
      if (error) throw error;
      await refresh();
    },
    [refresh],
  );

  return { cohosts, loading, refresh, invite, changeRole, revoke, resend: sendInvitationEmail };
}

/** Invitations reçues et logements co-gérés, côté co-hôte. */
export function useMyCohosting(enabled = true) {
  const [invitations, setInvitations] = useState<PendingCohostInvitation[]>([]);
  const [cohosted, setCohosted] = useState<CohostedProperty[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const [inv, mine] = await Promise.all([
      db.rpc('my_pending_cohost_invitations'),
      db.rpc('my_cohosted_properties'),
    ]);
    if (!inv.error) setInvitations((inv.data || []) as PendingCohostInvitation[]);
    if (!mine.error) setCohosted((mine.data || []) as CohostedProperty[]);
    setLoading(false);
  }, [enabled]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const respond = useCallback(
    async (invitationId: string, accept: boolean, token?: string) => {
      const { data, error } = await db.rpc('respond_cohost_invitation', {
        p_invitation_id: invitationId,
        p_accept: accept,
        p_token: token ?? null,
      });
      if (error) throw error;
      await refresh();
      return data as string;
    },
    [refresh],
  );

  const leave = useCallback(
    async (cohostId: string) => {
      const { error } = await db.rpc('leave_cohosting', { p_cohost_id: cohostId });
      if (error) throw error;
      await refresh();
    },
    [refresh],
  );

  return { invitations, cohosted, loading, refresh, respond, leave };
}
/**
 * Vrai si le compte a une invitation de co-hôte en attente ou co-gère au moins un logement.
 * Sert uniquement à afficher l'accès à l'espace hôte ; en cas d'erreur → false (comportement actuel inchangé).
 */
export async function fetchHasCohostAccess(): Promise<boolean> {
  try {
    const [inv, mine] = await Promise.all([
      db.rpc('my_pending_cohost_invitations'),
      db.rpc('my_cohosted_properties'),
    ]);
    return (!inv.error && (inv.data || []).length > 0) || (!mine.error && (mine.data || []).length > 0);
  } catch {
    return false;
  }
}
