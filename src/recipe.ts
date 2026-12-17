type Ingredient = {
  amount: string
  name: string
}

export type MethodGroup = {
  title: string
  markdown: string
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
  preamble: string
  ingredientsMarkdown: string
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

const parseIngredient = (text: string): Ingredient | null => {
  const quantity = QUANTITY.exec(text)
  if (!quantity) return null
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
    amount: unit ? `${qty} ${unit}` : qty,
    name: rest,
  }
}

const ingredientAmounts = (markdown: string) => {
  const amounts: Ingredient[] = []
  for (const line of markdown.split("\n")) {
    const item = line.trim().replace(/^[-*]\s+/, "")
    if (item === line.trim()) continue
    const parsed = parseIngredient(item)
    if (parsed) amounts.push(parsed)
  }
  return amounts
}

const parseGroups = (body: string) =>
  body.split(/\n(?=### )/).flatMap((chunk) => {
    const heading = /^###\s+([^\n]+)\n?([\s\S]*)$/.exec(chunk)
    const title = heading?.[1].trim() ?? ""
    const markdown = (heading ? heading[2] : chunk).trim()
    return markdown ? [{ title, markdown }] : []
  })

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
  const intro = headingAt < 0 ? source.body : source.body.slice(0, headingAt)
  const rest = headingAt < 0 ? "" : source.body.slice(headingAt)
  const title = /^#\s+(.+)$/m.exec(intro)?.[1].trim() ?? ""
  const callouts: Callout[] = []
  intro.replace(/^:::(\w+)\n([\s\S]*?)\n:::/gm, (_, kind: string, text: string) => {
    callouts.push({ kind: kind.toLocaleLowerCase(), text: text.trim() })
    return ""
  })

  const ingredientSections: string[] = []
  const method: MethodGroup[] = []
  for (const section of rest.split(/\n(?=## )/)) {
    const [first, ...lines] = section.split("\n")
    const heading = first.replace(/^##\s+/, "").trim()
    const body = lines.join("\n").trim()
    if (!body) continue
    if (same(heading, ingredientsHeading)) ingredientSections.push(body)
    else if (same(heading, methodHeading)) {
      method.push(
        ...parseGroups(body).map((group) => ({
          title: group.title,
          markdown: group.markdown,
        })),
      )
    }
  }

  const ingredientsMarkdown = ingredientSections.join("\n\n")
  const amounts = ingredientAmounts(ingredientsMarkdown)
  for (const group of method) group.markdown = fillAmounts(group.markdown, amounts)
  const preamble = preambleText(intro)

  return {
    title,
    servings: source.fields.servings ?? "",
    locale: source.fields.locale ?? "",
    ingredientsHeading,
    methodHeading,
    callouts,
    preamble,
    ingredientsMarkdown,
    method,
  }
}

const preambleText = (preamble: string) =>
  preamble
    .replace(/^:::(\w+)\n[\s\S]*?\n:::/gm, "")
    .replace(/^#\s+.+$/m, "")
    .trim()

export const servingsLabel = (recipe: Pick<Recipe, "servings" | "locale">) => {
  const count = Number(recipe.servings)
  if (!Number.isInteger(count) || count <= 0) return ""
  if (recipe.locale.toLocaleLowerCase().startsWith("da")) {
    return count === 1 ? "1 portion" : `${count} portioner`
  }
  return count === 1 ? "Serves 1" : `Serves ${count}`
}
