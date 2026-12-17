import React from "react"
import ReactMarkdown from "react-markdown"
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
  FrameFooter,
  FrameHeader,
  FramePanel,
  FrameTitle,
  Input,
  Separator,
} from "@backticknotes/plugin-sdk/host-ui"
import {
  isDateKey,
  longDateLabel,
  shiftDateKey,
  todayKey,
  weekdayLabel,
  weekBounds,
  weekRangeLabel,
  weekStartKey,
} from "./dates"
import { recipeAtServings, servingsLabel, type Recipe } from "./recipe"

const noteDate = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeZone: "UTC",
})

type RecipeSummary = { id: string; title: string }
type DayPlan = { date: string; recipeId: string; text: string; servings: number }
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

const datesFrom = (start: string, count: number) => {
  const dates: string[] = []
  for (let index = 0; index < count; index += 1) dates.push(shiftDateKey(start, index))
  return dates
}

const DayStrip = ({
  selected,
  today,
  onSelect,
  onBounds,
}: {
  selected: string
  today: string
  onSelect: (date: string) => void
  onBounds: (bounds: { from: string; to: string }) => void
}) => {
  const strip = React.useRef<HTMLDivElement>(null)
  const [monday, setMonday] = React.useState(() => weekStartKey(selected))
  const onBoundsRef = React.useRef(onBounds)
  const paging = React.useRef(false)
  const seenSelected = React.useRef(selected)
  onBoundsRef.current = onBounds

  React.useEffect(() => {
    onBoundsRef.current(weekBounds(monday))
  }, [monday])

  React.useLayoutEffect(() => {
    const el = strip.current
    if (!el) return
    const jumped = seenSelected.current !== selected
    seenSelected.current = selected
    const selectedWeek = weekStartKey(selected)
    if (jumped && selectedWeek !== monday) {
      setMonday(selectedWeek)
      return
    }
    el.scrollLeft = el.clientWidth
    paging.current = false
  }, [monday, selected])

  React.useEffect(() => {
    const el = strip.current
    if (!el) return
    let timer = 0
    const settle = () => {
      const width = el.clientWidth
      if (width <= 0) return
      const page = Math.round(el.scrollLeft / width)
      if (page === 1) {
        paging.current = false
        return
      }
      if (paging.current) return
      paging.current = true
      setMonday((current) => shiftDateKey(current, page < 1 ? -7 : 7))
    }
    const onScroll = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(settle, 80)
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    el.addEventListener("scrollend", settle)
    return () => {
      window.clearTimeout(timer)
      el.removeEventListener("scroll", onScroll)
      el.removeEventListener("scrollend", settle)
    }
  }, [])

  const showToday = () => {
    onSelect(today)
    setMonday(weekStartKey(today))
  }

  return (
    <div className="mealplan-calendar">
      <div className="mealplan-weekbar">
        <p className="mealplan-week">{weekRangeLabel(monday)}</p>
        {weekStartKey(today) === monday ? null : (
          <Button type="button" variant="ghost" size="sm" onClick={showToday}>
            Today
          </Button>
        )}
      </div>
      <div className="mealplan-strip" ref={strip} aria-label="Days">
        {[-7, 0, 7].map((offset) => {
          const start = shiftDateKey(monday, offset)
          return (
            <div className="mealplan-weekdays" key={start}>
              {datesFrom(start, 7).map((date) => (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  className="mealplan-day"
                  aria-label={longDateLabel(date)}
                  aria-pressed={date === selected}
                  data-today={date === today ? "true" : "false"}
                  onClick={() => onSelect(date)}
                >
                  <span className="mealplan-day-name">{weekdayLabel(date)}</span>
                  <span className="mealplan-day-num">{Number(date.slice(-2))}</span>
                </button>
              ))}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export const createMealPlan = (api: Client) => {
  const MealPlan = ({
    slug,
    segments,
    notes,
  }: Context & { segments: string[]; children?: React.ReactNode }) => {
    const today = todayKey()
    const requested = segments[0] ?? ""
    const selected = isDateKey(requested) ? requested : today
    const [bounds, setBounds] = React.useState(() => weekBounds(weekStartKey(selected)))
    const [days, setDays] = React.useState<DayPlan[]>([])
    const [recipes, setRecipes] = React.useState<RecipeSummary[]>([])
    const [recipe, setRecipe] = React.useState<Recipe | null>(null)
    const [loaded, setLoaded] = React.useState(false)
    const [recipeLoaded, setRecipeLoaded] = React.useState(false)
    const [saving, setSaving] = React.useState(false)
    const [error, setError] = React.useState("")
    const [picker, setPicker] = React.useState(false)
    const [editing, setEditing] = React.useState(false)
    const [draft, setDraft] = React.useState("")
    const selectedRef = React.useRef(selected)
    const servingsQueue = React.useRef(Promise.resolve())
    const servingsToken = React.useRef(0)
    const confirmedServings = React.useRef(0)
    const confirmedDate = React.useRef("")
    selectedRef.current = selected

    React.useEffect(() => {
      if (requested === selected) return
      api.router.replace(`/w/${slug}/mealplan/${selected}`)
    }, [requested, selected, slug])

    React.useEffect(() => {
      let cancelled = false
      request<LoadResult>(api, {
        op: "load",
        from: bounds.from,
        to: bounds.to,
      })
        .then((result) => {
          if (cancelled) return
          if (!result.ok) {
            setError(result.error || "Could not load the meal plan.")
            return
          }
          setError("")
          setDays((current) => {
            const incoming = (result.days ?? []).map((item) => ({
              ...item,
              servings:
                item.recipeId && Number.isInteger(item.servings) && item.servings > 0
                  ? item.servings
                  : 0,
            }))
            const kept = current.find((item) => item.date === selectedRef.current)
            if (kept && !incoming.some((item) => item.date === kept.date)) {
              return [...incoming, kept]
            }
            return incoming
          })
          setRecipes(result.recipes ?? [])
          setLoaded(true)
        })
        .catch(() => {
          if (!cancelled) setError("Could not load the meal plan.")
        })
      return () => {
        cancelled = true
      }
    }, [bounds.from, bounds.to])

    const day = days.find((item) => item.date === selected)
    const recipeId = day?.recipeId ?? ""

    React.useEffect(() => {
      confirmedDate.current = ""
    }, [selected])

    React.useEffect(() => {
      if (!loaded || confirmedDate.current === selected) return
      confirmedDate.current = selected
      confirmedServings.current = days.find((item) => item.date === selected)?.servings ?? 0
    }, [loaded, selected, days])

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
          servings: 0,
        })
        if (!result.ok) {
          setError(result.error || "Could not save this day.")
          return
        }
        confirmedServings.current = 0
        remember({ date: selected, recipeId: next.recipeId, text: next.text, servings: 0 })
        setEditing(false)
        setPicker(false)
      } catch {
        setError("Could not save this day.")
      } finally {
        setSaving(false)
      }
    }

    const saveServings = (servings: number) => {
      if (!recipeId) return
      const date = selected
      const id = recipeId
      const token = ++servingsToken.current
      setError("")
      remember({ date, recipeId: id, text: "", servings })
      servingsQueue.current = servingsQueue.current.then(async () => {
        let ok = false
        try {
          const result = await request<SaveResult>(api, {
            op: "save",
            date,
            recipeId: id,
            text: "",
            servings,
          })
          ok = result.ok
          if (!ok && token === servingsToken.current) {
            setError(result.error || "Could not save this day.")
          }
        } catch {
          if (token === servingsToken.current) setError("Could not save this day.")
        }
        if (token !== servingsToken.current) return
        if (ok) {
          confirmedServings.current = servings
          return
        }
        remember({ date, recipeId: id, text: "", servings: confirmedServings.current })
      })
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
    const groupedMethod = (recipe?.method.filter((group) => group.title).length ?? 0) > 0

    return (
      <div className="mealplan">
        <div className="mealplan-body">
          <p className="mealplan-kicker">Meal plan</p>
          <DayStrip selected={selected} today={today} onSelect={chooseDay} onBounds={setBounds} />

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
              notes={notes}
              slug={slug}
              recipeId={recipeId}
              servings={day?.servings ?? 0}
              loaded={recipeLoaded}
              saving={saving}
              onOpen={(event) => {
                if (
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey ||
                  event.button !== 0
                ) {
                  return
                }
                event.preventDefault()
                api.router.push(`/w/${slug}/note/${recipeId}`)
              }}
              onChange={() => setPicker(true)}
              onServings={saveServings}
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

const Markdown = ({ text }: { text: string }) => (
  <div className="mealplan-markdown markdown prose prose-neutral dark:prose-invert">
    <ReactMarkdown>{text}</ReactMarkdown>
  </div>
)

const NoteGlyph = () => (
  <svg className="mealplan-note-glyph" viewBox="0 0 16 16" aria-hidden="true">
    <path
      d="M4.2 2.4h5l3.2 3.2V13.2a.6.6 0 0 1-.6.6H4.2a.6.6 0 0 1-.6-.6V3a.6.6 0 0 1 .6-.6Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    />
    <path d="M9 2.5V5.8h3.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
  </svg>
)

const RecipeDay = ({
  title,
  recipe,
  notes,
  slug,
  recipeId,
  servings,
  loaded,
  saving,
  groupedMethod,
  onOpen,
  onChange,
  onServings,
  onClear,
}: {
  title: string
  recipe: Recipe | null
  notes: Context["notes"]
  slug: string
  recipeId: string
  servings: number
  loaded: boolean
  saving: boolean
  groupedMethod: boolean
  onOpen: (event: React.MouseEvent<HTMLAnchorElement>) => void
  onChange: () => void
  onServings: (count: number) => void
  onClear: () => void
}) => {
  const base = recipe?.baseServings ?? 0
  const written = Number(recipe?.servings)
  const chosen = Number.isInteger(servings) && servings > 0 ? servings : 0
  const [count, setCount] = React.useState(chosen || base || 1)
  React.useEffect(() => {
    const fallback = Number.isInteger(written) && written > 0 ? written : base
    const next = chosen || fallback
    if (next > 0) setCount(next)
  }, [recipeId, written, base, chosen])
  const shown = recipe ? recipeAtServings(recipe, base > 0 ? count : 0) : null
  const portions = shown ? servingsLabel(shown) : ""
  const danish = (recipe?.locale ?? "").toLocaleLowerCase().startsWith("da")
  const yieldName = danish ? "Portioner" : "Servings"
  const record = notes.find((item) => item.id === recipeId)
  const updatedAt = record?.updatedAt
  return (
    <>
      <h1 className="mealplan-title">{title}</h1>
      {portions ? <p className="mealplan-servings">{portions}</p> : null}
      <a
        href={`/w/${slug}/note/${recipeId}`}
        className="mealplan-note-card"
        onClick={onOpen}
      >
        <span className="mealplan-note-icon">
          <NoteGlyph />
        </span>
        <span className="mealplan-note-copy">
          <span className="mealplan-note-title">{title}</span>
          {updatedAt ? (
            <time className="mealplan-note-date" dateTime={updatedAt}>
              {noteDate.format(new Date(updatedAt))}
            </time>
          ) : null}
        </span>
      </a>
      {!loaded ? (
        <p className="mealplan-status" role="status">
          Loading recipe
        </p>
      ) : shown ? (
        <>
          {shown.preamble ? <Markdown text={shown.preamble} /> : null}
          {shown.callouts.map((callout) => (
            <aside
              key={callout.kind + callout.text}
              className={"md-color-block md-color-block-" + callout.kind}
            >
              <Markdown text={callout.text} />
            </aside>
          ))}
          {shown.ingredientsMarkdown ? (
            <Frame className="bg-settings-navigation">
              <FrameHeader>
                <FrameTitle role="heading" aria-level={2}>
                  {shown.ingredientsHeading}
                </FrameTitle>
              </FrameHeader>
              <FramePanel className="bg-card">
                <Markdown text={shown.ingredientsMarkdown} />
              </FramePanel>
              {base > 0 ? (
                <FrameFooter className="mealplan-yield">
                  <span>{yieldName}</span>
                  <span className="mealplan-yield-controls" role="group" aria-label={yieldName}>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={danish ? "Færre portioner" : "Fewer servings"}
                      disabled={count <= 1}
                      onClick={() => onServings(Math.max(1, count - 1))}
                    >
                      −
                    </Button>
                    <span className="mealplan-yield-count" aria-live="polite">
                      {count}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label={danish ? "Flere portioner" : "More servings"}
                      disabled={count >= 99}
                      onClick={() => onServings(Math.min(99, count + 1))}
                    >
                      +
                    </Button>
                  </span>
                </FrameFooter>
              ) : null}
            </Frame>
          ) : null}
          {shown.method.length ? (
            <div className="mealplan-stack">
              {groupedMethod ? (
                <h2 className="mealplan-section">{shown.methodHeading}</h2>
              ) : null}
              {shown.method.map((group, index) => (
                <Frame
                  key={(group.title || shown.methodHeading) + index}
                  className="bg-settings-navigation"
                >
                  <FrameHeader>
                    <FrameTitle role="heading" aria-level={groupedMethod ? 3 : 2}>
                      {group.title || shown.methodHeading}
                    </FrameTitle>
                  </FrameHeader>
                  <FramePanel className="bg-card">
                    <Markdown text={group.markdown} />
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
