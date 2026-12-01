import type { AsyncResult } from "effect/reactivity"
import * as Struct from "effect/Struct"
import type * as Component from "effect/ui/Component"
import type * as View from "effect/ui/View"
import { Dialog, type DialogEvents, DialogProps } from "./Dialog.ts"
import { force } from "./internal/parts.ts"

/** A `Dialog`'s props without `modal` and `disablePointerDismissal`, which an alert dialog fixes. */
export const AlertDialogProps = DialogProps.mapFields(Struct.omit(["modal", "disablePointerDismissal"]))
export type AlertDialogProps = typeof AlertDialogProps.Type

export type AlertDialogParts = Component.Headless.Parts<typeof Dialog>

/**
 * A modal dialog the user must answer before going on, such as confirming that a draft is
 * discarded. It is a `Dialog` with `modal: true`, `disablePointerDismissal: true` and a popup
 * whose role is `alertdialog`: it asks to close from its trigger, its close part and Escape,
 * never from a press outside. Put `initialFocus` on the least destructive answer, such as
 * Cancel; the other answers are the consumer's own buttons.
 */
export const AlertDialog = <Msg, RV = never, RF = never>(
  h: View.HelperBase<Msg, unknown>,
  options: View.Child.Options<AlertDialogProps, DialogEvents, NoInfer<Msg>> & {
    readonly fallback?: ((result: AsyncResult.Failure<never, unknown>) => View.Content<NoInfer<Msg>, RF>) | undefined
    readonly view: (parts: AlertDialogParts) => View.Content<NoInfer<Msg>, RV>
  }
): ReturnType<typeof Dialog<Msg, RV, RF>> =>
  Dialog(h, {
    ...options,
    props: { ...options.props, modal: true, disablePointerDismissal: true },
    view: (dialog) =>
      options.view({
        ...dialog,
        popup: ((builder: any) => force(dialog.popup(builder), { role: "alertdialog" })) as typeof dialog.popup
      })
  })
