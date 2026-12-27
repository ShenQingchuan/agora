import type { CapacitorConfig } from '@capacitor/cli'
import { KeyboardResize } from '@capacitor/keyboard'

const config: CapacitorConfig = {
  appId: 'cc.dokduk.agora',
  appName: 'Agora',
  webDir: 'dist-mobile',
  server: {
    url: 'https://agora.dokduk.cc',
    androidScheme: 'https',
    allowNavigation: ['agora.dokduk.cc'],
  },
  plugins: {
    Keyboard: {
      resize: KeyboardResize.Body,
    },
  },
}

export default config
