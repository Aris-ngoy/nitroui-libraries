# NitroWind glossary

Tailwind class names for NitroUI views.

## Language

**Theme**:
The named set of styles that is active right now, such as `light`, `dark` or `premium`. A theme always has exactly one color scheme.
_Avoid_: mode, skin

**Color scheme**:
The light or dark appearance that NitroUI and the operating system use for native chrome (status bar, glass, keyboard, system controls). Each theme declares the color scheme it shows.
_Avoid_: theme, appearance mode

**Theme preference**:
What the app asked for: a theme name, or `system`. `system` isn't a theme. It resolves to the `light` or `dark` theme by following the device. The app, not NitroWind, persists the preference.
_Avoid_: theme setting, current theme

**Scoped theme**:
A subtree whose classes resolve against a different theme from the rest of the app. It doesn't change the native color scheme of that subtree.
_Avoid_: local theme, nested theme

**Token**:
A named value that a utility class looks up, such as `red-500` in `bg-red-500` or `primary` in `bg-primary`. A token's value can be a CSS variable.
_Avoid_: theme (for the token set), design value

**CSS variable**:
A `--name` whose value depends on the active theme and any variable scope above the view. Each theme declares its own values.
_Avoid_: theme variable, custom property

**Variable scope**:
A subtree that overrides some CSS variables for the views inside it. Nested scopes merge, and the innermost scope wins.
_Avoid_: variable override, local variables

**Viewport**:
The size of the app's root view. Breakpoints and orientation are measured against it. In split view it is smaller than the screen.
_Avoid_: screen, window size, dimensions

**Breakpoint**:
A named minimum viewport width that a variant such as `md:` tests against.
_Avoid_: screen
