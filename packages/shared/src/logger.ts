/** Niveaux de journalisation disponibles pour les événements techniques. */
export type LogLevel = "debug" | "info" | "warn" | "error";

/** Valeurs autorisées dans le contexte structuré d'un journal. */
export type LogValue =
  | boolean
  | null
  | number
  | string
  | readonly LogValue[]
  | { readonly [key: string]: LogValue };

/** Contexte structuré qui ne doit contenir aucune donnée secrète. */
export type LogContext = Readonly<Record<string, LogValue>>;

/** Erreur nettoyée avant d'être transmise au journal. */
export interface LogError {
  /** Code stable permettant de regrouper les erreurs sans exposer leur détail. */
  readonly code?: string;
  /** Nom technique non sensible de l'erreur. */
  readonly name?: string;
  /** Message nettoyé, dépourvu de secret et de données en clair. */
  readonly message: string;
}

/** Événement prêt à être envoyé à une implémentation de journalisation. */
export interface LogEvent {
  /** Nom stable de l'événement, par exemple `mls.commit.accepted`. */
  readonly event: string;
  /** Métadonnées techniques autorisées pour cet événement. */
  readonly context?: LogContext;
  /** Erreur préalablement nettoyée, si l'événement représente un échec. */
  readonly error?: LogError;
}

/**
 * Contrat de journalisation injectable dans les packages client et serveur.
 *
 * L'implémentation doit refuser ou nettoyer toute donnée sensible. Les appels
 * reçoivent uniquement des événements structurés et des valeurs autorisées par
 * `LogContext` ; ils ne doivent jamais recevoir de clé privée, de secret, de
 * message en clair ou d'objet `Error` brut.
 */
export interface Logger {
  /** Indique si les événements de debug sont activés. */
  readonly isDebugEnabled?: boolean;

  /** Journalise un événement destiné au diagnostic de développement. */
  debug(event: LogEvent): void;

  /** Journalise un événement normal du fonctionnement du système. */
  info(event: LogEvent): void;

  /** Journalise une situation inhabituelle mais récupérable. */
  warn(event: LogEvent): void;

  /** Journalise un échec après nettoyage de son erreur et de son contexte. */
  error(event: LogEvent): void;
}

/** Implémentation silencieuse utile comme valeur par défaut et dans les tests. */
export const noopLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
