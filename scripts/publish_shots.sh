#!/usr/bin/env bash
# `mise run shots:publish <PR>`: puts the PNGs of `.shots/` (labels "before" and "after", or any
# other) on the branch `shots/<PR>` of origin and prints markdown for the PR description. The branch
# holds only the pictures (one parentless commit, no history of the project), is never merged and
# stays until the first release: the pictures of the PR are read from it.
# `<PR>` is the number of an existing pull request, and only a checkout of its head branch publishes
# under it: the push replaces the branch, so any other number would replace another PR's pictures.
set -euo pipefail

pr="${1:?usage: publish_shots.sh <PR number>}"
[[ "$pr" =~ ^[0-9]+$ ]] || { echo "'$pr' is not a number: give the number of the pull request" >&2; exit 1; }
root="$(git rev-parse --show-toplevel)"
shots="$root/.shots"
[ -d "$shots" ] || { echo "no $shots: run 'mise run shots' first" >&2; exit 1; }

head="$(cd "$root" && gh pr view "$pr" --json headRefName --jq .headRefName)" || {
  echo "cannot read pull request #$pr: an issue number is refused. Open the PR first (gh pr create) and give its number (gh pr view shows it)" >&2
  exit 1
}
branch="$(git -C "$root" branch --show-current)"
upstream="$(git -C "$root" rev-parse --abbrev-ref '@{upstream}' 2>/dev/null || true)"
if [ "$branch" != "$head" ] && [ "${upstream#origin/}" != "$head" ]; then
  echo "pull request #$pr is of the branch '$head', this checkout is on '${branch:-no branch}': run it in the worktree of that branch, or give the number of your own PR" >&2
  exit 1
fi

origin="$(git -C "$root" remote get-url origin)"
slug="$(printf '%s' "$origin" | sed -E 's#^(https://github.com/|git@github.com:)##; s#\.git$##')"

# A commit with only the pictures, built with a private index (the working tree and the real index of
# the clone stay untouched); the push uses the credentials of this clone.
gitdir="$(git -C "$root" rev-parse --absolute-git-dir)"
GIT_INDEX_FILE="$(mktemp -u "${TMPDIR:-/tmp}/sbf-shots-index.XXXXXX")"
export GIT_INDEX_FILE
trap 'rm -f "$GIT_INDEX_FILE"' EXIT
cd "$shots"
git --git-dir="$gitdir" --work-tree="$shots" add -A -f .
tree="$(git --git-dir="$gitdir" write-tree)"
commit="$(git --git-dir="$gitdir" -c user.name=shots -c user.email=shots@localhost commit-tree "$tree" -m "shots for #$pr")"
git --git-dir="$gitdir" push -q --force origin "$commit:refs/heads/shots/$pr"

(cd "$shots" && find . -name '*.png' | sort) | while read -r file; do
  name="${file#./}"
  echo "![$name](https://github.com/$slug/blob/shots/$pr/$name?raw=true)"
done
