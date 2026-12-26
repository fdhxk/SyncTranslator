/// <reference types="vite/client" />
import type { SyncTranslatorApi } from '../electron/preload';

declare global {
  interface Window {
    syncTranslator?: SyncTranslatorApi;
  }
}

export {};
