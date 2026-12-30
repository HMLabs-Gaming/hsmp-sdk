# Publishing a release

## Prepare the version

1. Update the changelog and run `npm version patch --no-git-tag-version` (or use `minor` or `major`). This updates both package files.
2. Run `npm ci`, `npm run typecheck`, `npm test`, `npm run build` and `npm run package:check`. Review the archive and commit and push the changes.
3. Publish a stable GitHub Release from that commit. For package version `0.3.2`, use tag `v0.3.2` or `0.3.2`. Drafts, pre-releases and tag pushes alone do not publish to npm.

## Automatic publication

The [publish workflow](./.github/workflows/publish.yml) checks the package name and tag before installing dependencies. A mismatch fails the verification job and skips publishing. A matching release runs the checks and passes the tested archive to a separate publishing job. Only this job receives OIDC permission. It publishes to `latest` with no stored npm token.

The npm trusted publisher must reference `HMLabs-Gaming/hsmp-sdk` and `publish.yml` with permission for `npm publish`. Only trusted maintainers should publish releases. Check the Actions run and use `npm view @hmlabs-gaming/hsmp-sdk version --prefer-online` to confirm availability. npm may take a few minutes to process a version. Never reuse an already published version.

See [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).
