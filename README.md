# pocketrepo

Your whole git repository in one html file. Double-click it to read it, `git clone` it to work on it.

![cloning ripgrep.html, then reading the same file in a browser](assets/pocketrepo.gif)

```sh
$ pocketrepo ~/src/ripgrep
ripgrep.html  6.8 MB: 2,389 commits, 1 branch, 275 tags

$ git clone ripgrep.html ripgrep
Cloning into 'ripgrep'...
```

No server, no network, no second file. It opens from a USB stick or the Downloads folder, and it is still a
repository there.

**[This repository as such a file](https://fvtr.github.io/pocketrepo/)**: look around in it, save it, clone it.

## install

[Download it](https://github.com/fvtr/pocketrepo/releases/latest) for Windows, macOS or Linux, or build it:

```sh
cargo install --git https://github.com/fvtr/pocketrepo
```

It needs `git` in your `PATH`. The program is about 650 kB and has no dependencies. The downloads aren't signed, so
Windows and macOS ask before they start it the first time.

## what the page does

- files with highlighting, rendered READMEs, images
- the history of the branch, of a folder, of one file, also across renames
- a slider under every file that goes through all its versions
- blame, and blame before that commit
- commits as diffs, against each parent of a merge
- search in the files of any commit and in commit messages
- any version as a zip, any file as it was
- keys: `t` finds a file, `?` lists the rest

Links work: `ripgrep.html#/13.0.0/crates/core/main.rs:20-31` opens those lines at that tag.

## options

```sh
pocketrepo --branch main          # only this branch, and the tags on it
pocketrepo --all                  # every ref, also remote branches and notes, not the stash
pocketrepo --since "1 year ago"   # only newer commits. to read, git can't clone it
pocketrepo -o handover.html
```

The file holds everything that was ever committed to the branches you put in, also what you deleted later. So the
program looks for keys and passwords first, in old versions too, and stops if it finds something. `--anyway` writes the
file regardless. It knows common shapes of keys and no more than that. Don't rely on it.

## how it works

`git clone` accepts a [bundle](https://git-scm.com/docs/gitformat-bundle): a few lines of text with the names of the
branches, then a pack with all objects. A browser accepts nearly anything as html.

The header of a bundle lists refs, one a line. The first one here is called

```
<meta/charset=latin1><body/hidden><!--
```

which git allows as a name and doesn't care about when it clones. A browser reads it as html: it sets the encoding and
opens a comment that swallows the rest of the header. The first object in the pack is a blob that holds the page. Git
compresses objects with zlib, and zlib may also store bytes as they are, so the page stands there readable. It ends in
`<plaintext>`, a tag from the first years of html that turns everything after it into text. That is the rest of the
pack, byte for byte as git wrote it.

The page then has to get those bytes back out of its own text, because a page from the disk may not read files, not
even itself. Browsers turn every CR into LF and every NUL into U+FFFD on the way. NUL is easy to undo. For the line ends
there is a second blob with two bits for each. After that it's git in JavaScript: unzip, apply deltas, walk commits,
diff, blame. The history isn't unpacked until you look at it.

`git fsck` in a clone mentions one dangling blob. That's the page.

## checked

- 9 public repositories and 11 odd ones (empty, SHA-256, 5,003 refs, names in Japanese, CR line ends, hostile names,
  read-only, on another drive): written, cloned, and every object and ref compared. All equal.
- What the page computes against what git says, 1,880 commits of 8 repositories: order, authors and lists of changed
  files are the same everywhere. 646 files out of old and new commits: the same.
- Added and removed lines are the same for 5,948 of 6,039 changed files. The other 91 match `git diff --minimal`.
- Blame names the same commit for 98.7 % of 42,415 lines. The ones I looked at were lines that repeat, like `}`.
- Chrome, Firefox and Safari's engine on a Mac; Chrome and Edge on Windows. From the disk, from a server, and in a
  sandboxed frame.
- A repository full of script tags in file names, branches, commit messages, SVGs and its README: nothing ran and
  nothing was requested.

ripgrep (7 MB) opens in about a third of a second, jquery (39 MB) in two thirds.

The tests are in `tests/` and need only node, except the ones that start browsers, which need Playwright.

## what it can't do

- It is for reading. Changes go through a clone, and the file doesn't know about new commits.
- `git clone ripgrep.html` without a second argument fails, because git wants to call the folder `ripgrep.html` too.
- No issues, pull requests or releases. They aren't in git.
- Files in Git LFS are only pointers in the repository, so they are only pointers here. Submodules are a name and a commit.
- The whole file is in memory while it's open. 40 MB is fine. 200 MB opened too, in Safari's engine after 1.5 s, in Firefox
  after 3 and in Chrome after 4. I haven't tried more.
- Blame on a file with thousands of versions takes a while. The worst one I found (`source/script2.cpp` in AutoHotkey,
  over 3,000 versions) takes about 4 seconds in Chrome. Lines are shown as they're found, the first almost at once.
- Mail programs and chat apps that "clean" html break it. Zip it for those.
- A branch with `-->` in its name is left out, and the program says so.
- Search stops at 1,000 lines, and says so.
- READMEs load no pictures from the internet. Pictures in the repository show.

## others

- [PDFGitPolyglot](https://github.com/ESultanik/PDFGitPolyglot) by Evan Sultanik makes a PDF that is also a git
  repository, with a bundle as well. The closest relative, years earlier.
- [SingleFileZ](https://github.com/gildas-lormeau/SingleFileZ) by Gildas Lormeau does it for html and zip, and worked out how
  a page reads itself from the disk.
- [stagit](https://codemadness.org/stagit.html) writes a folder of static pages for a repository.
- [rendergit](https://github.com/karpathy/rendergit) puts the current files of a repository on one page, without history.

## thanks

mmillenaa and lywedo, for the ideas behind faster blame and a faster start in Chrome, in
[this discussion](https://github.com/orgs/community/discussions/217074).

## licence

MIT.
