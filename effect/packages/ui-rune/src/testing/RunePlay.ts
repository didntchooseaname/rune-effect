/**
 * Play tests for Rune components on `TestHost`, without a window: `Play.Play`'s steps plus the
 * input Rune sends, and checks on fields, flags and focus.
 *
 * Focus follows `focused` props at commit, `RuneCommand.focus` and `blur`, and clicks: a click
 * focuses the nearest input or `focusable` element around its target. Moving focus sends `blur`
 * to the element that had it, then `focus`. A `modal` element that opens takes focus at commit,
 * as Rune gives it: its `autofocus` control, else its first focusable element, else itself,
 * unless the same commit put focus inside it. When it closes, focus goes back where it was
 * unless the closing change moved it outside.
 *
 * A key goes to the focused element's `keydown`, or its nearest ancestor's, then to the window's
 * listeners (`RuneSubscription`) unless a handler prevented it, as Rune routes keys. With nothing
 * focused the window hears it first. An Escape nobody prevented dismisses the last element with
 * a `dismiss` handler, and a Space presses the focused element. Tab navigation, focus groups and
 * a field's own editing keys are not simulated: use `focus`, `type` and `fire`.
 *
 * A click behind an open `modal` element goes to the modal's `dismiss` as an outside press (unless
 * its `modalClickOutside` is `false`, which refuses it), and every other element with a `dismiss`
 * handler hears a click outside it, as Rune's popups do.
 * `Rune.Host` is a recorder: `calls` lists what Commands asked of it, `setRect` answers
 * `RuneCommand.measure` and `setClipboard` fills or breaks the clipboard.
 */
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import type * as Component from "effect/ui/Component"
import * as Renderer from "effect/ui/Renderer"
import type * as Case from "effect/ui/testing/Case"
import * as Locator from "effect/ui/testing/Locator"
import * as Play from "effect/ui/testing/Play"
import * as TestHost from "effect/ui/testing/TestHost"
import type * as View from "effect/ui/View"
import { formEntries, formInvalid, type FormTree } from "../internal/formData.ts"
import { observe } from "../internal/heard.ts"
import type { CallName } from "../internal/protocol.ts"
import { provideServices } from "../internal/services.ts"
import { answerOf } from "../internal/transport.ts"
import { type Assertions, type KeyDetails, keyPayload, matchers, single } from "../internal/testing.ts"
import * as Rune from "../Rune.ts"
import * as RuneCommand from "../RuneCommand.ts"
import * as RuneSubscription from "../RuneSubscription.ts"
import * as RuneLocator from "./RuneLocator.ts"

export type { KeyDetails } from "../internal/testing.ts"

/** `Play.Expect` plus checks on fields, flags, props, names and focus. */
export interface Expect extends Play.Expect, Assertions<Effect.Effect<void, Play.StepError>> {
  /** Asserts that the element has focus, or hasn't with `false`. */
  toBeFocused(focused?: boolean): Effect.Effect<void, Play.StepError>
}

/** A call a Command made on `Rune.Host`: its name and arguments, elements as their `id`. */
export type HostCall = readonly [name: string, ...args: ReadonlyArray<unknown>]

