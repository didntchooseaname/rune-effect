import { assert, layer } from "@effect/vitest"
import { Effect, Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { TestHost } from "effect/ui/testing"
import { Rune, RuneCommand, RuneSubscription } from "../src/index.ts"
import { RuneLocator, RunePlay } from "../src/testing/index.ts"

const NoteMessage = UiSchema.TaggedEnum({
  ChangedBody: { value: Schema.String },
  RequestedSave: {},
  PressedOptions: {},
  DismissedOptions: { reason: Schema.String },
  PressedPaste: {},
  CompletedPaste: { text: Schema.String },
  FailedPaste: { message: Schema.String },
  PressedMeasure: {},
  CompletedMeasure: { width: Schema.Number },
  ResizedWindow: { width: Schema.Number }
})

const body = Rune.ref("body")

const NoteEditor = Rune.component({
  name: "NoteEditor",
  model: Schema.Struct({
    body: Schema.String,
    saves: Schema.Number,
    options: Schema.Boolean,
    status: Schema.String
  }),
  message: NoteMessage
}).make({
  init: () => ({ body: "Milk", saves: 0, options: false, status: "" }),
  update: {
    ChangedBody: ($, { value }) => $.evolve({ body: value }),
    RequestedSave: ($) => $.evolve({ saves: (n) => n + 1, status: "saved" }),
    PressedOptions: ($) => $.evolve({ options: true }),
    DismissedOptions: ($, { reason }) => $.evolve({ options: false, status: `closed by ${reason}` }),
    PressedPaste: ($) =>
      $.run(RuneCommand.readClipboard({
        onSuccess: (text) => NoteMessage.CompletedPaste({ text: Option.getOrElse(text, () => "(empty)") }),
        onFailure: (error) => NoteMessage.FailedPaste({ message: error.message })
      })),
    CompletedPaste: ($, { text }) => $.evolve({ status: `pasted ${text}` }),
    FailedPaste: ($, { message }) => $.evolve({ status: `paste failed: ${message}` }),
    PressedMeasure: ($) =>
      $.run(
        RuneCommand.focus(body, () => NoteMessage.CompletedMeasure({ width: -1 })),
        RuneCommand.measure(body, (rect) =>
          NoteMessage.CompletedMeasure({ width: Option.match(rect, { onNone: () => 0, onSome: (r) => r.width }) }))
      ),
    CompletedMeasure: ($, { width }) => width < 0 ? $.model : $.evolve({ status: `width ${width}` }),
    ResizedWindow: ($, { width }) => $.evolve({ status: `window ${width}` })
  },
  subscriptions: () => [
    RuneSubscription.shortcuts([
      { key: "s", mod: true, whileTyping: true, message: NoteMessage.RequestedSave() },
      { key: "n", message: NoteMessage.PressedOptions() }
    ]),
    RuneSubscription.onResize((p) => NoteMessage.ResizedWindow({ width: p.width }))
  ],
  view: (h, model) =>
    h.col.children(
      h.input.style({ id: "body", label: "Body" }).ref(body).value(model.body)
        .on("input", ({ value }) => NoteMessage.ChangedBody({ value })),
      h.row.style({ id: "options", label: "Options" }).on("press", NoteMessage.PressedOptions()),
      model.options &&
        h.col.style({ id: "menu", role: "menu", layer: true, anchor: "options" })
          .on("dismiss", ({ reason }) => NoteMessage.DismissedOptions({ reason }))
          .children(h.text("Archive")),
      h.row.style({ id: "paste" }).on("press", NoteMessage.PressedPaste()).children(h.text("Paste")),
      h.row.style({ id: "measure" }).on("press", NoteMessage.PressedMeasure()).children(h.text("Measure")),
      h.text.style({ id: "status", role: "status" }).children(model.status),
      h.text.style({ id: "saves" }).children(`${model.saves} saves`)
    )
})

const field = RuneLocator.role("textbox", { name: "Body" })
const status = RuneLocator.role("status")

layer(TestHost.layer(), { buildPerTest: true })("RunePlay", (it) => {
  it.effect("types, then saves with a shortcut that works while typing", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(NoteEditor, {})
      yield* play.type(field, "Oat milk")
      yield* play.expect(field).toHaveValue("Oat milk")
      yield* play.expect(field).toBeFocused()
      // A row without whileTyping doesn't match while the field has focus.
      yield* play.pressKey("n")
      yield* play.expectIgnored()
      yield* play.pressKey("s", { mod: true, meta: true })
      yield* play.expect(RuneLocator.id("saves")).toHaveText("1 saves")
      assert.strictEqual(play.root.model()?.body, "Oat milk")
    }))

  it.effect("closes a popup on Escape and on a press outside it", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(NoteEditor, {})
      yield* play.pressKey("n")
      yield* play.expect(RuneLocator.role("menu")).toExist()
      yield* play.pressKey("Escape")
      yield* play.expect(status).toHaveText("closed by escape")
      yield* play.click(RuneLocator.id("options"))
      yield* play.click(RuneLocator.role("button", { name: "Measure" }))
      yield* play.expect(RuneLocator.role("menu")).toBeAbsent()
      yield* play.expect(status).toHaveText("width 0")
    }))

  it.effect("tells a clipboard that can't be read from an empty one", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(NoteEditor, {})
      const paste = RuneLocator.role("button", { name: "Paste" })
      yield* play.click(paste)
      yield* play.expect(status).toHaveText("pasted (empty)")
      play.setClipboard("Eggs")
      yield* play.click(paste)
      yield* play.expect(status).toHaveText("pasted Eggs")
      play.setClipboard({ failure: "denied" })
      yield* play.click(paste)
      yield* play.expect(status).toHaveText("paste failed: denied")
    }))

  it.effect("answers host Commands and window events", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(NoteEditor, {})
      play.setRect(field, { x: 0, y: 0, width: 220, height: 24 })
      yield* play.click("Measure")
      yield* play.expect(status).toHaveText("width 220")
      yield* play.expect(field).toBeFocused()
      assert.deepStrictEqual(play.calls, [["focus", "body"]])
      yield* play.resize(640, 480)
      yield* play.expect(status).toHaveText("window 640")
    }))
})

