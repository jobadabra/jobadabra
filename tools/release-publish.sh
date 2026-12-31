#!/usr/bin/env bash
# Publishes a desktop release from either build lane, and carries the last Windows installer over to a release whose Windows build failed.
#   tools/release-publish.sh publish <tag>             makes the draft a public pre-release; already public (the other lane did it) is done
#   tools/release-publish.sh carry-windows <version>   never replaces the stable name when this version's own installer is on the release
# Guarded by tests/tooling/release/test_release_publish.py. Needs gh and GH_TOKEN; GITHUB_REPOSITORY names the repository.
# Why (31 Dec 2026, beta 0.9.120, run 52931078629): both lanes published in the same second, gh said "release not found" on Windows, and the fallback then put
# 0.9.119's installer under Jobadabra-windows-x64.exe although 0.9.120's was already there.
set -euo pipefail
mode=${1:?publish|carry-windows}; third=${2:?tag or version}
export GH_REPO="${GH_REPO:-$GITHUB_REPOSITORY}"
wait_seconds=${RELEASE_RETRY_SECONDS:-5}

retry() {   # up to 4 tries, a short wait between
  local try
  for try in 1 2 3 4; do
    "$@" && return 0
    [ "$try" = 4 ] || sleep "$wait_seconds"
  done
  return 1
}

publish_once() {
  gh release edit "$third" --draft=false --prerelease && return 0
  [ "$(gh release view "$third" --json isDraft -q .isDraft 2>/dev/null)" = false ] && echo "release $third is already public"
}

assets=''
read_assets() { assets=$(gh release view "desktop-v$third" --json assets -q '.assets[].name'); }
has() { grep -qx "$1" <<<"$assets"; }

case $mode in
  publish)
    retry publish_once || { echo "release $third could not be published" >&2; exit 1; } ;;
  carry-windows)
    own="Jobadabra-$third-x64.exe"; stable=Jobadabra-windows-x64.exe
    # not knowing what the release holds is not leave to overwrite it
    retry read_assets || { echo "::warning::Windows build failed and desktop-v$third could not be read: nothing carried over."; exit 0; }
    if has "$own"; then
      if ! has "$stable"; then
        gh release download "desktop-v$third" -p "$own" -D own
        cp "own/$own" "own/$stable"
        gh release upload "desktop-v$third" "own/$stable"
      fi
      echo "::warning::Windows build failed after its installer was uploaded; desktop-v$third keeps its own."
      exit 0
    fi
    prev=$(gh api "repos/$GITHUB_REPOSITORY/releases?per_page=30" \
      -q '[.[] | select(.draft | not) | select(.tag_name != "desktop-v'"$third"'") | select(any(.assets[]; .name == "Job-Pilotto-windows-x64.exe" or .name == "Jobadabra-windows-x64.exe"))][0].tag_name')
    if [ -n "$prev" ]; then
      # whichever generic name that release has (a release before 25 Oct 2026 has only Job-Pilotto-*), uploaded only as Jobadabra-* (owner, 31 Oct 2026: "We want only Jobadabra")
      gh release download "$prev" -p Jobadabra-windows-x64.exe -p Job-Pilotto-windows-x64.exe -D previous
      [ -f previous/Jobadabra-windows-x64.exe ] || mv previous/Job-Pilotto-windows-x64.exe previous/Jobadabra-windows-x64.exe
      gh release upload "desktop-v$third" previous/Jobadabra-windows-x64.exe --clobber
      echo "::warning::Windows build failed; desktop-v$third carries the Windows installer from $prev."
    else
      echo "::warning::Windows build failed and no earlier release has a Windows installer."
    fi ;;
  *) echo "usage: $0 publish <tag> | carry-windows <version>" >&2; exit 2 ;;
esac