/** A Play cursor with the input Rune sends. */
export interface RunePlay<Model, Msg, Events, Props = never> extends Play.Play<Model, Msg, Events, Props> {
  /**
   * Clicks the one element `target` matches: outside presses go to the popups it is outside,
   * focus moves to the nearest focusable element around it, then `press` goes to the innermost
   * element with a handler. A string means `Locator.text(target)`.
   */
  click(target: string | Locator.Locator): Effect.Effect<void, Play.StepError>
  /** `click`, under Rune's name for it. */
  press(target: string | Locator.Locator): Effect.Effect<void, Play.StepError>
  /** Focuses the one input `locator` matches and sets its value as typing does: sends `input`. */
  type(locator: Locator.Locator, value: string): Effect.Effect<void, Play.StepError>
  /** Sends `submit` with the value of the one input `locator` matches, as Return does. */
  submit(locator: Locator.Locator): Effect.Effect<void, Play.StepError>
  /**
   * Sends `keydown` to the one element `locator` matches, or its nearest ancestor with a handler,
   * then to the window's listeners unless a handler prevented it. `editable` defaults to whether
   * the element is an input.
   */
  keydown(locator: Locator.Locator, key: string, details?: KeyDetails): Effect.Effect<void, Play.StepError>
  /** Presses `key` where focus is, or on the window with nothing focused, as Rune routes it. */
  pressKey(key: string, details?: KeyDetails): Effect.Effect<void, Play.StepError>
  /** Moves focus to the one element `locator` matches. */
  focus(locator: Locator.Locator): Effect.Effect<void, Play.StepError>
  /** Takes focus off the focused element. */
  blur(): Effect.Effect<void, Play.StepError>
  /** Sends `hover` with `inside`, `true` by default. */
  hover(locator: Locator.Locator, inside?: boolean): Effect.Effect<void, Play.StepError>
  /** Sends `step` with `delta`, as an arrow key on a slider does. */
  step(locator: Locator.Locator, delta: number): Effect.Effect<void, Play.StepError>
  /** Sends `setvalue` with `value`, as assistive technology setting a slider does. */
  setValue(locator: Locator.Locator, value: number): Effect.Effect<void, Play.StepError>
  /** Sends `dismiss` with `reason`, `"outside"` by default. */
  dismiss(locator: Locator.Locator, reason?: Rune.DismissPayload["reason"]): Effect.Effect<void, Play.StepError>
  /** Resizes the window: sends `resize` to the window's listeners. */
  resize(width: number, height: number): Effect.Effect<void, Play.StepError>
  /** Switches the system appearance: sends `appearance` to the window's listeners. */
  appearance(dark: boolean): Effect.Effect<void, Play.StepError>
  /** Switches the reduced motion setting: sends `reducedmotion` to the window's listeners. */
  reducedMotion(reduce: boolean): Effect.Effect<void, Play.StepError>
  /** Sets what the clipboard holds, or with `{ failure }` makes reading it fail. */
  setClipboard(content: string | { readonly failure: string }): void
  /** What the clipboard holds. */
  clipboard(): string
  /** Answers `RuneContent` calls (seek, format, find, spelling, recording); they also land in `calls`. */
  answerContent(answer: ContentAnswer): void
  /** Sets the rect `RuneCommand.measure` answers for the one element `locator` matches. */
  setRect(locator: Locator.Locator, rect: Rune.Rect): void
  /**
   * Answers host service `name` (`RuneWindow`, `RuneMenu`, `RuneDialog`, `RuneNotification`,
   * `RuneClipboard`, `RuneSystem`): a value, or `RuneTest.failure(...)`. Unanswered services
   * fail with `Unsupported`, as on a platform without them.
   */
  answer(name: CallName, f: (args: any) => unknown): void
  /** Sends a window-level event (`tray`, `menu`, `notification`, `power`, `window`, ...) as the host would. */
  hostEvent(event: string, payload: object): Effect.Effect<void, Play.StepError>
  /** What Commands asked of `Rune.Host`, in order; service calls as `["call", name, args]`. */
  readonly calls: ReadonlyArray<HostCall>
  /** Asserts on the elements `locator` matches, once the tree has settled. */
  expect(locator: Locator.Locator): Expect
}

const bubbling: ReadonlySet<string> = new Set(["press", "keydown", "hover", "contextmenu", "drag"])

const guarded: ReadonlySet<string> = new Set(["type", "submit", "keydown", "focus", "hover"])

const ancestors = (node: TestHost.TestElement): ReadonlyArray<TestHost.TestElement> => {
  const out: Array<TestHost.TestElement> = []
  for (let at: TestHost.TestElement | undefined = node; at !== undefined; at = at.parent) out.push(at)
  return out
}

const isAttached = (element: TestHost.TestElement): boolean => {
  let at = element
  while (at.parent !== undefined) at = at.parent
  return at.tag === "#root"
}

