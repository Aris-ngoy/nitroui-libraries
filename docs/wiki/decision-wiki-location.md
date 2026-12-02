# Wiki location

On 2026-12-02 the user chose `docs/wiki/` in the repo, next to `docs/agents/`, so other agents and later sessions can read it. The other option was a private folder outside the repo.

Until then the folder was untracked, so git worktrees didn't have it, and subagents had to read it from the main checkout (reported by the #30 diagnosis subagent). On 2026-12-02 the user approved tracking `docs/wiki/` in git. From then on the chief of staff commits wiki updates to local `main`.

Related: [index](index.md).
