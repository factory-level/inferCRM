# Setup and local development

The maintained documentation lives in [the canonical InferOps reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

This file is a navigation entrypoint. Original source: `28d23fa52be152243367fe4a217959e540e0d4eb`. The canonical page distinguishes native CRM setup from integrated development.

The headings below preserve repository links. Read the canonical reference for the corresponding topic.

## bun 1.4.0 beside another bun

`bun.lock` is lockfile version 3. An older bun stops at `bun install` with
`Unknown lockfile version`. Install bun 1.4.0 beside the bun you have:

```sh
npm install --prefix "$HOME/.local/share/bun-1.4.0" bun@1.4.0
export PATH="$HOME/.local/share/bun-1.4.0/node_modules/.bin:$PATH"
bun --version   # 1.4.0
```

Run the `export` line in each shell that runs a command of this repo. Run it before
`git push` too, because the pre-push hook runs `bun`.

## Package access

Building from source needs read access to the private package
`@factory-level/infereval-capture` on GitHub Packages. The agent installs it as
`@inferlab/infereval-capture`. Every install needs a GitHub token with the
`read:packages` scope and access to the `factory-level` package. A pull request
from a fork and an outside contributor cannot install.

The repo `.npmrc` only sends the `@factory-level` scope to GitHub Packages. It
holds no token. Put the auth line in your own `~/.npmrc` and the token in the
environment:

```sh
gh auth refresh -h github.com -s read:packages
echo '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}' >> ~/.npmrc
export NODE_AUTH_TOKEN=$(gh auth token)
bun run registry:check
bun install
```

`bun run registry:check` says which part is missing: the auth line, the token,
a valid token, or the scope and package access. Without access, `bun install`
stops with `GET https://npm.pkg.github.com/@factory-level%2finfereval-capture - 401`
or `- 403`.

| Install | Auth |
| --- | --- |
| CI | The job writes the auth line to `~/.npmrc`, gets `NODE_AUTH_TOKEN` from `secrets.GITHUB_TOKEN` and has `permissions: packages: read`. The repository needs read access in the package settings. |
| Docker | `docker buildx build --secret id=node_auth_token,env=NODE_AUTH_TOKEN --file docker/infercrm.Dockerfile .` No image layer holds the token. |
| Vercel | The project environment variable `NODE_AUTH_TOKEN` holds a token with `read:packages`, and the auth line is in `~/.npmrc` for the install. |

## First run

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

## Google Cloud

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

## The agent bridge

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

## Running the agent

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

### Nothing is researching, and the queue only grows

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

## `vercel env pull` writes `.env.local`, which wins

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

## Migrations run on the production deploy, and nowhere else

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

### `migrate deploy` is not proof the schema is right

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

## Secrets hygiene

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

## Tests

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).

### The test database rebuilds itself when it drifts

[Read the canonical reference](https://github.com/factory-level/inferops/blob/develop/docs/agent/architecture/infercrm/setup.md).
