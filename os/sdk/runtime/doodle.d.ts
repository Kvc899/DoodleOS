// Types for window.doodle, the DoodleOS app API (doodle-sdk). Add to tsconfig "types" or reference it:
//   /// <reference path="doodle.d.ts" />
export {};

type Permission = 'network' | 'ai' | 'files' | 'camera' | 'microphone' | 'notifications' | 'clipboard';
type PermissionState = 'granted' | 'denied' | 'prompt' | 'undeclared';
interface Message { role: 'system' | 'user' | 'assistant'; content: string | Array<{ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }>; }
interface ChatOptions { onToken?: (text: string) => void; temperature?: number; maxTokens?: number; json?: boolean; system?: string; }
interface FileType { name: string; extensions: string[]; }
interface DoodleFile { handle: string; name: string; size: number; text?: string; bytes?: Uint8Array; }
interface Shortcut { id: string; keys: string; title: string; }
interface Look { dark: boolean; textSize: 'normal' | 'large'; highContrast: boolean; reduceMotion: boolean; }

declare global {
  interface Window { doodle: Doodle; }
  const doodle: Doodle;
  interface Doodle {
    readonly app: { id: string; name: string; version: string; dev: boolean };
    on(type: 'shortcut', fn: (shortcut: Shortcut) => void): () => void;
    on(type: 'look' | 'open' | 'focus' | 'blur', fn: (data: any) => void): () => void;
    readonly ai: {
      status(): Promise<{ permission: PermissionState }>;
      chat(messages: Message[], opts?: ChatOptions): Promise<string>;
      ask(prompt: string, opts?: ChatOptions): Promise<string>;
      embed(input: string | string[]): Promise<number[][]>;
    };
    readonly files: {
      open(opts?: { multiple?: boolean; types?: FileType[]; as?: 'text' | 'bytes' | 'none' }): Promise<DoodleFile[]>;
      save(data: string | Blob | ArrayBuffer | Uint8Array, opts?: { name?: string; types?: FileType[] }): Promise<DoodleFile | null>;
      read(file: DoodleFile | string, opts?: { as?: 'text' | 'bytes' }): Promise<DoodleFile>;
      write(file: DoodleFile | string, data: string | Blob | ArrayBuffer | Uint8Array): Promise<void>;
      launched(): Promise<DoodleFile[]>;
    };
    readonly storage: {
      get<T = unknown>(key: string, fallback?: T): Promise<T>;
      set(key: string, value: unknown): Promise<void>;
      remove(key: string): Promise<void>;
      keys(): Promise<string[]>;
      clear(): Promise<void>;
    };
    notify(title: string, body?: string): Promise<boolean>;
    readonly clipboard: { writeText(text: string): Promise<void>; readText(): Promise<string>; };
    readonly window: { setTitle(t: string): Promise<void>; close(): Promise<void>; minimize(): Promise<void>; maximize(): Promise<void>; fullscreen(on?: boolean): Promise<void>; };
    print(): Promise<boolean>;
    openURL(url: string): Promise<void>;
    readonly permissions: { query(name: Permission): Promise<PermissionState>; request(name: Permission): Promise<boolean>; };
    look(): Promise<Look>;
  }
}
