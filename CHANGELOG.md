# Changelog

## 1.0.0

First stable browser release. Install the versioned tarball with npm or serve the ES module from the ZIP. Both archives include TypeScript declarations and the MIT license.

- Store small whole files in IndexedDB and stream larger files to OPFS. Use conditional writes and versioned reads across tabs.
- Check stored data with `verify` and hold a local read lock during transfers with `withFile`.
- Register model providers without duplicating their files. The application supplies runtime integrations.
- Includes an English guide, verified package examples, and release checks for both archives.

**Upgrading from 0.2.0** — Keep the same namespace. The storage format and runtime bundle are unchanged. Reopen older tabs to use the current code. Files from 0.1 remain readable, but explicit verification requires rewriting from a trusted source. Back up irreplaceable files before upgrading.

## 0.2.0

Internal qualification build. Added integrity checks, cancellation of pending provider reads, long-key compatibility and safer journal cleanup. Fixed cases where a malformed reference could remove another file.

## 0.1.0

Internal prototype of the versioned storage API, provider contract and placement policy.
