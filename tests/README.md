# Organisation des tests

| Catégorie        | Répertoire             | Statut initial                   |
| ---------------- | ---------------------- | -------------------------------- |
| Unitaires        | `tests/unit/`          | Infrastructure initiale en place |
| Intégration      | `tests/integration/`   | À implémenter                    |
| Conformité       | `tests/conformance/`   | À implémenter                    |
| Interopérabilité | `tests/interop/`       | À implémenter                    |
| Sécurité         | `tests/security/`      | À implémenter                    |
| Multi-runtime    | `tests/multi-runtime/` | À implémenter                    |
| Navigateur réel  | `tests/browser/`       | Configuration initiale en place  |

Les commandes ciblées signalent une catégorie sans test par un code de sortie
non nul. Une catégorie non implémentée ne doit donc pas être confondue avec une
catégorie validée.
