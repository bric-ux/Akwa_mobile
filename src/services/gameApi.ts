/** AkwaHome Game : appels serveur (chrono, résultats, classements). */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { getOrCreateZipAnonymousId } from '../utils/zipPlayerId';

export type GameId = 'zip' | 'mot';

export type GameStartResult = {
  session_id: string;
  puzzle_date: string;
  elapsed_ms: number | null;
  finished: boolean;
  time_ms: number | null;
  steps: number | null;
  perfect: boolean;
  path: string[] | null;
  start_word: string | null;
  end_word: string | null;
  min_steps: number | null;
  solution: string[] | null;
};

export type GameFinishResult = {
  status: 'saved' | 'already_finished';
  time_ms: number;
  steps: number | null;
  perfect: boolean;
  rank: number | null;
  min_steps: number | null;
  solution: string[] | null;
};

export type GameTodayState = { finished: boolean; time_ms: number | null; steps: number | null; perfect: boolean };

export type GameStatus = {
  puzzle_date: string;
  today: Partial<Record<GameId, GameTodayState>>;
  month_points?: number;
  month_rank?: number | null;
  days_played?: number;
  players_month: number;
};

export type DayLeaderboardRow = {
  rank: number;
  display_name: string;
  time_ms: number;
  steps: number | null;
  perfect: boolean;
  is_me: boolean;
};

export type MonthLeaderboardRow = {
  rank: number;
  display_name: string;
  points: number;
  days_played: number;
  is_me: boolean;
};

// RPC AkwaHome Game pas encore dans les types générés
const db = supabase as any;

async function anonymousIdIfGuest(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user ? null : getOrCreateZipAnonymousId();
}

export async function gameStart(game: GameId, puzzleId?: string): Promise<GameStartResult> {
  const { data, error } = await db.rpc('game_start', {
    p_game: game,
    p_anonymous_id: await anonymousIdIfGuest(),
    p_puzzle_id: puzzleId ?? null,
  });
  if (error) throw error;
  return data as GameStartResult;
}

export async function gameFinish(params: {
  sessionId: string;
  path?: string[];
  moves?: number;
  hints?: number;
}): Promise<GameFinishResult> {
  const { data, error } = await db.rpc('game_finish', {
    p_session_id: params.sessionId,
    p_anonymous_id: await anonymousIdIfGuest(),
    p_path: params.path ?? null,
    p_moves: params.moves ?? null,
    p_hints: params.hints ?? 0,
  });
  if (error) throw error;
  return data as GameFinishResult;
}

export async function gameMyStatus(): Promise<GameStatus> {
  const { data, error } = await db.rpc('game_my_status', { p_anonymous_id: await anonymousIdIfGuest() });
  if (error) throw error;
  return data as GameStatus;
}

/** Ajoute au compte les parties jouées sans être connecté sur cet appareil. */
export async function gameClaimAnonymous(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (!data.session?.user) return;
  const anonId = await AsyncStorage.getItem('zip_anonymous_player_id').catch(() => null);
  if (!anonId) return;
  await db.rpc('game_claim_anonymous', { p_anonymous_id: anonId }).then(
    () => undefined,
    () => undefined,
  );
}

export async function gameDayLeaderboard(game: GameId): Promise<DayLeaderboardRow[]> {
  const { data, error } = await db.rpc('game_day_leaderboard', { p_game: game });
  if (error) throw error;
  return (data ?? []) as DayLeaderboardRow[];
}

export async function gameMonthLeaderboard(): Promise<MonthLeaderboardRow[]> {
  const { data, error } = await db.rpc('game_month_leaderboard', {});
  if (error) throw error;
  return (data ?? []) as MonthLeaderboardRow[];
}

export function formatGameTime(ms: number | null | undefined): string {
  if (ms == null) return '—';
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function serverErrorMessage(err: unknown): string {
  const msg = (err as { message?: string })?.message ?? '';
  if (msg.includes('mot inconnu')) return "Un des mots n'est pas dans notre dictionnaire.";
  if (msg.includes('une seule lettre')) return 'Changez une seule lettre à la fois.';
  if (msg.includes('expirée')) return 'Ce défi est terminé. Revenez pour celui du jour.';
  if (msg.includes('pas de grille')) return "Pas de défi Mot à Mot aujourd'hui.";
  return "Impossible d'enregistrer votre partie. Vérifiez votre connexion.";
}
