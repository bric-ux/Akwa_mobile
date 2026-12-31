/**
 * Chargement partagé d'une liste d'identifiants (favoris) : toutes les cartes à l'écran
 * utilisent la même demande, au lieu d'en envoyer une chacune.
 * La liste est relue au plus toutes les `ttlMs`, au changement de compte, ou avec `force`.
 */
export function createSharedIdLoader(
  fetchIds: (userId: string) => Promise<string[]>,
  apply: (ids: Set<string>) => void,
  ttlMs = 5 * 60 * 1000,
  now: () => number = Date.now,
) {
  let generation = 0;
  let loaded: { userId: string; at: number } | null = null;
  let pending: { userId: string; promise: Promise<void> } | null = null;

  /** Annule la demande en cours et oublie l'état chargé (déconnexion, favori modifié à l'instant). */
  const invalidate = () => {
    generation += 1;
    loaded = null;
    pending = null;
  };

  const load = (userId: string, force = false): Promise<void> => {
    if (!force) {
      if (pending?.userId === userId) return pending.promise;
      if (loaded?.userId === userId && now() - loaded.at < ttlMs) return Promise.resolve();
    }
    const mine = ++generation;
    const promise = fetchIds(userId)
      .then((ids) => {
        if (mine !== generation) return; // réponse dépassée (autre compte, favori modifié)
        loaded = { userId, at: now() };
        apply(new Set(ids));
      })
      .finally(() => {
        if (mine === generation) pending = null;
      });
    pending = { userId, promise };
    return promise;
  };

  return { load, invalidate };
}