const isFocusable = (element: TestHost.TestElement): boolean => {
  const { disabled, focusable } = element.props
  if (disabled === true && focusable !== true) return false
  return element.tag === "input" || element.tag === "textarea" || focusable === true
}

const handles = (element: TestHost.TestElement, event: string) => Object.hasOwn(element.handlers, event)

const contains = (outer: TestHost.TestElement, node: TestHost.TestElement | undefined) =>
  node !== undefined && ancestors(node).includes(outer)

/** A `modal` element that is drawn: attached, and inside nothing `hidden`. */
const showsModal = (element: TestHost.TestElement): boolean =>
  element.props.modal === true && isAttached(element) && !ancestors(element).some((e) => e.props.hidden === true)

/** What an opening modal focuses: its `autofocus` control, else its first Tab stop, else itself. */
const initialFocus = (modal: TestHost.TestElement): TestHost.TestElement => {
  let first: TestHost.TestElement | undefined
  const walk = (node: TestHost.TestElement): TestHost.TestElement | undefined => {
    for (const child of node.children) {
      if (child._tag !== "Element" || child.props.hidden === true) continue
      if (isFocusable(child)) {
        if (child.props.autofocus === true) return child
        if (child.props.tabStop !== false) first ??= child
      }
      const found = walk(child)
      if (found !== undefined) return found
    }
    return undefined
  }
  return walk(modal) ?? first ?? modal
}

const describe = (element: TestHost.TestElement): string => {
  const id = RuneLocator.idOf(element)
  return id === undefined ? `<${element.tag}>` : `<${element.tag} #${id}>`
}

type Send = (element: TestHost.TestElement, event: string, payload?: unknown) => void

const direct: Send = (element, event, payload = {}) => {
  if (handles(element, event)) element.dispatch?.(event, element.handlers[event]!, payload)
}

class Focus {
  private current: TestHost.TestElement | undefined
  readonly pending = new Map<TestHost.TestElement, boolean>()
  /** Elements whose `modal` prop is `true`. */
  readonly modals = new Set<TestHost.TestElement>()
  /** The open modals, each with the element focus goes back to when it closes. */
  private readonly open = new Map<TestHost.TestElement, TestHost.TestElement | undefined>()

  get(): TestHost.TestElement | undefined {
    if (this.current !== undefined && !isAttached(this.current)) this.current = undefined
    return this.current
  }
  /** Moves focus to `element` if it can take it, or with `force` anyway. Returns whether it moved. */
  focus(element: TestHost.TestElement, send: Send = direct, force = false): boolean {
    const previous = this.get()
    if (previous === element || (!force && !isFocusable(element)) || !isAttached(element)) return false
    this.current = element
    if (previous !== undefined) send(previous, "blur")
    send(element, "focus")
    return true
  }
  blur(send: Send = direct): boolean {
    const previous = this.get()
    if (previous === undefined) return false
    this.current = undefined
    send(previous, "blur")
    return true
  }
  /** Applies the `focused` props the flush set, blurs first, as `RuneHost` does, then moves focus for modals. */
  commit(): void {
    const before = this.get()
    for (const [element, focused] of this.pending) {
      if (!focused && this.get() === element) this.blur()
    }
    for (const [element, focused] of this.pending) {
      if (focused) this.focus(element)
    }
    this.pending.clear()
    this.modalFocus(before)
  }
  private modalFocus(before: TestHost.TestElement | undefined): void {
    for (const [modal, restore] of Array.from(this.open).reverse()) {
      if (showsModal(modal)) continue
      this.open.delete(modal)
      const now = this.get()
      if (now !== undefined && !contains(modal, now)) continue
      if (restore !== undefined && isAttached(restore) && isFocusable(restore)) this.focus(restore)
      else this.blur()
    }
    for (const modal of this.modals) {
      if (this.open.has(modal) || !showsModal(modal)) continue
      const now = this.get()
      const inside = contains(modal, now)
      this.open.set(modal, inside ? before : now)
      if (!inside) this.focus(initialFocus(modal), direct, true)
    }
  }
}

