#!/usr/bin/env node
// Collects the licenses of every third-party package that ends up in the app into THIRD-PARTY-LICENSES.txt
// (bundled with the app, see tauri.conf.json → bundle.resources). MIT, BSD, Apache and the like require
// their notice to ship with the program.
//   node scripts/licenses.mjs          — rewrite the file
//   node scripts/licenses.mjs --check  — fail if the file is out of date (used by npm run check)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(dirname(new URL(import.meta.url).pathname), "..");
const OUT = join(root, "THIRD-PARTY-LICENSES.txt");
const LICENSE_FILE = /^(licen[cs]e|copying|notice|unlicense|copyright)/i;

const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n").trim();

/** License files lying next to a package's manifest, sorted by name. */
function licenseFiles(dir) {
  return readdirSync(dir)
    .filter((f) => LICENSE_FILE.test(f) && statSync(join(dir, f)).isFile())
    .sort()
    .map((f) => ({ file: f, text: read(join(dir, f)) }));
}

/** Everything compiled into the app on any platform: normal and build dependencies, not dev ones. */
function rustPackages() {
  const meta = JSON.parse(
    execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], {
      cwd: join(root, "src-tauri"),
      maxBuffer: 256 * 1024 * 1024,
    }),
  );
  const byId = new Map(meta.packages.map((p) => [p.id, p]));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const stack = [meta.resolve.root];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const d of nodes.get(id).deps) {
      if (d.dep_kinds.some((k) => k.kind !== "dev")) stack.push(d.pkg);
    }
  }
  seen.delete(meta.resolve.root);
  return [...seen].map((id) => {
    const p = byId.get(id);
    return {
      name: p.name,
      version: p.version,
      license: p.license ?? "см. файл лицензии",
      url: p.repository ?? p.homepage ?? `https://crates.io/crates/${p.name}`,
      authors: p.authors ?? [],
      dir: dirname(p.manifest_path),
    };
  });
}

/** npm packages bundled into the frontend (production dependencies only). */
function npmPackages() {
  const out = execFileSync("npm", ["ls", "--omit=dev", "--all", "--parseable"], { cwd: root, encoding: "utf8" });
  return out
    .split("\n")
    .slice(1)
    .filter(Boolean)
    .map((dir) => {
      const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      const repo = typeof p.repository === "string" ? p.repository : p.repository?.url;
      return {
        name: p.name,
        version: p.version,
        license: p.license ?? (p.licenses ?? []).map((l) => l.type).join(" OR ") ?? "см. файл лицензии",
        url: repo ?? p.homepage ?? `https://www.npmjs.com/package/${p.name}`,
        authors: [typeof p.author === "string" ? p.author : p.author?.name].filter(Boolean),
        dir,
      };
    });
}

/** Code compiled in from sources that are not packages of their own. */
function embedded() {
  const list = [];
  // Lua (mlua → lua-src, vendored): the notice sits at the end of lua.h
  const luaSrc = rustPackages().find((p) => p.name === "lua-src");
  if (!luaSrc) throw new Error("lua-src not found among the Rust dependencies");
  {
    const luaDir = readdirSync(luaSrc.dir).find((d) => d.startsWith("lua-5.4"));
    const h = read(join(luaSrc.dir, luaDir, "lua.h"));
    const notice = h.slice(h.indexOf("* Copyright")).split("*****")[0];
    list.push({
      name: "Lua",
      version: luaDir.slice(4),
      license: "MIT",
      url: "https://www.lua.org/",
      texts: [{ file: "lua.h", text: notice.replace(/^\* ?/gm, "").trim() }],
    });
  }
  // libopenmpt is compiled into chiptune3's WebAssembly; its text is kept in src/licenses.ts
  const ts = readFileSync(join(root, "src", "licenses.ts"), "utf8");
  const m = ts.match(/name: "libopenmpt",[\s\S]*?text: `([\s\S]*?)`/);
  if (!m) throw new Error("libopenmpt notice not found in src/licenses.ts");
  list.push({
    name: "libopenmpt",
    version: "",
    license: "BSD-3-Clause",
    url: "https://lib.openmpt.org/",
    texts: [{ file: "LICENSE", text: m[1].trim() }],
  });
  // SQLite (rusqlite, bundled) is in the public domain and asks for no notice.
  return list;
}

function build() {
  const packages = [...rustPackages(), ...npmPackages()];
  // a canonical text for packages that name a license but ship no file
  const canonical = {};
  for (const p of packages) {
    for (const f of licenseFiles(p.dir)) {
      if (/apache/i.test(f.file) && f.text.includes("Apache License") && f.text.length > 9000) canonical.apache ??= f.text;
      if (f.text.startsWith("Mozilla Public License Version 2.0")) canonical.mpl ??= f.text;
    }
  }
  const MIT = (who) =>
    `Copyright (c) ${who}\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

  const missing = [];
  const entries = packages.map((p) => {
    let texts = licenseFiles(p.dir);
    if (!texts.length) {
      // a crate split out of a bigger project often leaves the license in the project's main crate
      const sibling = packages.find((q) => q !== p && q.url === p.url && q.license === p.license && licenseFiles(q.dir).length);
      if (sibling) texts = licenseFiles(sibling.dir);
    }
    if (!texts.length) {
      const who = p.authors.length ? p.authors.join(", ") : `the ${p.name} authors`;
      if (/\bMIT\b/.test(p.license)) texts = [{ file: "MIT (стандартный текст)", text: MIT(who) }];
      else if (p.license === "MPL-2.0" && canonical.mpl) texts = [{ file: "MPL-2.0 (стандартный текст)", text: canonical.mpl }];
      else if (/Apache-2\.0/.test(p.license) && canonical.apache)
        texts = [{ file: "Apache-2.0 (стандартный текст)", text: canonical.apache }];
      else missing.push(`${p.name} ${p.version} (${p.license})`);
    }
    return { ...p, texts };
  });
  if (missing.length) throw new Error(`no license text for:\n  ${missing.join("\n  ")}`);

  // packages with the very same license texts are listed together under one copy of them
  const groups = new Map();
  for (const e of [...entries, ...embedded()]) {
    const body = e.texts.map((t) => `--- ${t.file} ---\n\n${t.text}`).join("\n\n");
    const key = createHash("sha256").update(body).digest("hex");
    if (!groups.has(key)) groups.set(key, { body, items: new Set() });
    groups.get(key).items.add(`${e.name} ${e.version}`.trim() + ` — ${e.license} — ${e.url}`);
  }
  const blocks = [...groups.values()]
    .map((g) => ({ items: [...g.items].sort(), body: g.body }))
    .sort((a, b) => a.items[0].localeCompare(b.items[0]));

  const count = new Set(blocks.flatMap((b) => b.items)).size;
  return (
    `Telica — лицензии сторонних компонентов / third-party licenses\n\n` +
    `Приложение включает ${count} сторонних компонентов. Ниже — их лицензии; компоненты с одинаковым\n` +
    `текстом лицензии перечислены вместе. Файл создаётся командой: npm run licenses\n\n` +
    blocks.map((b) => `${"=".repeat(80)}\n${b.items.join("\n")}\n${"=".repeat(80)}\n\n${b.body}\n`).join("\n")
  );
}

const text = build();
if (process.argv.includes("--check")) {
  const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  if (current !== text) {
    console.error("THIRD-PARTY-LICENSES.txt is out of date: npm run licenses");
    process.exit(1);
  }
  console.log("ok");
} else {
  writeFileSync(OUT, text);
  console.log(`THIRD-PARTY-LICENSES.txt: ${text.length} bytes`);
}
