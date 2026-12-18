import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../services/supabase';

/** Séjour confirmé non terminé, et à qui ira son argent si le logement est transféré aujourd'hui. */
export interface TransferStay {
  check_in: string;
  check_out: string;
  payment_method: string | null;
  amount: number;
  to_new_host: boolean;
}

export interface PropertyTransfer {
  id: string;
  /** « incoming » : on me propose le logement ; « left » : je l'ai quitté récemment. */
  direction: 'incoming' | 'left';
  property_id: string;
  property_title: string;
  property_photo: string | null;
  other_first_name: string | null;
  stays: TransferStay[];
  identity_ok: boolean;
  identity_pending: boolean;
  payment_ok: boolean;
}

// La table et les fonctions sont récentes : pas encore dans les types générés.
const db = supabase as any;

export const transferTitleMatches = (typed: string, title: string) => {
  const clean = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  return clean(typed) !== '' && clean(typed) === clean(title);
};

export const paymentMethodLabel = (m: string | null) =>
  m === 'card' ? 'Payé par carte' : m === 'wave' ? 'Payé par Wave' : 'Paiement en espèces';

export const formatStayDates = (s: TransferStay) => {
  const f = (d: string) =>
    new Date(`${d.slice(0, 10)}T00:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  return `${f(s.check_in)} – ${f(s.check_out)}`;
};

export function transferErrorMessage(error: unknown): string {
  const msg = String((error as any)?.message || error || '');
  if (msg.includes('transfer_title_mismatch')) return 'Le nom du logement ne correspond pas.';
  if (msg.includes('transfer_already_pending')) return 'Un transfert est déjà en attente pour ce logement.';
  if (msg.includes('transfer_not_pending')) return 'Cette proposition n’est plus valable.';
  if (msg.includes('transfer_identity_missing')) return 'Votre pièce d’identité doit d’abord être vérifiée.';
  if (msg.includes('transfer_payment_info_missing')) return 'Renseignez d’abord vos informations de paiement.';
  if (msg.includes('cohost_not_active')) return 'Ce co-hôte n’a pas encore accepté l’invitation.';
  return 'Une erreur est survenue. Réessayez.';
}

/** L'email est un plus : le transfert reste valable s'il ne part pas. */
const sendTransferEmail = async (transferId: string) => {
  try {
    await supabase.functions.invoke('property-transfer-email', { body: { transferId } });
  } catch (e) {
    console.error('Email de transfert:', e);
  }
};

/** Côté hôte : proposition en cours pour ce logement. */
export function useOutgoingTransfer(propertyId: string | undefined) {
  const [pending, setPending] = useState<{ id: string; cohost_id: string | null; created_at: string } | null>(null);

  const refresh = useCallback(async () => {
    if (!propertyId) return;
    const { data, error } = await db
      .from('property_transfers')
      .select('id, cohost_id, created_at')
      .eq('property_id', propertyId)
      .eq('status', 'pending')
      .maybeSingle();
    if (!error) setPending(data ?? null);
  }, [propertyId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const preview = useCallback(async (): Promise<TransferStay[]> => {
    const { data, error } = await db.rpc('property_transfer_preview', { p_property_id: propertyId });
    if (error) throw error;
    return (data || []) as TransferStay[];
  }, [propertyId]);

  const propose = useCallback(
    async (cohostId: string, title: string) => {
      const { data, error } = await db.rpc('propose_property_transfer', { p_cohost_id: cohostId, p_confirm_title: title });
      if (error) throw error;
      await refresh();
      void sendTransferEmail(data as string);
    },
    [refresh],
  );

  const cancel = useCallback(
    async (transferId: string) => {
      const { error } = await db.rpc('cancel_property_transfer', { p_transfer_id: transferId });
      await refresh();
      if (error) throw error;
      void sendTransferEmail(transferId);
    },
    [refresh],
  );

  return { pending, refresh, preview, propose, cancel };
}

/** Propositions reçues et logements quittés depuis peu. */
export function useMyTransfers() {
  const [transfers, setTransfers] = useState<PropertyTransfer[]>([]);

  const refresh = useCallback(async () => {
    const { data, error } = await db.rpc('my_property_transfers');
    if (!error) setTransfers((data || []) as PropertyTransfer[]);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const respond = useCallback(
    async (transferId: string, accept: boolean) => {
      const { error } = await db.rpc('respond_property_transfer', { p_transfer_id: transferId, p_accept: accept });
      await refresh();
      if (error) throw error;
      void sendTransferEmail(transferId);
    },
    [refresh],
  );

  return { transfers, refresh, respond };
}
