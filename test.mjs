import assert from "node:assert/strict"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
import { unzipSync, strFromU8 } from "fflate"
import { manifest } from "@backticknotes/plugin-sdk/manifest"

const files = unzipSync(readFileSync("plugin.zip"))
const config = manifest.parse(JSON.parse(strFromU8(files["manifest.json"])))

const butterChicken = `---
type: recipe
baseServings: 4
servings: 4
locale: da-DK
ingredientsHeading: Ingredienser
methodHeading: Fremgangsmåde
---

# Butter chicken

:::danger
Husk! Retten skal stå i køleskabet 30 min, men gern 24 timer
:::

## Ingredienser

### Marinade

- 1 [dåse] hakkede tomater
- 3 [fed] hvidløg
- 3 [cm] frisk ingefær

### Kylling og sauce

- 500 g kyllingebryst

### Til servering

- Ris

## Fremgangsmåde

### Marinade

1. Pres {{hvidløg}} hvidløg og riv {{frisk ingefær}} frisk ingefær fint.

### Kylling og sauce

5. Skær {{kyllingebryst}} kyllingebryst i små tern.

### Servering

11. Server med ris.
`

const carbonara = `---
type: recipe
baseServings: 4
servings: 4
---

# Spaghetti Carbornara

## ingredients

- 2 æg
- 1 stort løg

## Instructions

1. Kog pasta efter pakkens anvisning
2. Skær {{stort løg}} løg fint ud, og steg det på en stor pande i smør.
3. Hæld herefter bacon / pancetta på panden
4. lav en blanding i en lille skål, bestående af {{æg}} æg, parmesan.
`

function load(name) {
  if (typeof globalThis.document === "undefined") {
    globalThis.document = {
      createElement: () => ({ style: {}, setAttribute() {} }),
      head: { appendChild() {} },
    }
  }
  const mod = { exports: {} }
  const require = (id) => {
    if (id === "react") return {}
    if (id === "react/jsx-runtime") return { jsx: () => null, jsxs: () => null, Fragment: "fragment" }
    if (id.includes("host-ui")) return new Proxy({}, { get: () => () => null })
    throw new Error("Unexpected import " + id)
  }
  Function("module", "exports", "require", strFromU8(files[name]))(mod, mod.exports, require)
  return mod.exports
}

test("manifest and client assets survive packaging", () => {
  assert.equal(config.id, "meals.planner")
  assert.deepEqual(
    config,
    manifest.parse(JSON.parse(readFileSync("manifest.json", "utf8"))),
  )
  assert.ok(files["client.js"].length)
  assert.ok(files["client.css"].length)
  assert.ok(files["server.js"].length)
  assert.equal(files["main.js"], undefined)
})

test("client registers the meal plan route, sidebar and command", () => {
  const names = []
  let command = ""
  let destination = ""
  load("client.js").default({
    command(name, run) {
      command = name
      names.push(name)
      run()
    },
    register(name) {
      names.push(name)
    },
    route(name) {
      names.push("route:" + name)
    },
    context: () => ({ slug: "home" }),
    router: {
      push(href) {
        destination = href
      },
    },
  })
  assert.equal(command, "Open meal plan")
  assert.equal(destination, "/w/home/mealplan")
  assert.deepEqual(names, [
    "sidebar-section",
    "sidebar-rail",
    "route:mealplan",
    "Open meal plan",
  ])
})

