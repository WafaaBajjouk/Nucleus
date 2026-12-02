#!/usr/bin/env sh
# The gate: every check must pass before a change is merged or packaged.
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

echo '== generated or private files are not tracked =='
tracked=$(git ls-files | grep -E '(^|/)(node_modules|dist|coverage|\.nucleus)/|(^|/)\.env$' || true)
if [ -n "$tracked" ]; then
  printf 'BLOCK: these files must not be tracked:\n%s\n' "$tracked" >&2
  exit 1
fi

cd project
echo '== JavaScript syntax =='
git ls-files '*.cjs' | while IFS= read -r file; do node --check "$file"; done
git ls-files '*.js' | grep -v -E '^(examples/|server\.js$)' |
  while IFS= read -r file; do
    node --input-type=module --check < "$file" ||
      node --input-type=commonjs --check < "$file"
  done

echo '== clean install and tests =='
npm ci --no-audit --no-fund
npm test
npm run test:examples
echo 'PASS: all checks passed.'
