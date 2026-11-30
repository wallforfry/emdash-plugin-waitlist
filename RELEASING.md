# Releasing

Pushing a tag `vX.Y.Z` runs `.github/workflows/release.yml`: the CI workflow first, then `npm publish` through
npm trusted publishing (OIDC, no token stored anywhere, provenance attached by npm), then a GitHub release whose
notes are the matching section of `CHANGELOG.md`.

The workflow refuses to publish when the tag is not `v` followed by the `package.json` version, or when
`CHANGELOG.md` has no section for that version or still marks it `unreleased`. A version already on npm is not
published again, and the run goes on to the GitHub release.

## One-time setup

npm can only attach a trusted publisher to a package that already exists: "The package you're configuring must
already exist on the npm registry" ([`npm trust`](https://docs.npmjs.com/cli/v11/commands/npm-trust/)). The first
version is therefore published by hand.

1. In `CHANGELOG.md`, replace `## 0.1.0 (unreleased)` with `## 0.1.0 (YYYY-MM-DD)` and commit it on `main`.
2. From a clean checkout of `main`, logged in with `npm login`:

   ```sh
   pnpm install --frozen-lockfile
   npm publish --access public
   ```

   `prepack` builds `dist` first.

3. On GitHub, in **Settings > Environments**, create the environment `npm`. Restricting its deployment tags to
   `v*.*.*` keeps any other ref from publishing.
4. Tag that commit and push the tag: `git tag v0.1.0 && git push origin v0.1.0`. The release workflow finds
   0.1.0 already on npm, skips the publish and creates the GitHub release.
5. When the next release is ready, and not before (see the note below), open the package on npmjs.com, then
   **Settings > Trusted publishing**, choose **GitHub Actions** and enter:

   | Field             | Value                    |
   | ----------------- | ------------------------ |
   | Organization/user | `wallforfry`             |
   | Repository        | `emdash-plugin-waitlist` |
   | Workflow filename | `release.yml`            |
   | Environment       | `npm`                    |

   With npm 11.15.0 or later, the command line does the same:
   `npm trust github emdash-plugin-waitlist --repo wallforfry/emdash-plugin-waitlist --file release.yml --env npm --allow-publish`.

6. In the same settings, under **Publishing access**, select **Require two-factor authentication and disallow
   tokens**. From then on only the workflow can publish.

A new trusted publisher must publish once within two days, or it expires and has to be deleted and created
again ([trusted publishers](https://docs.npmjs.com/trusted-publishers/)). Add it on the day the next release is
tagged.

## Each release

1. Move the entries under a new `## X.Y.Z (YYYY-MM-DD)` heading in `CHANGELOG.md` and commit.
2. Bump the version, which creates the commit and the tag `vX.Y.Z`:

   ```sh
   npm version patch   # or minor, or major
   ```

3. Push the commit and the tag:

   ```sh
   git push --follow-tags
   ```

4. Follow the **Release** run in the Actions tab. When it is green the version is on npm with provenance, and
   the GitHub release exists.

If the run fails before `npm publish`, fix the cause, delete the tag (`git push origin :vX.Y.Z` and
`git tag -d vX.Y.Z`), and tag again. If it fails after, rerun the failed job: the publish is skipped and the
release is created.
