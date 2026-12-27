# Release and rollback

GitHub Releases distributes the package. The workflow never publishes to the npm registry. The website follows the most recent verified main build.

## Prepare

1. Start from current main. Review the API, supported browsers, on-disk compatibility and provider contract. Use a patch for compatible fixes, a minor for compatible additions and a major for breaking changes.
2. Run `npm version 1.0.1 --no-git-tag-version` with the intended version. Update the versioned documentation links and install URL in README.md and add the matching version at the top of CHANGELOG.md with upgrade notes.
3. Run `npm ci`, install Playwright browsers, build, review the public files in lib and run the [test matrix](testing.md). Run `npm audit`. Check GitHub Actions with actionlint. Run `npm run test:release` on Linux. Inspect the archives, SHA256SUMS and notes under release/.
4. Test the exact tarball with `HYDRA_TARBALL="$(echo release/*.tgz)" npm run test:consumer`. Stage reviewed changes including generated public files. Recheck the remote head before pushing. Use exactly `Release v1.0.1` as the entire commit message with the actual version. Do not pre-create a tag.

## Publish and verify

The main push workflow builds in a clean checkout, compares tracked outputs, checks the package inventory and exercises the tarball. Once verification and Pages deployment succeed, the release job checks both archive versions, SHA-256 sums, the current main SHA and tag availability. It publishes only for the matching release commit. Normal pushes update Pages without publishing a release.

Download into an empty directory on Linux.

```sh
gh release download v1.0.0 --repo hydra-mesh/file-storage
sha256sum --check SHA256SUMS
npm install ./hydra-mesh-file-storage-1.0.0.tgz
```

Check the published tag points to the tested commit. Test the downloaded tarball and [live site](testing.md). A checksum checks bytes against the list. Trust in that list depends on the distribution channel.

## Recover

Inspect the first failed step, workflow permissions, draft releases and existing tags before retrying. Never move a public tag or replace published assets. If an issue reaches users, document the affected release and pin a previous verified version where available. Restore data from an independent backup if necessary. Revert website changes with a new commit. Publish corrections under a new version.
