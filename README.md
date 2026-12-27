# Hydra Mesh File Storage

Store files in a browser and open model files owned by other libraries through one API. The library keeps small files in IndexedDB and streams large files to the Origin Private File System (OPFS). You can share an existing file without copying it into another cache.

[API guide](src/library/README.md) · [Releases](https://github.com/hydra-mesh/file-storage/releases) · [Browser benchmark](https://hydra-mesh.github.io/file-storage/) · [Test results](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/docs/testing.md)

## Install

Use the versioned package from GitHub Releases with a browser bundler. The package includes an ES module, TypeScript declarations and the bundled idb helper. No registry login is required.

```sh
npm install https://github.com/hydra-mesh/file-storage/releases/download/v1.0.0/hydra-mesh-file-storage-1.0.0.tgz
```

For offline use, download the tarball and [check its SHA-256 digest](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/docs/releases.md). For a browser without a bundler, serve the ZIP's `lib/index.js` on your origin and use its URL in the import below. The package is distributed through GitHub Releases.

## Save and read a file

Use HTTPS or localhost. This example runs as a browser module in JavaScript or TypeScript.

```ts
import { createFileStorage } from "@hydra-mesh/file-storage";

const storage = await createFileStorage({ namespace: "demo" });
try {
  const entry = await storage.save("notes", new Blob(["Hello Hydra"]));
  const text = await storage.withFile(entry, file => file.text());
  console.log(text);
} finally {
  await storage.close();
}
```

The same namespace on the same origin reopens the collection. Saving an existing key replaces its visible version. Pass `expectedVersion: null` for create-only writes or a version string for conditional updates across tabs.

| Input | Default location |
| --- | --- |
| Blob, File or Uint8Array up to and including 256 KiB | IndexedDB |
| Larger values, streams or random-access requests | OPFS |
| Assets exposed by a registered provider | Original provider |

Use [the provider contract](src/library/README.md#external-assets) to expose models from a runtime. The application supplies the provider, transport and recipient checks. Before sharing sensitive local files, run `await storage.verify(entry)` and pass that same entry to `withFile`.

## Browser requirements and limits

A secure context with working OPFS writes, IndexedDB, Web Locks, Web Crypto and Web Streams is required. Private browsing and device policies may restrict access. Handle [StorageError codes](src/library/README.md#errors) at startup and during use. Browser quotas, eviction and user actions can remove data. Keep an independent copy of anything irreplaceable.

The [benchmark](https://hydra-mesh.github.io/file-storage/) compares experimental adapters in isolated test storage. It uses synthetic data. See the [placement decision](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/DECISIONS.md) before extrapolating results to the library.

## Project

- [Contribute and build](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/CONTRIBUTING.md) · [Test matrix](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/docs/testing.md) · [Heap measurements](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/docs/endurance.md)
- [Changes](CHANGELOG.md) · [Release and rollback](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/docs/releases.md) · [Security](SECURITY.md)
- [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY.md) · [Research archive](https://github.com/hydra-mesh/file-storage/blob/v1.0.0/research/README.md)
