import { createHash, timingSafeEqual } from "node:crypto";
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from "@modelcontextprotocol/server";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { GatewayConfig } from "./config.js";
import type { Identity } from "./types.js";

function sha256(value: string) {
  return createHash("sha256").update(value, "utf8").digest();
}

function matchesHash(token: string, expectedHex: string) {
  const actual = sha256(token);
  const expected = Buffer.from(expectedHex, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export class HashedTokenVerifier implements OAuthTokenVerifier {
  constructor(
    private readonly identities: Identity[],
    private readonly resource: URL,
    private readonly fallback?: OAuthTokenVerifier,
  ) {}

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const identity = this.identities.find((candidate) => matchesHash(token, candidate.tokenSha256));
    if (!identity && this.fallback && token.split(".").length === 3) return this.fallback.verifyAccessToken(token);
    const now = Math.floor(Date.now() / 1000);
    if (!identity || identity.expiresAt <= now) {
      throw new OAuthError(OAuthErrorCode.InvalidToken, "Access token is invalid or expired.");
    }
    return {
      token,
      clientId: identity.clientId,
      scopes: identity.scopes,
      expiresAt: identity.expiresAt,
      resource: this.resource,
      extra: { actor: identity.actor, role: identity.role },
    };
  }
}

export class QuotingOAuthVerifier implements OAuthTokenVerifier {
  private readonly issuer: string;
  private readonly keys: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    private readonly config: NonNullable<GatewayConfig["quotingOAuth"]>,
    private readonly resource: URL,
  ) {
    this.issuer = config.issuer.href.replace(/\/$/, "");
    this.keys = createRemoteJWKSet(new URL(this.issuer + "/protocol/openid-connect/certs"), {
      timeoutDuration: 2000,
    });
  }

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        issuer: this.issuer,
        audience: this.resource.href,
        subject: this.config.subject,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "sub", "azp", "typ", "scope"],
      });
      if (payload.typ !== "Bearer" || payload.azp !== this.config.clientId ||
          typeof payload.scope !== "string" || !payload.scope.split(" ").includes("quoting:read")) {
        throw new Error("Unzulässiges OAuth-Token.");
      }
      return {
        token,
        clientId: "quoting-oauth-rahim",
        scopes: ["quoting:read"],
        expiresAt: payload.exp,
        resource: this.resource,
        extra: { actor: "Rahim", role: "operator" },
      };
    } catch {
      throw new OAuthError(OAuthErrorCode.InvalidToken, "Access token is invalid or expired.");
    }
  }
}

export function identityFromAuth(authInfo: AuthInfo | undefined): Identity {
  if (!authInfo) throw new OAuthError(OAuthErrorCode.InvalidToken, "Authentication is required.");
  const actor = typeof authInfo.extra?.actor === "string" ? authInfo.extra.actor : "";
  const role = authInfo.extra?.role;
  if (!actor || (role !== "billing_automation" && role !== "operator")) {
    throw new OAuthError(OAuthErrorCode.InvalidToken, "Authenticated identity is incomplete.");
  }
  return {
    clientId: authInfo.clientId,
    actor,
    role,
    tokenSha256: "",
    scopes: authInfo.scopes as Identity["scopes"],
    expiresAt: authInfo.expiresAt || 0,
  };
}
