import React from "react"
import type { Client, Context } from "@backticknotes/plugin-sdk"
import {
  Button,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Frame,
  FrameHeader,
  FramePanel,
  FrameTitle,
  Input,
  Separator,
} from "@backticknotes/plugin-sdk/host-ui"
import {
  isDateKey,
  longDateLabel,
  planWindow,
  shiftDateKey,
  todayKey,
  weekdayLabel,
} from "./dates"
import { servingsLabel, type Recipe } from "./recipe"

type RecipeSummary = { id: string; title: string }
type DayPlan = { date: string; recipeId: string; text: string }
type LoadResult = {
  ok: boolean
  error?: string
  days?: DayPlan[]
  recipes?: RecipeSummary[]
}
type RecipeResult = { ok: boolean; error?: string; recipe?: Recipe | null }
type SaveResult = { ok: boolean; error?: string }

const request = async <T,>(api: Client, payload: unknown) => {
  const result = await api.server<T>(payload)
  return result
}

export const createMealPlan = (api: Client) => {
  const MealPlan = ({
    slug,
    segments,
  }: Context & { segments: string[]; children?: React.ReactNode }) => {
    const today = todayKey()
    const requested = segments[0] ?? ""
    const selected = isDateKey(requested) ? requested : today
    const range = planWindow(selected)
    const [days, setDays] = React.useState<DayPlan[]>([])
    const [recipes, setRecipes] = React.useState<RecipeSummary[]>([])
    const [recipe, setRecipe] = React.useState<Recipe | null>(null)
    const [loaded, setLoaded] = React.useState(false)
    const [recipeLoaded, setRecipeLoaded] = React.useState(false)
    const [saving, setSaving] = React.useState(false)
    const [error, setError] = React.useState("")
    const [picker, setPicker] = React.useState(false)
    const [editing, setEditing] = React.useState(false)
    const strip = React.useRef<HTMLDivElement>(null)
    const [draft, setDraft] = React.useState("")

    React.useEffect(() => {
      if (requested === selected) return
      api.router.replace(`/w/${slug}/mealplan/${selected}`)
    }, [requested, selected, slug])

    React.useEffect(() => {
      let cancelled = false
      setError("")
      request<LoadResult>(api, {
        op: "load",
        from: range.from,
        to: range.to,
      })
        .then((result) => {
          if (cancelled) return
          if (!result.ok) {
            setError(result.error || "Could not load the meal plan.")
            return
          }
          setDays(result.days ?? [])
          setRecipes(result.recipes ?? [])
          setLoaded(true)
        })
        .catch(() => {
          if (!cancelled) setError("Could not load the meal plan.")
        })
      return () => {
        cancelled = true
      }
    }, [range.from, range.to])

    const day = days.find((item) => item.date === selected)
    const recipeId = day?.recipeId ?? ""

    React.useEffect(() => {
      setDraft(day?.text ?? "")
      setEditing(false)
      setPicker(false)
      setError("")
    }, [selected, day?.text, day?.recipeId])

    React.useEffect(() => {
      if (!recipeId) {
        setRecipe(null)
        setRecipeLoaded(true)
        return
      }
      let cancelled = false
      setRecipe(null)
      setRecipeLoaded(false)
      request<RecipeResult>(api, { op: "recipe", id: recipeId })
        .then((result) => {
          if (cancelled) return
          setRecipe(result.ok ? result.recipe ?? null : null)
          setRecipeLoaded(true)
          if (!result.ok) setError(result.error || "Could not open that recipe.")
        })
        .catch(() => {
          if (!cancelled) {
            setRecipe(null)
            setRecipeLoaded(true)
            setError("Could not open that recipe.")
          }
        })
      return () => {
        cancelled = true
      }
    }, [recipeId])

    React.useEffect(() => {
      const node = document.getElementById("mealplan-day-" + selected)
      const parent = strip.current
      if (!node || !parent) return
      const reduce = globalThis.matchMedia("(prefers-reduced-motion: reduce)").matches
      const next =
        parent.scrollLeft +
        node.getBoundingClientRect().left -
        parent.getBoundingClientRect().left -
        (parent.clientWidth - node.clientWidth) / 2
      parent.scrollTo({ left: Math.max(0, next), behavior: reduce ? "auto" : "smooth" })
    }, [selected, range.from])

    const chooseDay = (date: string) => {
      api.router.push(`/w/${slug}/mealplan/${date}`)
    }

    const remember = (next: DayPlan | null) => {
      setDays((current) => {
        const rest = current.filter((item) => item.date !== selected)
        return next ? [...rest, next] : rest
      })
    }

    const save = async (next: { recipeId: string; text: string }) => {
      setSaving(true)
      setError("")
      try {
        const result = await request<SaveResult>(api, {
          op: "save",
          date: selected,
          recipeId: next.recipeId,
          text: next.text,
        })
        if (!result.ok) {
          setError(result.error || "Could not save this day.")
          return
        }
        remember({ date: selected, recipeId: next.recipeId, text: next.text })
        setEditing(false)
        setPicker(false)
      } catch {
        setError("Could not save this day.")
      } finally {
        setSaving(false)
      }
    }

    const clear = async () => {
      setSaving(true)
      setError("")
      try {
        const result = await request<SaveResult>(api, { op: "clear", date: selected })
        if (!result.ok) {
          setError(result.error || "Could not clear this day.")
          return
        }
        remember(null)
        setDraft("")
        setEditing(false)
      } catch {
        setError("Could not clear this day.")
      } finally {
        setSaving(false)
      }
    }

    const summary = recipes.find((item) => item.id === recipeId)
    const title = recipe?.title || summary?.title || ""
    const showNoteForm = !recipeId && (!day?.text || editing)
    const daysInView: string[] = []
    for (let date = range.from; date <= range.to; date = shiftDateKey(date, 1)) {
      daysInView.push(date)
    }
    const groupedMethod = (recipe?.method.filter((group) => group.title).length ?? 0) > 0

    return (
      <div className="mealplan">
        <div className="mealplan-body">
          <p className="mealplan-kicker">Meal plan</p>
          <div className="mealplan-dates">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => chooseDay(shiftDateKey(selected, -7))}
            >
              Earlier
            </Button>
            <div className="mealplan-strip" ref={strip}>
              {daysInView.map((date) => (
                <button
                  key={date}
                  id={"mealplan-day-" + date}
                  type="button"
                  className="mealplan-day"
                  aria-label={longDateLabel(date)}
                  aria-pressed={date === selected}
                  data-today={date === today ? "true" : "false"}
                  onClick={() => chooseDay(date)}
                >
                  <span className="mealplan-day-name">{weekdayLabel(date)}</span>
                  <span className="mealplan-day-num">{Number(date.slice(-2))}</span>
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => chooseDay(shiftDateKey(selected, 7))}
            >
              Later
            </Button>
          </div>

          {error ? (
            <p className="mealplan-alert" role="alert">
              {error}
            </p>
          ) : null}

          {!loaded ? (
            <p className="mealplan-status" role="status">
              Loading meal plan
            </p>
          ) : recipeId ? (
            <RecipeDay
              title={title || "Recipe"}
              recipe={recipe}
              loaded={recipeLoaded}
              saving={saving}
              onOpen={() => api.router.push(`/w/${slug}/note/${recipeId}`)}
              onChange={() => setPicker(true)}
              onClear={clear}
              groupedMethod={groupedMethod}
            />
          ) : (
            <EmptyDay
              date={selected}
              text={day?.text ?? ""}
              draft={draft}
              editing={showNoteForm}
              saving={saving}
              onDraft={setDraft}
              onEdit={() => setEditing(true)}
              onSave={() => save({ recipeId: "", text: draft.trim() })}
              onClear={clear}
              onAdd={() => setPicker(true)}
            />
          )}

          <Dialog open={picker} onOpenChange={setPicker}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add recipe</DialogTitle>
                <DialogDescription>
                  Choose a recipe from this workspace.
                </DialogDescription>
              </DialogHeader>
              <Command>
                <CommandInput placeholder="Search recipes" />
                <CommandList className="mealplan-recipes">
                  <CommandEmpty>
                    No recipes yet. A recipe note starts with type: recipe in its
                    frontmatter.
                  </CommandEmpty>
                  <CommandGroup>
                    {recipes.map((item) => (
                      <CommandItem
                        key={item.id}
                        value={item.title + " " + item.id}
                        disabled={saving}
                        onSelect={() => save({ recipeId: item.id, text: "" })}
                      >
                        {item.title}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </CommandList>
              </Command>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    )
  }

  return MealPlan
}

const RecipeDay = ({
  title,
  recipe,
  loaded,
  saving,
  groupedMethod,
  onOpen,
  onChange,
  onClear,
}: {
  title: string
  recipe: Recipe | null
  loaded: boolean
  saving: boolean
  groupedMethod: boolean
  onOpen: () => void
  onChange: () => void
  onClear: () => void
}) => {
  const portions = recipe ? servingsLabel(recipe) : ""
  return (
    <>
      <h1 className="mealplan-title">{title}</h1>
      {portions ? <p className="mealplan-servings">{portions}</p> : null}
      <button type="button" className="mealplan-open" onClick={onOpen}>
        <span className="mealplan-open-mark" aria-hidden="true" />
        <span>
          <span className="mealplan-open-title">{title}</span>
          <span className="mealplan-open-action">Open the recipe &gt;</span>
        </span>
      </button>
      {!loaded ? (
        <p className="mealplan-status" role="status">
          Loading recipe
        </p>
      ) : recipe ? (
        <>
          {recipe.callouts.map((callout) => (
            <aside
              key={callout.kind + callout.text}
              className="mealplan-callout"
              data-kind={callout.kind}
            >
              {callout.text}
            </aside>
          ))}
          {recipe.ingredients.length ? (
            <Frame>
              <FrameHeader>
                <FrameTitle>{recipe.ingredientsHeading}</FrameTitle>
              </FrameHeader>
              <FramePanel>
                {recipe.ingredients.map((group, index) => (
                  <section
                    key={group.title || "ingredients-" + index}
                    className="mealplan-group"
                  >
                    {group.title ? <h3>{group.title}</h3> : null}
                    <ul className="mealplan-list">
                      {group.items.map((item) => (
                        <li key={item.text}>{item.text}</li>
                      ))}
                    </ul>
                  </section>
                ))}
              </FramePanel>
            </Frame>
          ) : null}
          {recipe.method.length ? (
            <div className="mealplan-stack">
              {groupedMethod ? (
                <h2 className="mealplan-section">{recipe.methodHeading}</h2>
              ) : null}
              {recipe.method.map((group, index) => (
                <Frame key={(group.title || recipe.methodHeading) + index}>
                  <FrameHeader>
                    <FrameTitle>{group.title || recipe.methodHeading}</FrameTitle>
                  </FrameHeader>
                  <FramePanel>
                    <ol className="mealplan-list">
                      {group.steps.map((step) => (
                        <li key={step.number + step.text} value={step.number}>
                          {step.text}
                        </li>
                      ))}
                    </ol>
                  </FramePanel>
                </Frame>
              ))}
            </div>
          ) : null}
        </>
      ) : (
        <p className="mealplan-status" role="status">
          This recipe is no longer available.
        </p>
      )}
      <div className="mealplan-actions">
        <Button type="button" variant="outline" disabled={saving} onClick={onChange}>
          Change recipe
        </Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={onClear}>
          Clear
        </Button>
      </div>
    </>
  )
}

const EmptyDay = ({
  date,
  text,
  draft,
  editing,
  saving,
  onDraft,
  onEdit,
  onSave,
  onClear,
  onAdd,
}: {
  date: string
  text: string
  draft: string
  editing: boolean
  saving: boolean
  onDraft: (value: string) => void
  onEdit: () => void
  onSave: () => void
  onClear: () => void
  onAdd: () => void
}) => (
  <>
    <h1 className="mealplan-title">{text && !editing ? text : longDateLabel(date)}</h1>
    {editing ? (
      <>
        <Button type="button" variant="outline" className="mealplan-add" onClick={onAdd}>
          + Add recipe
        </Button>
        <div className="mealplan-or">
          <Separator />
          <span>Or</span>
          <Separator />
        </div>
        <form
          className="mealplan-note"
          onSubmit={(event) => {
            event.preventDefault()
            onSave()
          }}
        >
          <Input
            className="mealplan-note-input"
            value={draft}
            placeholder="Enter what you're having..."
            aria-label="What you're having"
            disabled={saving}
            onChange={(event: React.ChangeEvent<HTMLInputElement>) =>
              onDraft(event.target.value)
            }
          />
          <Button type="submit" disabled={saving || !draft.trim()}>
            Save
          </Button>
        </form>
      </>
    ) : (
      <div className="mealplan-actions">
        <Button type="button" variant="outline" disabled={saving} onClick={onEdit}>
          Edit
        </Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={onClear}>
          Clear
        </Button>
      </div>
    )}
  </>
)
