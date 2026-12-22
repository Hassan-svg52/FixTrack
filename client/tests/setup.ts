import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Node 25+ ships its own global localStorage/sessionStorage, which is undefined
// unless Node is started with --localstorage-file, and it shadows jsdom's. Use
// jsdom's real Storage so the app's token handling runs as it does in a browser.
const dom = (globalThis as { jsdom?: { window: { localStorage: Storage; sessionStorage: Storage } } }).jsdom;
for (const key of ['localStorage', 'sessionStorage'] as const) {
  if (dom && typeof globalThis[key] === 'undefined') {
    Object.defineProperty(globalThis, key, { value: dom.window[key], configurable: true, writable: true });
  }
}

// Unmount React trees and reset storage between tests so each test starts clean.
afterEach(() => {
  cleanup();
  localStorage.clear();
});
