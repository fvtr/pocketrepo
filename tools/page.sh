#!/bin/sh
# The web page is this repository in one file: the same commits as main, so whoever saves and clones it has this repository.
# It lives alone on the branch gh-pages, otherwise every new version of it would contain the one before.
#   tools/page.sh && git push origin gh-pages
set -eu
cd "$(dirname "$0")/.."
cargo build --release --locked --quiet
dir=$(mktemp -d)
target/release/pocketrepo --branch main -o "$dir/index.html" .
git clone -q "$dir/index.html" "$dir/clone"
[ "$(git -C "$dir/clone" rev-parse HEAD)" = "$(git rev-parse main)" ] || { echo "the file holds another commit than main"; exit 1; }
page=$(git hash-object -w "$dir/index.html") none=$(printf '' | git hash-object -w --stdin)
tree=$(printf '100644 blob %s\t.nojekyll\n100644 blob %s\tindex.html\n' "$none" "$page" | git mktree)
if last=$(git rev-parse -q --verify refs/heads/gh-pages); then
  [ "$(git rev-parse "$last^{tree}")" != "$tree" ] || { echo "nothing new"; rm -rf "$dir"; exit 0; }
  made=$(git commit-tree "$tree" -p "$last" -m "The page for $(git rev-parse --short main)")
else
  made=$(git commit-tree "$tree" -m "The page for $(git rev-parse --short main)")
fi
git update-ref refs/heads/gh-pages "$made"
rm -rf "$dir"
echo "gh-pages is at $(git rev-parse --short gh-pages), the page for $(git rev-parse --short main)"
