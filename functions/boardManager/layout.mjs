// The board uses the same coordinates on every screen and in the write transaction.
export const WIDTH = 400
export const HEIGHT = 510
export const SIZE = 86
export const CAPACITY = 20
export const LIFETIME = 7 * 86400000
export const PAPER_SWATCHES = [
  ['Canary', 0], ['Dark Chocolate', 3], ['Emerald Green', 0],
  ['Maastricht Blue', 2], ['芡食白系', 0], ['Hot Paprika', 0]
]
const HALF = SIZE / 2
const SAFE = HALF - 6
const clamp = (x, min, max) => Math.min(max, Math.max(min, x))

function axes(deg) {
  const angle = deg * Math.PI / 180
  return [Math.cos(angle), Math.sin(angle)]
}

export function inBounds({ x, y, angle }) {
  angle = clamp(Math.round(angle), -25, 25)
  const [c, s] = axes(angle)
  const radius = Math.ceil(HALF * (c + Math.abs(s)))
  return {
    x: clamp(Math.round(x), radius, WIDTH - radius),
    y: clamp(Math.round(y), radius, HEIGHT - radius), angle
  }
}

// Project the paper and the other note's text area onto both pairs of axes.
// Only the narrow margins may touch. Neither text area can be covered.
function clearance(a, b, outer, inner) {
  const [c, s] = axes(a.angle)
  const [d, t] = axes(b.angle)
  const k = Math.abs(c * d + s * t) + Math.abs(c * t - s * d)
  const alongA = outer + inner * k
  const alongB = inner + outer * k
  return (x, y) => Math.abs(x * c + y * s) >= alongA || Math.abs(x * s - y * c) >= alongA ||
    Math.abs(x * d + y * t) >= alongB || Math.abs(x * t - y * d) >= alongB
}

function nearest(target, occupied) {
  const origin = inBounds(target)
  const limits = inBounds({ x: 0, y: 0, angle: origin.angle })
  const checks = occupied.map(other => {
    const front = clearance(origin, other, HALF, SAFE)
    const back = clearance(origin, other, SAFE, HALF)
    return (x, y) => front(x - other.x, y - other.y) && back(x - other.x, y - other.y)
  })
  const fits = (x, y) => checks.every(check => check(x, y))
  if (fits(origin.x, origin.y)) return origin
  let best = null
  let distance = Infinity
  for (let y = limits.y; y <= HEIGHT - limits.y; y += 4) {
    for (let x = limits.x; x <= WIDTH - limits.x; x += 4) {
      const r = (x - origin.x) ** 2 + (y - origin.y) ** 2
      if (r < distance && fits(x, y)) {
        best = { x, y, angle: origin.angle }
        distance = r
      }
    }
  }
  return best
}

// The stored array is in posting order. Moving an existing note never displaces another one.
export function place(notes, target, authorId, movingId = '') {
  let removed = null
  if (!movingId) {
    const mine = notes.filter(n => n.authorId === authorId && !n.pinned)
    if (mine.length >= 3) removed = mine[0]
    else if (notes.length >= CAPACITY) removed = notes.find(n => !n.pinned)
  }
  const remaining = () => notes.filter(n => n.id !== movingId && n !== removed)
  let position = nearest(target, remaining())
  if (!position && target.angle) position = nearest({ ...target, angle: 0 }, remaining())
  if (!position && !movingId) {
    removed = removed || notes.find(n => !n.pinned)
    if (removed) position = nearest(target, remaining()) || inBounds(removed)
  }
  return { position, removedId: removed ? removed.id : '' }
}
