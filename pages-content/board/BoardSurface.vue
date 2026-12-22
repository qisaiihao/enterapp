<template>
  <view class="stage">
      <view v-if="width" class="viewport" :class="{ zoomed: zoom > 1 }" :style="viewportStyle"
        @touchstart="start($event)" @touchmove.stop.prevent="track"
        @touchend="end" @touchcancel="cancel"
        @mousedown="start($event)" @mousemove="track" @mouseup="end" @mouseleave="leave">
        <view class="wall" :style="wallStyle">
          <view v-if="!cards.length" class="empty">
            <view class="outline"><image class="crow" src="/pages-content/static/images/note-crow.svg" mode="aspectFit" /><text>＋</text></view>
            <text>{{ emptyText }}</text>
          </view>
          <view v-for="card in cards" :key="card.id" :class="card.classes" :style="card.style"
            @touchstart.stop="start($event, card)" @mousedown.stop="start($event, card)">
            <view class="paper" :style="card.paper">
              <image class="crow" src="/pages-content/static/images/note-crow.svg" mode="aspectFit" :draggable="false" />
              <text class="snippet">{{ card.text }}</text>
              <text class="signature">{{ card.pinned ? '板主 · ' : '' }}{{ card.authorName }}</text>
            </view>
            <view v-if="card.editing" class="handle" @touchstart.stop="start($event, card, true)" @mousedown.stop="start($event, card, true)">↻</view>
          </view>
        </view>
      </view>
  </view>
</template>

<script>
import { WIDTH, HEIGHT, SIZE, inBounds } from '@/functions/boardManager/layout.mjs'
import { paperStyle } from './paper.js'

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi))
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)
const average = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const direction = (p, center) => Math.atan2(p.y - center.y, p.x - center.x) * 180 / Math.PI

function points(e) {
  const touches = e.touches || [e]
  return Array.from(touches, t => ({ x: t.clientX ?? t.pageX, y: t.clientY ?? t.pageY }))
}

export default {
  name: 'BoardSurface',
  props: {
    notes: { type: Array, required: true },
    draft: Object, highlighted: String, removedId: String, emptyText: String,
    now: Number, disabled: Boolean
  },
  emits: ['open', 'arrange', 'drop', 'zoom'],
  data() {
    return { width: 0, origin: { x: 0, y: 0 }, zoom: 1, left: 0, top: 0, drag: null }
  },
  computed: {
    height() { return this.width * HEIGHT / WIDTH },
    viewportStyle() { return { width: this.width + 'px', height: this.height + 'px' } },
    wallStyle() {
      return {
        transform: 'translate(' + this.left + 'px,' + this.top + 'px) scale(' + this.zoom + ')',
        fontSize: this.width / WIDTH * 14 + 'px'
      }
    },
    cards() {
      const active = this.draft
      const cards = this.notes.filter(n => !active || n.id !== active.id)
      if (active) cards.push({ ...active, ...(this.drag || {}), editing: true })
      return cards.map(n => {
        const nearExpiry = n.expiresAt && n.expiresAt - this.now < 86400000
        const focus = this.highlighted && this.highlighted === n.id
        return {
          ...n, paper: paperStyle(n.color),
          classes: ['slip', n.editing ? 'chosen' : '', focus ? 'focus' : '', this.drag && n.editing ? 'dragging' : ''].join(' '),
          style: {
            left: (n.x - SIZE / 2) / WIDTH * 100 + '%', top: (n.y - SIZE / 2) / HEIGHT * 100 + '%',
            width: SIZE / WIDTH * 100 + '%', height: SIZE / HEIGHT * 100 + '%',
            transform: 'rotate(' + n.angle + 'deg)',
            opacity: n.id === this.removedId ? 0.22 : nearExpiry ? 0.62 + 0.38 * (n.expiresAt - this.now) / 86400000 : 1
          }
        }
      })
    }
  },
  mounted() { this.measure() },
  beforeUnmount() { this.cancel() },
  methods: {
    measure() {
      this.$nextTick(() => {
        uni.createSelectorQuery().in(this).select('.stage').boundingClientRect(rect => {
          if (!rect || !rect.width) return
          this.width = Math.floor(Math.min(630, rect.width, (rect.height - 24) * WIDTH / HEIGHT))
          this.origin = { x: rect.left + (rect.width - this.width) / 2, y: rect.top + (rect.height - this.height) / 2 }
          this.reset()
        }).exec()
      })
    },
    reset() { this.pan(1, 0, 0) },
    pan(zoom, left, top) {
      this.zoom = zoom
      this.left = clamp(left, (1 - zoom) * this.width, 0)
      this.top = clamp(top, (1 - zoom) * this.height, 0)
      this.$emit('zoom', zoom)
    },
    start(e, card, rotating = false) {
      if (this.disabled || (e.type === 'mousedown' && Date.now() < this.ignoreMouse)) return
      if (e.touches) this.ignoreMouse = Date.now() + 800
      clearTimeout(this.hold)
      const [p, q] = points(e)
      const factor = this.width * this.zoom / WIDTH
      const g = { p, card, factor, left: this.left, top: this.top, zoom: this.zoom, rotating, mouse: !e.touches }
      this.gesture = g
      if (q) {
        this.drag = null
        g.mid = average(p, q)
        g.span = distance(p, q) || 1
      } else if (card?.editing) {
        g.center = { x: this.origin.x + this.left + card.x * factor, y: this.origin.y + this.top + card.y * factor }
      } else if (card && !this.draft) {
        this.hold = setTimeout(() => {
          g.held = true
          this.$emit('arrange', card.id)
        }, 460)
      }
    },
    track(e) {
      const g = this.gesture
      if (!g || g.mouse !== !e.touches) return
      const [p, q] = points(e)
      if (!g.moved && distance(p, g.p) < 4 && !q) return
      clearTimeout(this.hold)
      g.moved = true
      const dx = p.x - g.p.x
      const dy = p.y - g.p.y
      if (q && g.mid) {
        const mid = average(p, q)
        const z = clamp(g.zoom * distance(p, q) / g.span, 1, 3)
        this.pan(z, mid.x - this.origin.x - (g.mid.x - this.origin.x - g.left) * z / g.zoom,
          mid.y - this.origin.y - (g.mid.y - this.origin.y - g.top) * z / g.zoom)
      } else if (g.center || g.held && this.draft?.id === g.card.id) {
        const { x, y, angle } = g.card
        let delta = g.rotating ? direction(p, g.center) - direction(g.p, g.center) : 0
        if (delta > 180) delta -= 360
        if (delta < -180) delta += 360
        this.drag = inBounds(g.rotating ? { x, y, angle: angle + delta } : { x: x + dx / g.factor, y: y + dy / g.factor, angle })
      } else if (!g.mid) this.pan(g.zoom, g.left + dx, g.top + dy)
    },
    end(e) {
      const g = this.gesture
      if (!g || g.mouse !== !e.touches) return
      if (this.drag) this.$emit('drop', this.drag)
      else if (g.card && !this.draft && !g.moved && !g.held && !g.mid) this.$emit('open', g.card.id)
      this.cancel()
    },
    cancel() {
      clearTimeout(this.hold)
      this.gesture = null
      this.drag = null
    },
    leave(e) { if (this.gesture?.mouse) this.end(e) }
  }
}
</script>

