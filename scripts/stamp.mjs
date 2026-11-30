import { readFileSync, writeFileSync } from "node:fs"

const built = readFileSync("dist/index.html", "utf8")
const license = readFileSync("THIRD-PARTY-ui-sdk-LICENSE.txt", "utf8").trim()
const header = `<!--
Scratchpad — a lightweight note collector for Claude Code sessions.
Copyright (c) 2026 Hamad Masood

Licensed under the MIT License. See the LICENSE file for details.

Includes UI SDK (@ui-sdk/core and @ui-sdk/web), Copyright 2026 Vercel, Inc.,
licensed under the Apache License, Version 2.0.
The Apache License text follows this document.
-->
`
const body = built.replace(/<!--[\s\S]*?-->\s*/, "")
const stamped = `${header}${body}\n<!--\n${license}\n-->\n`
writeFileSync("scratchpad.html", stamped)
const runtime = [...stamped.matchAll(/\b(?:src|href)=["'](https?:\/\/[^"']+)["']/g)].map((match) => match[1])
if (runtime.length) {
  console.error("Built file still loads external URLs:", runtime)
  process.exit(1)
}
console.log(`Wrote scratchpad.html (${stamped.length} bytes)`)
