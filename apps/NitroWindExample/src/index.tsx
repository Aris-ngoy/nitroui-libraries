import { configure } from 'nitrowind'
import { nitroWindNative } from 'nitrowind-native'
import { registerApp } from 'nitro-ui-renderer'
import { App } from './App'
import { themes } from './theme'

configure({ themes, native: nitroWindNative })
registerApp(App)