<style scoped>
.stage { display:flex; align-items:center; justify-content:center; height:100%; width:100%; }
.viewport { position:relative; touch-action:none; user-select:none; }
.viewport.zoomed { overflow:hidden; }
.wall { position:absolute; inset:0; width:100%; height:100%; transform-origin:0 0; }
.slip { position:absolute; transition:opacity .36s, left .2s, top .2s, transform .2s; cursor:pointer; }
.slip::before { content:""; position:absolute; bottom:0; right:.3em; width:70%; height:50%; box-shadow:0 .17em .36em #2823332c; transform:rotate(5deg); }
.paper { position:absolute; inset:0; border-radius:1px 2px 16% 1px / 1px 2px 6% 1px;
  box-shadow:0 .14em .32em #2823331c, inset 0 1px #ffffff40; }
.crow { position:absolute; top:-1.04em; left:50%; transform:translateX(-50%); width:2.18em; height:1.91em;
  pointer-events:none; filter:drop-shadow(0 1px 1px #1d1f2433); }
.snippet,.signature { font-family:'Huiwen-mincho','汇文明朝',serif; }
.snippet { position:absolute; top:1.34em; left:.55em; right:.55em; height:3.84em; overflow:hidden; color:inherit;
  font-size:.84em; line-height:1.28; word-break:break-all; white-space:pre-wrap; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; }
.signature { position:absolute; left:.68em; right:.68em; bottom:.66em; font-size:.71em; line-height:1.2; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; color:inherit; text-align:right; }
.chosen,.focus { z-index:3; outline:2px solid var(--ink,#25242d); outline-offset:2px; box-shadow:0 .35em 1em #25242d33; }
.focus { animation:signal 1s ease-in-out 3; }
@keyframes signal { 50% { box-shadow:0 0 0 5px #fff8,0 .35em 1em #42281266; } }
.chosen { cursor:move; }
.dragging { transition:none; }
.handle { position:absolute; right:-.18em; bottom:-.18em; width:1.55em; height:1.55em; border-radius:50%; display:flex;
  background:#332922; color:white; font-size:1.36em; align-items:center; justify-content:center; box-shadow:0 1px 4px #46261755; }
.empty { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; flex-direction:column; gap:1.1em; color:var(--muted,#67676d); font-size:1.06em; font-weight:500; }
.outline { position:relative; display:flex; align-items:center; justify-content:center; width:5.4em; height:5.3em; border:1.5px dashed currentColor; transform:rotate(-8deg); }
.outline text { font-size:2em; }
</style>
