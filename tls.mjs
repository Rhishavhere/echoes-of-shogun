import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes, X509Certificate } from "node:crypto";
import forge from "node-forge";

// Issue one IP-specific leaf. Only the leaf key is retained.
export function credentials(host) {
  const { PHONE_CERT, PHONE_KEY } = process.env;
  if (PHONE_CERT || PHONE_KEY) {
    if (!PHONE_CERT || !PHONE_KEY)
      throw Error("Provide both PHONE_CERT and PHONE_KEY");
    return { cert: readFileSync(PHONE_CERT), key: readFileSync(PHONE_KEY) };
  }
  const dir = (process.env.SHOGUN_DATA ?? ".runtime") + "/tls-" + host;
  mkdirSync(dir, { recursive: true });
  const caFile = dir + "/Shogun-Phone.cer",
    leaf = dir + "/server.pem",
    secret = dir + "/server.key";
  if (
    ![caFile, leaf, secret].every(existsSync) ||
    Date.parse(new X509Certificate(readFileSync(leaf)).validTo) <
      Date.now() + 86400000
  ) {
    const { pki, md } = forge;
    function issue(name, issuer) {
      const keys = pki.rsa.generateKeyPair(2048);
      const cert = pki.createCertificate();
      cert.publicKey = keys.publicKey;
      cert.serialNumber = "01" + randomBytes(15).toString("hex");
      cert.validity.notBefore = new Date(Date.now() - 300000);
      cert.validity.notAfter = new Date(Date.now() + 30 * 86400000);
      cert.setSubject([{ name: "commonName", value: name }]);
      cert.setIssuer(
        issuer ? issuer.cert.subject.attributes : cert.subject.attributes,
      );
      cert.setExtensions([
        {
          name: "basicConstraints",
          critical: true,
          cA: !issuer,
          ...(!issuer ? { pathLenConstraint: 0 } : {}),
        },
        {
          name: "keyUsage",
          critical: true,
          keyCertSign: !issuer,
          cRLSign: !issuer,
          digitalSignature: true,
          keyEncipherment: !!issuer,
        },
        { name: "subjectKeyIdentifier" },
        ...(issuer
          ? [
              { name: "extKeyUsage", serverAuth: true },
              { name: "subjectAltName", altNames: [{ type: 7, ip: host }] },
            ]
          : []),
      ]);
      cert.sign(issuer?.key ?? keys.privateKey, md.sha256.create());
      return { cert, key: keys.privateKey };
    }
    const ca = issue("Shogun local demo " + host);
    const server = issue(host, ca);
    writeFileSync(secret, pki.privateKeyToPem(server.key), { mode: 0o600 });
    writeFileSync(leaf, pki.certificateToPem(server.cert));
    writeFileSync(
      caFile,
      forge.asn1.toDer(pki.certificateToAsn1(ca.cert)).getBytes(),
      "binary",
    );
  }
  console.log(
    "Phone trust file",
    caFile,
    "SHA-256",
    new X509Certificate(readFileSync(caFile)).fingerprint256,
  );
  return { cert: readFileSync(leaf), key: readFileSync(secret) };
}
