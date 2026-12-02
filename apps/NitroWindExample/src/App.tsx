/** @jsxImportSource nitrowind */
import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { useEffect } from 'react'
import homeIcon from './assets/icons/home.svg'
import inspectorIcon from './assets/icons/inspector.svg'
import motionIcon from './assets/icons/motion.svg'
import responsiveIcon from './assets/icons/responsive.svg'
import themesIcon from './assets/icons/themes.svg'
import variablesIcon from './assets/icons/variables.svg'
import { reportReady } from './diagnostics'
import { InspectorProvider } from './inspector'
import { BasicsScreen } from './screens/BasicsScreen'
import { InspectorScreen } from './screens/InspectorScreen'
import { MotionScreen } from './screens/MotionScreen'
import { ResponsiveScreen } from './screens/ResponsiveScreen'
import { ThemesScreen } from './screens/ThemesScreen'
import { VariablesScreen } from './screens/VariablesScreen'

const Tab = createBottomTabNavigator()

export function App() {
  useEffect(reportReady, [])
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
            component={VariablesScreen}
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
          {/*
            On iPhone, UIKit moves tabs past the fifth into its "More" list. nitro-ui-navigation 0.2.1
            never reports a selection made in that list, so a lazy tab there never renders (#30).
            Render these two eagerly until the navigator handles More.
          */}
          <Tab.Screen
            name="Motion"
            component={MotionScreen}
            options={{
              lazy: false,
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'sparkles' }, android: motionIcon }),
            }}
          />
          <Tab.Screen
            name="Inspector"
            component={InspectorScreen}
            options={{
              lazy: false,
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'magnifyingglass' }, android: inspectorIcon }),
            }}
          />
        </Tab.Navigator>
      </NavigationContainer>
    </InspectorProvider>
  )
}
