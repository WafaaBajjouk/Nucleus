#!/usr/bin/env sh
# Build the release file from one commit (default HEAD) and print its SHA-256.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
revision=$(git rev-parse --verify "${1:-HEAD}^{commit}")
version=$(git show "$revision:project/package.json" |
  node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')
name="nucleus-$version"
mkdir -p project/dist
file="project/dist/$name.tar"
# Only committed files go in, so local edits cannot leak into a release.
# The prefix is not added to a virtual file, so its full path is given.
git archive --format=tar --prefix="$name/" \
  --add-virtual-file="$name/project/release.json:{\"revision\":\"$revision\"}" \
  -o "$file" "$revision"
node -e '
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const [file, revision] = process.argv.slice(1);
console.log("artifact=" + file);
console.log("revision=" + revision);
console.log("sha256=" + createHash("sha256").update(readFileSync(file)).digest("hex"));
' "$file" "$revision"