type Listener = (payload: any, preventDefault: () => void) => void

const makeWindow = () => {
  const listeners = new Map<string, Set<Listener>>()
  const events: RuneSubscription.GlobalEvents = {
    listen(event, listener) {
      const set = listeners.get(event) ?? new Set()
      set.add(listener)
      listeners.set(event, set)
      return () => void set.delete(listener)
    }
  }
  /** Sends `event` to the window's listeners; returns whether one prevented its default. */
  const fire = (event: string, payload: object): boolean => {
    let prevented = false
    for (const f of [...(listeners.get(event) ?? [])]) {
      f({ ...payload, defaultPrevented: prevented }, () => {
        prevented = true
      })
    }
    return prevented
  }
  return { events, fire }
}

interface Recorder {
  readonly calls: Array<HostCall>
  readonly rects: WeakMap<TestHost.TestElement, Rune.Rect>
  clipboard: string
  failure: string | undefined
  readonly answers: Map<string, (args: any) => unknown>
  content: ContentAnswer
}

/** Answers a `RuneContent` call: its op, the target's `id` and its args. A throw rejects it. */
export type ContentAnswer = (op: string, id: string | undefined, args: unknown) => unknown

interface Run {
  readonly focus: Focus
  readonly window: ReturnType<typeof makeWindow>
  readonly recorder: Recorder
}

const Run = Context.Service<Run>("@effect/ui-rune/testing/RunePlay/Run")

const runeHost = (base: Renderer.Host<TestHost.TestNode>, focus: Focus): Renderer.Host<TestHost.TestNode> => ({
  ...base,
  controlled: new Set([...base.controlled, "focused"]),
  setProp(node, name, value) {
    if (name === "focused") focus.pending.set(node as TestHost.TestElement, Boolean(value))
    if (name === "modal") {
      if (value === true) focus.modals.add(node as TestHost.TestElement)
      else focus.modals.delete(node as TestHost.TestElement)
    }
    base.setProp(node, name, value)
  },
  commit() {
    base.commit?.()
    focus.commit()
  }
})

const testTree: FormTree<TestHost.TestElement> = {
  parent: (n) => n.parent,
  *children(n) {
    for (const c of n.children) if (c._tag === "Element") yield c
  },
  tag: (n) => n.tag,
  prop: (n, name) => n.props[name]
}

const hostOf = ({ focus, recorder }: Run): Context.Service.Shape<typeof Rune.Host> => {
  const id = (node: unknown) => RuneLocator.idOf(node as TestHost.TestElement)
  const call = (name: string, ...args: ReadonlyArray<unknown>) => void recorder.calls.push([name, ...args])
  return {
    quit: () => call("quit"),
    setTitle: (title) => call("setTitle", title),
    focus: (node) => {
      call("focus", id(node))
      focus.focus(node as unknown as TestHost.TestElement)
    },
    blur: () => {
      call("blur")
      focus.blur()
    },
    scrollIntoView: (node) => call("scrollIntoView", id(node)),
    measure: (node) => Promise.resolve(recorder.rects.get(node as unknown as TestHost.TestElement)),
    writeClipboard: (text) => {
      call("writeClipboard", text)
      recorder.clipboard = text
    },
    readClipboard: () =>
      recorder.failure === undefined ? Promise.resolve(recorder.clipboard) : Promise.reject(new Error(recorder.failure)),
    openUrl: (url) => call("openUrl", url),
    announce: (text, assertive) => call("announce", text, assertive),
    scrollTo: (node, x, y, smooth) => call("scrollTo", id(node), x, y, smooth),
    scrollToItem: (node, index, align, smooth, offset) =>
      offset === undefined || offset === 0
        ? call("scrollToItem", id(node), index, align, smooth)
        : call("scrollToItem", id(node), index, align, smooth, offset),
    formData: (node) => formEntries(testTree, node as unknown as TestHost.TestElement),
    formInvalid: (node, marked) =>
      formInvalid(testTree, node as unknown as TestHost.TestElement, marked) as unknown as ReadonlyArray<Rune.FormInvalid>,
    act: (node, act) => {
      call("act", id(node), act._tag)
      if (act._tag === "focus" || act._tag === "focusWhenShown") focus.focus(node as unknown as TestHost.TestElement)
    },
    call: (op, args) => {
      call("call", op, args)
      const answer = recorder.answers.get(op)
      if (answer === undefined) return Promise.resolve({ error: "unsupported", message: `RunePlay has no answer for ${op}` })
      try {
        return Promise.resolve(answerOf(answer(args)))
      } catch (e) {
        return Promise.resolve({ error: "failed", message: e instanceof Error ? e.message : String(e) })
      }
    },
    window: "main",
    content: (op, node, args) => {
      const target = node === undefined ? undefined : id(node)
      call(op, target, args)
      try {
        return Promise.resolve(recorder.content(op, target, args))
      } catch (error) {
        return Promise.reject(error)
      }
    }
  }
}

