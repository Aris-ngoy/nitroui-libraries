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
import { MotionScreen } from './screens/MotionScreen'
import { PlaceholderScreen } from './screens/PlaceholderScreen'
import { ResponsiveScreen } from './screens/ResponsiveScreen'
import { ThemesScreen } from './screens/ThemesScreen'

const Tab = createBottomTabNavigator()

function VariablesPlaceholder() {
  return (
    <PlaceholderScreen
      title="Variables"
      summary="CSS variables, variable tokens and ScopedVariables."
      upcoming="Will show runtime controls for --color-primary and radius variables via updateCSSVariables, bg-(--x) previews with opacity modifiers, and a useCSSVariable readout."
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
            component={ThemesScreen}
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
            component={ResponsiveScreen}
            options={{
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'rectangle.split.2x1' }, android: responsiveIcon }),
            }}
          />
          <Tab.Screen
            name="Motion"
            component={MotionScreen}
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
