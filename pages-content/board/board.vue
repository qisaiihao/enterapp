<template>
  <view class="board-page" :data-app-theme="appThemeMode" :style="{ ...appThemeVars, paddingTop: statusHeight + 'px' }">
    <view class="navigation">
      <view class="back" role="button" aria-label="返回" @tap="back">‹</view>
      <text class="page-title">{{ visiting ? ownerName + '的留言板' : '留言板' }}</text>
    </view>

    <view v-if="!ready" class="state">
      <text>{{ error || '正在打开留言板…' }}</text>
      <view v-if="error" class="primary" @tap="load">{{ viewer ? '重新加载' : '登录后查看' }}</view>
    </view>
    <view v-else class="content">
      <view class="toolbar">
        <view v-if="visiting" class="visiting"><text>公开留言</text><text class="count">{{ notes.length }} 张</text></view>
        <view v-else class="tabs">
          <text :class="!ownerId ? 'active' : ''" @tap="changeBoard('')">公共大板</text>
          <text :class="mine ? 'active' : ''" @tap="changeBoard(viewer)">我的板</text>
        </view>
        <view v-if="zoom > 1.01" class="tool" @tap="resetZoom">看全板</view>
        <view v-else-if="mine" class="tool book-link" @tap="openBook">我的留言簿 ›</view>
        <view v-else class="tool" @tap="load">↻ 刷新</view>
      </view>

      <view class="board-slot">
        <board-surface ref="surface" style="display:flex;width:100%;height:100%" :notes="notes" :now="now" :draft="draft" :highlighted="highlighted"
          :removed-id="removedId" :disabled="busy || !!selected || !!editor || bookVisible"
          :empty-text="mine ? '写一句话，欢迎来访的诗友' : '来贴第一张纸条吧'"
          @zoom="zoom = $event" @drop="drop" @open="open" @arrange="arrange" />
      </view>

      <view v-if="draft" class="foot">
        <text class="hint">{{ dropHint || '拖动纸条摆位置，拉动纸角旋转' }}</text>
        <view class="actions">
          <view class="minor" @tap="cancelDraft">取消</view>
          <view v-if="!moving" class="minor" @tap="editAgain">改文字</view>
          <view class="primary confirm" :class="{ dim: busy }" @tap="save">{{ busy ? '保存中…' : moving ? '确认位置' : '贴上去' }}</view>
        </view>
      </view>
      <view v-else class="foot">
        <text v-if="restriction || ownerId" class="hint">{{ restriction || (mine ? '长按整理纸条 · 访客的留言会自动收入留言簿' : '这里的纸条对所有登录诗友公开') }}</text>
        <view class="actions">
          <view class="primary write" :class="{ dim: restriction }" @tap="compose">
            <text class="plus">{{ mine && pinned ? '✎' : '＋' }}</text>{{ mine ? (pinned ? '修改欢迎语' : '写置顶欢迎语') : '贴纸条' }}
          </view>
        </view>
      </view>
    </view>

    <view v-if="bookVisible" class="veil" @tap.self="closeBook">
      <view class="book" @tap.stop>
        <view class="row">
          <text class="heading">我的留言簿</text>
          <text class="close" @tap="closeBook">×</text>
        </view>
        <text class="muted">收下的纸条，只有你能在这里翻看。</text>
        <scroll-view scroll-y class="pages" @scrolltolower="loadBook">
          <view v-for="entry in entries" :key="entry.id" class="entry" @tap="readEntry(entry)">
            <view class="sample" :style="{ backgroundColor: entry.paper }" />
            <view class="entry-body">
              <view class="row"><text class="entry-author">{{ entry.authorName }}</text>
                <text class="muted">{{ entry.date }}</text></view>
              <text class="excerpt">{{ entry.text }}</text>
            </view>
          </view>
          <view v-if="bookLoading || bookError || !entries.length || more" class="list-state" @tap="loadBook">
            {{ bookLoading ? '翻阅中…' : bookError ? '加载失败，点此重试' : !entries.length ? '还没有收到纸条' : '再往前翻' }}
          </view>
        </scroll-view>
      </view>
    </view>

    <view v-if="editor" class="veil" @tap.stop>
      <form class="sheet" @submit="preview">
        <view class="row"><text class="heading">{{ mine ? '置顶欢迎语' : ownerId ? '写给' + ownerName : '写给路过的诗友' }}</text><text class="close" @tap="editor = null">×</text></view>
        <text class="muted">贴出后，所有登录用户可见</text>
        <view class="writing-paper" :style="editorPaper">
          <textarea name="message" class="writing" :value="editor.text" :maxlength="-1" placeholder="留下一句话，或几行诗…"
            :style="{ color: editorPaper.color }" :placeholder-style="'color:' + editorPaper.color + ';opacity:.72'"
            :cursor-spacing="32" @input="input" />
          <view class="row"><text class="counter">{{ characters }} / 100</text><text class="sign">{{ viewerName }}</text></view>
        </view>
        <view class="palette">
          <view v-for="(color, i) in swatches" :key="color.backgroundColor" class="swatch" :class="{ picked: editor.color === i }"
            :style="{ backgroundColor: color.backgroundColor, color: color.textColor }" @tap="editor.color = i">{{ editor.color === i ? '✓' : '' }}</view>
          <view class="all-colors" @tap="showPicker = true">色卡 ›</view>
        </view>
        <button class="primary preview" :class="{ dim: !characters || characters > 100 }" form-type="submit">选个位置</button>
      </form>
    </view>

    <view v-if="selected" class="veil detail" @tap.self="selected = null">
      <view class="sheet" @tap.stop>
        <view class="row"><text class="muted">{{ fromBook ? '我的留言簿' : selected.pinned ? '板主欢迎语' : '一张纸条' }} · {{ selectedDate }}</text><text class="close" @tap="selected = null">×</text></view>
        <view class="writing-paper reading" :style="selectedPaper">
          <scroll-view class="full" scroll-y><text selectable class="whole-text">{{ selected.text }}</text></scroll-view>
          <text class="sign author" @tap="returnVisit">— {{ selected.authorName }}{{ selected.authorId === viewer ? '' : ' ›' }}</text>
        </view>
        <view class="links">
          <text v-if="onWall && (mine || ownNote)" @tap="arrange(selected.id)">移动</text>
          <text v-if="onWall && ownNote" @tap="remove('withdraw')">撤回</text>
          <text v-if="mine && onWall && !ownNote" @tap="remove('takeDown')">摘下</text>
          <text v-if="fromBook" @tap="remove('delete')">删除</text>
          <text v-if="!ownNote" @tap="report">举报</text>
          <text v-if="mine && !ownNote" @tap="block">屏蔽作者</text>
        </view>
        <view v-if="!ownNote" class="primary reply" @tap="returnVisit">{{ selected.authorId === ownerId ? '给板主贴纸条' : '去回贴' }}</view>
        <view v-else-if="selected.pinned" class="primary" @tap="compose">修改欢迎语</view>
      </view>
    </view>
    <ColorPickerModal v-if="editor" :show="showPicker" :color-palettes="palettes" :poem-lines="poemLines"
      :selected-color-combination="selection" @close="showPicker = false" @select="chooseColor" />
  </view>
  <app-overlay-host />
