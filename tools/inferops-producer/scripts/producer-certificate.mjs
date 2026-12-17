/** Strict DER extension reader; called only on the exact leaf from the cosign-verified bundle. */
import { X509Certificate } from 'node:crypto';

const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
function node(bytes, offset = 0) {
  check(offset + 2 <= bytes.length, 'Truncated certificate DER');
  const tag = bytes[offset++];
  let length = bytes[offset++];
  if (length & 128) {
    const count = length & 127;
    check(
      count > 0 && count <= 4 && offset + count <= bytes.length && bytes[offset] !== 0,
      'Invalid DER length'
    );
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes[offset++];
    check(length >= 128, 'Nonminimal DER length');
  }
  check(offset + length <= bytes.length, 'Truncated DER value');
  return { tag, bytes: bytes.subarray(offset, offset + length), end: offset + length };
}
function children(bytes) {
  const out = [];
  for (let offset = 0; offset < bytes.length; ) {
    const value = node(bytes, offset);
    out.push(value);
    offset = value.end;
  }
  return out;
}
const oidPrefix = Buffer.from('2b0601040183bf3001', 'hex'); // 1.3.6.1.4.1.57264.1
export function bundleCertificate(bundle) {
  // Accept exactly one supported representation; no attacker-controlled alternate leaf.
  const legacy = typeof bundle?.cert === 'string';
  const chain = bundle?.verificationMaterial?.x509CertificateChain?.certificates;
  const single = bundle?.verificationMaterial?.certificate?.rawBytes;
  check(
    Number(legacy) + Number(Array.isArray(chain)) + Number(typeof single === 'string') === 1,
    'Ambiguous or missing bundle certificate'
  );
  const encoded = legacy ? bundle.cert : (single ?? chain?.[0]?.rawBytes);
  check(
    typeof encoded === 'string' &&
      /^[A-Za-z0-9+/]+={0,2}$/.test(encoded) &&
      encoded.length <= 65536,
    'Invalid certificate encoding'
  );
  const decoded = Buffer.from(encoded, 'base64');
  check(decoded.toString('base64') === encoded, 'Noncanonical certificate base64');
  let der = decoded;
  if (legacy) {
    // cosign accepts the first PEM block regardless of label; OpenSSL can skip it.
    // Permit exactly one CERTIFICATE block so neither parser can select another leaf.
    const pem = decoded.toString('ascii');
    check(Buffer.from(pem, 'ascii').equals(decoded), 'Invalid certificate PEM bytes');
    const match =
      /^[ \t\r\n]*-----BEGIN CERTIFICATE-----\r?\n([A-Za-z0-9+/=\r\n]+)-----END CERTIFICATE-----[ \t\r\n]*$/.exec(
        pem
      );
    check(match, 'Legacy bundle requires exactly one CERTIFICATE PEM block');
    const body = match[1].replace(/[\r\n]/g, '');
    check(/^[A-Za-z0-9+/]+={0,2}$/.test(body), 'Invalid certificate PEM base64');
    der = Buffer.from(body, 'base64');
    check(der.toString('base64') === body, 'Noncanonical certificate PEM base64');
  }
  // New-format rawBytes must be DER, not PEM, concatenated DER or trailing data.
  const sequence = node(der);
  check(sequence.tag === 48 && sequence.end === der.length, 'Expected one exact certificate DER');
  const certificate = new X509Certificate(der);
  check(certificate.raw.equals(der), 'Certificate parser changed DER bytes');
  return certificate;
}
export function certificateExtensions(certificate) {
  const top = node(certificate.raw);
  check(top.tag === 48 && top.end === certificate.raw.length, 'Invalid certificate sequence');
  const tbs = children(top.bytes)[0];
  check(tbs?.tag === 48, 'Invalid certificate body');
  const extensionContainers = children(tbs.bytes).filter((item) => item.tag === 163);
  check(extensionContainers.length === 1, 'Missing or duplicate certificate extensions');
  const sequence = node(extensionContainers[0].bytes);
  check(
    sequence.tag === 48 && sequence.end === extensionContainers[0].bytes.length,
    'Invalid extensions sequence'
  );
  const values = new Map();
  const seen = new Set();
  for (const extension of children(sequence.bytes)) {
    check(extension.tag === 48, 'Invalid extension');
    const fields = children(extension.bytes);
    const [oid] = fields;
    check(
      oid?.tag === 6 && (fields.length === 2 || (fields.length === 3 && fields[1].tag === 1)),
      'Invalid extension fields'
    );
    const hex = oid.bytes.toString('hex');
    check(!seen.has(hex), 'Duplicate certificate extension');
    seen.add(hex);
    const octet = fields.at(-1);
    check(octet.tag === 4, 'Invalid extension value');
    if (oid.bytes.length !== oidPrefix.length + 1 || !oid.bytes.subarray(0, -1).equals(oidPrefix))
      continue;
    const number = oid.bytes.at(-1);
    if (number < 8 || number > 24) continue;
    const text = node(octet.bytes);
    check(text.tag === 12 && text.end === octet.bytes.length, 'Invalid Fulcio UTF8String');
    values.set(number, new TextDecoder('utf-8', { fatal: true }).decode(text.bytes));
  }
  return values;
}
export function authenticatedCertificateClaims(bundle, value, entry, signer) {
  const ext = certificateExtensions(bundleCertificate(bundle));
  // producer-workflow: the producer's own workflow is the Build Signer, at the signed commit.
  const producerSigned = entry.signer === 'producer-workflow';
  const expected = new Map([
    [8, 'https://token.actions.githubusercontent.com'],
    [
      9,
      producerSigned
        ? `https://github.com/${entry.repository}/${entry.workflow}@${entry.ref}`
        : `https://github.com/factory-level/inferops/.github/workflows/_publish-producer.yml@${signer}`,
    ],
    [10, producerSigned ? value.source.commit : signer],
    [11, 'github-hosted'],
    [12, `https://github.com/${entry.repository}`],
    [13, value.source.commit],
    [14, entry.ref],
    [15, entry.repositoryId],
    [17, entry.repositoryOwnerId],
    [18, `https://github.com/${entry.repository}/${entry.workflow}@${entry.ref}`],
    [20, 'push'],
  ]);
  for (const [number, expectedValue] of expected)
    check(
      ext.get(number) === expectedValue,
      `Authenticated certificate extension ${number} mismatch`
    );
  return {
    repository: ext.get(12).slice('https://github.com/'.length),
    workflow: ext
      .get(18)
      .slice(`https://github.com/${entry.repository}/`.length, -`@${ext.get(14)}`.length),
    commit: ext.get(13),
    ref: ext.get(14),
    repositoryId: ext.get(15),
    repositoryOwnerId: ext.get(17),
    runnerEnvironment: ext.get(11),
    subjectDigest: value.artifact.digest,
  };
}
