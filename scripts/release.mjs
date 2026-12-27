// Build and inspect both release formats on Linux before allowing publication.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  copyFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const run = (bin, args, cwd = ".") =>
  execFileSync(bin, args, { cwd, encoding: "utf8" }).trim();
const read = (path) => readFileSync(path, "utf8");
const manifest = JSON.parse(read("package.json"));
const lock = JSON.parse(read("package-lock.json"));
const { version, name } = manifest;
assert.equal(name, "@hydra-mesh/file-storage");
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(lock.version, version);
assert.equal(lock.packages[""].version, version);
assert.equal(manifest.license, "MIT");
assert.equal(lock.packages[""].license, "MIT");
assert.ok(!manifest.private);
assert.ok(!manifest.dependencies);
assert.equal(manifest.exports["."].import, "./lib/index.js");
assert.equal(manifest.exports["."].types, "./lib/index.d.ts");
const base = "hydra-mesh-file-storage-" + version;
const archive = base + ".tgz";
assert.ok(
  read("README.md").includes("/releases/download/v" + version + "/" + archive),
);
const section = read("CHANGELOG.md").split("\n## ")[1];
assert.equal(section.split("\n")[0], version);
const files = [
  "LICENSE",
  "README.md",
  "package.json",
  "src/library/README.md",
  "THIRD_PARTY.md",
  "CHANGELOG.md",
  "SECURITY.md",
  "lib/index.js",
  "lib/contract.d.ts",
  "lib/index.d.ts",
].sort();
const out = resolve("release");
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), "hm-release-"));
try {
  const [pack] = JSON.parse(
    run("npm", [
      "pack",
      "--json",
      "--ignore-scripts",
      "--pack-destination",
      work,
    ]),
  );
  assert.equal(pack.filename, archive);
  assert.deepEqual(pack.files.map((x) => x.path).sort(), files);
  run("tar", ["-xzf", archive], work);
  for (const file of files)
    assert.ok(
      readFileSync(file).equals(readFileSync(join(work, "package", file))),
      file,
    );
  const zip = base + ".zip";
  run("zip", ["-q", "-X", join(work, zip), ...files], join(work, "package"));
  assert.deepEqual(run("unzip", ["-Z1", zip], work).split("\n").sort(), files);
  run("unzip", ["-q", zip, "-d", "expanded"], work);
  for (const file of files)
    assert.ok(
      readFileSync(file).equals(readFileSync(join(work, "expanded", file))),
      file,
    );
  const sums = [archive, zip].map((file) => {
    const path = join(work, file);
    copyFileSync(path, join(out, file));
    return (
      createHash("sha256").update(readFileSync(path)).digest("hex") +
      "  " +
      file
    );
  });
  writeFileSync(join(out, "SHA256SUMS"), sums.join("\n") + "\n");
  writeFileSync(
    join(out, "notes.md"),
    section.slice(version.length).trim() + "\n",
  );
  console.log(sums.join("\n"));
} finally {
  rmSync(work, { recursive: true, force: true });
}