/** The topmost open modal, when one is open: the last drawn one in the tree. */
const topModal = (root: TestHost.TestElement): TestHost.TestElement | undefined =>
  (Locator.elements(root) as ReadonlyArray<TestHost.TestElement>).filter(showsModal).at(-1)

const steps = (driver: Play.Driver, run: Run) => {
  const { focus, recorder, window } = run
  const container = driver.root.container
  const elements = () => Locator.elements(container) as ReadonlyArray<TestHost.TestElement>
  const toLocator = (target: string | Locator.Locator) => typeof target === "string" ? Locator.text(target) : target
  const via = (action: Play.Action): Send => (element, event, payload = {}) => void action.send(element, event, payload)
  const toWindow = (action: Play.Action, event: string, payload: object) => {
    const [prevented, heard] = observe(() => window.fire(event, payload))
    if (heard.heard) action.heard(heard.handled)
    return { prevented, heard: heard.heard }
  }
  const windowStep = (name: string, event: string, payload: object) =>
    driver.step(name, (action) => {
      const [, heard] = observe(() => window.fire(event, payload))
      if (!heard.heard) throw new Error(`RunePlay.${name}: nothing listens for "${event}"`)
      action.heard(heard.handled)
    })
  /** Rune's own keys, once no handler took the key: Escape dismisses, Space presses. */
  const builtIn = (action: Play.Action, key: string, details: KeyDetails | undefined): boolean => {
    const plain = !details?.shift && !details?.ctrl && !details?.alt && !details?.meta && !details?.mod
    if (!plain) return false
    if (key === "Escape") {
      const popup = elements().filter((e) => handles(e, "dismiss")).at(-1)
      return popup !== undefined && action.send(popup, "dismiss", { reason: "escape" }) !== undefined
    }
    const focused = focus.get()
    if (key === " " && focused !== undefined && handles(focused, "press")) {
      return action.send(focused, "press", {}) !== undefined
    }
    return false
  }
  /** Whether anything heard the key. */
  const routeKey = (
    action: Play.Action,
    from: TestHost.TestElement | undefined,
    key: string,
    details?: KeyDetails
  ): boolean => {
    const payload = keyPayload(key, details, from?.tag === "input" || from?.tag === "textarea")
    if (from === undefined) {
      const heard = toWindow(action, "keydown", payload)
      return (!heard.prevented && builtIn(action, key, details)) || heard.heard
    }
    const sent = action.send(from, "keydown", payload)
    if (sent?.prevented === true) return true
    const acted = builtIn(action, key, details)
    return (!acted && toWindow(action, "keydown", payload).heard) || acted || sent !== undefined
  }
  const field = (action: Play.Action, locator: Locator.Locator, step: string): TestHost.TestElement => {
    const node = action.find(locator)
    if (node.tag !== "input" && node.tag !== "textarea") {
      throw new Error(`RunePlay.${step}: ${locator.description} is ${describe(node)}, not an input`)
    }
    return node
  }
  const own = (
    name: string,
    locator: Locator.Locator,
    event: string,
    payload: object
  ) =>
    driver.step(name, (action) => {
      const node = action.find(locator)
      if (action.send(node, event, payload) === undefined) {
        throw new Error(`RunePlay.${name}: nothing handles "${event}" at ${locator.description}`)
      }
    })
  const click = (step: string) => (target: string | Locator.Locator) => {
    const locator = toLocator(target)
    return driver.step(step, (action) => {
      const node = action.find(locator)
      const path = ancestors(node)
      const modal = topModal(container)
      if (modal !== undefined && !path.includes(modal)) {
        if (!handles(modal, "dismiss") || modal.props.modalClickOutside === false) {
          throw new Error(`RunePlay.${step}: ${locator.description} is behind ${describe(modal)}, an open modal`)
        }
        action.send(modal, "dismiss", { reason: "outside" })
        return
      }
      for (const popup of elements()) {
        if (popup.props.modal !== true && handles(popup, "dismiss") && !path.includes(popup)) {
          action.send(popup, "dismiss", { reason: "outside" })
        }
      }
      const into = path.find(isFocusable)
      // Moving focus counts as handling the click, as a field takes focus without a handler.
      if (into !== undefined && focus.focus(into, via(action))) action.heard(true)
      // A pane or scrim hears a press as `backgroundpress` when no control takes it.
      const pressed = action.send(node, "press", {}) ?? action.send(node, "backgroundpress", {})
      if (pressed === undefined && into === undefined) {
        throw new Error(`RunePlay.${step}: nothing handles "press" at ${locator.description}, and nothing focusable holds it`)
      }
    })
  }
  const playMatchers = {
    ...matchers,
    toBeFocused: (expected = true) =>
      single((node) => {
        const focused = focus.get()
        if ((focused === node) === expected) return undefined
        return focused === undefined
          ? "nothing has focus"
          : focused === node
          ? "it has focus"
          : `${describe(focused)} has focus`
      })
  }
  return {
    click: click("click"),
    press: click("press"),
    type(locator: Locator.Locator, value: string) {
      return driver.step("type", (action) => {
        const node = field(action, locator, "type")
        if (node.props.disabled === true) throw new Error(`RunePlay.type: ${locator.description} is disabled`)
        focus.focus(node, via(action))
        node.props.value = value
        if (action.send(node, "input", { value }) === undefined) {
          throw new Error(`RunePlay.type: ${locator.description} has no "input" handler`)
        }
      })
    },
    submit(locator: Locator.Locator) {
      return driver.step("submit", (action) => {
        const node = field(action, locator, "submit")
        if (action.send(node, "submit", { value: RuneLocator.valueOf(node) }) === undefined) {
          throw new Error(`RunePlay.submit: ${locator.description} has no "submit" handler`)
        }
      })
    },
    keydown(locator: Locator.Locator, key: string, details?: KeyDetails) {
      return driver.step("keydown", (action) => {
        const node = action.find(locator)
        if (!routeKey(action, node, key, details)) throw new Error(`RunePlay.keydown: nothing listens for "${key}" at ${locator.description}`)
      })
    },
    pressKey(key: string, details?: KeyDetails) {
      return driver.step("pressKey", (action) => {
        const focused = focus.get()
        if (!routeKey(action, focused, key, details)) {
          throw new Error(
            `RunePlay.pressKey: nothing listens for "${key}": no window listener heard it, and ${
              focused === undefined ? "nothing has focus" : `the focused ${describe(focused)} has no keydown handler`
            }`
          )
        }
      })
    },
    focus(locator: Locator.Locator) {
      return driver.step("focus", (action) => {
        const node = action.find(locator)
        if (!isFocusable(node)) {
          throw new Error(`RunePlay.focus: ${locator.description} is ${describe(node)}, which can't take focus`)
        }
        focus.focus(node, via(action))
        action.heard(false)
      })
    },
    blur() {
      return driver.step("blur", (action) => {
        if (!focus.blur(via(action))) throw new Error("RunePlay.blur: nothing has focus")
        action.heard(false)
      })
    },
    hover: (locator: Locator.Locator, inside = true) => own("hover", locator, "hover", { inside }),
    step: (locator: Locator.Locator, delta: number) => own("step", locator, "step", { delta }),
    setValue: (locator: Locator.Locator, value: number) => own("setValue", locator, "setvalue", { value }),
    dismiss: (locator: Locator.Locator, reason: Rune.DismissPayload["reason"] = "outside") =>
      own("dismiss", locator, "dismiss", { reason }),
    resize: (width: number, height: number) => windowStep("resize", "resize", { width, height }),
    appearance: (dark: boolean) => windowStep("appearance", "appearance", { dark }),
    reducedMotion: (reduce: boolean) => windowStep("reducedMotion", "reducedmotion", { reduce }),
    setClipboard(content: string | { readonly failure: string }) {
      if (typeof content === "string") {
        recorder.clipboard = content
        recorder.failure = undefined
      } else recorder.failure = content.failure
    },
    clipboard: () => recorder.clipboard,
    answerContent(answer: ContentAnswer) {
      recorder.content = answer
    },
    setRect(locator: Locator.Locator, rect: Rune.Rect) {
      recorder.rects.set(Locator.get(container, locator), rect)
    },
    answer: (name: CallName, f: (args: any) => unknown) => void recorder.answers.set(name, f),
    hostEvent: (event: string, payload: object) =>
      driver.step("hostEvent", (action) => {
        const [, heard] = observe(() => window.fire(event, payload))
        action.heard(heard.handled)
      }),
    calls: recorder.calls,
    expect: (locator: Locator.Locator): Expect => driver.expect(locator, playMatchers)
  }
}

