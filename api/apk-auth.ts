// Vercel Function: Instant HTTP 302 deep-link bounce back into the Cadence Android APK
// Bypasses any cached PWA Service Worker and avoids rendering the web app inside Chrome Custom Tabs.

const ALLOWED_PARAMS = [
  'neon_auth_session_verifier',
  'error',
  'error_description',
  'state',
] as const;

export async function GET(request: Request): Promise<Response> {
  const reqUrl = new URL(request.url);
  const outParams = new URLSearchParams();
  outParams.set('apk_auth', '1');

  for (const key of ALLOWED_PARAMS) {
    const val = reqUrl.searchParams.get(key);
    if (val && val.trim()) {
      outParams.set(key, val.trim());
    }
  }

  const deepLink = `cadence://auth-callback?${outParams.toString()}`;
  return new Response(null, {
    status: 302,
    headers: {
      Location: deepLink,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
