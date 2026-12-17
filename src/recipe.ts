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
  baseServings: number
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

const AMOUNT =
  /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?))?/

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
  const preamble = preambleText(intro)
  const servings = source.fields.servings ?? ""

  return {
    title,
    servings,
    baseServings:
      countOf(source.fields.baseServings) ||
      countOf(source.fields.basePortions) ||
      countOf(servings),
    locale: source.fields.locale ?? "",
    ingredientsHeading,
    methodHeading,
    callouts,
    preamble,
    ingredientsMarkdown,
    method,
  }
}

const countOf = (value: string | undefined) => {
  const count = Number(value)
  return Number.isInteger(count) && count > 0 ? count : 0
}

const parseQuantity = (value: string) => {
  const parts = value.trim().split(/\s+/)
  const fraction = parts.pop()?.replace(",", ".") ?? ""
  const [numerator, denominator = "1"] = fraction.split("/")
  const whole = parts.length ? Number(parts[0]) : 0
  const number = Number(numerator)
  const divisor = Number(denominator)
  if (!Number.isFinite(whole) || !Number.isFinite(number) || !divisor) return null
  return whole + number / divisor
}

const formatQuantity = (value: number, locale: string) => {
  const language = locale.toLocaleLowerCase().startsWith("da") ? "da-DK" : locale || "en"
  try {
    return new Intl.NumberFormat(language, {
      maximumFractionDigits: 3,
      useGrouping: false,
    }).format(value)
  } catch {
    return new Intl.NumberFormat("en", {
      maximumFractionDigits: 3,
      useGrouping: false,
    }).format(value)
  }
}

const scaleAmount = (amount: string, factor: number, locale: string) => {
  if (factor === 1) return amount
  const match = AMOUNT.exec(amount)
  if (!match) return amount
  const low = parseQuantity(match[1])
  const high = match[2] ? parseQuantity(match[2]) : null
  if (low == null || (match[2] && high == null)) return amount
  const text =
    formatQuantity(low * factor, locale) +
    (high == null ? "" : "–" + formatQuantity(high * factor, locale))
  return text + amount.slice(match[0].length)
}

const scaleIngredients = (markdown: string, factor: number, locale: string) => {
  if (factor === 1) return markdown
  return markdown
    .split("\n")
    .map((line) => {
      const prefix = /^(\s*[-*+]\s+(?:\[[ xX]\]\s+)?)/.exec(line)
      if (!prefix) return line
      const rest = line.slice(prefix[1].length)
      return prefix[1] + scaleAmount(rest, factor, locale)
    })
    .join("\n")
}

export const recipeAtServings = (recipe: Recipe, servings: number): Recipe => {
  const count = Number.isInteger(servings) && servings > 0 ? servings : recipe.baseServings
  const factor = recipe.baseServings > 0 && count > 0 ? count / recipe.baseServings : 1
  const ingredientsMarkdown = scaleIngredients(recipe.ingredientsMarkdown, factor, recipe.locale)
  const amounts = ingredientAmounts(recipe.ingredientsMarkdown).map((item) => ({
    name: item.name,
    amount: scaleAmount(item.amount, factor, recipe.locale),
  }))
  return {
    ...recipe,
    servings: count ? String(count) : recipe.servings,
    ingredientsMarkdown,
    method: recipe.method.map((group) => ({
      ...group,
      markdown: fillAmounts(group.markdown, amounts),
    })),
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
