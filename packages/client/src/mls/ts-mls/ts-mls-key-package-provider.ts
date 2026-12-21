import {
  DEFAULT_MLS_CIPHERSUITE,
  KeyPackageError,
  type GeneratedKeyPackage,
  type MlsKeyPackageProvider,
} from "@unchatjs/shared";

/**
 * Fournisseur de KeyPackages basé sur ts-mls.
 *
 * Squelette : la génération réelle via `generateKeyPackage` de ts-mls sera
 * branchée une fois le contexte ciphersuite initialisé de façon stable.
 */
export class TsMlsKeyPackageProvider implements MlsKeyPackageProvider {
  public readonly ciphersuite = DEFAULT_MLS_CIPHERSUITE;

  public async generate(_input: { credential: unknown }): Promise<GeneratedKeyPackage> {
    throw new KeyPackageError(
      "INVALID_INPUT",
      "TsMlsKeyPackageProvider.generate n'est pas encore branché sur ts-mls",
    );
  }

  public async validate(_input: {
    credential: unknown;
    publicPackage: Uint8Array;
    privatePackage: Uint8Array;
  }): Promise<void> {
    throw new KeyPackageError(
      "INVALID_INPUT",
      "TsMlsKeyPackageProvider.validate n'est pas encore branché sur ts-mls",
    );
  }
}
