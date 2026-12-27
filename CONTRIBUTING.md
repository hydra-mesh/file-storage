# Contributing to Hydra Mesh File Storage

Use English for code, documentation, examples, pull requests and issues. Keep Unicode fixtures and original measurement records intact.

## Start locally

Use a Git checkout, Node 24 and npm. Run these commands from the repository root.

```sh
npm ci
npx playwright install --with-deps chromium firefox webkit
npm run build
npm run dev
```

Open the development server's `/file-storage/` path. Use a disposable profile for the [benchmark](src/ui/README.md). Never use real customer files or models in tests. Builds replace `dist/` and `lib/`. Only the public files in `lib/` are tracked for direct installation.

## Make a change

1. Edit [the library](src/library/) and update its [contract](src/library/README.md). Keep benchmark adapters separate. Check the [placement decision](DECISIONS.md) before changing default behavior.
2. Add a regression test with a reproducible failure and a clear expected result. Include the seed, engine, OS and minimal synthetic input when reporting an issue.
3. Run `npm run build`, `npm run lint`, `npm test`, `npm run e2e`, `npm run test:consumer` and `npm run test:docs`. Review the generated diff in `lib/`. Keep the public declarations and implementation together. Run [extended tests](docs/testing.md) in a quiet checkout, one workload at a time.
4. Review the packed output with `npm run test:release` on Linux. For a release, follow the [release checklist](docs/releases.md). Report sensitive problems through the [security policy](SECURITY.md).

## Dependencies and workflow maintenance

Keep runtime installation self-contained. Review upstream changes, licenses and lockfile diffs in small groups. Run `npm audit` and verify a clean install. Reinstall browsers after Playwright updates. Review screenshots for each engine and document compatibility changes.

Pin actions to full upstream commit hashes and verify the corresponding tag. Run actionlint on the workflows. Keep default token permissions read-only. Only the release job writes repository content and only the deployment job publishes Pages. Keep secrets out of builds and artifacts.
