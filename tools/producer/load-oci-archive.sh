#!/usr/bin/env bash
set -euo pipefail
archive="$1"
tag="$2"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/layout"
tar -xf "$archive" -C "$work/layout"
node - "$work/layout" > "$work/ids" <<'EOF'
const fs = require('node:fs');
const crypto = require('node:crypto');
const [root] = process.argv.slice(2);
const blob = (descriptor) => {
	const [algorithm, hex] = descriptor.digest.split(':');
	if (algorithm !== 'sha256' || !/^[0-9a-f]{64}$/.test(hex)) throw new Error(`Unsupported digest ${descriptor.digest}`);
	const path = `blobs/sha256/${hex}`;
	const bytes = fs.readFileSync(`${root}/${path}`);
	const actual = 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex');
	if (actual !== descriptor.digest) throw new Error(`Blob ${descriptor.digest} hashes to ${actual}`);
	return { path, bytes };
};
const index = JSON.parse(fs.readFileSync(`${root}/index.json`, 'utf8'));
if (index.manifests?.length !== 1) throw new Error(`Expected one manifest in the OCI index, found ${index.manifests?.length ?? 0}`);
const [descriptor] = index.manifests;
if (descriptor.mediaType !== 'application/vnd.oci.image.manifest.v1+json') throw new Error(`Expected an OCI image manifest, found ${descriptor.mediaType}`);
const manifest = JSON.parse(blob(descriptor).bytes.toString('utf8'));
const config = blob(manifest.config);
const layers = manifest.layers.map((layer) => blob(layer).path);
const { annotations = {}, ...untagged } = descriptor;
const { 'io.containerd.image.name': _name, 'org.opencontainers.image.ref.name': _ref, ...kept } = annotations;
fs.writeFileSync(`${root}/index.json`, JSON.stringify({ ...index, manifests: [{ ...untagged, annotations: kept }] }));
fs.writeFileSync(`${root}/manifest.json`, JSON.stringify([{ Config: config.path, RepoTags: null, Layers: layers }]));
console.log(manifest.config.digest);
console.log(descriptor.digest);
EOF
tar -cf "$work/image.tar" -C "$work/layout" .
docker load --input "$work/image.tar" | tee "$work/load" >&2
loaded="$(sed -n 's/^Loaded image ID: //p' "$work/load")"
test -n "$loaded" && grep -qxF "$loaded" "$work/ids" || { echo "Loaded '$loaded', not the archive's image" >&2; exit 1; }
docker tag "$loaded" "$tag"
echo "$tag $loaded" >&2
