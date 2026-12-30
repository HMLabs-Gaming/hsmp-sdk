import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"

const dir = await mkdtemp(join(tmpdir(), "hugosmp-package-"))
try {
  const packed = JSON.parse(execFileSync(process.execPath, [process.env.npm_execpath, "pack", "--json"], { encoding: "utf8" }))[0]
  assert.equal(packed.name, "@hmlabs-gaming/hsmp-sdk")
  for (const { path } of packed.files)
    assert.match(path, /^(LICENSE|README\.md|package\.json|dist\/\w+\.(d\.)?js|dist\/\w+\.d\.ts)$/)
  await writeFile(join(dir, "package.json"), JSON.stringify({ private: true, type: "module" }))
  execFileSync(process.execPath, [process.env.npm_execpath, "install", "--ignore-scripts", "--no-audit",
    "--no-fund", "--prefer-offline", resolve(packed.filename), "@types/node@22.20.8"], { cwd: dir, stdio: "inherit" })
  const entry = join(dir, "check.mts")
  await writeFile(entry, `
import { HugoSMP, HugoAuth, HugoPay, HugoAFK, HugoConnections } from "@hmlabs-gaming/hsmp-sdk"
import assert from "node:assert/strict"
for (const client of [HugoSMP, HugoAuth, HugoPay, HugoAFK, HugoConnections]) assert.equal(typeof client, "function")
const data = new HugoSMP({ apiKey: "fixture", fetch: async () => Response.json({ online: true, players: 2, updated_at: "2026-01-01" }) })
const players: number = (await data.server.getStatus()).players
assert.equal(players, 2)
`)
  const compiler = resolve("node_modules/typescript/bin/tsc")
  const examples = []
  const pages = (await readdir("docs")).filter(name => name.endsWith(".md"))
  for (const name of pages) {
    const markdown = await readFile(join("docs", name), "utf8")
    assert.match(markdown, /^---\r?\ntitle: ".*"\r?\ndescription: ".*"\r?\nsidebar:\r?\n  order: \d+\r?\n---/)
    for (const link of markdown.matchAll(/\]\(\.\/([\w-]+\.md)\)/g)) assert.ok(pages.includes(link[1]), link[1])
    for (const block of markdown.matchAll(/```ts\r?\n([\s\S]*?)```/g)) {
      const path = join(dir, name + examples.length + ".mts")
      await writeFile(path, block[1])
      examples.push(path)
      if (name === "examples.md") {
        execFileSync(process.execPath, [compiler, "--strict", "--module", "nodenext", "--target", "es2024", path], { cwd: dir, stdio: "inherit" })
        assert.equal(execFileSync(process.execPath, [path.replace(/\.mts$/, ".mjs")], { cwd: dir, encoding: "utf8" }).trim().replaceAll("\r", ""), "12\n0")
      }
    }
  }
  const args = ["--strict", "--module", "nodenext", "--target", "es2024", entry, ...examples]
  execFileSync(process.execPath, [compiler, ...args], { cwd: dir, stdio: "inherit" })
  execFileSync(process.execPath, [join(dir, "check.mjs")], { cwd: dir, stdio: "inherit" })
  console.log("Packed ESM import, declarations and " + examples.length + " TypeScript examples verified")
} finally {
  await rm(dir, { recursive: true, force: true })
}
