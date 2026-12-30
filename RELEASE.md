# Release review

Check the package name `@hmlabs-gaming/hsmp-sdk`, the release version and the maintainer's approval for distribution of generated declarations.

Run npm ci, npm run typecheck, npm test, npm run build and npm run package:check. Review the archive contents, version, changelog, license and dependency lockfile.

For a future trusted publisher, register the exact repository and approved workflow filename in npm. Use a protected GitHub environment, a GitHub-hosted runner, a current supported Node and npm CLI, read-only repository permissions and OIDC id-token write permission exclusively for the publishing job. Validate provenance and approval gates before enabling it. Keep registry tokens out of the workflow. No publishing job is configured.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).
