import type { Server } from "@backticknotes/plugin-sdk"
import { isDateKey } from "./dates"
import { parseRecipe } from "./recipe"

const DAYS = "meals.planner.days"
const NOTE_LIMIT = 240

const json = (body: unknown, status = 200) =>
  Response.json(body, { status })

const servingsOf = (value: unknown) => {
  const count = Number(value)
  return Number.isInteger(count) && count >= 1 && count <= 99 ? count : 0
}

const span = (from: string, to: string) => {
  const start = Date.parse(from + "T00:00:00Z")
  const end = Date.parse(to + "T00:00:00Z")
  return Math.round((end - start) / 86400000)
}

const readable = (
  doc: {
    createdBy?: { toString(): string }
    readPermission?: string
    writePermission?: string
    deletedAt?: Date | null
  },
  userId: string,
  membership: { role: string },
  core: { permissions: { canReadNote: (...args: unknown[]) => boolean } },
) =>
  core.permissions.canReadNote(
    { id: userId },
    {
      createdBy: doc.createdBy?.toString?.() ?? "",
      readPermission: doc.readPermission,
      writePermission: doc.writePermission,
      deletedAt: doc.deletedAt ? String(doc.deletedAt) : null,
    },
    membership,
  )

export default function activate(api: Server) {
  const days = () => api.db.collection(DAYS)
  days()
    .createIndex({ workspaceId: 1, date: 1 }, { unique: true })
    .catch((error: unknown) => {
      console.error("Meal plan index", error)
    })

  api.route(async (request, user, core) => {
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { Allow: "POST" } })
    }
    let body: { workspace?: unknown; payload?: unknown }
    try {
      body = await request.json()
    } catch {
      return json({ ok: false, error: "Invalid request" }, 400)
    }
    const workspace = typeof body.workspace === "string" ? body.workspace : ""
    const workspaceOid = core.database.oid(workspace)
    if (!user || !workspaceOid) {
      return json({ ok: false, error: "Workspace unavailable" }, 403)
    }
    const membership = await core.queries.membershipFor(user._id, workspaceOid)
    if (!membership) return json({ ok: false, error: "Workspace unavailable" }, 403)
    const payload =
      body.payload && typeof body.payload === "object"
        ? (body.payload as Record<string, unknown>)
        : {}
    const userId = user._id.toString()
    const notes = async () => core.database.notes()

    const recipeNote = async (id: string) => {
      const noteId = core.database.oid(id)
      if (!noteId) return null
      const doc = await (
        await notes()
      ).findOne({ _id: noteId, workspaceId: workspaceOid, deletedAt: null })
      if (!doc || typeof doc.content !== "string") return null
      if (!readable(doc, userId, membership, core)) return null
      const recipe = parseRecipe(doc.content)
      if (!recipe) return null
      if (!recipe.title) recipe.title = String(doc.title || "Recipe")
      return { id: doc._id.toString(), recipe }
    }

    if (payload.op === "load") {
      const from = String(payload.from ?? "")
      const to = String(payload.to ?? "")
      if (!isDateKey(from) || !isDateKey(to) || span(from, to) < 0 || span(from, to) > 42) {
        return json({ ok: false, error: "Choose a shorter range of days." })
      }
      const rows = await days()
        .find({ workspaceId: workspace, date: { $gte: from, $lte: to } })
        .toArray()
      const planned = new Map<
        string,
        { date: string; recipeId: string; text: string; servings: number; updatedAt: string }
      >()
      for (const row of rows) {
        const date = String(row.date ?? "")
        if (!isDateKey(date)) continue
        const next = {
          date,
          recipeId: String(row.recipeId ?? ""),
          text: String(row.text ?? ""),
          servings: servingsOf(row.servings),
          updatedAt: String(row.updatedAt ?? ""),
        }
        const previous = planned.get(date)
        if (!previous || next.updatedAt > previous.updatedAt) planned.set(date, next)
      }
      const docs = await (await notes())
        .find({ workspaceId: workspaceOid, deletedAt: null })
        .limit(2000)
        .toArray()
      const recipes = []
      for (const doc of docs) {
        if (typeof doc.content !== "string" || !doc.content.trimStart().startsWith("---")) continue
        if (!readable(doc, userId, membership, core)) continue
        const recipe = parseRecipe(doc.content)
        if (!recipe) continue
        recipes.push({
          id: doc._id.toString(),
          title: recipe.title || String(doc.title || "Recipe"),
        })
      }
      recipes.sort((left, right) => left.title.localeCompare(right.title))
      return json({
        ok: true,
        days: [...planned.values()]
          .map(({ date, recipeId, text, servings }) => ({
            date,
            recipeId,
            text,
            servings: recipeId ? servings : 0,
          }))
          .sort((left, right) => left.date.localeCompare(right.date)),
        recipes,
      })
    }

    if (payload.op === "recipe") {
      const found = await recipeNote(String(payload.id ?? ""))
      if (!found) return json({ ok: false, error: "Recipe unavailable" })
      return json({ ok: true, recipe: found.recipe })
    }

    if (payload.op === "clear") {
      const date = String(payload.date ?? "")
      if (!isDateKey(date)) return json({ ok: false, error: "Choose a day." })
      await days().deleteOne({ workspaceId: workspace, date })
      return json({ ok: true })
    }

    if (payload.op === "save") {
      const date = String(payload.date ?? "")
      const recipeId = String(payload.recipeId ?? "").trim()
      const text = String(payload.text ?? "").replace(/\s+/g, " ").trim().slice(0, NOTE_LIMIT)
      const servings = recipeId ? servingsOf(payload.servings) : 0
      if (!isDateKey(date)) return json({ ok: false, error: "Choose a day." })
      if (!recipeId && !text) {
        return json({ ok: false, error: "Add a recipe or a note." })
      }
      if (recipeId) {
        const found = await recipeNote(recipeId)
        if (!found) return json({ ok: false, error: "Recipe unavailable" })
      }
      await days().updateOne(
        { workspaceId: workspace, date },
        {
          $set: {
            workspaceId: workspace,
            date,
            recipeId,
            text: recipeId ? "" : text,
            servings,
            updatedAt: new Date().toISOString(),
          },
        },
        { upsert: true },
      )
      return json({ ok: true })
    }

    return json({ ok: false, error: "Unknown request" }, 400)
  })
}
