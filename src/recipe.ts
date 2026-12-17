export type Ingredient = {
  text: string
  amount: string
  name: string
}

export type IngredientGroup = {
  title: string
  items: Ingredient[]
}

export type Step = {
  number: number
  text: string
}

export type MethodGroup = {
  title: string
  steps: Step[]
}

export type Callout = {
  kind: string
  text: string
}

export type Recipe = {
  title: string
  servings: string
  locale: string
  ingredientsHeading: string
  methodHeading: string
  callouts: Callout[]
  ingredients: IngredientGroup[]
  method: MethodGroup[]
}

const UNITS = new Set([
  "g",
  "kg",
  "mg",
  "ml",
  "cl",
  "dl",
  "l",
  "oz",
  "lb",
  "lbs",
  "tsp",
  "tbsp",
  "cup",
  "cups",
  "stk",
  "spsk",
  "tsk",
  "ss",
  "ts",
  "knsp",
  "pinch",
])

const QUANTITY =
  /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?(?:\s*-\s*\d+(?:[.,]\d+)?)?)\s+([\s\S]+)$/

const same = (left: string, right: string) =>
  left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase()

const readFrontmatter = (content: string) => {
  const text = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")
  if (!text.startsWith("---\n")) return null
  const end = text.indexOf("\n---\n", 4)
  if (end < 0) return null
  const fields: Record<string, string> = {}
  for (const line of text.slice(4, end).split("\n")) {
    const match = /^([A-Za-z][A-Za-z0-9]*)\s*:\s*(.*)$/.exec(line.trim())
    if (!match) continue
    fields[match[1]] = match[2].trim().replace(/^["']|["']$/g, "")
  }
  return { fields, body: text.slice(end + "\n---\n".length) }
}

const parseIngredient = (text: string): Ingredient => {
  const quantity = QUANTITY.exec(text)
  if (!quantity) return { text, amount: "", name: text }
  const qty = quantity[1]
  let rest = quantity[2].trim()
  let unit = ""
  const bracket = /^\[([^\]]+)\]\s*([\s\S]*)$/.exec(rest)
  if (bracket) {
    unit = bracket[1].trim()
    rest = bracket[2].trim()
  } else {
    const word = /^(\S+)\s+([\s\S]+)$/.exec(rest)
    const token = word?.[1].toLocaleLowerCase().replace(/\.$/, "") ?? ""
    if (word && UNITS.has(token)) {
      unit = word[1]
      rest = word[2].trim()
    }
  }
  return {
    text,
    amount: unit ? `${qty} ${unit}` : qty,
    name: rest,
  }
}

const parseGroups = (body: string) => {
  const chunks = body.split(/\n(?=### )/)
  return chunks.map((chunk) => {
    const lines = chunk.split("\n")
    const heading = /^###\s+(.+)$/.exec(lines[0])
    return {
      title: heading?.[1].trim() ?? "",
      lines: (heading ? lines.slice(1) : lines)
        .map((line) => line.trim())
        .filter(Boolean),
    }
  })
}

const fillAmounts = (step: string, ingredients: Ingredient[]) =>
  step.replace(/\{\{([^}]+)\}\}/g, (_, raw: string) => {
    const key = String(raw).trim().toLocaleLowerCase()
    const found = ingredients.find(
      (item) => item.name.toLocaleLowerCase() === key,
    )
    return found?.amount || String(raw).trim()
  })

export const parseRecipe = (content: string): Recipe | null => {
  const source = readFrontmatter(content)
  if (!source || source.fields.type !== "recipe") return null
  const ingredientsHeading = source.fields.ingredientsHeading || "Ingredients"
  const methodHeading = source.fields.methodHeading || "Instructions"
  const headingAt = source.body.search(/^## /m)
  const preamble = headingAt < 0 ? source.body : source.body.slice(0, headingAt)
  const rest = headingAt < 0 ? "" : source.body.slice(headingAt)
  const title = /^#\s+(.+)$/m.exec(preamble)?.[1].trim() ?? ""
  const callouts: Callout[] = []
  preamble.replace(/^:::(\w+)\n([\s\S]*?)\n:::/gm, (_, kind: string, text: string) => {
    callouts.push({ kind: kind.toLocaleLowerCase(), text: text.trim() })
    return ""
  })

  const ingredients: IngredientGroup[] = []
  const method: MethodGroup[] = []
  for (const section of rest.split(/\n(?=## )/)) {
    const [first, ...lines] = section.split("\n")
    const heading = first.replace(/^##\s+/, "").trim()
    const body = lines.join("\n")
    if (same(heading, ingredientsHeading)) {
      for (const group of parseGroups(body)) {
        const items = group.lines
          .filter((line) => /^[-*]\s+/.test(line))
          .map((line) => parseIngredient(line.replace(/^[-*]\s+/, "")))
        if (items.length) ingredients.push({ title: group.title, items })
      }
    } else if (same(heading, methodHeading)) {
      for (const group of parseGroups(body)) {
        const steps: Step[] = []
        for (const line of group.lines) {
          const numbered = /^(\d+)\.\s+(.+)$/.exec(line)
          const bullet = /^[-*]\s+(.+)$/.exec(line)
          if (numbered) {
            steps.push({ number: Number(numbered[1]), text: numbered[2].trim() })
          } else if (bullet) {
            steps.push({
              number: (steps.at(-1)?.number ?? 0) + 1,
              text: bullet[1].trim(),
            })
          } else if (steps.length) {
            steps[steps.length - 1].text += " " + line
          }
        }
        if (steps.length) method.push({ title: group.title, steps })
      }
    }
  }

  const flat = ingredients.flatMap((group) => group.items)
  for (const group of method) {
    for (const step of group.steps) step.text = fillAmounts(step.text, flat)
  }

  return {
    title,
    servings: source.fields.servings ?? "",
    locale: source.fields.locale ?? "",
    ingredientsHeading,
    methodHeading,
    callouts,
    ingredients,
    method,
  }
}

export const servingsLabel = (recipe: Pick<Recipe, "servings" | "locale">) => {
  const count = Number(recipe.servings)
  if (!Number.isInteger(count) || count <= 0) return ""
  if (recipe.locale.toLocaleLowerCase().startsWith("da")) {
    return count === 1 ? "1 portion" : `${count} portioner`
  }
  return count === 1 ? "Serves 1" : `Serves ${count}`
}
