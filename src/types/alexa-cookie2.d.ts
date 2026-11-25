// alexa-cookie2 ships no type declarations.
declare module "alexa-cookie2" {
  export interface AlexaCookieResult {
    csrf?: string;
    cookie?: string;
    localCookie?: string;
    refreshToken?: string;
    [key: string]: unknown;
  }
  export type GenerateCallback = (err: unknown, result?: AlexaCookieResult) => void;
  export interface AlexaCookie {
    generateAlexaCookie(options: Record<string, unknown>, callback: GenerateCallback): void;
    stopProxyServer(): void;
  }
  const alexaCookie: AlexaCookie;
  export default alexaCookie;
}
