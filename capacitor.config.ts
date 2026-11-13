import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.hotelmauli.lodgemanager',
  appName: 'Hotel Mauli',
  webDir: 'dist',
  android: {
    // Never load web content over plain http.
    allowMixedContent: false,
  },
  plugins: {
    CapacitorSQLite: {
      androidIsEncryption: false,
    },
  },
};

export default config;
