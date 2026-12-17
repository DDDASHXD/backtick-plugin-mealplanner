import React from "react"
import type { Client, Context } from "@backticknotes/plugin-sdk"
import { Tooltip, TooltipContent, TooltipTrigger } from "@backticknotes/plugin-sdk/host-ui"
import { createMealPlan } from "./meal-plan"
import "./meal-plan.css"

const navigationRow =
  "group mealplan-nav flex items-center gap-2.5 rounded-full px-3 py-2 text-[13px] leading-4 text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-medium aria-[current=page]:text-sidebar-accent-foreground md:min-h-9 md:ps-(--sidebar-icon-inset)"

const CalendarIcon = () => (
  <svg className="mealplan-icon" viewBox="0 0 16 16" aria-hidden="true">
    <rect
      x="2.25"
      y="3.25"
      width="11.5"
      height="10.5"
      rx="1.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    />
    <path
      d="M2.25 6.5h11.5M5.25 2v2.5M10.75 2v2.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
    />
  </svg>
)

export default function activate(api: Client) {
  const MealPlan = createMealPlan(api)

  const MealplanLink = ({
    slug,
    pathname,
    onNavigate,
    compact = false,
  }: Context & { onNavigate?: () => void; compact?: boolean }) => {
    const href = `/w/${slug}/mealplan`
    const current = pathname === href || pathname.startsWith(href + "/")
    const open = (event: React.MouseEvent<HTMLAnchorElement>) => {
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
      onNavigate?.()
      api.router.push(href)
    }
    if (compact) {
      return (
        <Tooltip>
          <TooltipTrigger
            delay={350}
            render={
              <a
                href={href}
                aria-current={current ? "page" : undefined}
                aria-label="Mealplan"
                className="group mealplan-rail workspace-sidebar-icon-button"
                onClick={open}
              />
            }
          >
            <CalendarIcon />
          </TooltipTrigger>
          <TooltipContent side="right">Mealplan</TooltipContent>
        </Tooltip>
      )
    }
    return (
      <a
        href={href}
        aria-current={current ? "page" : undefined}
        className={navigationRow}
        onClick={open}
      >
        <CalendarIcon />
        <span>Mealplan</span>
      </a>
    )
  }

  api.register("sidebar-section", (props) => <MealplanLink {...props} />)
  api.register("sidebar-rail", (props) => <MealplanLink {...props} compact />)
  api.route("mealplan", MealPlan)
  api.command("Open meal plan", () => {
    const { slug } = api.context()
    api.router.push(`/w/${slug}/mealplan`)
  })
}