const SettingsMessage = UiSchema.TaggedEnum({
  PressedOpen: {},
  DismissedDialog: { reason: Schema.String },
  SteppedVolume: { delta: Schema.Number },
  SetVolume: { value: Schema.Number },
  HoveredHelp: { inside: Schema.Boolean },
  FocusedName: {},
  BlurredName: {}
})

const Settings = Rune.component({
  name: "Settings",
  model: Schema.Struct({ dialog: Schema.Boolean, volume: Schema.Number, log: Schema.Array(Schema.String) }),
  message: SettingsMessage
}).make({
  init: () => ({ dialog: false, volume: 5, log: [] }),
  update: {
    PressedOpen: ($) => $.evolve({ dialog: true }),
    DismissedDialog: ($, { reason }) => $.evolve({ dialog: false, log: (l) => [...l, `dismissed:${reason}`] }),
    SteppedVolume: ($, { delta }) => $.evolve({ volume: (v) => v + delta }),
    SetVolume: ($, { value }) => $.evolve({ volume: value }),
    HoveredHelp: ($, { inside }) => $.evolve({ log: (l) => [...l, `help:${inside}`] }),
    FocusedName: ($) => $.evolve({ log: (l) => [...l, "focus"] }),
    BlurredName: ($) => $.evolve({ log: (l) => [...l, "blur"] })
  },
  view: (h, model) =>
    h.col.children(
      h.row.style({ id: "open", focusable: true }).on("press", SettingsMessage.PressedOpen()).children(h.text("Open")),
      h.view.style({ id: "volume", role: "slider", label: "Volume", range: [model.volume, 0, 10], focusable: true })
        .on("step", ({ delta }) => SettingsMessage.SteppedVolume({ delta }))
        .on("setvalue", ({ value }) => SettingsMessage.SetVolume({ value })),
      h.text.style({ id: "help" }).on("hover", ({ inside }) => SettingsMessage.HoveredHelp({ inside })).children("?"),
      h.input.style({ id: "name", label: "Name" })
        .on("focus", SettingsMessage.FocusedName())
        .on("blur", SettingsMessage.BlurredName()),
      model.dialog &&
        h.col.style({ id: "dialog", role: "dialog", label: "Settings", modal: true, layer: true })
          .on("dismiss", ({ reason }) => SettingsMessage.DismissedDialog({ reason }))
          .children(h.text("Inside")),
      h.text.style({ id: "log" }).children(model.log.join(" "))
    )
})

