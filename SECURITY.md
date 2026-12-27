# Security policy

## Report a security issue

[Open an issue](https://github.com/hydra-mesh/file-storage/issues/new) with a short description of the impact, the affected version or commit, and your browser or build environment. Include a minimal example using dummy data if it is safe to share.

**Issues are public.** Leave out credentials, personal information, private files and details that could put users at risk. If the details are sensitive, open a short issue with the affected component and version only.

## Supported versions

Security fixes target the latest stable release on the 1.x line. Upgrade to the latest patch and use the exact release tag or commit in production. Review [release notes](CHANGELOG.md) for fixes and migration guidance.

## Using the library safely

Use a trusted HTTPS origin. Any script on that origin may access the data. A namespace provides logical separation only. Keep credentials and encryption keys out of untrusted scripts, test reports and examples.

Treat incoming files as untrusted bytes. Validate the expected manifest, size, source, destination and permissions before importing or sharing an asset. Never execute arbitrary uploaded content. A stored fingerprint detects accidental changes relative to the stored version. A party with write access to both data and catalog can alter both. Keep a separate backup and test restoration.
