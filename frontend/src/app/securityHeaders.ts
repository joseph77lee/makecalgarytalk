/**
 * Security headers for the production site. Cloudflare Pages applies `public/_headers` to static
 * files only, not to responses from a Pages Function, so `functions/_middleware.ts` sets the same
 * ones; a test keeps the two equal. `vite preview` uses them too, to try the policy before a deploy.
 */
export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'self'",
    // wasm: the 3D model decoder. Turnstile and Cloudflare Web Analytics load from Cloudflare.
    "script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    // blob: the 3D models' textures and the share cards. Supabase: photos of listings and posts.
    "img-src 'self' data: blob: https://*.supabase.co",
    "media-src 'self' blob:",
    "connect-src 'self' blob: data: https://*.supabase.co wss://*.supabase.co https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io https://cloudflareinsights.com https://challenges.cloudflare.com",
    'frame-src https://challenges.cloudflare.com',
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'geolocation=(self), camera=(), microphone=(), payment=(), usb=()',
};
