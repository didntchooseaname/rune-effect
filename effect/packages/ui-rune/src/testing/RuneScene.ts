/**
 * `Scene` with the Rune vocabulary: steps that send what Rune sends for each user action, and
 * checks on fields, flags, props and names. Every `Scene` step works here too. A scene renders
 * the view only: it runs no Commands, Subscriptions or children, so a window key or a headless
 * kit part's handler is a `RunePlay`.
 */
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Component from "effect/ui/Component"
import * as Locator from "effect/ui/testing/Locator"
import * as Scene from "effect/ui/testing/Scene"
import { type Assertions, type KeyDetails, keyPayload, matchers } from "../internal/testing.ts"
import type * as Rune from "../Rune.ts"
import * as RuneLocator from "./RuneLocator.ts"

export type { KeyDetails } from "../internal/testing.ts"

/** `Scene.Expect` plus checks on fields, flags, props and accessible names. */
export interface Expect<S> extends Scene.Expect<S>, Assertions<S> {}

type AnyComponent =
  | Component.Members<any, any, any, any, any, any, any, any>
  | Component.Members<any, any, any, never, any, any, any, any>

/** A cursor over one Rune scene. Each step that sends an event is an interaction. */
export interface Steps<C extends AnyComponent> extends Scene.Steps<C> {
  /** Sends `press` to the innermost element with a handler around the one `target` matches. */
  click(target: string | Locator.Locator): this
  /** `click`, under Rune's name for it. */
  press(target: string | Locator.Locator): this
  /** Sets a field's value as typing does: sends `input` with `value`. */
  type(locator: Locator.Locator, value: string): this
  /** Sends `submit` with `value`, or the field's current value, as Return does. */
  submit(locator: Locator.Locator, value?: string): this
  /** Sends `keydown`; `editable` defaults to whether the element is an input. */
  keydown(locator: Locator.Locator, key: string, details?: KeyDetails): this
  /** Sends `focus`. */
  focus(locator: Locator.Locator): this
  /** Sends `blur`. */
  blur(locator: Locator.Locator): this
  /** Sends `hover` with `inside`, `true` by default. */
  hover(locator: Locator.Locator, inside?: boolean): this
  /** Sends `step` with `delta`. */
  step(locator: Locator.Locator, delta: number): this
  /** Sends `setvalue` with `value`. */
  setValue(locator: Locator.Locator, value: number): this
  /** Sends `dismiss` with `reason`, `"outside"` by default. */
  dismiss(locator: Locator.Locator, reason?: Rune.DismissPayload["reason"]): this
  /** Asserts on the elements `locator` matches in the current view. */
  expect(locator: Locator.Locator): Expect<this>
}

const extend = <C extends AnyComponent>(scene: Scene.Steps<C>): Steps<C> => {
  const expect = scene.expect.bind(scene)
  const toLocator = (target: string | Locator.Locator) => typeof target === "string" ? Locator.text(target) : target
  const fire = (locator: Locator.Locator, event: string, payload: object): any => scene.fire(locator, event, payload)
  const press = (target: string | Locator.Locator) => fire(toLocator(target), "press", {})
  const check = (locator: Locator.Locator, name: string, failure: string | undefined) => {
    if (failure !== undefined) throw new Error(`RuneScene.expect(${locator.description}).${name}: ${failure}`)
    return scene
  }
  const steps: Omit<Steps<C>, Exclude<keyof Scene.Steps<C>, "click" | "expect">> = {
    click: press,
    press,
    type: (locator, value) => fire(locator, "input", { value }),
    submit: (locator, value) => fire(locator, "submit", { value: value ?? RuneLocator.valueOf(scene.get(locator)) }),
    keydown: (locator, key, details) =>
      fire(locator, "keydown", keyPayload(key, details, ["input", "textarea"].includes(scene.get(locator).tag ?? ""))),
    focus: (locator) => fire(locator, "focus", {}),
    blur: (locator) => fire(locator, "blur", {}),
    hover: (locator, inside = true) => fire(locator, "hover", { inside }),
    step: (locator, delta) => fire(locator, "step", { delta }),
    setValue: (locator, value) => fire(locator, "setvalue", { value }),
    dismiss: (locator, reason = "outside") => fire(locator, "dismiss", { reason }),
    expect: (locator) => {
      const out: Record<string, unknown> = expect(locator) as any
      for (const [name, make] of Object.entries(matchers) as Array<[string, (...args: Array<any>) => any]>) {
        out[name] = (...args: Array<any>) => check(locator, name, make(...args)(scene.all(locator), scene.root))
      }
      return out as any
    }
  }
  return Object.assign(scene, steps) as any
}

/**
 * Starts a scene: `init` with `props`, as a cursor in a scope, with the end check `Scene.make`
 * runs when the scope closes.
 */
export const make = <C extends AnyComponent>(
  component: C,
  props: Component.Props<C>
): Effect.Effect<Steps<C>, never, Scope.Scope> => Effect.map(Scene.make(component, props), extend)
