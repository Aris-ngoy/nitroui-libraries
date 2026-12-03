/** @jsxImportSource nitrowind */
import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { useEffect } from 'react'
import downloadIcon from './assets/icons/download.svg'
import homeIcon from './assets/icons/home.svg'
import inspectorIcon from './assets/icons/inspector.svg'
import themesIcon from './assets/icons/themes.svg'
import variablesIcon from './assets/icons/variables.svg'
import { reportReady } from './diagnostics'
import { InspectorProvider } from './inspector'
import { BasicsScreen } from './screens/BasicsScreen'
import { DownloadsScreen } from './screens/DownloadsScreen'
import { MoreNavigator } from './screens/MoreNavigator'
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
            name="Downloads"
            component={DownloadsScreen}
            options={{
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'arrow.down.circle' }, android: downloadIcon }),
            }}
          />
          <Tab.Screen
            name="Variables"
            component={VariablesScreen}
            options={{
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'slider.horizontal.3' }, android: variablesIcon }),
            }}
          />
          <Tab.Screen
            name="More"
            component={MoreNavigator}
            options={{
              tabBarIcon: Platform.select({ ios: { sfSymbol: 'square.grid.2x2' }, android: inspectorIcon }),
            }}
          />
        </Tab.Navigator>
      </NavigationContainer>
    </InspectorProvider>
  )
}
