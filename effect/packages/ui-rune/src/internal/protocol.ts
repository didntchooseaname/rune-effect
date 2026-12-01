// Generated from crates/rune-effect/src/protocol.rs: do not edit.
// Regenerate with `RUNE_EFFECT_BLESS=1 cargo test -p rune-effect protocol`.

/** Element tags by id. */
export const tags = {
  view: 0,
  row: 1,
  col: 2,
  scroll: 3,
  text: 4,
  span: 5,
  input: 6,
  spacer: 7,
} as const

/** Element props by id. */
export const props = {
  id: 0,
  w: 1,
  h: 2,
  minW: 3,
  minH: 4,
  maxW: 5,
  maxH: 6,
  grow: 7,
  shrink: 8,
  aspect: 9,
  pad: 10,
  px: 11,
  py: 12,
  pt: 13,
  pr: 14,
  pb: 15,
  pl: 16,
  m: 17,
  mx: 18,
  my: 19,
  mt: 20,
  mr: 21,
  mb: 22,
  ml: 23,
  gap: 24,
  align: 25,
  justify: 26,
  center: 27,
  wrap: 28,
  cols: 29,
  fill: 30,
  hover: 31,
  press: 32,
  border: 33,
  borderWidth: 34,
  radius: 35,
  opacity: 36,
  clip: 37,
  outline: 38,
  outlineWidth: 39,
  color: 40,
  size: 41,
  weight: 42,
  lineHeight: 43,
  tracking: 44,
  mono: 45,
  italic: 46,
  noWrap: 47,
  truncate: 48,
  maxLines: 49,
  selectable: 50,
  textAlign: 51,
  role: 52,
  label: 53,
  help: 54,
  checked: 55,
  disabled: 56,
  selected: 57,
  focusable: 58,
  cursor: 59,
  pressScale: 60,
  scrollX: 61,
  stickBottom: 62,
  layout: 63,
  enter: 64,
  exit: 65,
  scale: 66,
  rotate: 67,
  value: 68,
  placeholder: 69,
  secure: 70,
  focused: 71,
} as const

/** Events by id (an element's handler mask sets bit `1 << id`). */
export const events = {
  press: 0,
  hover: 1,
  focus: 2,
  blur: 3,
  keydown: 4,
  input: 5,
  submit: 6,
} as const

/** Bits of a dispatch answer. */
export const answer = {
  handled: 1,
  prevented: 2
} as const

export type TagName = keyof typeof tags
export type PropName = keyof typeof props
export type EventName = keyof typeof events
