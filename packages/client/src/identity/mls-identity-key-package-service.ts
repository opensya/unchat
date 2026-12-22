import {
  type BusinessIdentity,
  type KeyPackageIdSource,
  type MlsCredential,
} from "@unchatjs/shared";

import {
  MlsKeyPackageService,
  type MlsKeyPackageServiceOptions,
} from "../key-package/mls-key-package-service.js";
import {
  TsMlsKeyPackageProvider,
  type TsMlsKeyPackageProviderOptions,
} from "../mls/ts-mls/ts-mls-key-package-provider.js";
import { MlsIdentityStore } from "./mls-identity-store.js";

export interface MlsIdentityKeyPackageServiceOptions<KeyHandle> extends Omit<
  MlsKeyPackageServiceOptions<MlsCredential<KeyHandle>>,
  "verifyCredential" | "idSource"
> {
  /** Store qui vérifie les Credentials avant toute génération ou validation. */
  readonly identityStore: MlsIdentityStore<KeyHandle>;
  readonly idSource: KeyPackageIdSource;
  /** Vérification supplémentaire de l'identité métier attendue. */
  readonly expectedBusinessIdentity?: BusinessIdentity;
  /** Encodage extensible de l'identité portée par la Credential MLS. */
  readonly identityOf?: TsMlsKeyPackageProviderOptions<MlsCredential<KeyHandle>>["identityOf"];
}

/**
 * Service de KeyPackages relié au store d'identités local.
 *
 * La première version encode uniquement `deviceId` dans la Credential MLS.
 * `identityOf` permet d'ajouter d'autres données sans modifier le cycle de vie
 * des KeyPackages ni l'API du moteur MLS.
 */
export class MlsIdentityKeyPackageService<KeyHandle> extends MlsKeyPackageService<
  MlsCredential<KeyHandle>
> {
  public constructor(options: MlsIdentityKeyPackageServiceOptions<KeyHandle>) {
    const provider = new TsMlsKeyPackageProvider<MlsCredential<KeyHandle>>(
      options.identityOf === undefined ? {} : { identityOf: options.identityOf },
    );

    const serviceOptions: MlsKeyPackageServiceOptions<MlsCredential<KeyHandle>> = {
      idSource: options.idSource,
      verifyCredential: async (credential) => {
        await options.identityStore.validateCredential(
          credential,
          options.expectedBusinessIdentity,
        );
      },
      ...(options.now === undefined ? {} : { now: options.now }),
      ...(options.packageTtlMs === undefined ? {} : { packageTtlMs: options.packageTtlMs }),
    };

    super(provider, serviceOptions);
  }
}
