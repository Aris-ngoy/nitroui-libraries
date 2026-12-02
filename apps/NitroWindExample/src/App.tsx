/** @jsxImportSource nitrowind */
import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, NavigationContainer } from 'nitro-ui-navigation'
import homeIcon from './assets/icons/home.svg'
import inspectorIcon from './assets/icons/inspector.svg'
import motionIcon from './assets/icons/motion.svg'
import responsiveIcon from './assets/icons/responsive.svg'
import themesIcon from './assets/icons/themes.svg'
import variablesIcon from './assets/icons/variables.svg'
import { InspectorProvider } from './inspector'
import { BasicsScreen } from './screens/BasicsScreen'
import { InspectorScreen } from './screens/InspectorScreen'
import { PlaceholderScreen } from './screens/PlaceholderScreen'

const Tab = createBottomTabNavigator()

function ThemesPlaceholder() {
  return (
    <PlaceholderScreen
      title="Themes"
      summary="Named themes, setTheme and ScopedTheme."
      upcoming="Will show a theme picker (system, light, dark, premium, ocean), themed buttons, cards, inputs, a settings list and a ScopedTheme subtree."
    />
  )
}

function VariablesPlaceholder() {
  return (
    <PlaceholderScreen
      title="Variables"
      summary="CSS variables, variable tokens and ScopedVariables."
      upcoming="Will show runtime controls for --color-primary and radius variables via updateCSSVariables, bg-(--x) previews with opacity modifiers, and a useCSSVariable readout."
    />
  )
}

function ResponsivePlaceholder() {
  return (
    <PlaceholderScreen
      title="Responsive"
      summary="Viewport breakpoints and orientation variants."
      upcoming="Will show the live viewport size and breakpoint ruler, a responsive grid across sm:–2xl:, an orientation card (portrait:/landscape:) and a max-* example."
    />
  )
}

function MotionPlaceholder() {
  return (
    <PlaceholderScreen
      title="Motion"
      summary="Animated theme transitions and reduced-motion variants."
      upcoming="Will show transition style controls (instant, fade, circle, slide, blur), a button to switch themes with an animation, and a motion-reduce: indicator."
    />
  )
}

export function App() {
  return (
    <InspectorProvider>
      <NavigationContainer>
        <Tab.Navigator>
          <Tab.Screen
            name="Basics"
            component={BasicsScreen}
            options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'house' }, android: homeIcon }) }}
          />
          <Tab.Screen
            name="Themes"
            component={ThemesPlaceholder}
            options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'paintpalette' }, android: themesIcon }) }}
          />
          <Tab.Screen
            name="Variables"
            component={VariablesPlaceholder}
            options={{
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'slider.horizontal.3' }, android: variablesIcon }),
            }}
          />
          <Tab.Screen
            name="Responsive"
            component={ResponsivePlaceholder}
            options={{
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'rectangle.split.2x1' }, android: responsiveIcon }),
            }}
          />
          <Tab.Screen
            name="Motion"
            component={MotionPlaceholder}
            options={{ tabBarIcon: Platform.select({ ios: { sfSymbol: 'sparkles' }, android: motionIcon }) }}
          />
          <Tab.Screen
            name="Inspector"
            component={InspectorScreen}
            options={{
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'magnifyingglass' }, android: inspectorIcon }),
            }}
          />
        </Tab.Navigator>
      </NavigationContainer>
    </InspectorProvider>
  )
}
