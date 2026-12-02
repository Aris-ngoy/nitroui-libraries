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