test("meal plan is shared by workspace members and ignores hidden notes", async () => {
  const rows = []
  const notes = [
    {
      _id: { id: "butter", toString: () => "butter" },
      workspaceId: { id: "workspace-1" },
      title: "Stored title",
      content: butterChicken,
      createdBy: { toString: () => "owner" },
      readPermission: "workspace",
      writePermission: "workspace",
      deletedAt: null,
    },
    {
      _id: { id: "secret", toString: () => "secret" },
      workspaceId: { id: "workspace-1" },
      title: "Secret soup",
      content: "---\ntype: recipe\n---\n\n# Secret soup\n\n## Ingredients\n\n- salt\n\n## Instructions\n\n1. Stir.\n",
      createdBy: { toString: () => "someone-else" },
      readPermission: "owner",
      writePermission: "owner",
      deletedAt: null,
    },
  ]
  let handle
  load("server.js").default({
    manifest: config,
    db: {
      collection() {
        return {
          createIndex: async () => {},
          find(query) {
            return {
              async toArray() {
                return rows.filter(
                  (row) =>
                    row.workspaceId === query.workspaceId &&
                    row.date >= query.date.$gte &&
                    row.date <= query.date.$lte,
                )
              },
            }
          },
          async updateOne(filter, update) {
            const next = { ...update.$set }
            const index = rows.findIndex(
              (row) => row.workspaceId === filter.workspaceId && row.date === filter.date,
            )
            if (index >= 0) rows[index] = next
            else rows.push(next)
          },
          async deleteOne(filter) {
            const index = rows.findIndex(
              (row) => row.workspaceId === filter.workspaceId && row.date === filter.date,
            )
            if (index >= 0) rows.splice(index, 1)
          },
        }
      },
    },
    route(fn) {
      handle = fn
    },
  })

  const core = {
    database: {
      oid(id) {
        if (!id || id === "bad") return null
        return { id, toString: () => id }
      },
      async notes() {
        return {
          find(query) {
            const matched = notes.filter(
              (note) => note.workspaceId.id === query.workspaceId.id && !note.deletedAt,
            )
            return {
              limit() {
                return this
              },
              toArray: async () => matched,
            }
          },
          async findOne(query) {
            return (
              notes.find(
                (note) =>
                  note._id.id === query._id.id &&
                  note.workspaceId.id === query.workspaceId.id &&
                  !note.deletedAt,
              ) ?? null
            )
          },
        }
      },
    },
    queries: {
      async membershipFor(user, workspaceOid) {
        if (user.toString() === "outsider" || workspaceOid.id !== "workspace-1") return null
        return { role: "member" }
      },
    },
    permissions: {
      canReadNote(user, note) {
        if (note.deletedAt) return false
        if (note.createdBy === user.id) return true
        return note.readPermission === "workspace"
      },
    },
  }
  const user = { _id: { toString: () => "member" } }
  const post = (payload, current = user, workspace = "workspace-1") =>
    handle(
      new Request("https://example.test/api/extensions/" + config.id, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace, payload }),
      }),
      current,
      core,
    )

  assert.equal(
    (await handle(new Request("https://example.test/api/extensions/" + config.id))).status,
    405,
  )
  const denied = await post({ op: "load", from: "2026-12-14", to: "2026-12-20" }, {
    _id: { toString: () => "outsider" },
  })
  assert.equal(denied.status, 403)

  const listed = await (await post({ op: "load", from: "2026-12-14", to: "2026-12-20" })).json()
  assert.deepEqual(listed.recipes.map((recipe) => recipe.title), ["Butter chicken"])

  const saved = await (
    await post({ op: "save", date: "2026-12-17", recipeId: "", text: "  Leftovers  " })
  ).json()
  assert.equal(saved.ok, true)
  const planned = await (await post({ op: "load", from: "2026-12-14", to: "2026-12-20" })).json()
  assert.deepEqual(planned.days, [
    { date: "2026-12-17", recipeId: "", text: "Leftovers", servings: 0 },
  ])

  const missing = await (await post({ op: "save", date: "2026-12-18", recipeId: "secret", text: "" })).json()
  assert.equal(missing.ok, false)

  const linked = await (await post({ op: "save", date: "2026-12-18", recipeId: "butter", text: "" })).json()
  assert.equal(linked.ok, true)
  const opened = await (await post({ op: "recipe", id: "butter" })).json()
  assert.equal(opened.recipe.title, "Butter chicken")
  assert.match(opened.recipe.method[0].markdown, /\{\{hvidløg\}\}/)
  assert.equal(opened.recipe.baseServings, 4)

  const cleared = await (await post({ op: "clear", date: "2026-12-17" })).json()
  assert.equal(cleared.ok, true)
  const after = await (await post({ op: "load", from: "2026-12-14", to: "2026-12-20" })).json()
  assert.deepEqual(after.days, [
    { date: "2026-12-18", recipeId: "butter", text: "", servings: 0 },
  ])
  const scaled = await (
    await post({ op: "save", date: "2026-12-18", recipeId: "butter", text: "", servings: 6 })
  ).json()
  assert.equal(scaled.ok, true)
  const kept = await (await post({ op: "load", from: "2026-12-14", to: "2026-12-20" })).json()
  assert.equal(kept.days[0].servings, 6)
  await post({ op: "save", date: "2026-12-18", recipeId: "butter", text: "", servings: 100 })
  const rejected = await (await post({ op: "load", from: "2026-12-14", to: "2026-12-20" })).json()
  assert.equal(rejected.days[0].servings, 0)
})

const directory = mkdtempSync(join(tmpdir(), "mealplan-"))
await build({
  entryPoints: ["src/recipe.ts", "src/dates.ts"],
  bundle: true,
  format: "esm",
  outdir: directory,
  platform: "node",
})
const recipeModule = await import(pathToFileURL(join(directory, "recipe.js")).href)
const dateModule = await import(pathToFileURL(join(directory, "dates.js")).href)