</template>

<script>
import BoardSurface from './BoardSurface.vue'
import ColorPickerModal from '@/components/ColorPickerModal.vue'
import { colorPalettes } from '@/utils/colorPalettes.js'
import { poemLines } from '@/utils/poemLines.js'
import { swatches, paperColors, paperStyle } from './paper.js'
import { WIDTH, HEIGHT, place } from '@/functions/boardManager/layout.mjs'
import { getCurrentUserId } from '@/utils/auth.js'
import { waitForLoginReady } from '@/utils/app-state.js'
import { isUserLoggedIn, requireLogin } from '@/utils/authHelper.js'
import { getStatusBarHeightCompat } from '@/utils/system-info.js'
import { checkBlockRelation, toggleBlockRelation } from '@/api-cache/relation.js'
import { boardRequest, noteDate } from '@/api-cache/board.js'

function toast(title) { uni.showToast({ title, icon: 'none' }) }
function confirm(title, content) {
  return new Promise(resolve => uni.showModal({ title, content, success: res => resolve(res.confirm), fail: () => resolve(false) }))
}

export default {
  inheritAttrs: false,
  components: { BoardSurface, ColorPickerModal },
  data() {
    return {
      statusHeight: getStatusBarHeightCompat(), swatches, palettes: colorPalettes, poemLines, showPicker: false,
      zoom: 1, viewer: '', viewerName: '',
      ownerId: '', ownerName: '', notes: [], now: 0, ready: false, error: '', restriction: '',
      selected: null, editor: null, draft: null, moving: false, removedId: '', highlighted: '',
      bookVisible: false, entries: [], more: false, bookLoading: false, bookError: false,
      busy: false
    }
  },
  computed: {
    pageAccountId() { return getCurrentUserId() },
    selection() { return this.editor && paperColors(this.editor.color) },
    editorPaper() { return this.editor && paperStyle(this.editor.color) },
    selectedPaper() { return this.selected && paperStyle(this.selected.color) },
    visiting() { return !!this.ownerId && !this.mine },
    mine() { return this.ownerId === this.viewer && !!this.viewer },
    pinned() { return this.notes.find(n => n.pinned) },
    characters() { return Array.from(this.editor?.text.trim() || '').length },
    ownNote() { return this.selected?.authorId === this.viewer },
    selectedDate() { return this.selected ? noteDate(this.selected.createdAt) : '' },
    onWall() { return this.selected && this.notes.some(n => n.id === this.selected.id) },
    fromBook() { return this.mine && !this.ownNote && (this.bookVisible || !this.onWall) },
    dropHint() {
      if (!this.removedId) return ''
      return this.notes.find(n => n.id === this.removedId)?.authorId === this.viewer
        ? '已贴满 3 张，确认后替换你最早的一张' : '板面已满，确认后最早的纸条会淡出'
    }
  },
  onLoad(options) {
    this.personal = options.mine === '1'
    this.ownerId = options.ownerId ? decodeURIComponent(options.ownerId) : ''
    this.focusId = options.focusId || ''
    this.reply = options.reply === '1'
  },
  watch: {
    pageAccountId(id) {
      if (this._boardShowing && id !== this.viewer) this.loadForCurrentAccount()
    }
  },
  onShow() {
    return this.loadForCurrentAccount()
  },
  onHide() { this._boardShowing = null; clearTimeout(this.expiryTimer) },
  onResize() { this.$refs.surface?.measure() },
  onUnload() { this._boardShowing = null; this.clearPage() },
  onBackPress(e) {
    if (e.from === 'navigateBack') return false
    if (this.busy) return true
    if (this.selected || this.bookVisible || this.editor || this.draft) { this.back(); return true }
  },
  methods: {
    async loadForCurrentAccount() {
      const showing = this._boardShowing = {}
      if (!getCurrentUserId()) {
        await waitForLoginReady()
        if (showing !== this._boardShowing) return
      }
      const changed = getCurrentUserId() !== this.viewer
      if (changed) {
        this.clearPage()
        if (this.personal) this.ownerId = getCurrentUserId() || ''
      }
      if (!changed && (this.draft || this.editor || this.busy)) return
      return this.load()
    },
    clearPage() {
      clearTimeout(this.expiryTimer)
      this.loadToken = null
      this.closeBook()
      this.cancelDraft()
      this.highlighted = ''
      this.showPicker = false
      this.editor = this.selected = null
      this.notes = []
      this.ready = false
      this.error = this.ownerName = ''
    },
    back() {
      if (this.busy) return
      if (this.showPicker) this.showPicker = false
      else if (this.selected) this.selected = null
      else if (this.editor) this.editor = null
      else if (this.draft) this.cancelDraft()
      else if (this.bookVisible) this.closeBook()
      else if (getCurrentPages().length > 1) uni.navigateBack()
      else uni.switchTab({ url: '/pages/activity/activity' })
    },
    changeBoard(ownerId) {
      if (this.busy || this.draft || ownerId === this.ownerId) return
      this.clearPage()
      this.personal = !!ownerId
      this.ownerId = ownerId
      this.load()
    },
    async load() {
      if (this.draft || this.busy) return
      this.viewer = getCurrentUserId() || ''
      if (!isUserLoggedIn() || !this.viewer) {
        this.clearPage()
        this.viewer = ''
        this.error = '登录后才能看留言板'
        await requireLogin({ content: this.error })
        return
      }
      if (this.personal) this.ownerId = this.viewer
      const token = this.loadToken = {}
      this.error = ''
      try {
        const data = await boardRequest('board', { ownerId: this.ownerId, focusId: this.focusId || '' }, this)
        if (this.loadToken !== token) return
        this.viewer = data.viewer
        this.viewerName = data.viewerName
        this.ownerName = data.ownerName
        this.restriction = data.restriction
        this.applyBoard(data)
        this.ready = true
        if (this.bookVisible) this.openBook()
        if (this.focusId) {
          if (this.notes.some(n => n.id === this.focusId)) this.highlighted = this.focusId
          else if (data.archived) this.selected = data.archived
          else toast('这张纸条已经不在了')
          this.focusId = ''
        }
        if (this.reply) { this.reply = false; this.compose() }
      } catch (e) {
        if (this.loadToken !== token) return
        this.error = e.message || '留言板打开失败'
        if (this.ready) toast(this.error)
      }
    },
    applyBoard({ notes, now }) {
      this.now = now
      this.notes = notes
      if (this.selected && !this.bookVisible) {
        this.selected = notes.find(n => n.id === this.selected.id) || null
      }
      clearTimeout(this.expiryTimer)
      if (!this.ownerId && notes.length) {
        const end = Math.min(...notes.map(n => n.expiresAt))
        this.expiryTimer = setTimeout(() => {
          this.applyBoard({ notes: this.notes.filter(n => n.expiresAt > end), now: end })
        }, Math.max(0, end - now))
      }
    },
    resetZoom() { this.$refs.surface?.reset() },
    open(id) {
      this.highlighted = ''
      this.selected = this.notes.find(n => n.id === id)
    },
    compose() {
      if (this.restriction) return toast(this.restriction)
      this.selected = null
      const current = this.mine && this.pinned
      this.editor = current ? { ...current } : {
        id: '', text: '', color: 0, authorName: this.viewerName, authorId: this.viewer, pinned: this.mine,
        x: WIDTH / 2, y: this.mine ? 62 : HEIGHT / 2, angle: -5
      }
    },
    input(e) { if (this.editor) this.editor.text = e.detail.value },
    chooseColor({ backgroundColor, textColor }) {
      const index = swatches.findIndex(c => c.backgroundColor === backgroundColor && c.textColor === textColor)
      this.editor.color = index < 0 ? { backgroundColor, textColor } : index
      this.showPicker = false
    },
    preview(e) {
      this.editor.text = e.detail.value.message
      if (!this.characters || this.characters > 100) return toast('请写 1 至 100 字')
      this.moving = false
      this.highlighted = ''
      this.draft = this.editor
      this.editor = null
      this.resetZoom()
      this.drop(this.draft)
    },
    editAgain() {
      if (this.busy) return
      this.editor = this.draft
      this.cancelDraft()
    },
    arrange(id) {
      if (this.busy || this.draft) return
      const note = this.notes.find(n => n.id === id)
      if (!note || (!this.mine && note.authorId !== this.viewer)) return this.open(id)
      this.selected = null
      this.closeBook()
      this.highlighted = ''
      this.moving = true
      this.draft = { ...note }
    },
    drop(target) {
      if (!this.draft || this.busy) return
      const result = place(this.notes, target, this.viewer, this.draft.id)
      if (!result.position) return toast('这里放不下，请调整角度')
      Object.assign(this.draft, result.position)
      this.removedId = result.removedId
    },
    cancelDraft() {
      if (this.busy) return
      this.draft = null
      this.removedId = ''
      this.moving = false
    },
    async save() {
      if (this.busy || !this.draft) return
      this.busy = true
      this.loadToken = null
      const { x, y, angle, color, text, id } = this.draft
      try {
        const data = await boardRequest(this.moving ? 'move' : 'post', {
          ownerId: this.ownerId, noteId: id, x, y, angle, color, text
        }, this)
        this.applyBoard(data)
        this.highlighted = data.noteId
        this.busy = false
        this.cancelDraft()
        this.resetZoom()
      } catch (e) { toast(e.message) }
      finally { this.busy = false }
    },
    returnVisit() {
      if (this.ownNote) return
      const id = this.selected.authorId
      this.selected = null
      this.closeBook()
      if (id === this.ownerId) return this.compose()
      uni.navigateTo({ url: '/pages-content/board/board?reply=1&ownerId=' + encodeURIComponent(id) })
    },
    async remove(action) {
      const prompts = {
        withdraw: ['撤回纸条', this.visiting ? '对方的留言簿也会同步移除这张纸条。' : '确定从板上撤回这张纸条吗？'],
        takeDown: ['摘下纸条', '纸条会留在你的留言簿里，其他诗友看不到它。'],
        delete: ['删除纸条', '纸条将从你的留言簿和板面永久删除。']
      }
      const noteId = this.selected.id
      if (this.busy || !await confirm(...prompts[action])) return
      this.busy = true
      this.loadToken = null
      try {
        const data = await boardRequest(action, { ownerId: this.ownerId, noteId }, this)
        this.selected = null
        this.applyBoard(data)
        if (this.bookVisible) this.openBook()
      } catch (e) { toast(e.message) }
      finally { this.busy = false }
    },
    report() {
      const noteId = this.selected.id
      const itemList = ['广告或刷屏', '人身攻击或骚扰', '色情或暴力内容', '其他违规内容']
      uni.showActionSheet({ itemList, success: async ({ tapIndex }) => {
        try {
          await boardRequest('report', { ownerId: this.ownerId, noteId, reason: itemList[tapIndex] }, this)
          toast('举报已提交')
        } catch (e) { toast(e.message) }
      } })
    },
    async block() {
      const targetOpenid = this.selected.authorId
      if (this.busy || !await confirm('屏蔽作者', '屏蔽后彼此不能互贴纸条，你也将看不到对方的帖子和诗歌。已有纸条可单独摘下。')) return
      this.busy = true
      try {
        const args = { targetOpenid, context: this }
        if (!(await checkBlockRelation(args)).isBlocked) await toggleBlockRelation(args)
        toast('已屏蔽')
      } catch (e) { toast(e.message) }
      finally { this.busy = false }
    },
    closeBook() {
      this.bookVisible = this.bookLoading = false
      this.entries = []
      this.bookToken = null
    },
    openBook() {
      if (!this.mine || this.draft) return
      this.closeBook()
      this.bookVisible = this.more = true
      this.loadBook()
    },
    readEntry(entry) { this.selected = entry },
    async loadBook() {
      if (!this.more || this.bookLoading || !this.bookVisible) return
      const token = this.bookToken = {}
      this.bookLoading = true
      this.bookError = false
      try {
        const data = await boardRequest('book', { skip: this.entries.length }, this)
        if (token !== this.bookToken) return
        this.entries.push(...data.items.map(n => ({ ...n, date: noteDate(n.createdAt), paper: paperColors(n.color).backgroundColor })))
        this.more = data.hasMore
      } catch (e) { this.bookError = true }
      finally { if (this.bookToken === token) this.bookLoading = false }
    }
  }
}
</script>

<style scoped src="./board.css"></style>
