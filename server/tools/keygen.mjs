#!/usr/bin/env node
// Generates every secret a Nimbus server needs. Run: node tools/keygen.mjs
import { webcrypto as c } from "node:crypto";
const hex = b => Buffer.from(b).toString("hex");
const rnd = n => c.getRandomValues(new Uint8Array(n));
const kp = await c.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const jwk = await c.subtle.exportKey("jwk", kp.privateKey);
const pub = hex(await c.subtle.exportKey("raw", kp.publicKey));
const out = {
  IDENTITY_KEY: JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }),
  PSK: hex(rnd(32)),
  PANEL_TOKEN: Buffer.from(rnd(24)).toString("base64url"),
  RELAY_TOKEN: Buffer.from(rnd(32)).toString("base64url"),
};
console.log("# Keep these private. Set each one with:  npx wrangler secret put <NAME>\n");
for (const [k, v] of Object.entries(out)) console.log(`${k}=${v}\n`);
console.log(`# Server public key (shown in profiles, safe to share): ${pub}`);