test("recipe notes keep groups, headings and measured references", () => {
  const recipe = recipeModule.parseRecipe(butterChicken)
  assert.equal(recipe.title, "Butter chicken")
  assert.equal(recipeModule.servingsLabel(recipe), "4 portioner")
  assert.match(recipe.callouts[0].text, /30 min/)
  assert.match(recipe.ingredientsMarkdown, /^### Marinade/m)
  assert.match(recipe.ingredientsMarkdown, /^- 1 \[dåse\] hakkede tomater/m)
  assert.match(recipe.ingredientsMarkdown, /^- Ris$/m)
  assert.deepEqual(
    recipe.method.map((group) => group.title),
    ["Marinade", "Kylling og sauce", "Servering"],
  )
  const atBase = recipeModule.recipeAtServings(recipe, 4)
  assert.equal(
    atBase.method[0].markdown,
    "1. Pres 3 fed hvidløg og riv 3 cm frisk ingefær fint.",
  )
  assert.match(atBase.method[1].markdown, /^5\. Skær 500 g kyllingebryst/)
  const doubled = recipeModule.recipeAtServings(recipe, 8)
  assert.match(doubled.ingredientsMarkdown, /^- 2 \[dåse\] hakkede tomater/m)
  assert.match(doubled.ingredientsMarkdown, /^- 1000 g kyllingebryst/m)
  assert.match(doubled.ingredientsMarkdown, /^- Ris$/m)
  assert.equal(
    doubled.method[0].markdown,
    "1. Pres 6 fed hvidløg og riv 6 cm frisk ingefær fint.",
  )
  assert.equal(recipeModule.servingsLabel(doubled), "8 portioner")
  const halfAgain = recipeModule.recipeAtServings(recipe, 6)
  assert.match(halfAgain.ingredientsMarkdown, /^- 1,5 \[dåse\] hakkede tomater/m)

  const pasta = recipeModule.parseRecipe(carbonara)
  assert.equal(pasta.title, "Spaghetti Carbornara")
  assert.equal(pasta.ingredientsHeading, "Ingredients")
  assert.equal(pasta.methodHeading, "Instructions")
  assert.match(pasta.ingredientsMarkdown, /^- 2 æg/m)
  const pastaAtBase = recipeModule.recipeAtServings(pasta, 4)
  assert.match(
    pastaAtBase.method[0].markdown,
    /^2\. Skær 1 løg fint ud, og steg det på en stor pande i smør\./m,
  )
  assert.match(pastaAtBase.method[0].markdown, /bestående af 2 æg/)
  assert.match(recipeModule.recipeAtServings(pasta, 8).method[0].markdown, /bestående af 4 æg/)
  assert.equal(recipeModule.parseRecipe("# Not a recipe"), null)
})

test("plan dates stay on a Monday-start window", () => {
  assert.equal(dateModule.isDateKey("2026-12-17"), true)
  assert.equal(dateModule.isDateKey("2026-02-31"), false)
  assert.deepEqual(dateModule.planWindow("2026-12-17"), {
    from: "2026-12-14",
    to: "2027-01-10",
  })
  assert.equal(dateModule.shiftDateKey("2026-12-31", 1), "2027-01-01")
  assert.equal(dateModule.weekStartKey("2026-12-17"), "2026-12-14")
  assert.deepEqual(dateModule.weekBounds("2026-12-14"), {
    from: "2026-12-07",
    to: "2026-12-27",
  })
  assert.match(dateModule.weekRangeLabel("2026-12-14"), /14/)
  assert.match(dateModule.weekRangeLabel("2026-12-14"), /20/)
  assert.deepEqual(dateModule.windowAround("2026-12-17"), {
    from: "2026-12-10",
    to: "2026-12-31",
  })
  assert.deepEqual(
    dateModule.slideWindow({ from: "2026-12-10", to: "2026-12-31" }, -1, 10),
    { from: "2026-12-03", to: "2026-12-24" },
  )
  assert.deepEqual(
    dateModule.slideWindow({ from: "2026-12-10", to: "2026-12-31" }, 1, 0),
    { from: "2026-12-10", to: "2027-01-07" },
  )
  const full = { from: "2026-12-01", to: "2027-01-04" }
  assert.equal(dateModule.daySpan(full.from, full.to), 34)
  assert.deepEqual(dateModule.slideWindow(full, 1, 2), full)
  assert.deepEqual(dateModule.slideWindow(full, 1, 12), {
    from: "2026-12-08",
    to: "2027-01-11",
  })
})

test("document example supplies a validated payload, search, public output and export", async () => {
  const bundle = unzipSync(readFileSync("examples/document/plugin.zip"))
  const metadata = manifest.parse(JSON.parse(strFromU8(bundle["manifest.json"])))
  const mod = { exports: {} }
  Function("module", "exports", strFromU8(bundle["server.js"]))(mod, mod.exports)
  let provider
  mod.exports.default({
    document(name, hooks) {
      assert.equal(name, metadata.documents[0].id)
      provider = hooks
    },
  })
  const initial = provider.create({})
  assert.deepEqual(initial, { value: "" })
  assert.throws(() => provider.patch({ data: { value: 42 } }))
  const data = provider.patch({ data: { value: "Stored" } })
  const note = { documentData: data }
  assert.equal(provider.search({ data }), "Stored")
  assert.equal(provider.renderPublic({ note }), "Stored")
  assert.deepEqual(await provider.export({ note }).json(), data)
  assert.ok(bundle["client.js"].length)
})
