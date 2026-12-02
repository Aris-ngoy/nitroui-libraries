# Changelog

## Unreleased

### Breaking changes

- `ResolveContext.variables` is now plain data (`Readonly<CSSVariables>`), the merged values of the enclosing variable scopes, instead of a lookup function. Pass `{ '--brand': '#e11d48' }` where you passed `(name) => …`.
- The `CSSVariableLookup` type is removed.

### Added

- `ScopedVariables` overrides CSS variables for a subtree. Nested scopes merge, and the innermost wins.

### Fixed

- A scoped value that reads another variable, such as `'--brand': 'var(--accent)'`, now updates when `updateCSSVariables` changes that variable.
- New values passed to `ScopedVariables` reach its children on the same render, instead of one render later.
