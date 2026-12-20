import { TextDecoder, TextEncoder } from "util";

// jsdom 16 (bundled with react-scripts@5) omits TextDecoder/TextEncoder globals
// that @geolibre/core >= 3.14 relies on in browser and Node 22 runtimes.
if (typeof globalThis.TextDecoder === "undefined") {
  globalThis.TextDecoder = TextDecoder;
}
if (typeof globalThis.TextEncoder === "undefined") {
  globalThis.TextEncoder = TextEncoder;
}