const log = RuneLocator.id("log")
const volume = RuneLocator.role("slider", { name: "Volume" })

layer(TestHost.layer(), { buildPerTest: true })("RunePlay with a modal", (it) => {
  it.effect("dismisses the modal on a press behind it, Escape, and Space on the focused control", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Settings, {})
      yield* play.click("Open")
      // With nothing focusable inside, the modal takes focus itself.
      yield* play.expect(RuneLocator.role("dialog", { name: "Settings" })).toBeFocused()
      // A press behind a modal reaches the modal as an outside press, not the element.
      yield* play.click(volume)
      yield* play.expect(log).toHaveText("dismissed:outside")
      yield* play.expect(RuneLocator.id("open")).toBeFocused()
      yield* play.pressKey(" ")
      yield* play.expect(RuneLocator.role("dialog")).toExist()
      const behind = yield* Effect.exit(play.type(RuneLocator.label("Name"), "Ada"))
      assert.isTrue(behind._tag === "Failure")
      yield* play.pressKey("Escape")
      yield* play.expect(log).toHaveText("dismissed:outside dismissed:escape")
    }))

  it.effect("steps, sets, hovers, focuses and blurs", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Settings, {})
      yield* play.step(volume, 1)
      yield* play.expect(volume).toHaveProp("range", [6, 0, 10])
      yield* play.setValue(volume, 2)
      yield* play.expect(volume).toHaveProp("range", [2, 0, 10])
      yield* play.hover(RuneLocator.id("help"))
      yield* play.focus(RuneLocator.label("Name"))
      yield* play.blur()
      yield* play.expect(log).toHaveText("help:true focus blur")
      yield* play.expect(RuneLocator.label("Name")).toBeFocused(false)
    }))
})

const SheetMessage = UiSchema.TaggedEnum({
  Opened: { focus: Schema.Literals(["first", "autofocus", "field"]) },
  Closed: {},
  ClosedToName: {}
})

const Sheet = Rune.component({
  name: "Sheet",
  model: Schema.Struct({ open: Schema.NullOr(Schema.Literals(["first", "autofocus", "field"])), toName: Schema.Boolean }),
  message: SheetMessage
}).make({
  init: () => ({ open: null, toName: false }),
  update: {
    Opened: ($, { focus }) => $.evolve({ open: () => focus, toName: () => false }),
    Closed: ($) => $.evolve({ open: () => null }),
    ClosedToName: ($) => $.evolve({ open: () => null, toName: () => true })
  },
  view: (h, model) => {
    const name = h.input.style({ id: "name", label: "Name" })
    const title = h.input.style({ id: "title", label: "Title" })
    return h.col.children(
      h.row.style({ id: "first", focusable: true }).on("press", SheetMessage.Opened({ focus: "first" })),
      h.row.style({ id: "autofocus", focusable: true }).on("press", SheetMessage.Opened({ focus: "autofocus" })),
      h.row.style({ id: "field", focusable: true }).on("press", SheetMessage.Opened({ focus: "field" })),
      model.toName ? name.focused(true) : name,
      model.open !== null &&
        h.col.style({ id: "sheet", role: "dialog", label: "Sheet", modal: true, layer: true })
          .on("dismiss", SheetMessage.Closed())
          .children(
            h.text("Inside"),
            h.row.style({ id: "close", focusable: true }).on("press", SheetMessage.Closed()),
            h.row.style({ id: "cancel", focusable: true, autofocus: model.open === "autofocus" }).on("press", SheetMessage.ClosedToName()),
            model.open === "field" ? title.focused(true) : title
          )
    )
  }
})

const sheet = RuneLocator.role("dialog", { name: "Sheet" })

