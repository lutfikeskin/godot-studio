# Decision log

Record consequential product and engineering choices here. This is not a changelog: include what we chose, why and where the boundary lies.

## Repository and workflow · following 9ef2874

- **English repository, localized product.** English documentation and commit messages keep development accessible. Turkish UI strings and sample data stay intact so the working app and tests do not change language by accident. Full UI localization is a separate design choice.
- **Real screenshots, not mockups.** Capture the demo and a disposable project through a headless Pi harness. Review screenshots before publishing and retain historic evidence under its original filenames. Do not expose a real workspace, desktop, account details or filesystem paths in the gallery.
- **One verified increment per checkpoint.** Apply the [phase loop](../CONTRIBUTING.md) before starting the next change. A passing test is evidence for its scenario only. Live installation is distinct from committing source.
