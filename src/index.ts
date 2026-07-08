import { createRemoteJWKSet, jwtVerify } from "jose";

interface Env {
  ASSETS: Fetcher;
  /**
   * Cloudflare Access team domain, e.g. https://<team-name>.cloudflareaccess.com
   * Provided via a secret / .dev.vars so it is not committed to the public repo.
   */
  TEAM_DOMAIN: string;
  /** Application Audience (AUD) tag of the production Access application. */
  POLICY_AUD_PROD: string;
  /** Application Audience (AUD) tag of the preview Access application. */
  POLICY_AUD_PREVIEW: string;
}

// JWKS is cached at module scope so keys are fetched once per isolate and key
// rotations are picked up automatically by createRemoteJWKSet.
let jwks: ReturnType<typeof createRemoteJWKSet> | undefined;

export default {
  async fetch(request, env): Promise<Response> {
    // Defense in depth: Cloudflare Access enforces auth at the network edge, and
    // this validates the signed JWT it stamps on every request so anything that
    // reaches the Worker without a valid Access token is rejected.
    const token = request.headers.get("cf-access-jwt-assertion");
    if (!token) {
      return new Response("Missing required Cloudflare Access JWT", { status: 403 });
    }

    try {
      jwks ??= createRemoteJWKSet(new URL(`${env.TEAM_DOMAIN}/cdn-cgi/access/certs`));
      // Accept a token issued for either the production or preview Access app so
      // the same Worker code guards both workers.dev URLs.
      await jwtVerify(token, jwks, {
        issuer: env.TEAM_DOMAIN,
        audience: [env.POLICY_AUD_PROD, env.POLICY_AUD_PREVIEW],
      });
    } catch (error) {
      return new Response(`Invalid Cloudflare Access JWT: ${(error as Error).message}`, {
        status: 403,
      });
    }

    // Token is valid — serve the static asset for this request.
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
