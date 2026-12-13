#!/usr/bin/env bash
# Run from the repository root. Only visual is split within a file.
set -euo pipefail
export LC_ALL=C
shopt -s nullglob
# The two visual jobs use complementary filters on the same top-level tests.
# Historical CI and per-test timing estimates are recorded in REPORT.md (r127).
visual_group='(visual regression:|announce banner:)'
filters=()
case "$1" in
  visual-scenes) filters=("--test-name-pattern=^$visual_group") ;;
  visual-ui) filters=("--test-name-pattern=^(?!${visual_group})") ;;
esac
files=()
logic_index=0
for file in tests/*.test.mjs; do
  case "$file" in
    tests/visual.test.mjs)
      [[ $1 == visual-scenes || $1 == visual-ui ]] || continue
      target=$1 ;;
    tests/skill-vfx-chengyaojin.test.mjs) target=vfx-chengyaojin ;;
    tests/skill-vfx-fanwang.test.mjs) target=vfx-fanwang ;;
    tests/skill-vfx-jingke-liguang.test.mjs) target=vfx-jingke-liguang ;;
    tests/skill-vfx-consistency-viewports.test.mjs) target=vfx-consistency-viewports ;;
    # Keep new skill suites in the full matrix until explicitly split.
    tests/skill-vfx-*.test.mjs) target=vfx-consistency ;;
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
if [[ ${2:-} == --list ]]; then
  printf '%s\n' "${files[@]}"
  if (( ${#filters[@]} )); then printf '%s\n' "${filters[@]}" >&2; fi
  exit 0
fi
printf 'Shard %s (%d files)\n' "$1" "${#files[@]}" >&2
printf '  %s\n' "${files[@]}" >&2
shift
exec node --test --test-reporter=tap "${filters[@]}" "$@" "${files[@]}"
