import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Server mode (not static export): /admin needs middleware and server-side role checks.
  allowedDevOrigins: ['*.trycloudflare.com', '*.loca.lt', '*.run.pinggy-free.link', '*.free.pinggy.net', '*.lhr.life', '10.50.89.9', 'localhost', '127.0.0.1', '10.164.131.9', '10.32.80.9'],
  transpilePackages: [
    '@repo/ui',
    '@repo/design-system',
    'nativewind',
    'react-native-css-interop',
    'react-native',
    'react-native-web'
  ]
};

export default nextConfig;
