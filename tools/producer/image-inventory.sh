#!/usr/bin/env bash
set -euo pipefail
image="$1"
docker run --rm --network=none --entrypoint=bun "$image" -e "const fs = require('node:fs'); const crypto = require('node:crypto');
const root = '/app/packages/db/prisma/migrations';
const order = fs.readdirSync(root, {withFileTypes:true}).filter(e => e.isDirectory()).map(e => e.name).sort().map(id => ({id, digest:'sha256:'+crypto.createHash('sha256').update(fs.readFileSync(root+'/'+id+'/migration.sql')).digest('hex')}));
console.log('LOCKED_MIGRATION_INVENTORY='+JSON.stringify(order));"
