import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.cryptolab.radar',
  appName: 'CRYPTO LAB',
  webDir: 'dist',
  plugins: {
    LocalNotifications: {
      iconColor: '#16c784',
      defaultChannel: 'btc-alerts'
    }
  }
};

export default config;
