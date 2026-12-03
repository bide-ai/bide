import type { Theme } from 'vitepress'
import DefaultTheme from 'vitepress/theme'
import HomePage from './components/HomePage.vue'
import './custom.css'
import './home.css'

// The homepage follows the appearance toggle like every other page: its palette is the --h-*
// variables in home.css, switched by the .dark class VitePress puts on <html>.
export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('HomePage', HomePage)
  },
} satisfies Theme
