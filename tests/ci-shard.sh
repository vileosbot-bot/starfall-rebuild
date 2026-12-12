#!/usr/bin/env bash
# Run from the repository root. Keep each file (including mixed suites) intact.
set -euo pipefail
export LC_ALL=C
shopt -s nullglob
files=()
logic_index=0
for file in tests/*.test.mjs; do
  case "$file" in
    tests/visual.test.mjs) target=visual ;;
    tests/skill-vfx-*.test.mjs) target=vfx ;;
    *)
      # Includes dynamic imports such as the one in sim.test.mjs.
      source_text=$(<"$file")
      if [[ $source_text == *browser-harness.mjs* || $source_text == *playwright* ]]; then
        target=game
      else
        target=logic-$((logic_index % 2 + 1))
        ((++logic_index))
      fi
      ;;
  esac
  if [[ $target == "$1" ]]; then
    files+=("$file")
  fi
done

if (( ${#files[@]} == 0 )); then
  echo "::error::No test files for shard $1" >&2
  exit 1
fi
printf 'Shard %s (%d files)\n' "$1" "${#files[@]}" >&2
printf '  %s\n' "${files[@]}" >&2
shift
exec node --test --test-reporter=tap "$@" "${files[@]}"
