// App entry on web. Skia on web draws with CanvasKit (WebAssembly), and Skia's module reads it once, when it is first evaluated. So
// CanvasKit loads here first, and the app starts after: Metro evaluates a module on its first require, so no app module runs before
// the require below. The .wasm is served from public/ (copied there by tools/screenshot.ts and tools/pc.ts; not committed).
import { LoadSkiaWeb } from '@shopify/react-native-skia/lib/module/web';

LoadSkiaWeb({ locateFile: (file: string) => `/${file}` })
  .catch((e: unknown) => console.warn('CanvasKit failed to load', e))
  .then(() => require('expo-router/entry'));
