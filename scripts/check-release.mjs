import { readFileSync } from "node:fs"

const { name, version } = JSON.parse(readFileSync("package.json", "utf8"))
const tag = process.env.RELEASE_TAG
if (name !== "@hmlabs-gaming/hsmp-sdk") throw new Error("Unexpected package name")
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  throw new Error("Expected a stable package version in major.minor.patch format")
}
if (tag !== version && tag !== "v" + version) {
  throw new Error(`Release tag must be ${version} or v${version} to match package.json`)
}
console.log(`Verified ${name}@${version} for release ${tag}`)
