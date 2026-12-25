// @ts-check
// Generates an Ed25519 release signing keypair for this fork:
// - Writes the raw 32-byte base64 public key into src/main/update-keys.json (`release.current`).
// - Saves the PKCS#8 PEM private key into .secrets/update-signing-key.pem (gitignored) so you can
//   paste it into GitHub Actions Secret `UPDATE_SIGNING_KEY`.
//
// Usage: node tools/workflow/init-fork-release-key.mjs [--force]

import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const keysPath = resolve(root, 'src/main/update-keys.json')
const secretPath = resolve(root, '.secrets/update-signing-key.pem')
const force = process.argv.includes('--force')

if (existsSync(secretPath) && !force) {
  console.log(`Key already exists at ${secretPath}. Pass --force to rotate it.`)
  process.exit(0)
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const jwk = publicKey.export({ format: 'jwk' })
if (typeof jwk.x !== 'string') {
  throw new Error('Failed to export Ed25519 public key')
}
const rawPublicBase64 = Buffer.from(jwk.x, 'base64url').toString('base64')
const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' })

const keys = JSON.parse(readFileSync(keysPath, 'utf8'))
keys.release.next = keys.release.current
keys.release.current = rawPublicBase64
writeFileSync(keysPath, `${JSON.stringify(keys, null, 2)}\n`, 'utf8')

mkdirSync(dirname(secretPath), { recursive: true })
writeFileSync(secretPath, privatePem, { encoding: 'utf8', mode: 0o600 })

console.log(`Updated public release key in ${keysPath}`)
console.log(`Saved private signing key (DO NOT COMMIT) to ${secretPath}`)
console.log(
  'Add the contents of .secrets/update-signing-key.pem as GitHub Secret UPDATE_SIGNING_KEY.',
)