/** Refuses user input behind an open modal, as Rune makes it inert; `click` dismisses instead. */
const refuse = (element: TestHost.TestElement, step: string): string | undefined => {
  if (!guarded.has(step)) return undefined
  let root = element
  while (root.parent !== undefined) root = root.parent
  const modal = topModal(root)
  return modal === undefined || ancestors(element).includes(modal) ? undefined : `is behind ${describe(modal)}, an open modal`
}

const start = (start: Play.Start, caller: Function) =>
  Play.custom({
    module: "RunePlay",
    caller,
    start,
    bubbles: (event) => bubbling.has(event),
    refuse,
    steps: (driver) => Effect.map(Effect.service(Run), (run) => steps(driver, run)),
    around: Effect.fnUntraced(function*<A, R>(run: Effect.Effect<A, Play.StepError, R>) {
      const { host } = yield* TestHost.TestHost
      const state: Run = {
        focus: new Focus(),
        window: makeWindow(),
        recorder: { calls: [], rects: new WeakMap(), clipboard: "", failure: undefined, answers: new Map(), content: () => undefined }
      }
      return yield* run.pipe(
        Effect.provideService(Run, state),
        Effect.provideService(Renderer.Renderer, { host: runeHost(host, state.focus) }),
        Effect.provideService(RuneSubscription.GlobalEvents, state.window.events),
        Effect.provideService(Rune.Host, hostOf(state)),
        Effect.provideService(RuneCommand.ReadClipboard, RuneCommand.readClipboardBody),
        Effect.provideContext(provideServices(Context.empty()))
      )
    })
  })

/**
 * Mounts `component` on `TestHost` with `props`, settles, and returns a Rune cursor over it. It
 * takes what `Play.make` takes, and runs the same end check when the scope closes.
 */
export const make = <
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RP = never
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, RP>
): Effect.Effect<
  RunePlay<Model, Msg, Events, Props>,
  Play.StepError,
  Exclude<R | RP, Rune.Host> | TestHost.TestHost | Scope.Scope
> => start({ component, props }, make) as any

/** Mounts a `Case` on `TestHost`, sends its messages, settles, and returns a Rune cursor over it. */
export const fromCase = <C extends Case.AnyComponent, R>(
  c: Case.Case<C, R>
): Effect.Effect<
  RunePlay<Component.Model<C>, Component.Message<C>, Component.Events<C>>,
  Play.StepError,
  Exclude<R, Rune.Host> | TestHost.TestHost | Scope.Scope
> => start(c, fromCase) as any
