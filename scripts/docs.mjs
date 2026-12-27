import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path/posix";
import assert from "node:assert/strict";
const files = new Set(
  execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean),
);
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const shipped = new Set([...pkg.files, "README.md", "package.json"]);
const base =
  "https://github.com/hydra-mesh/file-storage/blob/v" + pkg.version + "/";
const errors = [];
let count = 0;
for (const file of files) {
  if (!file.endsWith(".md")) continue;
  const doc = readFileSync(file, "utf8").replace(/^```[^\n]*\n[^]*?^```/gm, "");
  for (const [, target] of doc.matchAll(/\]\(([^)\s]+)\)/g)) {
    const [path, fragment] = target.split("#");
    const internal = path.startsWith(base);
    if (!internal && /^[a-z]+:/i.test(path)) continue;
    const dest = internal
      ? path.slice(base.length)
      : path
        ? join(dirname(file), path)
        : file;
    if (
      !files.has(dest) &&
      ![...files].some((x) => x.startsWith(dest.replace(/\/$/, "") + "/"))
    )
      errors.push({ file, target, dest });
    else if (!internal && shipped.has(file) && !shipped.has(dest))
      errors.push({ file, target, reason: "missing from tarball" });
    else if (
      fragment &&
      dest.endsWith(".md") &&
      !file.startsWith("research/")
    ) {
      const headings = [
        ...readFileSync(dest, "utf8").matchAll(/^#+ (.+)$/gm),
      ].map(([, h]) =>
        h
          .toLowerCase()
          .replace(/[^\p{L}\p{N} _-]/gu, "")
          .replaceAll(" ", "-"),
      );
      if (!headings.includes(fragment))
        errors.push({ file, target, reason: "unknown heading" });
    }
    count++;
  }
}
assert.deepEqual(errors, []);
console.log("Checked", count, "documentation links");
