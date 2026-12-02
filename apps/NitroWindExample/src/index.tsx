import { configure } from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'
import { registerApp } from 'nitro-ui-renderer'
import { App } from './App'
import { themes, variables } from './theme'

configure({ variables, themes, native: nitroWindNative })
registerApp(App)