layer(TestHost.layer(), { buildPerTest: true })("RunePlay with a modal that takes focus", (it) => {
  it.effect("focuses its first control, or its autofocus one, and gives focus back when it closes", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Sheet, {})
      yield* play.click(RuneLocator.id("first"))
      yield* play.expect(RuneLocator.id("close")).toBeFocused()
      yield* play.pressKey(" ")
      yield* play.expect(sheet).toBeAbsent()
      yield* play.expect(RuneLocator.id("first")).toBeFocused()
      yield* play.click(RuneLocator.id("autofocus"))
      yield* play.expect(RuneLocator.id("cancel")).toBeFocused()
      yield* play.pressKey("Escape")
      yield* play.expect(RuneLocator.id("autofocus")).toBeFocused()
    }))

  it.effect("keeps focus a control inside took as it opened, and focus the closing change moved outside", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Sheet, {})
      yield* play.click(RuneLocator.id("field"))
      yield* play.expect(RuneLocator.label("Title")).toBeFocused()
      yield* play.click(RuneLocator.id("cancel"))
      yield* play.expect(sheet).toBeAbsent()
      yield* play.expect(RuneLocator.label("Name")).toBeFocused()
    }))
})

const SignupMessage = UiSchema.TaggedEnum({
  ChangedEmail: { value: Schema.String },
  PressedSend: {},
  Reported: { invalid: Schema.Array(Schema.String) },
  PressedLock: {}
})

const signup = Rune.ref("signup")

const Signup = Rune.component({
  name: "Signup",
  model: Schema.Struct({ email: Schema.String, locked: Schema.Boolean, status: Schema.String }),
  message: SignupMessage
}).make({
  init: () => ({ email: "", locked: false, status: "" }),
  update: {
    ChangedEmail: ($, { value }) => $.evolve({ email: value }),
    PressedSend: ($) =>
      $.run(RuneCommand.reportValidity(signup, ({ invalid }) =>
        SignupMessage.Reported({ invalid: invalid.map((i) => `${i.id}: ${i.message}`) }))),
    Reported: ($, { invalid }) => $.evolve({ status: invalid.length === 0 ? "sent" : invalid.join(" | ") }),
    PressedLock: ($) => $.evolve({ locked: (locked) => !locked })
  },
  view: (h, model) =>
    h.col.children(
      h.col.style({ id: "signup", role: "form" }).ref(signup).children(
        h.input.style({ id: "email", label: "Email", name: "email", required: true, disabled: model.locked })
          .value(model.email)
          .on("input", ({ value }) => SignupMessage.ChangedEmail({ value })),
        h.row.style({ id: "terms", role: "checkbox", label: "Terms", checked: false, required: true, focusable: true }),
        h.input.style({ id: "code", label: "Code", validationMessage: model.email === "" ? "" : "Enter the code we sent." })
      ),
      h.input.style({ id: "outside", required: true, form: "signup" }).value("kept"),
      h.row.style({ id: "send" }).on("press", SignupMessage.PressedSend()).children(h.text("Send")),
      h.row.style({ id: "lock" }).on("press", SignupMessage.PressedLock()).children(h.text("Lock")),
      h.text.style({ id: "status", role: "status" }).children(model.status)
    )
})

const email = RuneLocator.label("Email")

layer(TestHost.layer(), { buildPerTest: true })("RunePlay with a form", (it) => {
  it.effect("reports the controls that fail their constraints and focuses the first", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Signup, {})
      yield* play.click("Send")
      yield* play.expect(status).toHaveText(
        "email: Please fill out this field. | terms: Please check this box if you want to proceed."
      )
      yield* play.expect(email).toBeFocused()
      yield* play.type(email, "ada@example.com")
      yield* play.click("Send")
      yield* play.expect(status).toHaveText(
        "terms: Please check this box if you want to proceed. | code: Enter the code we sent."
      )
      yield* play.expect(RuneLocator.id("terms")).toBeFocused()
      yield* play.expect(RuneLocator.id("code")).toHaveProp("validationMessage", "Enter the code we sent.")
      assert.deepStrictEqual(play.calls.filter(([name]) => name === "act"), [["act", "email", "focus"], [
        "act",
        "terms",
        "focus"
      ]])
    }))

  it.effect("tells an enabled control from a disabled one", () =>
    Effect.gen(function*() {
      const play = yield* RunePlay.make(Signup, {})
      yield* play.expect(email).toBeEnabled()
      yield* play.expect(email).toBeDisabled(false)
      yield* play.click("Lock")
      yield* play.expect(email).toBeDisabled()
      const enabled = yield* Effect.exit(play.expect(email).toBeEnabled())
      assert.isTrue(enabled._tag === "Failure")
      // A disabled control is left out of the check.
      yield* play.click("Send")
      yield* play.expect(status).toHaveText("terms: Please check this box if you want to proceed.")
    }))
})
